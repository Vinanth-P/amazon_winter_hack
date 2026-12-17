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
assert.equal(incoming(await read(), "n1"), 6);
console.log("PASS separate runs competing for the last six spaces");
