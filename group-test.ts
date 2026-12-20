import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { handler } from "./api";
import { useVerifier } from "./auth";
import { recorded, useAsk } from "./location";
import { trackingCode } from "./journey";

useAsk(recorded);
useVerifier({
  async verify(sub) {
    return { sub, name: sub, email: sub + "@example.com", verified: sub !== "unverified" };
  },
  cacheJwks() {},
});

async function call(path: string, user?: string, data?: object, status = 200) {
  const r = await handler({
    rawPath: "/api" + path,
    httpMethod: data ? "POST" : "GET",
    headers: user && { authorization: "Bearer " + user },
    body: data && JSON.stringify({ op: randomUUID(), ...data }),
  });
  assert.equal(r.statusCode, status, path + " " + user + " " + r.body);
  return JSON.parse(r.body);
}

await call("/groups", undefined, { name: "Hidden" }, 401);
await call("/groups", "unverified", { name: "Hidden" }, 403);
const create = { name: "North", op: randomUUID() };
const [a, replay, b] = await Promise.all([
  call("/groups", "alice", create),
  call("/groups", "alice", create),
  call("/groups", "bob", { name: "South" }),
]);
assert.deepEqual(a, replay);
assert.notEqual(a.id, b.id);
const A = "/g/" + a.id, B = "/g/" + b.id;
assert.deepEqual((await call("/groups", "alice")).groups, [
  { ...a, role: "Coordinator", owner: true, status: "approved" },
]);
assert.equal((await call(A + "/me", "alice")).groupName, a.name);
await call(A + "/me", "bob", undefined, 403);
const areaGroup = await call("/groups", "areaOwner", {
  name: "Gujarat drive", area: { placeId: "fixture-ahmedabad", radiusKm: 15 },
});
const areaPath = "/g/" + areaGroup.id;
const original = await call(areaPath + "/board");
assert.deepEqual(original.area, { name: "Ahmedabad", radiusKm: 15 });
await call(areaPath + "/area", "alice", { area: { radiusKm: 25 } }, 403);
await call(areaPath + "/area", "areaOwner", { area: { radiusKm: 0 } }, 409);
await call(areaPath + "/area", "areaOwner", { area: { radiusKm: 25 } });
const changed = await call(areaPath + "/board");
assert.equal(changed.rev, original.rev + 1);
assert.deepEqual(changed.area, { name: "Ahmedabad", radiusKm: 25 });
await call(areaPath + "/places", "areaOwner", {
  name: "Gujarat desk", kind: "point", hours: "Daily", gps: { lat: 23.036134567891, lng: 72.561234567891 },
});
await call(areaPath + "/area", "areaOwner", { area: { placeId: "fixture-karol", radiusKm: 30 } }, 409);
assert.deepEqual((await call(areaPath + "/board")).area, changed.area);
console.log("PASS operating area edits refresh guest boards, protect existing places and require a coordinator");
await call(A + "/people", "bob", undefined, 403);
await call(A + "/reset", "alice", {}, 403);
await call(A + "/groups", "alice", {}, 409);
await call("/g/" + "0".repeat(32) + "/board", undefined, undefined, 404);
assert.deepEqual((await call(A + "/board")).points, []);
assert.deepEqual((await call(B + "/board", "alice")).sites, []);
assert.equal((await call(A + "/people", "alice")).people.length, 1);

const invite = () => call(A + "/invites", "alice", { hours: 1 });
const join = (user: string, code: string, status = 200, role = "Volunteer") =>
  call("/groups/join", user, { code, role, shelter: "North refuge" }, status);
const expired = await invite();
const now = Date.now;
try {
  Date.now = () => expired.expiresAt + 1;
  await join("carrier", expired.code, 409);
} finally {
  Date.now = now;
}
const revoked = await invite();
await call(A + "/invites/revoke", "alice", {});
await join("carrier", revoked.code, 409);
const { code } = await invite();
await join("carrier", code, 409, "Coordinator");
await join("unverified", code, 403);
const other = await call(B + "/invites", "bob", { hours: 1 });
await Promise.all([
  join("carrier", code), join("carrier", other.code),
  join("staff", code, 200, "Shelter"), join("bob", code),
]);
assert.equal((await call("/groups", "carrier")).groups.length, 2);
assert.equal((await call(A + "/me", "staff")).requestedShelter, "North refuge");
await call(A + "/invites", "bob", { hours: 2 }, 403);
await call(A + "/transfer", "alice", { sub: "bob" }, 409);
const review = (sub: string, role: string, status: string, v: number, site?: string) =>
  call(A + "/people/" + sub, "alice", { status, role, v, site });
