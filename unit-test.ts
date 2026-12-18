import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { account, accounts, counts, get, people, seed, type Board } from "./model";
import { apply } from "./engine";
import {
  findByCode,
  journey,
  normalizeCode,
  status,
  trackingCode,
} from "./journey";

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

{
  const s = seed();
  const pattern = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
  const codes = s.bundles.map((b) => trackingCode(b.id));
  assert(codes.every((c) => pattern.test(c)), codes.join(" "));
  assert.equal(trackingCode("b0"), trackingCode("b0"));
  const many = [
    ...codes,
    ...Array.from({ length: 1000 }, () => trackingCode(randomUUID())),
  ];
  assert(many.every((c) => pattern.test(c)));
  assert.equal(new Set(many).size, many.length);
  console.log("PASS tracking codes are stable and distinct");
}

{
  assert.equal(normalizeCode(" ab-o1 IL "), "AB0111");
  const s = seed();
  const code = trackingCode("b0");
  assert.equal(findByCode(s, code.toLowerCase().replace("-", " "))?.id, "b0");
  assert.equal(
    findByCode(s, code.replace(/0/g, "o").replace(/1/g, "I"))?.id,
    "b0",
  );
  const unknown = "ZZZZ-ZZZZ";
  if (!s.bundles.some((b) => trackingCode(b.id) === unknown))
    assert.equal(findByCode(s, unknown), undefined);
  assert.equal(findByCode(s, ""), undefined);
  console.log("PASS findByCode normalises input");
}

{
  const s = storyBoard();
  const story = journey(s, get(s.bundles, "b0"));
  assert.deepEqual(
    story.map((e) => e.text),
    [
      "Donated at Karol Bagh Hub · 10 blankets",
      "Claimed by a volunteer for Paharganj Shelter",
      "Collected by a volunteer",
      "Paharganj Shelter now needs fewer · 6 waiting for a new stop",
      "6 rerouted to Yamuna Night Shelter",
      "4 received at Paharganj Shelter",
      "6 received at Yamuna Night Shelter",
    ],
  );
  assert.deepEqual(
    story.map((e) => e.kind),
    ["donate", "claim", "pickup", "reduce", "reroute", "deliver", "deliver"],
  );
  assert(!JSON.stringify(story).includes("Aarav"));
  console.log("PASS journey tells the 10 → 4 + 6 story without volunteer names");
}

{
  const s = seed();
  const at = (b: Board) => status(b, get(b.bundles, "b0"));
  assert.equal(at(s), "Waiting for a volunteer");
  assert.equal(at(storyBoard(1)), "Claimed · collection pending");
  assert.equal(at(storyBoard(2)), "On the way to Paharganj Shelter");
  assert.equal(
    at(storyBoard(3)),
    "On the way to Paharganj Shelter · 6 waiting for a new stop",
  );
  assert.equal(
    at(storyBoard(5)),
    "On the way to Yamuna Night Shelter · 4 delivered",
  );
  assert.equal(
    at(storyBoard()),
    "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
  );
  console.log("PASS status lines");
}

{
  const s = seed();
  apply(s, "/bundles/b0/claim", { ...volunteer, need: "n0", op: "run1" }, t0 + 1000);
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(s, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, t0 + 3000);
  apply(s, "/requests/n1", { role: "Shelter", who: "s1", q: 0, v: 1 }, t0 + 3500);
  apply(s, "/runs/run1/deliver", { role: "Shelter", who: "s0", need: "n0", v: 3 }, t0 + 4000);
  apply(s, "/runs/run1/return", { ...volunteer, v: 4, op: "back1" }, t0 + 5000);
  const b0 = get(s.bundles, "b0");
  assert.equal(
    status(s, b0),
    "Delivered · 4 to Paharganj Shelter · 6 back in stock at Karol Bagh Hub",
  );
  assert.equal(journey(s, b0).at(-1)!.text, "6 back in stock at Karol Bagh Hub");
  const back = findByCode(s, trackingCode("back1"))!;
  assert.equal(back.id, "back1");
  assert.deepEqual(journey(s, back), journey(s, b0));
  console.log("PASS returned stock stays on the donor's journey");
}

{
  const s = storyBoard();
  const b0 = get(s.bundles, "b0");
  delete b0.time;
  delete s.runs[0].log;
  const texts = journey(s, b0).map((e) => e.text);
  assert(texts.includes("4 received at Paharganj Shelter"), texts.join(" | "));
  assert.equal(texts[0], "Donated at Karol Bagh Hub · 10 blankets");
  console.log("PASS journey falls back to drops on older boards");
}

{
  assert.equal(accounts.length, 15);
  const names = accounts.map((a) => a.username);
  assert.equal(new Set(names).size, 15);
  assert(names.every((u) => u === u.toLowerCase() && /^[a-z-]+$/.test(u)));
  for (const p of people)
    assert.deepEqual(
      [account(p.toLowerCase())?.who, account(p.toLowerCase())?.role],
      [p, "Volunteer"],
    );
  const sites = seed().sites;
  const shelters = accounts.filter((a) => a.role === "Shelter");
  assert.deepEqual(
    shelters.map((a) => [a.who, a.name]),
    sites.map((x) => [x.id, x.name]),
  );
  assert.deepEqual(
    shelters.map((a) => a.username),
    ["paharganj", "yamuna", "mandir-marg", "nizamuddin", "gole-market"],
  );
  assert.deepEqual(account("ananya"), {
    username: "ananya",
    who: "Ananya",
    role: "Coordinator",
    name: "Ananya Singh",
  });
  assert.equal(account("AARAV")?.who, "Aarav");
  assert.equal(account("nobody"), undefined);
  console.log("PASS roster maps every app identity once");
}

export { storyBoard };
