import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  counts,
  free,
  propose,
  incoming,
  get,
  people,
  type Board,
  seed,
} from "./model";
import { apply as engine, expire } from "./engine";
import { findByCode, journey, status, trackingCode } from "./journey";
import { comparePickups } from "./comparison";
import type { Claims } from "./auth";
import "./place-test";

for (const delay of [0, 1, 3, 5, 10]) {
  const rows = comparePickups(delay);
  assert.equal(rows.length, 11);
  const overlaps = rows.filter((r) => r.chat === 2);
  assert.deepEqual(
    overlaps.map((r) => r.gap),
    Array.from({ length: delay }, (_, i) => i),
  );
  assert(rows.every((r) => r.approval === 1 && r.dispatch === 1));
  console.log(
    "Simulation | " +
      delay +
      "s delay | double commitments / 11: chat " +
      overlaps.length +
      ", coordinator 0, Blanket Run 0",
  );
}
assert.throws(() => comparePickups(-1), /delay/);
delete process.env.SEED;
process.env.TABLE = "Test" + Date.now();
process.env.AWS_SAM_LOCAL = "true";
const { dispatch, init, read: readRow } = await import("./api");
await init();
const read = async () => (await dispatch("/board")) as Board;
const apply: typeof engine = (s, path, x, time) =>
  engine(s, path, x, time, people);
const post = (path: string, x: any, who = "Aarav", op: string = randomUUID()) =>
  dispatch(
    path,
    {
      ...x,
      who,
      op,
      role: who.startsWith("s")
        ? "Shelter"
        : who === "admin"
          ? "Coordinator"
          : "Volunteer",
    },
    people,
  );
const win = async (tasks: Promise<any>[]) => {
  const results = await Promise.allSettled(tasks);
  const ok = results.filter((r) => r.status === "fulfilled");
  assert.equal(ok.length, 1);
  for (const r of results)
    if (r.status === "rejected")
      assert.match(r.reason.message, /claimed|changed/);
  console.log(
    tasks.length +
      " simultaneous writes → 1 committed, " +
      (tasks.length - 1) +
      " conflicts",
  );
  return ok[0].value.op;
};
const claim = (id = "b0", who = "Aarav") =>
  post("/bundles/" + id + "/claim", { need: "n0" }, who);
let id = await win(
  Array.from({ length: 20 }, (_, i) => claim("b0", i % 2 ? "Aarav" : "Meera")),
);
let s = await read();
assert.equal(incoming(s, "n0"), 10);
const owner = s.runs[0].who,
  path = "/runs/" + id + "/";
