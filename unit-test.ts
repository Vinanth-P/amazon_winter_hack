import assert from "node:assert/strict";
import { counts, seed, type Board } from "./model";
import { apply } from "./engine";

const volunteer = { role: "Volunteer", who: "Aarav" };
const t0 = Date.now();

// The 10 → 4 + 6 story from the brief, applied in memory.
function storyBoard(steps = 6) {
  const s = seed();
  const run = (action: string, x: object, time: number) =>
    apply(s, "/runs/run1/" + action, x, time);
  const all = [
    () =>
      apply(
        s,
        "/bundles/b0/claim",
        { ...volunteer, need: "n0", op: "run1" },
        t0 + 1000,
      ),
    () => run("pickup", { ...volunteer, v: 1 }, t0 + 2000),
    () =>
      apply(
        s,
        "/requests/n0",
        { role: "Shelter", who: "s0", q: 4, v: 3 },
        t0 + 3000,
      ),
    () => run("reroute", { ...volunteer, v: 3, add: { n1: 6 } }, t0 + 4000),
    () =>
      run(
        "deliver",
        { role: "Shelter", who: "s0", need: "n0", v: 4 },
        t0 + 5000,
      ),
    () =>
      run(
        "deliver",
        { role: "Shelter", who: "s1", need: "n1", v: 5 },
        t0 + 6000,
      ),
  ];
  all.slice(0, steps).forEach((step) => step());
  return s;
}

{
  const s = storyBoard();
  const log = s.runs[0].log ?? [];
  assert.deepEqual(
    log.map((e) => e.what),
    ["claim", "pickup", "reduce", "reroute", "deliver", "deliver"],
  );
  assert.deepEqual(
    log.map((e) => e.time),
    [1000, 2000, 3000, 4000, 5000, 6000].map((d) => t0 + d),
  );
  assert.equal(log[0].at, "Paharganj Shelter");
  assert.equal(log[1].at, "Karol Bagh Hub");
  assert.deepEqual([log[2].q, log[2].at], [6, "Paharganj Shelter"]);
  assert.deepEqual([log[3].q, log[3].at], [6, "Yamuna Night Shelter"]);
  assert.deepEqual(
    [log[4].q, log[4].at, log[5].q, log[5].at],
    [4, "Paharganj Shelter", 6, "Yamuna Night Shelter"],
  );
  console.log("PASS custody log records the 10 → 4 + 6 story");
}

{
  const s = seed();
  apply(
    s,
    "/donations",
    { role: "Coordinator", who: "Ananya", item: "Blankets", point: "p0", q: 7, op: "gift1" },
    t0 + 500,
  );
  assert.equal(s.bundles[0].id, "gift1");
  assert.equal(s.bundles[0].time, t0 + 500);
  assert.equal(s.bundles[0].from, undefined);

  apply(s, "/bundles/b0/claim", { ...volunteer, need: "n0", op: "run1" }, t0 + 1000);
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(s, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, t0 + 3000);
  apply(s, "/requests/n1", { role: "Shelter", who: "s1", q: 0, v: 1 }, t0 + 3500);
  const total = counts(s)[4];
  apply(s, "/runs/run1/return", { ...volunteer, v: 3, op: "back1" }, t0 + 4000);
  const back = s.bundles.find((b) => b.id === "back1")!;
  assert.deepEqual(
    [back.q, back.state, back.from, back.time, back.point],
    [6, "Available", "b0", t0 + 4000, "p0"],
  );
  assert.equal(counts(s)[4], total);
  const last = s.runs[0].log!.at(-1)!;
  assert.deepEqual([last.what, last.q, last.at], ["return", 6, "Karol Bagh Hub"]);
  console.log("PASS donation and return carry time and origin");
}

{
  const s = seed();
  const claimed = (b: Board) => b.runs.filter((r) => r.log?.[0]?.what === "claim");
  assert.equal(claimed(s).length, s.runs.length);
  assert(s.bundles.every((b) => typeof b.time === "number" && b.time < t0 + 1));
  for (const r of s.runs) {
    const donated = s.bundles.find((b) => b.id === r.b)!.time!;
    assert(r.log!.every((e) => e.time > donated), "custody after donation");
  }
  assert.deepEqual(
    s.runs.map((r) => r.log!.map((e) => e.what).join(" ")),
    ["claim", "claim", "claim pickup", "claim pickup", "claim pickup deliver"],
  );
  console.log("PASS sample data has donation times and matching custody logs");
}

export { storyBoard };