await review("carrier", "Volunteer", "rejected", 0);
assert.equal((await call(A + "/me", "carrier")).status, "rejected");
await join("carrier", code);
await review("carrier", "Volunteer", "approved", 2);
await call(A + "/positions", "carrier");
await call(B + "/positions", "carrier", undefined, 403);
await review("carrier", "Volunteer", "suspended", 3);
await call(A + "/positions", "carrier", undefined, 403);
await join("carrier", code, 403);
await review("carrier", "Volunteer", "approved", 4);

const op = randomUUID(), report = randomUUID(), gift = randomUUID();
await Promise.all([[A, "alice"], [B, "bob"]].map(async ([prefix, owner]) => {
  const point = { kind: "point", name: owner + " hub", hours: "Daily", placeId: "fixture-karol", op };
  await call(prefix + "/places", owner, point);
  await call(prefix + "/reports", undefined, {
    op: report, lat: 28.643, lng: 77.219, people: 3, items: ["Blankets"], note: owner,
  });
  const board = await call(prefix + "/board");
  assert.deepEqual(board.points.map((p: any) => p.name), [point.name]);
  assert.equal((await call(prefix + "/reports", owner)).reports[0].note, owner);
  await call(prefix + "/donations", owner, {
    op: gift, item: "Blankets", q: prefix === A ? 6 : 10, point: board.points[0].id,
  });
  const receipt = await call(prefix + "/track/" + trackingCode(gift));
  assert.equal(receipt.bundles[0].q, prefix === A ? 6 : 10);
}));
await call(A + "/places", "alice", {
  kind: "shelter", name: "North refuge", hours: "Daily", placeId: "fixture-paharganj",
});
const site = (await call(A + "/board")).sites[0].id;
await review("staff", "Shelter", "approved", 0, site);
const need = await call(A + "/requests", "staff", { item: "Blankets", q: 6 });
const claim = await call(A + "/bundles/" + gift + "/claim", "carrier", { need: need.op });
const run = A + "/runs/" + claim.op;
await join("helper", code);
await review("helper", "Volunteer", "approved", 0);
await call(run + "/team", "carrier", { intent: "invite", partner: "helper" });
await call(run + "/team", "helper", { intent: "join" });
await call(run + "/team", "helper", { intent: "message", text: "Private handoff" });
assert.equal((await call(A + "/board", "carrier")).runs[0].team.chat[0].text, "Private handoff");
assert(!JSON.stringify(await call(B + "/board", "bob")).includes("Private handoff"));
await call(run + "/pickup", "carrier", { v: 1 });
await call(A + "/positions/" + claim.op, "carrier", { lat: 28.647, lng: 77.203, accuracy: 4 });
assert.equal((await call(A + "/positions", "alice")).positions.length, 1);
assert.deepEqual((await call(B + "/positions", "bob")).positions, []);
const share = await call(run + "/share", "carrier", {});
const follow = "/follow/" + share.token;
await call(B + follow, undefined, undefined, 404);
assert.equal((await call(A + follow)).who, "A volunteer");
for (const user of [undefined, "bob"]) {
  const board = await call(A + "/board", user);
  assert.equal(board.crew, undefined);
  assert.equal(board.runs[0].team, undefined);
  assert(!JSON.stringify(board).includes("carrier"));
}
await call(run + "/deliver", "staff", { v: 2, need: need.op });
await call(A + follow, undefined, undefined, 404);
const archiveAfter = process.env.ARCHIVE_AFTER_MIN;
try {
  process.env.ARCHIVE_AFTER_MIN = "0";
  const point = (await call(A + "/board")).points[0].id;
  await call(A + "/donations", "alice", { item: "Blankets", q: 1, point });
} finally {
  if (archiveAfter === undefined) delete process.env.ARCHIVE_AFTER_MIN;
  else process.env.ARCHIVE_AFTER_MIN = archiveAfter;
}
assert.equal((await call(A + "/board")).archived.Blankets, 6);
const track = "/track/" + trackingCode(gift);
assert.equal((await call(A + track)).runs[0].drops[0].q, 6);
assert.equal((await call(B + track)).runs.length, 0);
await call(track, undefined, undefined, 404);
await review("bob", "Coordinator", "approved", 0);
await call(A + "/people/alice", "bob", { status: "suspended", role: "Volunteer", v: 1 }, 403);
await call(A + "/transfer", "bob", { sub: "alice" }, 403);
await call(A + "/transfer", "alice", { sub: "bob" });
assert.equal((await call(A + "/me", "bob")).owner, true);
assert.equal((await call("/groups", "alice")).groups[0].owner, false);
assert.equal((await call(A + "/people", "bob")).people.filter((p: any) => p.owner).length, 1);
useVerifier(null);
console.log("PASS group ownership, invitations, concurrent membership, isolated inventory, reports, positions and receipts");