const pick = randomUUID();
assert.deepEqual(
  await post(path + "pickup", { v: 1 }, owner, pick),
  await post(path + "pickup", { v: 1 }, owner, pick),
);
await post("/requests/n0", { q: 4, v: 3 }, "s0");
s = await read();
assert.equal(free(s.runs[0]), 6);
assert.deepEqual(propose(s, s.runs[0]), { n1: 6 });
assert.equal(counts(s)[2], 46);
await win(
  [1, 2].map(() => post(path + "reroute", { v: 3, add: { n1: 6 } }, owner)),
);
await assert.rejects(post(path + "deliver", { need: "n0", v: 4 }, "s1"));
const receipt = randomUUID();
// First shelter saw the cut before the reroute. Both press confirm together.
const firstReceipt = () => post(path + "deliver", { need: "n0", v: 3, expectedQty: 4 }, "s0", receipt);
const [result] = await Promise.all([
  firstReceipt(),
  post(path + "deliver", { need: "n1", v: 4, expectedQty: 6 }, "s1"),
]);
assert.deepEqual(await firstReceipt(), result);
await assert.rejects(
  post(path + "deliver", { need: "n1", v: 5 }, "s1", receipt),
  /Operation ID already used/,
);
assert.deepEqual(counts(await read()), [118, 26, 36, 50, 230]);
console.log(
  "PASS 10 → 4 + 6, custody, shelter identity, idempotent pickup and handoff",
);
await post("/reset", {}, "admin");
{
  const results = await Promise.allSettled([
    claim(),
    post("/bundles/b1/claim", { need: "n3" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const conflict = results.find((r) => r.status === "rejected")!;
  assert.equal(conflict.reason.message, "Finish or release your current pickup first.");
  const board = await read();
  assert.equal(board.runs.filter((r) => r.who === "Aarav" && r.left).length, 1);
  console.log("PASS simultaneous claims by one volunteer reserve just one bundle");
}
await post("/reset", {}, "admin");
const other = randomUUID();
await post(
  "/donations",
  { item: "Blankets", point: "p0", q: 10 },
  "admin",
  other,
);
await win([claim(), claim(other, "Meera")]);
assert.equal(incoming(await read(), "n0"), 10);
console.log("PASS different bundles competing for same demand");
s = seed();
apply(s, "/bundles/b0/claim", {
  role: "Volunteer",
  who: "Aarav",
  need: "n0",
  op: "test",
});
expire(s, Date.now() + 901000);
assert.deepEqual(counts(s), [154, 0, 36, 40, 230]);
assert.equal(incoming(s, "n0"), 0);
console.log("PASS 15-minute expiry leaves collected stock untouched");
s = seed();
const volunteer = { role: "Volunteer", who: "Aarav", op: "testrun" };
apply(s, "/bundles/b0/claim", { ...volunteer, need: "n0" });
apply(s, "/runs/testrun/pickup", { ...volunteer, v: 1 });
apply(s, "/requests/n0", { role: "Shelter", who: "s0", q: 0, v: 3 });
apply(s, "/requests/n1", { role: "Shelter", who: "s1", q: 0, v: 1 });
assert.deepEqual(propose(s, s.runs[0]), {});
apply(s, "/runs/testrun/return", { ...volunteer, op: "new", v: 3 });
assert.deepEqual(counts(s), counts(seed()));
console.log("PASS no capacity → custody → physical return");
await post("/reset", {}, "admin");
const b2 = randomUUID();
await post("/donations", { item: "Blankets", point: "p0", q: 6 }, "admin", b2);
await post("/requests/n0", { q: 16, v: 1 }, "s0");
const first = ((await claim()) as any).op;
const second = ((await claim(b2, "Meera")) as any).op;
await post("/runs/" + first + "/pickup", { v: 1 });
await post("/runs/" + second + "/pickup", { v: 1 }, "Meera");
await post("/requests/n0", { q: 4, v: 6 }, "s0");
s = await read();
const compete = [first, second].map((id) => {
  const r = get(s.runs, id);
  assert.deepEqual(propose(s, r), { n1: 6 });
  return post("/runs/" + id + "/reroute", { v: r.v, add: { n1: 6 } }, r.who);
});
await win(compete);
const after = await read();
const pair = [first, second].map((id) => get(after.runs, id));
assert.equal(incoming(after, "n1"), 6);
assert.equal(incoming(after, "n0"), 4);
assert.equal(pair.filter((r) => r.alloc.n1 === 6).length, 1);
const waiting = pair.find((r) => !r.alloc.n1)!;
assert.equal(free(waiting), 6);
assert.deepEqual(propose(after, waiting), {});
assert.equal(get(after.bundles, waiting.b).state, "In transit");
assert.deepEqual(counts(after), [118, 26, 52, 40, 236]);
console.log("PASS final 6 spaces | assigned once | 6 still in custody");
await post("/runs/" + waiting.id + "/return", { v: waiting.v }, waiting.who);
assert.deepEqual(counts(await read()), [124, 26, 46, 40, 236]);
console.log("PASS physical return | 6 restored | 236 items accounted for");
const { handler, updatePeople } = await import("./api");
const { AuthError, useVerifier } = await import("./auth");
const { accounts } = await import("./model");
const { seedDemo, subOf } = await import("./scripts/cognito-local");
// Stand-in verifier: the bearer token names a demo account ("aarav") or a
// test identity in `strangers`. Real tokens are covered in unit-test.ts;
// here we check what the handler does with identity.
const strangers = new Map<string, Claims>();
useVerifier({
  async verify(token) {
    const a = accounts.find((a) => a.email === token + "@example.com");
    const known = strangers.get(token);
    if (known) return known;
    if (!a) throw new AuthError();
    return { sub: subOf(a.email), email: a.email, verified: true, name: a.name };
  },
  cacheJwks() {},
});
await updatePeople(seedDemo);
const http = async (path: string, x: object, user?: string) => {
  const r = await handler({
    path,
    httpMethod: "POST",
    headers: user ? { authorization: "Bearer " + user } : {},
    body: JSON.stringify({ op: randomUUID(), ...x }),
  });
  return { status: r.statusCode as number, body: JSON.parse(r.body) };
};
await post("/reset", {}, "admin");
let res = await http(
  "/donations",
  { item: "Blankets", point: "p0", q: 5, who: "Ananya", role: "Coordinator" },
  "aarav",
);
assert.deepEqual([res.status, res.body.error], [409, "Switch to Coordinator"]);
res = await http("/bundles/b0/claim", { need: "n0", who: "Meera" }, "aarav");
assert.equal(res.status, 200);
const signed = res.body.op;
assert.equal(get((await read()).runs, signed).who, "Aarav");
res = await http("/runs/" + signed + "/pickup", { v: 1 }, "aarav");
assert.equal(res.status, 200);
res = await http(
  "/runs/" + signed + "/deliver",
  { need: "n0", v: 2, role: "Shelter", who: "s0" },
  "aarav",
);
assert.deepEqual(
  [res.status, res.body.error],
  [409, "Switch to the receiving shelter"],
);
res = await http("/runs/" + signed + "/deliver", { need: "n0", v: 2 });
assert.equal(res.status, 401);
res = await http(
  "/runs/" + signed + "/deliver",
  { need: "n0", v: 2 },
  "paharganj",
);
assert.equal(res.status, 200);
assert.equal(get((await read()).runs, signed).drops[0].q, 10);
const view = async (path: string, user?: string) => {
  const res = await handler({
    path,
    httpMethod: "GET",
    headers: user ? { authorization: "Bearer " + user } : {},
  });
  assert.equal(res.statusCode, 200, res.body);
  return JSON.parse(res.body);
};
await post("/reset", {}, "admin");
const pledge = {
  op: randomUUID(),
  item: "Blankets",
  q: 1,
  point: "p0",
  window: "Today",
  confirmed: true,
};
assert.equal(
  (await http("/offers", pledge)).status,
  200,
  "a donor should be able to offer one blanket",
);
assert.equal((await http("/offers", pledge)).status, 200);
const offer = "/offers/" + pledge.op;
assert.equal((await view(offer)).state, "Pending");
assert.equal((await view("/board")).offers, undefined);
assert.equal((await view("/board", "ananya")).offers.length, 1);
assert.equal((await http(offer + "/receive", {}, "ananya")).status, 409);
assert.equal((await http(offer + "/accept", {}, "aarav")).status, 409);
assert.equal((await http(offer + "/accept", {}, "ananya")).status, 200);
assert.equal(counts(await read())[4], 230);
const verified = await Promise.all(
  [1, 2].map(() => http(offer + "/receive", {}, "ananya")),
);
assert.deepEqual(verified.map((x) => x.status).sort(), [200, 409]);
assert.equal(counts(await read())[4], 231);
assert.equal(
  (await view(offer)).bundle,
  verified.find((x) => x.status === 200)!.body.op,
);
assert.equal((await http(offer + "/cancel", {})).status, 409);
const withdrawn = await http("/offers", { ...pledge, op: randomUUID() });
assert.equal(
  (await http("/offers/" + withdrawn.body.op + "/cancel", {})).status,
  200,
);
assert.equal(
  (await http("/offers/" + withdrawn.body.op + "/accept", {}, "ananya")).status,
  409,
);
assert.equal(
  (await http("/offers", { ...pledge, op: randomUUID(), confirmed: false }))
    .status,
  409,
);
console.log(
  "PASS offers, cancellation, private status, verified stock credited once",
);
const newClaim = (await http("/bundles/b0/claim", { need: "n0" }, "aarav")).body
  .op;
const actions = "/runs/" + newClaim + "/";
const crew = (who: string, intent: string, data = {}) =>
  http(actions + "team", { intent, ...data }, who);
assert.equal((await crew("aarav", "invite", { partner: "Meera" })).status, 200);
assert.equal((await crew("rahul", "join")).status, 409);
assert.equal((await crew("meera", "message", { text: "Hello" })).status, 409);
assert.equal((await crew("meera", "join")).status, 200);
assert.equal(
  (await crew("meera", "message", { text: "At the hub" })).status,
  200,
);
for (const user of [undefined, "isha", "paharganj"])
  assert.equal((await view("/board", user)).runs[0].team, undefined);
{
  const board: Board = await view("/board");
  assert(board.runs.every((r) => r.who === "A volunteer"));
  assert.match(board.events[0].detail, /^A volunteer · 10 blankets/);
  const tracking = await view("/track/" + trackingCode("b0"));
  for (const name of people) {
    assert(!JSON.stringify(board).includes(name), "Public board disclosed " + name);
    assert(!JSON.stringify(tracking).includes(name), "Tracking disclosed " + name);
  }
  const signedIn: Board = await view("/board", "ananya");
  assert.equal(signedIn.runs[0].who, "Aarav");
  assert.match(signedIn.events[0].detail, /^Aarav · 10 blankets/);
  console.log("PASS anonymous runs, activity and tracking hide volunteer names");
}
assert.equal(
  (await view("/board", "aarav")).runs[0].team.chat[0].text,
  "At the hub",
);
assert.equal((await http(actions + "pickup", { v: 1 }, "meera")).status, 409);
assert.equal((await http(actions + "pickup", { v: 1 }, "aarav")).status, 200);
const posUrl = "/positions/" + newClaim;
const liveFix = { lat: 28.6475, lng: 77.2035, accuracy: 12, heading: 112, at: Date.now() };
assert.equal((await http(posUrl, liveFix)).status, 401);
assert.equal((await http(posUrl, liveFix, "meera")).status, 409);
assert.equal((await http(posUrl, liveFix, "ananya")).status, 409);
assert.equal((await http(posUrl, liveFix, "paharganj")).status, 409);
assert.equal((await http(posUrl, liveFix, "aarav")).status, 200);
assert(!JSON.stringify(await readRow("board")).includes("28.6475"));
const posItem = await readRow("pos#" + newClaim);
assert(
  posItem && Math.abs(posItem.expiresAt - (Math.floor(Date.now() / 1000) + 600)) < 20,
  "pos# missing 10-minute TTL",
);
const yamunaClaim = (
  await http(
    "/donations",
    { item: "Blankets", point: "p1", q: 6 },
    "ananya",
  )
).body.op;
const yamunaRun = (
  await http("/bundles/" + yamunaClaim + "/claim", { need: "n1" }, "rahul")
).body.op;
assert.equal((await http("/runs/" + yamunaRun + "/pickup", { v: 1 }, "rahul")).status, 200);
const yamunaFix = { lat: 28.604, lng: 77.236, accuracy: 10, at: Date.now() };
assert.equal((await http("/positions/" + yamunaRun, yamunaFix, "rahul")).status, 200);
assert.equal((await handler({ path: "/positions", httpMethod: "GET" })).statusCode, 401);
const coordPos = (await view("/positions", "ananya")).positions;
assert.deepEqual(
  coordPos.map((p: any) => p.runId).sort(),
  [newClaim, yamunaRun].sort(),
);
const paharganjPos = (await view("/positions", "paharganj")).positions;
assert.deepEqual(
  paharganjPos.map((p: any) => p.runId),
  [newClaim],
);
const yamunaPos = (await view("/positions", "yamuna")).positions;
assert.deepEqual(
  yamunaPos.map((p: any) => p.runId),
  [yamunaRun],
);
assert.deepEqual((await view("/positions", "mandir-marg")).positions, []);
assert.deepEqual(
  (await view("/positions", "aarav")).positions.map((p: any) => p.runId),
  [newClaim],
);
const b0Track = await view("/track/" + trackingCode("b0"));
assert(b0Track.tracking && typeof b0Track.tracking.pct === "number");
assert(typeof b0Track.tracking.minutes === "number");
assert.equal(b0Track.tracking.lat, undefined);
assert.equal(b0Track.tracking.lng, undefined);
assert(!JSON.stringify(b0Track).includes("28.6475"));
assert(!JSON.stringify(b0Track).includes("77.2035"));
assert(!JSON.stringify(b0Track).includes("Aarav"));
const trackSame = await handler({
  path: "/track/" + trackingCode("b0"),
  httpMethod: "GET",
  queryStringParameters: { rev: String(b0Track.rev), pos: String(b0Track.tracking.at) },
});
assert.deepEqual(JSON.parse(trackSame.body), { rev: b0Track.rev, same: true });
assert.equal((await http(actions + "share", {}, "meera")).status, 409);
const shared = await http(actions + "share", {}, "aarav");
assert.equal(shared.status, 200);
const shareToken: string = shared.body.token;
assert(shareToken.length >= 16);
const followRes = await view("/follow/" + shareToken);
assert.equal(followRes.runId, newClaim);
assert.equal(followRes.position.lat, 28.6475);
assert.equal((await http(actions + "share", { revoke: true }, "aarav")).status, 200);
assert.equal(
  (await handler({ path: "/follow/" + shareToken, httpMethod: "GET" })).statusCode,
  404,
);
const shareToken2 = (await http(actions + "share", {}, "aarav")).body.token;
assert.equal((await view("/follow/" + shareToken2)).runId, newClaim);
const oldPos = {
  ...liveFix,
  at: Date.now() - 601_000,
};
assert.equal((await http(posUrl, oldPos, "aarav")).status, 200);
assert.deepEqual((await view("/positions", "paharganj")).positions, []);
assert.equal((await view("/follow/" + shareToken2)).position, null);
assert.equal((await view("/track/" + trackingCode("b0"))).tracking, undefined);
assert.equal((await http(posUrl, liveFix, "aarav")).status, 200);
assert.equal((await http(posUrl, { stop: true }, "aarav")).status, 200);
assert.equal(await readRow("pos#" + newClaim), undefined);
assert.equal((await http(posUrl, liveFix, "aarav")).status, 200);
assert.equal(
  (await http(actions + "deliver", { need: "n0", v: 2 }, "paharganj")).status,
  200,
);
assert.equal(await readRow("pos#" + newClaim), undefined);
assert.equal(
  (await handler({ path: "/follow/" + shareToken2, httpMethod: "GET" })).statusCode,
  404,
);
assert.equal(
  (await http("/runs/" + yamunaRun + "/deliver", { need: "n1", v: 2 }, "yamuna")).status,
  200,
);
assert.equal(
  (await crew("meera", "message", { text: "After close" })).status,
  409,
);
assert.equal((await read()).runs[0].team, undefined);
console.log(
  "PASS team consent, private chat, single carrier, authorized live positions, donor privacy, 10-min cutoff and share token lifecycle",
);

{
  await post("/reset", {}, "admin");
  const cur = await view("/board");
  const sameV1 = await handler({
    path: "/board",
    httpMethod: "GET",
    queryStringParameters: { rev: String(cur.rev) },
    headers: { "Accept-Encoding": "gzip" },
  });
  assert.equal(sameV1.statusCode, 200);
  assert.equal(sameV1.isBase64Encoded, undefined);
  assert.deepEqual(JSON.parse(sameV1.body), { rev: cur.rev, same: true });

  const sameV2 = await handler({
    rawPath: "/api/board",
    requestContext: { http: { method: "GET" } },
    queryStringParameters: { rev: String(cur.rev) },
  });
  assert.equal(sameV2.statusCode, 200);
  assert.deepEqual(JSON.parse(sameV2.body), { rev: cur.rev, same: true });

  const older = await handler({
    path: "/board",
    httpMethod: "GET",
    queryStringParameters: { rev: String(cur.rev - 1) },
  });
  assert.equal(older.statusCode, 200);
  assert.equal(JSON.parse(older.body).rev, cur.rev);
  assert.equal(older.isBase64Encoded, undefined);

  const gz = await handler({
    path: "/board",
    httpMethod: "GET",
    headers: { "accept-encoding": "deflate, GZIP" },
  });
  assert.equal(gz.statusCode, 200);
  assert.equal(gz.isBase64Encoded, true);
  assert.equal(gz.headers["Content-Encoding"], "gzip");
  assert.equal(gz.headers.Vary, "Accept-Encoding");
  const unpacked = JSON.parse(
    gunzipSync(Buffer.from(gz.body, "base64")).toString("utf8"),
  );
  assert.equal(unpacked.rev, cur.rev);
  assert.equal(unpacked.bundles.length, 12);

  const noGz = await handler({
    path: "/board",
    httpMethod: "GET",
    headers: { "Accept-Encoding": "gzip;q=0" },
  });
  assert.equal(noGz.isBase64Encoded, undefined);
  assert.equal(JSON.parse(noGz.body).rev, cur.rev);
  console.log("PASS ?rev=N short-circuit, HTTP API v2 paths and >1KB gzip negotiation");

  process.env.ARCHIVE_AFTER_MIN = "1";
  const cleanRead = await view("/board");
  assert(cleanRead.bundles.some((b: any) => b.id === "b11"));
  const beforeCounts = counts(cleanRead);

  const b0Code = trackingCode("b0");
  const b11Code = trackingCode("b11");
  const claimOp = (await http("/bundles/b0/claim", { need: "n0" }, "aarav")).body.op;
  const afterWrite = await read();
  assert(!afterWrite.bundles.some((b) => b.id === "b11"));
  assert.equal(afterWrite.archived?.["Jackets · S"], 40);
  assert.deepEqual(counts(afterWrite), [
    beforeCounts[0] - 10,
    beforeCounts[1] + 10,
    beforeCounts[2],
    beforeCounts[3],
    beforeCounts[4],
  ]);

  await http("/runs/" + claimOp + "/pickup", { v: 1 }, "aarav");
  const liveTrackRes = await handler({
    rawPath: "/api/track/" + encodeURIComponent(b0Code.toLowerCase()),
    requestContext: { http: { method: "GET" } },
  });
  assert.equal(liveTrackRes.statusCode, 200);
  const liveSlice: Board = JSON.parse(liveTrackRes.body);
  assert.equal(
    status(liveSlice, findByCode(liveSlice, b0Code)!),
    "On the way to Paharganj Shelter",
  );
  assert(liveSlice.runs.every((r) => r.who === "" && r.team === undefined));

  const archTrackRes = await handler({
    path: "/track/" + b11Code,
    httpMethod: "GET",
  });
  assert.equal(archTrackRes.statusCode, 200);
  const archSlice: Board = JSON.parse(archTrackRes.body);
  assert(!archTrackRes.body.includes("Asha"));
  assert.equal(
    status(archSlice, findByCode(archSlice, b11Code)!),
    "Delivered · 40 to Nizamuddin Shelter",
  );
  const archSame = await handler({
    path: "/track/" + b11Code,
    httpMethod: "GET",
    queryStringParameters: { rev: String(archSlice.rev) },
  });
  assert.deepEqual(JSON.parse(archSame.body), {
    rev: archSlice.rev,
    same: true,
  });

  for (const bad of ["zzzz%20zzzz", "short", ""]) {
    const miss = await handler({ path: "/track/" + bad, httpMethod: "GET" });
    assert.equal(miss.statusCode, 404);
    assert.deepEqual(JSON.parse(miss.body), { error: "No donation found" });
  }

  const storedTrack = await readRow("track#" + b11Code.replace("-", ""));
  assert(storedTrack?.data);
  assert.equal(storedTrack.expiresAt, undefined);

  await post("/reset", {}, "admin");
  assert((await read()).bundles.some((b) => b.id === "b11"));
  const donOp = randomUUID();
  const secondWrite = await handler({
    path: "/donations",
    httpMethod: "POST",
    headers: { authorization: "Bearer ananya" },
    body: JSON.stringify({ op: donOp, item: "Blankets", point: "p0", q: 3 }),
  });
  assert.equal(secondWrite.statusCode, 200);
  assert(!(await read()).bundles.some((b) => b.id === "b11"));
  const archAgain = await handler({
    path: "/track/" + b11Code,
    httpMethod: "GET",
  });
  assert.equal(archAgain.statusCode, 200);
  delete process.env.ARCHIVE_AFTER_MIN;
  console.log("PASS live/archived /track/<code>, counts equality and /reset idempotence on b11");

  const nowSec = Math.floor(Date.now() / 1000);
  const opItem = await readRow("op#" + donOp);
  assert(
    opItem && Math.abs(opItem.expiresAt - (nowSec + 7 * 86400)) < 30,
    "op# missing 7-day TTL",
  );

  const testDb = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      endpoint: process.env.DB_URL || "http://127.0.0.1:18141",
      region: "ap-south-1",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    }),
  );
  const staleSnap = await read();
  const expClaim = (await http("/bundles/b0/claim", { need: "n0" }, "aarav")).body.op;
  const boardWithClaim = await read();
  get(boardWithClaim.runs, expClaim).expires = Date.now() - 1000;
  await testDb.send(
    new PutCommand({
      TableName: process.env.TABLE!,
      Item: { pk: "board", data: boardWithClaim },
    }),
  );
  assert(staleSnap.rev < boardWithClaim.rev);
  const cleaned = await read();
  const expiryItem = await readRow("expiry#" + cleaned.rev);
  assert(
    expiryItem && Math.abs(expiryItem.expiresAt - (Math.floor(Date.now() / 1000) + 7 * 86400)) < 30,
    "expiry# missing 7-day TTL",
  );
  console.log("PASS op# and expiry# carry 7-day TTL while track# does not expire");

  process.env.SEED = "empty";
  await testDb.send(
    new DeleteCommand({ TableName: process.env.TABLE!, Key: { pk: "board" } }),
  );
  assert.deepEqual(await read(), {
    points: [], sites: [], bundles: [], needs: [], runs: [], events: [], rev: 0,
  });
  assert.equal((await http("/reset", {}, "ananya")).status, 409);
  const { recorded, useAsk } = await import("./location");
  const lookups: string[] = [];
  useAsk(async (op, input) => {
    if (op === "getPlace") {
      assert.equal(input.IntendedUse, "Storage");
      lookups.push(input.PlaceId);
      if (input.PlaceId === "fixture-sarai")
        return { PlaceId: input.PlaceId, Position: [77.257, 28.588], Address: { Country: { Code3: "IND" }, Locality: "Delhi" } };
    }
    return recorded(op, input);
  });
  async function suggestion(q: string) {
    const r = await handler({ path: "/places/suggest", httpMethod: "GET", queryStringParameters: { q } });
    assert.equal(r.statusCode, 200);
    const [spot] = JSON.parse(r.body);
    assert.match(spot.address, /fixture/);
    return spot.placeId;
  }
  const hours = "Every night",
    hub = { kind: "point", name: "Karol Bagh Hub", hours, placeId: await suggestion("Karol Bagh"), op: randomUUID() };
  assert.equal((await http("/places", hub)).status, 401);
  assert.equal((await http("/places", { ...hub, role: "Coordinator" }, "aarav")).status, 403);
  assert.equal((await http("/places", { ...hub, placeId: "", lat: 28.65, lng: 77.18 }, "ananya")).status, 409);
  assert.equal((await http("/points", { name: "Bypass", lat: 28.65, lng: 77.18 }, "ananya")).status, 409);
  assert.equal(lookups.length, 0);
  const saved = await http("/places", hub, "ananya");
  assert.equal(saved.status, 200);
  assert.deepEqual(await http("/places", hub, "ananya"), saved);
  assert.deepEqual(lookups, [hub.placeId]);
  assert.equal((await http("/places", { ...hub, name: "Other" }, "ananya")).status, 409);
  for (const q of ["Paharganj", "Sarai Kale Khan"]) {
    const place = { kind: "shelter", name: q + " Shelter", hours, placeId: await suggestion(q), lat: 28.5, lng: 77 };
    assert.equal((await http("/places", place, "ananya")).status, 200);
  }
  const setup = await read(),
    point = setup.points[0].id,
    site = setup.sites[1].id;
  assert.equal(setup.rev, 3);
  assert.deepEqual(setup.sites[1], { id: site, name: "Sarai Kale Khan Shelter", hours, lat: 28.588, lng: 77.257 });
  const staff = await view("/me", "paharganj");
  const link = { role: "Shelter", status: "approved", site, v: staff.v };
  assert.equal((await http("/people/" + staff.sub, link, "ananya")).status, 200);
  assert.equal((await view("/me", "paharganj")).site, site);
  const blankets = { q: 5, item: "Blankets" };
  const need = await http("/requests", blankets, "paharganj");
  assert.equal(need.status, 200);
  assert.equal((await view("/board", "aarav")).needs[0].site, site);
  const bundle = await http("/donations", { ...blankets, point }, "ananya");
  const claim = await http("/bundles/" + bundle.body.op + "/claim", { need: need.body.op }, "aarav");
  assert.equal(claim.status, 200);
  const carrier = await view("/me", "aarav");
  assert.equal((await http("/people/" + carrier.sub, { ...link, v: carrier.v }, "ananya")).status, 409);
  const path = "/runs/" + claim.body.op;
  assert.equal((await http(path + "/pickup", { v: 1 }, "aarav")).status, 200);
  assert.equal((await http(path + "/deliver", { v: 2, need: need.body.op }, "paharganj")).status, 200);
  const dest = "/places/" + site;
  assert.equal((await http(dest + "/edit", { name: "New name", hours }, "ananya")).status, 200);
  assert.equal((await http(dest + "/retire", {}, "aarav")).status, 403);
  assert.equal((await http(dest + "/retire", {}, "ananya")).status, 200);
  assert.equal((await http("/people/" + carrier.sub, { ...link, v: carrier.v }, "ananya")).status, 409);
  assert.equal((await http("/requests", { ...blankets, item: "Jackets · S" }, "paharganj")).status, 409);
  const code = trackingCode(bundle.body.op);
  const tracked = await view("/track/" + code);
  assert.equal(tracked.sites[0].retired, true);
  assert.equal(status(tracked, findByCode(tracked, code)!), "Delivered · 5 to Sarai Kale Khan Shelter");
  const later = await view("/me", "paharganj");
  const otherSite = setup.sites[0].id;
  const linked = await http("/people/" + later.sub, { ...link, site: otherSite, v: later.v }, "ananya");
  assert.equal(linked.status, 200);
  const race = await Promise.all([
    http("/requests", blankets, "paharganj"),
    http("/places/" + otherSite + "/retire", {}, "ananya"),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const final = await read();
  assert.equal(!!final.sites[0].retired, !final.needs.some((n) => n.site === otherSite));
  await updatePeople(seedDemo);
  console.log("PASS empty setup, storage lookup, staff assignment, handoff and retired shelter tracking");

  process.env.SEED = "places";
  await testDb.send(
    new DeleteCommand({ TableName: process.env.TABLE!, Key: { pk: "board" } }),
  );
  const placesOnly = await read();
  assert.equal(placesOnly.points.length, 4);
  assert.equal(placesOnly.sites.length, 5);
  assert.equal(placesOnly.needs.length, 10);
  assert.deepEqual(
    [placesOnly.bundles.length, placesOnly.runs.length, placesOnly.events.length, placesOnly.rev],
    [0, 0, 0, 0],
  );
  delete process.env.SEED;
  await post("/reset", {}, "admin");
  assert.equal((await read()).bundles.length, 12);
  console.log("PASS SEED=places omits demo runs and bundles while /reset keeps demo seed");
}

{
  const { recorded, useAsk } = await import("./location");
  let down = false;
  useAsk(async (op, input) => {
    if (down) throw Object.assign(Error("No route"), { name: "ValidationException" });
    return recorded(op, input);
  });
  const load = (path: string, query: Record<string, string>, user?: string) =>
    handler({
      path,
      httpMethod: "GET",
      queryStringParameters: query,
      headers: user ? { authorization: "Bearer " + user } : {},
    });
  const trip = { start: "28.651,77.19", stops: "28.644,77.216", mode: "scooter" };
  assert.equal((await load("/route", trip)).statusCode, 401);
  const fresh = await load("/route", trip, "aarav");
  assert.equal(fresh.statusCode, 200, fresh.body);
  assert.equal(fresh.headers["X-Cache"], "miss");
  const answer = JSON.parse(fresh.body);
  assert(answer.minutes > 0 && answer.km > 0 && answer.path.length && answer.steps[0].length);
  const again = await load("/route", { ...trip, start: "28.65102,77.19004" }, "riya");
  assert.deepEqual([again.headers["X-Cache"], again.body], ["hit", fresh.body]);
  for (const bad of [{ stops: "" }, { start: "51.5,-0.12" }, { mode: "truck" }]) {
    const res = await load("/route", { ...trip, ...bad }, "aarav");
    assert.equal(res.statusCode, 409, res.body);
  }
  down = true;
  const failed = await load("/route", { ...trip, mode: "car" }, "aarav");
  assert.deepEqual(
    [failed.statusCode, JSON.parse(failed.body).error],
    [503, "Road route unavailable"],
  );
  down = false;
  const found = await load("/places/suggest", { q: "Lajpat Nagar" });
  assert.equal(found.statusCode, 200);
  assert(JSON.parse(found.body)[0].lat > 28);
  assert.equal((await load("/places/suggest", { q: "La" })).statusCode, 409);
  const address = await load("/places/reverse", { at: "28.644,77.216" });
  assert.match(JSON.parse(address.body).address, /Delhi/);
  console.log("PASS signed-in routes, shared 5-minute cache, bad input, route failure and anonymous address search");
}

{
  const as = async (token: string | undefined, method: string, path: string, x?: object, query = {}) => {
    const r = await handler({
      path,
      httpMethod: method,
      queryStringParameters: query,
      headers: token ? { authorization: "Bearer " + token } : {},
      body: x && JSON.stringify({ op: randomUUID(), ...x }),
    });
    return { status: r.statusCode as number, body: JSON.parse(r.body), raw: r.body as string };
  };
  const join = (token: string, email: string, name: string, verified = true) =>
    strangers.set(token, { sub: "sub-" + token, email, name, verified });
  const set = async (sub: string, change: object, by = "ananya") => {
    const p = (await as(by, "GET", "/people")).body.people.find((p: any) => p.sub === sub);
    return as(by, "POST", "/people/" + sub, { v: p.v, status: p.status, role: p.role, site: p.site, ...change });
  };
  const trip = { start: "28.651,77.19", stops: "28.644,77.216", mode: "car" };
  const waiting = "Waiting for a coordinator to approve you",
    off = "Your access is turned off. Ask your coordinator.";
  await post("/reset", {}, "admin");

  join("priya", "priya@example.com", "Priya");
  assert.deepEqual((await as("priya", "GET", "/me")).body, {
    sub: "sub-priya",
    name: "Priya",
    email: "priya@example.com",
    role: "Volunteer",
    status: "pending",
    v: 0,
  });
  const claim = () => as("priya", "POST", "/bundles/b0/claim", { need: "n0" });
  let res = await claim();
  assert.deepEqual([res.status, res.body.error], [403, waiting]);
  res = await as("priya", "GET", "/route", undefined, trip);
  assert.deepEqual([res.status, res.body.error], [403, waiting]);
  const pendingView = (await as("priya", "GET", "/board")).body;
  assert(pendingView.runs.every((r: any) => r.who === "A volunteer"));
  assert.equal(pendingView.crew, undefined);
  console.log("PASS a new sub becomes a pending volunteer who reads like a visitor and can't claim or route");

  assert.equal((await as("aarav", "GET", "/people")).status, 403);
  res = await set("sub-priya", { status: "approved" });
  assert.equal(res.status, 200, res.raw);
  assert.equal(res.body.people.find((p: any) => p.sub === "sub-priya").status, "approved");
  res = await claim();
  assert.equal(res.status, 200, res.raw);
  const run = res.body.op;
  assert.equal(get((await read()).runs, run).who, "Priya");
  assert((await as("aarav", "GET", "/board")).body.crew.includes("Priya"));
  assert.equal((await as("priya", "GET", "/route", undefined, trip)).status, 200);
  console.log("PASS after approval the same token claims and routes, and Priya joins the crew");

  res = await set("sub-priya", { status: "suspended" });
  assert.equal(res.status, 200, res.raw);
  res = await as("priya", "POST", "/runs/" + run + "/release", { v: 1 });
  assert.deepEqual([res.status, res.body.error], [403, off]);
  res = await as("priya", "GET", "/route", undefined, trip);
  assert.deepEqual([res.status, res.body.error], [403, off]);
  assert.equal((await as("priya", "GET", "/board")).body.runs[0].who, "A volunteer");
  console.log("PASS a suspended person is refused writes and routes");

  const self = subOf("ananya@example.com");
  res = await set(self, { status: "suspended" });
  assert.deepEqual([res.status, res.body.error], [409, "You can't change your own access"]);
  res = await as("ananya", "POST", "/people/sub-priya", { status: "approved", role: "Volunteer", v: 0 });
  assert.deepEqual([res.status, res.body.error], [409, "This changed. Refresh and try again."]);
  res = await set("sub-priya", { status: "approved", role: "Shelter", site: "nowhere" });
  assert.deepEqual([res.status, res.body.error], [409, "Choose a shelter"]);
  res = await set("sub-priya", { status: "approved", role: "Shelter", site: "s1" });
  assert.equal(res.status, 200, res.raw);
  assert.equal((await as("priya", "POST", "/requests", { item: "Jackets · S", q: 3 })).status, 200);
  assert.equal((await read()).needs.at(-1)!.site, "s1");
  const { v } = (await as("ananya", "GET", "/people")).body;
  assert.deepEqual((await as("ananya", "GET", "/people", undefined, { v: String(v) })).body, { v, same: true });
  console.log("PASS coordinators approve shelter staff, can't change themselves and lose to a newer version");

  join("rahul2", "rahul.k@example.com", "Rahul");
  assert.equal((await as("rahul2", "GET", "/me")).body.name, "Rahul 2");
  await set("sub-rahul2", { status: "approved" });
  const first = (await as("rahul", "POST", "/bundles/b1/claim", { need: "n3" })).body.op;
  const second = (await as("rahul2", "POST", "/bundles/b3/claim", { need: "n4" })).body.op;
  const board = await read();
  assert.deepEqual([get(board.runs, first).who, get(board.runs, second).who], ["Rahul", "Rahul 2"]);
  res = await as("rahul2", "POST", "/runs/" + first + "/pickup", { v: 1 });
  assert.deepEqual([res.status, res.body.error], [409, "Only the assigned volunteer can do this"]);
  assert.equal((await as("rahul", "POST", "/runs/" + first + "/pickup", { v: 1 })).status, 200);
  console.log("PASS two people named Rahul become Rahul and Rahul 2 with separate runs");

  for (const token of [undefined, "aarav", "ananya", "priya", "paharganj"]) {
    const read = await as(token, "GET", "/board");
    assert(!read.raw.includes("@"), "A board read showed an email");
  }
  const anon = (await as(undefined, "GET", "/board")).raw;
  for (const name of ["Priya", "Rahul", "Aarav"]) assert(!anon.includes(name), name);
  console.log("PASS board reads carry no emails, and anonymous ones no names");

  process.env.COORDINATORS = "lead@example.com, other@example.com";
  join("lead", "lead@example.com", "Lead", false);
  assert.deepEqual(
    [(await as("lead", "GET", "/me")).body.status, (await as("lead", "GET", "/me")).body.role],
    ["pending", "Volunteer"],
  );
  join("lead", "lead@example.com", "Lead");
  const lead = (await as("lead", "GET", "/me")).body;
  assert.deepEqual([lead.status, lead.role], ["approved", "Coordinator"]);
  join("other", "other@example.com", "Other");
  assert.equal((await as("other", "GET", "/me")).body.role, "Coordinator");
  res = await set("sub-rahul2", { role: "Coordinator" }, "other");
  assert.equal(res.status, 200, res.raw);
  assert.equal((await as("rahul2", "GET", "/people")).status, 200);
  delete process.env.COORDINATORS;
  console.log("PASS a listed email counts only once verified, and a coordinator can make another");
}

{
  const call = async (method: string, path: string, x?: object, token?: string, ip = "10.0.0.1", query = {}) => {
    const r = await handler({
      path,
      httpMethod: method,
      queryStringParameters: query,
      requestContext: { identity: { sourceIp: ip } },
      headers: { "x-forwarded-for": randomUUID(), ...(token && { authorization: "Bearer " + token }) },
      body: x && JSON.stringify({ op: randomUUID(), ...x }),
    });
    return { status: r.statusCode as number, body: JSON.parse(r.body), raw: r.body as string };
  };
  strangers.set("newbie", { sub: "sub-newbie", email: "newbie@example.com", name: "Newbie", verified: true });
  await post("/reset", {}, "admin");
  const empty = (await call("GET", "/board")).raw;
  const form = { lat: 28.64312, lng: 77.21944, people: 6, items: ["Blankets"], note: "Gate 2 stairs" };
  const op = randomUUID();
  const repeated = await Promise.all(Array.from({ length: 4 }, () =>
    call("POST", "/reports", { ...form, op })));
  let res = repeated[0];
  assert.equal(res.status, 200, res.raw);
  assert(repeated.every((result) => result.status === 200 && result.body.id === op));
  assert.equal((await call("POST", "/reports", { ...form, op, people: 7 })).status, 409);
  assert.equal((await call("POST", "/reports", { ...form, people: 51 })).body.error, "Enter how many people, from 1 to 50.");
  for (const token of [undefined, "newbie"]) {
    assert.equal((await call("GET", "/reports", undefined, token)).status, token ? 403 : 401);
    const raw = (await call("GET", "/board", undefined, token)).raw;
    assert(!raw.includes("Gate 2") && !raw.includes("28.643") && !raw.includes(op), raw.slice(0, 80));
  }
  const listed = (await call("GET", "/reports", undefined, "aarav")).body;
  assert.deepEqual(
    listed.reports.map((r: any) => [r.id, r.lat, r.lng, r.people, r.items, r.note]),
    [[op, 28.643, 77.219, 6, ["Blankets"], "Gate 2 stairs"]],
  );
  assert.deepEqual((await call("GET", "/reports", undefined, "ananya", "x", { v: String(listed.v) })).body, { v: listed.v, same: true });
  console.log("PASS anyone reports without an account, and only approved members read reports");

  const hourly = await Promise.all(Array.from({ length: 3 }, () => call("POST", "/reports", form)));
  assert.deepEqual(hourly.map((r) => r.status).sort(), [200, 200, 409]);
  res = hourly.find((r) => r.status === 409)!;
  assert.equal(res.status, 409);
  assert.match(res.body.error, /^Reports from this connection are limited to 3 an hour\. You can send another after \d\d:\d\d IST\.$/);
  for (let i = 0; i < 36; i++) assert.equal((await call("POST", "/reports", form, undefined, "10.0.1." + i)).status, 200);
  const lastSlot = await Promise.all(["10.0.2.1", "10.0.2.2"].map((ip) =>
    call("POST", "/reports", form, undefined, ip)));
  assert.deepEqual(lastSlot.map((r) => r.status).sort(), [200, 409]);
  res = lastSlot.find((r) => r.status === 409)!;
  assert.deepEqual(
    [res.status, res.body.error],
    [409, "40 street reports are already open. Volunteers are working through them, so please try again later."],
  );
  assert.equal((await call("GET", "/reports", undefined, "ananya")).body.reports.length, 40);
  assert.equal((await call("GET", "/board")).raw, empty);
  console.log("PASS the 4th report in an hour and the 41st open report are refused, and 40 open reports leave the board unchanged");

  const [second, third, fourth] = (await view("/reports", "ananya")).reports
    .map((r: { id: string }) => r.id).filter((id: string) => id !== op);
  res = await call("POST", "/reports/" + op + "/verify", { at: { lat: 28.6455, lng: 77.219 } }, "aarav");
  assert.deepEqual([res.status, res.body.error], [409, "Go within 200 m of the report to verify it."]);
  assert.equal((await call("POST", "/reports/" + op + "/verify", {}, "paharganj")).status, 409);
  const verify = { op: randomUUID(), at: { lat: 28.644, lng: 77.2195 } };
  const revisits = await Promise.all([1, 2].map(() =>
    call("POST", "/reports/" + op + "/verify", verify, "aarav")));
  res = revisits[0];
  assert.equal(res.status, 200, res.raw);
  assert.equal(res.body.event.title, "Street report verified");
  assert.equal(revisits[1].status, 200);
  assert.deepEqual(revisits[0].body, revisits[1].body);
  assert.equal((await call("POST", "/reports", { ...form, op })).body.id, op);
  assert.equal((await readRow("report#" + op))?.data, undefined);
  assert.deepEqual((await call("POST", "/reports/" + op + "/verify", {}, "ananya")).body.error, "This report was already verified, dismissed or has expired.");
  const board = await read();
  const spot = board.sites.at(-1)!;
  assert.deepEqual([spot.kind, spot.lat, spot.lng, spot.note], ["street", 28.643, 77.219, "Gate 2 stairs"]);
  assert.deepEqual(board.needs.filter((n) => n.site === spot.id).map((n) => [n.item, n.q]), [["Blankets", 6]]);
  for (const token of [undefined, "newbie"]) {
    const seen = await call("GET", "/board", undefined, token);
    assert(!seen.raw.includes(spot.id) && !seen.raw.includes(spot.name));
    assert.deepEqual(seen.body, { ...JSON.parse(empty), rev: board.rev });
  }
  assert.equal((await call("GET", "/board", undefined, "aarav")).body.sites.at(-1).note, "Gate 2 stairs");
  assert.equal((await http("/places/" + spot.id + "/edit", { name: form.note, hours: "night" }, "ananya")).status, 409);
  assert.equal((await call("GET", "/reports", undefined, "ananya")).body.reports.length, 39);
  res = await call("POST", "/people/sub-newbie", { status: "approved", role: "Shelter", site: spot.id, v: 0 }, "ananya");
  assert.deepEqual([res.status, res.body.error], [409, "Choose a shelter"]);
  console.log("PASS a volunteer within 200 m verifies once, and strangers see no street reports or stops");

  const rows = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      endpoint: "http://127.0.0.1:18141",
      region: "ap-south-1",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    }),
  );
  const index = await readRow("reports"),
    kept = await readRow("report#" + third);
  assert.equal(kept!.expiresAt, Math.ceil(kept!.data.until / 1000));
  await rows.send(
    new PutCommand({
      TableName: process.env.TABLE!,
      Item: { ...index, open: { ...index!.open, [third]: Date.now() - 1000 } },
    }),
  );
  assert.equal((await call("GET", "/reports", undefined, "ananya", "x", { v: String(index!.v) })).body.reports.length, 38);
  res = await call("POST", "/reports/" + third + "/verify", {}, "ananya");
  assert.deepEqual([res.status, res.body.error], [409, "This report was already verified, dismissed or has expired."]);
  assert.equal((await read()).sites.filter((p) => p.kind === "street").length, 1);
  console.log("PASS an expired report is hidden from reads and never becomes a need");

  assert.equal((await call("POST", "/reports/" + second + "/dismiss", {}, "aarav")).status, 403);
  const dismiss = { op: randomUUID() };
  for (let i = 0; i < 2; i++)
    assert.equal((await call("POST", "/reports/" + second + "/dismiss", dismiss, "ananya")).status, 200);
  assert.equal((await call("POST", "/reports/" + second + "/dismiss", {}, "ananya")).body.error, "This report was already verified, dismissed or has expired.");
  assert.equal((await call("POST", "/reports/" + second + "/verify", {}, "ananya")).status, 409);
  assert.equal((await call("GET", "/reports", undefined, "ananya")).body.reports.length, 37);
  assert.equal((await call("POST", "/reports", form, undefined, "10.0.2.2")).status, 200);
  const race = await Promise.all(["verify", "dismiss"].map((action) =>
    http("/reports/" + fourth + "/" + action, {}, "ananya")));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await read()).sites.filter((p) => p.kind === "street").length,
    race[0].status === 200 ? 2 : 1);
  assert.equal((await view("/reports", "ananya")).reports.length, 37);
  console.log("PASS verify and dismiss race to a single result, and retries never reopen the report");

  const gift = (await http("/donations", { item: "Blankets", point: "p0", q: 6 }, "ananya")).body.op;
  const need = board.needs.find((n) => n.site === spot.id)!.id;
  const claim = await http("/bundles/" + gift + "/claim", { need }, "aarav");
  assert.equal(claim.status, 200);
  const run = "/runs/" + claim.body.op + "/";
  assert.equal((await http(run + "pickup", { v: 1 }, "aarav")).status, 200);
  assert.equal((await http(run + "arrive", { v: 2, need }, "aarav")).status, 200);
  const code = trackingCode(gift);
  const staff = await view("/me", "priya");
  assert.equal((await http("/people/" + staff.sub, {
    status: "suspended", role: staff.role, site: staff.site, v: staff.v,
  }, "ananya")).status, 200);
  assert.equal((await call("GET", "/reports", undefined, "priya")).status, 403);
  const checkPublic = async (delivered: boolean) => {
    const full = await read();
    const tracking: Board = await view("/track/" + code);
    for (const data of [tracking, await view("/board"), await view("/board", "newbie"), await view("/board", "priya")]) {
      const raw = JSON.stringify(data);
      for (const secret of [op, spot.id, spot.name, form.note, "28.643", "77.219", "Street report", "6 people"])
        assert(!raw.includes(secret), "A public response contained " + secret);
      if (data !== tracking) {
        assert(!raw.includes("Street spot"));
        assert.deepEqual(counts(data), counts(full));
      }
    }
    const b = get(tracking.bundles, gift);
    assert.equal(status(tracking, b), delivered ? "Delivered · 6 to Street spot" : "On the way to Street spot");
    if (delivered) assert.equal(journey(tracking, b).at(-1)?.text, "6 received at Street spot");
  };
  await checkPublic(false);
  const handoff = { op: randomUUID(), v: 3, need };
  assert.equal((await http(run + "deliver", handoff, "meera")).status, 409);
  assert.equal((await http(run + "deliver", handoff, "paharganj")).status, 409);
  for (let i = 0; i < 2; i++)
    assert.equal((await http(run + "deliver", handoff, "aarav")).status, 200);
  const done = await read();
  assert(!done.sites.some((p) => p.id === spot.id) && !done.needs.some((n) => n.id === need));
  assert.equal(counts(done)[3], counts(board)[3] + 6);
  await checkPublic(true);
  process.env.ARCHIVE_AFTER_MIN = "0";
  await post("/donations", { item: "Blankets", point: "p0", q: 1 }, "admin");
  delete process.env.ARCHIVE_AFTER_MIN;
  const archived = await readRow("track#" + code.replace("-", ""));
  assert(archived?.data && !JSON.stringify(archived).includes(spot.id));
  await checkPublic(true);
  console.log("PASS anonymous inventory and live and archived donation receipts reveal no street location or stop ID");
  await post("/reset", {}, "admin");
  assert.deepEqual((await call("GET", "/reports", undefined, "ananya")).body.reports, []);
  assert.equal((await call("POST", "/reports/" + third + "/verify", {}, "ananya")).status, 409);
  console.log("PASS coordinators dismiss a report once, a dismissed report can't be verified, and reset clears reports");
}

useVerifier(null);
await import("./group-test");
console.log("PASS signed-in identity overrides the request body");
