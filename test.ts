import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  counts,
  free,
  propose,
  incoming,
  get,
  type Board,
  seed,
} from "./model";
import { apply, expire } from "./engine";
import { comparePickups } from "./comparison";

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
process.env.TABLE = "Test" + Date.now();
process.env.AWS_SAM_LOCAL = "true";
const { dispatch, init } = await import("./api");
await init();
const read = async () => (await dispatch("/board")) as Board;
const post = (path: string, x: any, who = "Aarav", op: string = randomUUID()) =>
  dispatch(path, {
    ...x,
    who,
    op,
    role: who.startsWith("s")
      ? "Shelter"
      : who === "admin"
        ? "Coordinator"
        : "Volunteer",
  });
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
for (let i = 0; i < 2; i++)
  await post(path + "deliver", { need: "n0", v: 4 }, "s0", receipt);
await post(path + "deliver", { need: "n1", v: 5 }, "s1");
await assert.rejects(
  post(path + "deliver", { need: "n1", v: 5 }, "s1", receipt),
  /Operation ID already used/,
);
assert.deepEqual(counts(await read()), [118, 26, 36, 50, 230]);
console.log(
  "PASS 10 → 4 + 6, custody, shelter identity, idempotent pickup and handoff",
);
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
const { handler } = await import("./api");
const { AuthError, useVerifier } = await import("./auth");
const { account } = await import("./model");
// Stand-in verifier: the bearer token is the username. Real tokens are
// covered in unit-test.ts; here we check what the handler does with identity.
useVerifier({
  async verify(token) {
    const a = account(token);
    if (!a) throw new AuthError();
    return { ...a };
  },
  cacheJwks() {},
});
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
assert.equal(
  (await view("/board", "aarav")).runs[0].team.chat[0].text,
  "At the hub",
);
assert.equal((await http(actions + "pickup", { v: 1 }, "meera")).status, 409);
assert.equal((await http(actions + "pickup", { v: 1 }, "aarav")).status, 200);
const beacon = "/beacons/" + newClaim;
const encrypted = { data: "A".repeat(104) };
assert.equal((await http(beacon, encrypted, "meera")).status, 409);
assert.equal((await http(beacon, encrypted, "aarav")).status, 200);
assert.equal((await view(beacon)).data, encrypted.data);
assert.equal((await http(beacon, { data: null }, "aarav")).status, 200);
assert.equal((await view(beacon)).data, null);
await http(beacon, encrypted, "aarav");
assert.equal(
  (await http(actions + "deliver", { need: "n0", v: 2 }, "paharganj")).status,
  200,
);
assert.equal((await view(beacon)).data, null);
assert.equal(
  (await crew("meera", "message", { text: "After close" })).status,
  409,
);
assert.equal((await read()).runs[0].team, undefined);
console.log(
  "PASS team consent, private chat, single carrier, location stop and handoff cutoff",
);
useVerifier(null);
console.log("PASS signed-in identity overrides the request body");
