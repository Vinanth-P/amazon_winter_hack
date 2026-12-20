import assert from "node:assert/strict";
import "./priority-test";
import "./dispatch-test";
import { directions, companions } from "./roads";
import {
  FADE_POS_AGE_MS,
  MAX_POS_AGE_MS,
  isFresh,
  isStale,
  progressAlong,
} from "./positions";
import { accept, arrived, fresh, left, reroute, smooth, track, type Fix, type Line } from "./gps";
import { randomUUID } from "node:crypto";
import {
  accounts,
  counts,
  get,
  people,
  seed,
  whoOf,
  type Board,
} from "./model";
import { apply as engine, expire, newReport } from "./engine";
import { pickupPlan, incoming, matches, nextMorning } from "./model";
import {
  family,
  findByCode,
  journey,
  normalizeCode,
  status,
  trackingCode,
} from "./journey";
import { archive, familySlice } from "./api";
import {
  admit,
  AuthError,
  bearer,
  claimsOf,
  createVerifier,
  crew,
  enroll,
  identity,
  review,
} from "./auth";
import { accessClaims, idClaims, issuer, seedDemo, subOf, type Mail } from "./scripts/cognito-local";
import { point, recorded, resolveArea, reverse, route, storedPosition, suggest, useAsk, type Op } from "./location";
import recordings from "./fixtures/location.json";
import mapLabels from "./fixtures/map-labels.json";

const apply: typeof engine = (s, path, x, time) =>
  engine(s, path, x, time, people);
const volunteer = { role: "Volunteer", who: "Aarav" };
const t0 = Date.now();
{
  const s = seed();
  const reserve = (id: string, need: string, op: string, who = "Aarav") =>
    apply(s, "/bundles/" + id + "/claim", { ...volunteer, who, need, op }, t0);
  reserve("b0", "n0", "first");
  assert.throws(
    () => reserve("b1", "n3", "second"),
    { message: "Finish or release your current pickup first." },
  );
  assert.equal(get(s.bundles, "b1").state, "Available");
  apply(s, "/runs/first/release", { ...volunteer, v: 1 }, t0);
  reserve("b0", "n0", "other", "Meera");
  reserve("b1", "n3", "second");
  apply(s, "/runs/second/pickup", { ...volunteer, v: 1 }, t0);
  reserve("b3", "n4", "third");
  assert.equal(get(s.bundles, "b1").state, "In transit");
  assert.equal(get(s.bundles, "b3").state, "Reserved");
  console.log("PASS one reservation per volunteer until release or pickup");
}
{
  const s = seed();
  const claim = { ...volunteer, need: "n0", op: "crew-run" };
  assert.throws(() => engine(s, "/bundles/b0/claim", claim, t0, ["Meera"]));
  engine(s, "/bundles/b0/claim", claim, t0, ["Aarav"]);
  const invite = (partner: string) =>
    engine(s, "/runs/crew-run/team", { ...volunteer, intent: "invite", partner }, t0, ["Aarav", "Meera"]);
  assert.throws(() => invite("Riya"), { message: "Choose another volunteer" });
  invite("Meera");
  assert.equal(get(s.runs, "crew-run").team?.partner, "Meera");
  console.log("PASS claims and partners must be volunteers the caller names");
}
{
  const s = seed();
  apply(s, "/bundles/b0/claim", {...volunteer, need: "n0", op: "arrival-test"}, t0);
  const run = get(s.runs, "arrival-test");
  const step = (action: string, who = volunteer.who, need = "n0") =>
    apply(s, "/runs/arrival-test/" + action, {...volunteer, who, need, v: run.v}, t0);
  assert.throws(() => step("arrive"));
  step("pickup");
  const before = counts(s);
  assert.throws(() => step("arrive", "Meera"));
  assert.throws(() => step("arrive", "Aarav", "n1"));
  step("arrive");
  assert.equal(run.arrivedAtNeed, "n0");
  assert.deepEqual(counts(s), before);
  step("leave");
  assert.equal(run.arrivedAtNeed, undefined);
  step("arrive");
  apply(s, "/requests/n0", {role:"Shelter", who:"s0", q:4, v:get(s.needs,"n0").v}, t0);
  assert.equal(run.arrivedAtNeed, undefined);
  step("arrive");
  apply(s, "/runs/arrival-test/deliver", {role:"Shelter", who:"s0", need:"n0", v:run.v}, t0);
  assert.equal(run.left, 6);
  assert.equal(run.arrivedAtNeed, undefined);
  console.log("PASS arrival preserves custody, clears on changes and requires shelter receipt");
}
{
  const ist = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m) - 330 * 60000;
  assert.equal(nextMorning(ist(19, 21, 30)), ist(20, 10));
  assert.equal(nextMorning(ist(20, 2, 30)), ist(20, 10));
  assert.equal(nextMorning(ist(20, 10)), ist(21, 10));
  const t = ist(19, 21, 30);
  const form = { lat: 28.64312, lng: 77.21944, people: 6, items: ["Blankets"] };
  assert.deepEqual(
    newReport({ ...form, note: "  Gate 2,\n by the  stairs ", name: "Ravi", photo: "data:" }, "r1", t),
    { id: "r1", lat: 28.643, lng: 77.219, people: 6, items: ["Blankets"], note: "Gate 2, by the stairs", time: t, until: ist(20, 10) },
  );
  for (const [bad, why] of [
    [{ people: 0 }, "Enter how many people, from 1 to 50."],
    [{ people: 51 }, "Enter how many people, from 1 to 50."],
    [{ people: 2.5 }, "Enter how many people, from 1 to 50."],
    [{ items: [] }, "Choose what they need."],
    [{ items: ["Blankets", "Blankets"] }, "Choose what they need."],
    [{ items: ["Food"] }, "Choose what they need."],
    [{ note: "x".repeat(141) }, "Keep the landmark under 140 characters."],
    [{ lat: 51.5, lng: -0.12 }, "Choose a spot in India."],
    [{ lat: "28.6" }, "Choose a spot in India."],
  ] as const)
    assert.throws(() => newReport({ ...form, ...bad }, "r1", t), { message: why });
  for (const fix of ["19.076,72.877", "6.75,93.82", "10.57,72.64", "27.48,95.36"]) {
    const pos = point(fix);
    assert.equal(newReport({ ...form, ...pos }, "r1", t).lat, pos.lat);
  }

  const coord = { role: "Coordinator", who: "Ananya" };
  const verify = (s: Board, report: object, x: object = coord, op = "check-street", time = t) =>
    apply(s, "/reports/r1/verify", { ...x, op, report }, time);
  const report = newReport(form, "r1", t);
  {
    const s = seed();
    assert.throws(() => verify(s, report, coord, "late", report.until), { message: "This report has expired." });
    assert.throws(() => verify(s, report, { role: "Shelter", who: "s0" }));
    assert.throws(() => engine(s, "/reports/r1/verify", { role: "Volunteer", who: "Priya", op: "p", report, at: report }, t, people));
    const at = (lat: number, lng: number) => ({ ...volunteer, at: { lat, lng } });
    assert.throws(() => verify(s, report, at(28.6455, 77.219)), { message: "Go within 200 m of the report to verify it." });
    assert.throws(() => verify(s, report, volunteer), { message: "Go within 200 m of the report to verify it." });
    assert.equal(s.sites.length, 5);
    verify(s, report, at(28.644, 77.2195));
    assert.equal(s.sites.at(-1)!.kind, "street");
    console.log("PASS an expired report never becomes a need, and volunteers verify only within 200 m");
  }
  {
    const s = seed();
    const before = counts(s);
    verify(s, report);
    const spot = s.sites.at(-1)!,
      need = s.needs.at(-1)!;
    assert.deepEqual(
      [spot.kind, spot.lat, spot.lng, spot.until, spot.name],
      ["street", 28.643, 77.219, report.until, "Street spot · " + spot.id.slice(1, 5).toUpperCase()],
    );
    assert.deepEqual([need.site, need.item, need.q, need.urgent], [spot.id, "Blankets", 6, true]);
    assert.deepEqual(counts(s), before);
    apply(s, "/donations", { ...coord, op: "street-gift", item: "Blankets", q: 6, point: "p0" }, t);
    apply(s, "/bundles/street-gift/claim", { ...volunteer, op: "street-run", need: need.id }, t);
    apply(s, "/runs/street-run/pickup", { ...volunteer, v: 1 }, t);
    const hand = (x: object) =>
      apply(s, "/runs/street-run/deliver", { ...x, need: need.id, v: get(s.runs, "street-run").v }, t);
    assert.throws(() => hand({ role: "Shelter", who: "s0" }), { message: "Only the assigned volunteer can do this" });
    assert.throws(() => hand({ ...volunteer, who: "Meera" }), { message: "Only the assigned volunteer can do this" });
    hand(volunteer);
    const [a, r, m, d, total] = counts(s);
    assert.deepEqual([d, total], [before[3] + 6, before[4] + 6]);
    assert.equal(total, a + r + m + d);
    assert.deepEqual([need.q, spot.retired], [0, true]);
    assert(!s.sites.includes(spot) && !s.needs.includes(need));
    assert.equal(s.events[0].title, "Street report closed");
    assert.equal(status(s, get(s.bundles, "street-gift")), "Delivered · 6 to " + spot.name);
    console.log("PASS report, verify, claim and deliver keep the ledger equal and close the spot");
  }
  {
    const s = seed();
    verify(s, { ...report, items: ["Blankets", "Jackets · S"] });
    const spot = s.sites.at(-1)!,
      [blankets, jackets] = s.needs.slice(-2);
    const give = (op: string, item: string) =>
      apply(s, "/donations", { ...coord, op, item, q: 6, point: "p0" }, t);
    give("gift-b", "Blankets");
    give("gift-j", "Jackets · S");
    apply(s, "/bundles/gift-b/claim", { ...volunteer, op: "run-b", need: blankets.id }, t);
    apply(s, "/runs/run-b/pickup", { ...volunteer, v: 1 }, t);
    apply(s, "/bundles/gift-j/claim", { ...volunteer, who: "Meera", op: "run-j", need: jackets.id }, t);
    const before = counts(s);
    assert.throws(() => apply(s, "/runs/run-b/nobody", { ...volunteer, who: "Meera", need: blankets.id, v: 2 }, t));
    assert.throws(() => apply(s, "/runs/run-j/nobody", { ...volunteer, who: "Meera", need: jackets.id, v: 1 }, t));
    apply(s, "/runs/run-b/nobody", { ...volunteer, op: "back-b", need: blankets.id, v: 2 }, t);
    const run = get(s.runs, "run-b");
    assert.deepEqual([run.left, run.returned, run.alloc, get(s.bundles, "gift-b").state], [0, 6, {}, "Closed"]);
    assert.deepEqual(get(s.bundles, "back-b"), { ...get(s.bundles, "gift-b"), id: "back-b", state: "Available", q: 6, from: "gift-b", time: t });
    assert.deepEqual([get(s.runs, "run-j").left, get(s.bundles, "gift-j").state], [0, "Available"]);
    assert.deepEqual([blankets.q, jackets.q, spot.retired], [0, 0, true]);
    const after = counts(s);
    assert.deepEqual([after[0], after[1], after[2], after[3], after[4]], [before[0] + 12, before[1] - 6, before[2] - 6, before[3], before[4]]);
    assert.equal(journey(s, get(s.bundles, "gift-b")).at(-1)!.kind, "return");
    console.log("PASS nobody here returns every item to stock, releases other claims and closes the spot");
  }
  {
    const s = seed();
    verify(s, report);
    const need = s.needs.at(-1)!.id;
    for (const who of ["Aarav", "Meera"]) {
      apply(s, "/donations", { ...coord, op: "gift-" + who, item: "Blankets", q: 3, point: "p0" }, t);
      apply(s, "/bundles/gift-" + who + "/claim", { ...volunteer, who, need, op: who }, t);
      apply(s, "/runs/" + who + "/pickup", { ...volunteer, who, v: 1 }, t);
      apply(s, "/runs/" + who + "/arrive", { ...volunteer, who, v: 2, need }, t);
    }
    const [stock, reserved, moving, delivered, total] = counts(s);
    apply(s, "/runs/Aarav/nobody", { ...volunteer, op: "back-a", need, v: 3 }, t);
    const other = get(s.runs, "Meera");
    assert.deepEqual([other.left, other.alloc, other.arrivedAtNeed], [3, {}, undefined]);
    assert.deepEqual(counts(s), [stock + 3, reserved, moving - 3, delivered, total]);
    assert.throws(() => apply(s, "/runs/Meera/deliver", { ...volunteer, who: "Meera", need, v: 3 }, t));
    apply(s, "/runs/Meera/return", { ...volunteer, who: "Meera", op: "back-m", v: other.v }, t);
    assert.deepEqual(counts(s), [stock + 6, reserved, moving - 6, delivered, total]);
    console.log("PASS closing a spot keeps other couriers' stock in their custody until they return it");
  }
  {
    const s = seed();
    verify(s, report);
    const need = s.needs.at(-1)!.id;
    const b = get(s.bundles, "b2");
    const alloc = pickupPlan(s, b);
    assert.deepEqual(alloc, { n0: 10, [need]: 6 });
    apply(s, "/bundles/b2/claim", { ...volunteer, alloc, op: "split" }, t);
    apply(s, "/runs/split/pickup", { ...volunteer, v: 1 }, t);
    apply(s, "/runs/split/arrive", { ...volunteer, need: "n0", v: 2 }, t);
    assert.throws(() => apply(s, "/runs/split/nobody", { ...volunteer, need, v: 3 }, t));
    apply(s, "/runs/split/leave", { ...volunteer, v: 3 }, t);
    apply(s, "/runs/split/nobody", { ...volunteer, op: "split-back", need, v: 4 }, t);
    const run = get(s.runs, "split");
    assert.deepEqual([run.left, run.returned, run.alloc, b.state], [10, 6, { n0: 10 }, "In transit"]);
    apply(s, "/runs/split/deliver", { role: "Shelter", who: "s0", need: "n0", v: 5 }, t);
    assert.deepEqual(counts(s), [118, 26, 36, 50, 230]);
    console.log("PASS a split run returns only the missing street stop and still needs the shelter receipt");
  }
  {
    const s = seed();
    verify(s, report);
    verify(s, { ...report, people: 3 }, coord, "second-spot");
    const [quiet, busy] = s.sites.slice(-2);
    const need = s.needs.at(-1)!;
    apply(s, "/donations", { ...coord, op: "late-gift", item: "Blankets", q: 2, point: "p0" }, t);
    apply(s, "/bundles/late-gift/claim", { ...volunteer, op: "late-run", need: need.id }, t);
    apply(s, "/runs/late-run/pickup", { ...volunteer, v: 1 }, t);
    const idle = s.needs.find((n) => n.site === quiet.id)!;
    apply(s, "/donations", { ...coord, op: "held", item: "Blankets", q: 6, point: "p0" }, t);
    apply(s, "/bundles/held/claim", { ...volunteer, op: "held-run", need: idle.id }, report.until - 1000);
    assert.equal(expire(s, report.until), true);
    assert.equal(get(s.bundles, "held").state, "Available");
    assert(!s.sites.includes(quiet) && !s.needs.includes(idle));
    assert.deepEqual([quiet.retired, busy.retired, need.q], [true, undefined, 2]);
    assert.equal(matches(s, { ...get(s.bundles, "b0"), q: 1 }).some((m) => m.n.site === busy.id), false);
    apply(s, "/runs/late-run/deliver", { ...volunteer, need: need.id, v: 2 }, report.until + 60000);
    assert.equal(busy.retired, true);
    assert(!s.sites.includes(busy) && !s.needs.includes(need));
    console.log("PASS at 10:00 IST a street spot takes no new claims and closes once its last run delivers");
  }
}
{
  const s = seed(),
    plan = pickupPlan(s, get(s.bundles, "b2"));
  assert.deepEqual(plan, { n0: 10, n1: 6 });
  assert.deepEqual(pickupPlan(s, get(s.bundles, "b5")), {});
  const claim = (alloc: Record<string, number>) =>
    apply(s, "/bundles/b2/claim", { ...volunteer, op: "two-stops", alloc }, t0);
  assert.throws(() => claim({ n0: 10, n1: 7 }));
  claim(plan);
  assert.equal(incoming(s, "n1"), 6);
  assert.equal(incoming(s, "n0"), 10);
  apply(s, "/requests/n1", { role: "Shelter", who: "s1", v: 2, q: 3 }, t0 + 1);
  assert.equal(get(s.bundles, "b2").state, "Available");
  assert.equal(incoming(s, "n0"), 0);
  assert.throws(() => claim(plan));
  assert.equal(counts(s)[4], 230);
  apply(
    s,
    "/offers",
    {
      op: "night",
      role: "Donor",
      point: "p0",
      q: 1,
      item: "Blankets",
      window: "Today",
      confirmed: true,
    },
    Date.parse("2026-12-18T18:29:00Z"),
  );
  assert(expire(s, Date.parse("2026-12-18T18:30:00Z")));
  assert.equal(s.offers![0].state, "Expired");
  console.log(
    "PASS multi-shelter pickup, changed capacity, full release and Delhi midnight expiry",
  );
}
{
  const s = seed();
  const url = new URL(directions(s.sites.slice(0, 3), s.points[0]));
  assert.equal(url.searchParams.get("origin"), "28.651,77.19");
  assert.equal(
    url.searchParams.get("waypoints"),
    "28.644,77.216|28.628,77.251",
  );
  assert.equal(url.searchParams.get("destination"), "28.625,77.195");
  assert.equal(companions(s, s.runs[1], people)[0].name, "Kabir");
  assert.equal(isFresh(t0, t0), true);
  assert.equal(isFresh(t0 - MAX_POS_AGE_MS, t0), true);
  assert.equal(isFresh(t0 - MAX_POS_AGE_MS - 1, t0), false);
  assert.equal(isStale(t0 - FADE_POS_AGE_MS, t0), false);
  assert.equal(isStale(t0 - FADE_POS_AGE_MS - 1, t0), true);
  const hub = s.points[0],
    shelter = s.sites[0];
  const atStart = progressAlong(hub, shelter, hub);
  const atMid = progressAlong(hub, shelter, {
    lat: (hub.lat + shelter.lat) / 2,
    lng: (hub.lng + shelter.lng) / 2,
  });
  const atEnd = progressAlong(hub, shelter, shelter);
  assert.equal(atStart.pct, 0);
  assert(atStart.minutes > 0 && atStart.km > 0);
  assert.equal(atMid.pct, 50);
  assert(atMid.km < atStart.km && atMid.minutes <= atStart.minutes);
  assert.deepEqual(atEnd, { pct: 100, km: 0, minutes: 0 });
  console.log(
    "PASS directions, same-stop pairing, position freshness and progress along route",
  );
}
{
  const line: Line = (recordings.calls[0].output as any).Routes[0].Legs[0].Geometry.LineString.map(
    ([lng, lat]: number[]) => [lat, lng],
  );
  const hub = { lat: 28.651, lng: 77.19 }, shelter = { lat: 28.644, lng: 77.216 };
  const fix = (p: { lat: number; lng: number }, at: number, accuracy = 10): Fix => ({ ...p, accuracy, at });
  const east = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat, lng: p.lng + m / (111320 * Math.cos((p.lat * Math.PI) / 180)) });
  const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 110540, lng: p.lng });
  const start = fix(hub, t0);
  assert(accept(undefined, start));
  assert(!accept(start, fix(east(hub, 20), t0 + 10000, 300)));
  assert(!accept(start, fix(east(hub, 2000), t0 + 10000)));
  assert(accept(start, fix(east(hub, 200), t0 + 10000)));
  assert(!accept(start, fix(east(hub, 20), t0)));

  const still = smooth(start, fix(east(hub, 8), t0 + 1000, 12));
  assert(still.lng > hub.lng && still.lng < east(hub, 4).lng);
  const moved = smooth(start, fix(east(hub, 280), t0 + 10000));
  assert.equal(moved.lng, east(hub, 280).lng);
  assert(Math.abs(moved.heading! - 90) < 1);

  const [a, b] = [line[85], line[86]];
  const mid = { lat: (a[0] + b[0]) / 2, lng: (a[1] + b[1]) / 2 };
  const kx = 111320 * Math.cos((mid.lat * Math.PI) / 180), dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * 110540;
  const aside = (m: number) => north(east(mid, (-dy / Math.hypot(dx, dy)) * m), (dx / Math.hypot(dx, dy)) * m);
  const walk = (points: { lat: number; lng: number }[], accuracy = 10) =>
    points.reduce((g, p, i) => track(g, fix(p, t0 + i * 10000, accuracy), line, shelter), fresh);
  assert.equal(walk([aside(90)]).off, 1);
  assert(reroute(walk([aside(90), aside(90)]), 0, t0));
  assert(!reroute(walk([aside(50), aside(50)]), 0, t0));
  assert(!reroute(walk([aside(90), aside(90)]), t0 - 30000, t0));
  assert(reroute(walk([aside(90), aside(90)]), t0 - 60000, t0));

  assert(!arrived(walk([north(shelter, 40)])));
  assert(arrived(walk([north(shelter, 40), north(shelter, 40)])));
  assert(!arrived(walk([north(shelter, 150), north(shelter, 150)])));
  assert(arrived(walk([north(shelter, 70), north(shelter, 70)], 72)));
  assert(arrived(walk([north(shelter, 40), north(shelter, 40), north(shelter, 120)])));

  const whole = left(line, 11, hub), half = left(line, 11, { lat: line[59][0], lng: line[59][1] }), end = left(line, 11, shelter);
  assert.equal(whole.minutes, 11);
  assert(half.minutes > 0 && half.minutes < 11 && half.km < whole.km);
  assert(Math.abs(whole.km - 3.37) < 0.05);
  assert.equal(end.minutes, 0);
  assert.deepEqual(half.rest[0], line[59]);
  console.log("PASS GPS filter, smoothing, off-route reroute once a minute, two-fix arrival and minutes left");
}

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
    {
      role: "Coordinator",
      who: "Ananya",
      item: "Blankets",
      point: "p0",
      q: 7,
      op: "gift1",
    },
    t0 + 500,
  );
  assert.equal(s.bundles[0].id, "gift1");
  assert.equal(s.bundles[0].time, t0 + 500);
  assert.equal(s.bundles[0].from, undefined);

  apply(
    s,
    "/bundles/b0/claim",
    { ...volunteer, need: "n0", op: "run1" },
    t0 + 1000,
  );
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(
    s,
    "/requests/n0",
    { role: "Shelter", who: "s0", q: 4, v: 3 },
    t0 + 3000,
  );
  apply(
    s,
    "/requests/n1",
    { role: "Shelter", who: "s1", q: 0, v: 1 },
    t0 + 3500,
  );
  const total = counts(s)[4];
  apply(s, "/runs/run1/return", { ...volunteer, v: 3, op: "back1" }, t0 + 4000);
  const back = s.bundles.find((b) => b.id === "back1")!;
  assert.deepEqual(
    [back.q, back.state, back.from, back.time, back.point],
    [6, "Available", "b0", t0 + 4000, "p0"],
  );
  assert.equal(counts(s)[4], total);
  const last = s.runs[0].log!.at(-1)!;
  assert.deepEqual(
    [last.what, last.q, last.at],
    ["return", 6, "Karol Bagh Hub"],
  );
  console.log("PASS donation and return carry time and origin");
}

{
  const s = seed();
  const claimed = (b: Board) =>
    b.runs.filter((r) => r.log?.[0]?.what === "claim");
  assert.equal(claimed(s).length, s.runs.length);
  assert(s.bundles.every((b) => typeof b.time === "number" && b.time < t0 + 1));
  for (const r of s.runs) {
    const donated = s.bundles.find((b) => b.id === r.b)!.time!;
    assert(
      r.log!.every((e) => e.time > donated),
      "custody after donation",
    );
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
  assert(
    codes.every((c) => pattern.test(c)),
    codes.join(" "),
  );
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
  console.log(
    "PASS journey tells the 10 → 4 + 6 story without volunteer names",
  );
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
  apply(
    s,
    "/bundles/b0/claim",
    { ...volunteer, need: "n0", op: "run1" },
    t0 + 1000,
  );
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(
    s,
    "/requests/n0",
    { role: "Shelter", who: "s0", q: 4, v: 3 },
    t0 + 3000,
  );
  apply(
    s,
    "/requests/n1",
    { role: "Shelter", who: "s1", q: 0, v: 1 },
    t0 + 3500,
  );
  apply(
    s,
    "/runs/run1/deliver",
    { role: "Shelter", who: "s0", need: "n0", v: 3 },
    t0 + 4000,
  );
  apply(s, "/runs/run1/return", { ...volunteer, v: 4, op: "back1" }, t0 + 5000);
  const b0 = get(s.bundles, "b0");
  assert.equal(
    status(s, b0),
    "Delivered · 4 to Paharganj Shelter · 6 back in stock at Karol Bagh Hub",
  );
  assert.equal(
    journey(s, b0).at(-1)!.text,
    "6 back in stock at Karol Bagh Hub",
  );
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
  assert.equal(new Set(accounts.map((a) => a.email)).size, 15);
  assert.equal(new Set(accounts.map((a) => a.name.toLowerCase())).size, 15);
  assert(accounts.every((a) => /^[a-z-]+@example\.com$/.test(a.email)));
  for (const p of people)
    assert(accounts.some((a) => a.name === p && a.role === "Volunteer"), p);
  const shelters = accounts.filter((a) => a.role === "Shelter");
  assert.deepEqual(
    shelters.map((a) => [a.site, a.name]),
    seed().sites.map((x) => [x.id, x.name]),
  );
  assert.deepEqual(shelters.map(whoOf), ["s0", "s1", "s2", "s3", "s4"]);
  assert.equal(whoOf(accounts[0]), "Ananya Singh");
  const demo = seedDemo({})!;
  assert(Object.values(demo).every((p) => p.status === "approved"));
  assert.equal(demo[subOf("AARAV@example.com")].name, "Aarav");
  assert.equal(seedDemo(demo), null);
  console.log("PASS demo accounts cover every role once and seed as approved members");
}

{
  assert.equal(bearer({ Authorization: "Bearer abc.def" }), "abc.def");
  assert.equal(bearer({ authorization: "Bearer abc.def" }), "abc.def");
  assert.equal(bearer({ AUTHORIZATION: "Bearer x" }), "x");
  assert.equal(bearer({ authorization: "abc.def" }), undefined);
  assert.equal(bearer({ authorization: "Bearer " }), undefined);
  assert.equal(bearer({}), undefined);
  assert.equal(bearer(undefined), undefined);
  assert.deepEqual(
    claimsOf({ sub: "u1", email: "Priya@Example.com", email_verified: "true", name: "  Priya   S " }),
    { sub: "u1", email: "priya@example.com", verified: true, name: "Priya S" },
  );
  assert.equal(claimsOf({ sub: "u1", email: "a@b.co", email_verified: false }).verified, false);
  for (const claims of [{ email: "a@b.co" }, { sub: "u1" }, { sub: "", email: "a@b.co" }])
    assert.throws(() => claimsOf(claims), AuthError);
  console.log("PASS bearer tokens and ID token claims parse at the boundary");
}

{
  const priya = { sub: "p", email: "priya@example.com", verified: true, name: "Priya" };
  let group = enroll({}, priya, [])!;
  assert.deepEqual(group.p, { name: "Priya", email: "priya@example.com", role: "Volunteer", status: "pending", v: 0 });
  assert.equal(enroll(group, priya, []), null);
  assert.throws(() => admit(group.p), { name: "Refused", message: "Waiting for a coordinator to approve you" });
  assert.throws(() => admit({ ...group.p, status: "suspended" }), { message: "Your access is turned off. Ask your coordinator." });
  const rahul = (sub: string, name = "Rahul") => ({ sub, email: sub + "@example.com", verified: true, name });
  for (const sub of ["r1", "r2", "r3"]) group = enroll(group, rahul(sub, sub === "r2" ? "RAHUL" : "Rahul"), [])!;
  assert.deepEqual(["r1", "r2", "r3"].map((s) => group[s].name), ["Rahul", "RAHUL 2", "Rahul 3"]);
  assert.equal(enroll(group, { sub: "e", email: "kiran.d@example.com", verified: true, name: "" }, [])!.e.name, "kiran.d");
  const lead = { sub: "l", email: "lead@example.com", verified: false, name: "Lead" };
  const unverified = enroll(group, lead, ["lead@example.com"])!;
  assert.deepEqual([unverified.l.role, unverified.l.status], ["Volunteer", "pending"]);
  const verified = enroll(unverified, { ...lead, verified: true }, ["lead@example.com"])!;
  assert.deepEqual([verified.l.role, verified.l.status, verified.l.v], ["Coordinator", "approved", 1]);
  assert.equal(enroll({ ...verified, l: { ...verified.l, status: "suspended" } }, { ...lead, verified: true }, ["lead@example.com"]), null);
  assert.deepEqual(identity(verified.l), { who: "Lead", role: "Coordinator" });
  assert.deepEqual(identity({ ...group.p, role: "Shelter", site: "s2" }), { who: "s2", role: "Shelter" });
  assert.deepEqual(crew({ ...verified, p: { ...group.p, status: "approved" } }), ["Priya"]);
  const approved = review(verified, "l", "p", { status: "approved", role: "Volunteer", v: 0 }, ["s0"])!;
  assert.deepEqual([approved.p.status, approved.p.v], ["approved", 1]);
  assert.equal(review(approved, "l", "p", { status: "approved", role: "Volunteer", v: 0 }, ["s0"]), null);
  assert.throws(() => review(approved, "l", "p", { status: "suspended", role: "Volunteer", v: 0 }, []), { message: "This changed. Refresh and try again." });
  assert.throws(() => review(approved, "l", "l", { status: "suspended", role: "Coordinator", v: 1 }, []), { message: "You can't change your own access" });
  assert.throws(() => review(approved, "p", "r1", { status: "approved", role: "Volunteer", v: 0 }, []), { name: "Refused" });
  assert.throws(() => review(approved, "l", "p", { status: "toString", role: "Volunteer", v: 1 }, []));
  const staff = review(approved, "l", "p", { status: "approved", role: "Shelter", site: "s0", v: 1 }, ["s0"])!;
  assert.deepEqual([staff.p.role, staff.p.site], ["Shelter", "s0"]);
  assert.equal(review(staff, "l", "p", { status: "approved", role: "Volunteer", v: 2 }, ["s0"])!.p.site, undefined);
  console.log("PASS people join pending, get unique names, and only coordinators approve, suspend or promote others");
}

{
  const cfg = {
    region: "ap-south-1",
    userPoolId: "ap-south-1_testpool1",
    clientId: "testclient123",
  };
  const keys = issuer();
  const verifier = createVerifier(cfg);
  verifier.cacheJwks(keys.jwks);
  const aarav = { sub: subOf("aarav@example.com"), email: "aarav@example.com", name: "Aarav", verified: true };
  const claims = (over = {}, ttl = 3600) => ({ ...idClaims(cfg, aarav, ttl), ...over });
  const good = keys.sign(claims());
  assert.deepEqual(await verifier.verify(good), aarav);
  const [head, body, sig] = good.split(".");
  const raised = Buffer.from(
    JSON.stringify({
      ...JSON.parse(Buffer.from(body, "base64url").toString()),
      sub: subOf("ananya@example.com"),
      email: "ananya@example.com",
    }),
  ).toString("base64url");
  const impostor = issuer(keys.jwks.keys[0].kid);
  const bad = {
    expired: keys.sign(claims({}, -60)),
    "another app": keys.sign(claims({ aud: "otherclient" })),
    "access token": keys.sign(accessClaims(cfg, aarav.sub)),
    "another pool": keys.sign(
      claims({
        iss: "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_other",
      }),
    ),
    "no email": keys.sign(claims({ email: undefined })),
    tampered: head + "." + raised + "." + sig,
    "wrong key": impostor.sign(claims()),
    garbage: "not-a-token",
  };
  for (const [why, token] of Object.entries(bad))
    await assert.rejects(verifier.verify(token), AuthError, why);
  console.log("PASS ID tokens are verified against the pool's keys and app");
}

{
  const { handler } = await import("./api");
  const body = JSON.stringify({
    item: "Blankets",
    point: "p0",
    q: 5,
    op: randomUUID(),
  });
  const none = await handler({ path: "/donations", httpMethod: "POST", body });
  for (const path of ["/groups", "/g/" + "a".repeat(32) + "/requests/1"]) {
    const preflight = await handler({ path, httpMethod: "OPTIONS" });
    assert.equal(preflight.statusCode, 204);
    assert.equal(preflight.body, "");
    assert.match(preflight.headers["Access-Control-Allow-Methods"], /PATCH/);
  }
  assert.equal(none.statusCode, 401);
  assert.deepEqual(JSON.parse(none.body), { error: "Sign in to continue" });
  assert.match(none.headers["Access-Control-Allow-Headers"], /Authorization/);
  const forged = await handler({
    path: "/donations",
    httpMethod: "POST",
    headers: { authorization: "Bearer not-a-token" },
    body,
  });
  assert.equal(forged.statusCode, 401);
  console.log("PASS changes without a valid sign-in get 401");
}

{
  const { needsRenewal } = await import("./session");
  const now = Date.now();
  assert.equal(needsRenewal(now + 59_000, now), true);
  assert.equal(needsRenewal(now + 61_000, now), false);
  assert.equal(needsRenewal(now - 1, now), true);
  console.log("PASS sessions renew within a minute of expiry");
}

{
  const { idToken, clearSession, loadSession, saveSession, RenewalUnavailable } =
    await import("./session");
  const expired = { username: "aarav", id: "old", refresh: "valid", expires: 0 };
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const originalFetch = globalThis.fetch;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  try {
    for (const failure of [
      async () => { throw new TypeError("offline"); },
      async () => Response.json({ __type: "TooManyRequestsException" }, { status: 400 }),
      async () => Response.json({ __type: "UserNotFoundException" }, { status: 400 }),
    ]) {
      saveSession(expired);
      globalThis.fetch = failure;
      await assert.rejects(idToken(), RenewalUnavailable);
      assert.deepEqual(loadSession(), expired);
    }
    saveSession(expired);
    globalThis.fetch = async () =>
      Response.json({ __type: "NotAuthorizedException" }, { status: 400 });
    assert.equal(await idToken(), null);
    assert.equal(loadSession(), null);

    saveSession(expired);
    const accepted = () =>
      Response.json({ AuthenticationResult: { IdToken: "new", ExpiresIn: 3600 } });
    globalThis.fetch = async () => accepted();
    const pending = idToken();
    clearSession();
    assert.equal(await pending, null);
    assert.equal(loadSession(), null);
    saveSession(expired);
    assert.equal(await idToken(), "new");
    assert.equal(loadSession()?.refresh, "valid");
    console.log("PASS temporary renewal failures keep sessions and late replies cannot undo sign-out");
  } finally {
    globalThis.fetch = originalFetch;
    clearSession();
    if (storage) Object.defineProperty(globalThis, "sessionStorage", storage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
}

{
  const { startCognitoLocal } = await import("./scripts/cognito-local");
  const cfg = {
    region: "ap-south-1",
    userPoolId: "ap-south-1_testpool1",
    clientId: "testclient123",
  };
  const local = await startCognitoLocal({
    port: 0,
    password: "pw-for-test",
    cfg,
    invite: ["lead@example.com", "aarav@example.com"],
  });
  const base = "http://127.0.0.1:" + local.port + "/";
  const op = async (target: string, body: object, clientId = cfg.clientId) => {
    const r = await fetch(base, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService." + target,
      },
      body: JSON.stringify({ ClientId: clientId, ...body }),
    });
    return { status: r.status, body: await r.json() };
  };
  const signIn = (USERNAME: string, PASSWORD: string, clientId?: string) =>
    op("InitiateAuth", { AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME, PASSWORD } }, clientId);
  const refresh = (REFRESH_TOKEN: string) =>
    op("InitiateAuth", { AuthFlow: "REFRESH_TOKEN_AUTH", AuthParameters: { REFRESH_TOKEN } });
  const fault = (r: { status: number; body: any }) => [r.status, r.body.__type];
  const mailbox = async (): Promise<Mail[]> => (await fetch(base + "mailbox")).json();
  const foreign = await fetch(base + "mailbox", { headers: { Origin: "https://example.com" } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);
  const last = async (to: string, kind: Mail["kind"]) =>
    (await mailbox()).filter((m) => m.to === to && m.kind === kind).at(-1)!.code;
  const verifier = createVerifier(cfg);
  verifier.cacheJwks(local.jwks);
  const who = async (r: { body: any }) => verifier.verify(r.body.AuthenticationResult.IdToken);

  let r = await signIn("Aarav@example.com", "pw-for-test");
  assert.equal(r.status, 200);
  const aarav = { sub: subOf("aarav@example.com"), email: "aarav@example.com", verified: true, name: "Aarav" };
  assert.deepEqual(await who(r), aarav);
  const renewed = await refresh(r.body.AuthenticationResult.RefreshToken);
  assert.equal(renewed.body.AuthenticationResult.RefreshToken, undefined);
  assert.notEqual(renewed.body.AuthenticationResult.IdToken, r.body.AuthenticationResult.IdToken);
  assert.deepEqual(await who(renewed), aarav);
  assert.deepEqual(await who(await signIn("aarav@example.com", "pw-for-test")), aarav);
  assert.deepEqual(fault(await refresh("made-up")), [400, "NotAuthorizedException"]);
  assert.deepEqual(fault(await signIn("aarav@example.com", "nope")), [400, "NotAuthorizedException"]);
  assert.deepEqual(fault(await signIn("mallory@example.com", "pw-for-test")), [400, "NotAuthorizedException"]);
  assert.deepEqual(fault(await signIn("aarav@example.com", "pw-for-test", "other")), [400, "ResourceNotFoundException"]);
  console.log("PASS local Cognito stand-in signs demo accounts in, refuses wrong passwords and keeps one sub across sign-ins and refreshes");

  const join = (name: string, Password: string, Username = "priya@example.com") =>
    op("SignUp", { Username, Password, UserAttributes: [{ Name: "email", Value: Username }, { Name: "name", Value: name }] });
  assert.deepEqual(fault(await join("Priya", "short")), [400, "InvalidPasswordException"]);
  assert.deepEqual(fault(await join("", "long enough")), [400, "InvalidParameterException"]);
  assert.deepEqual(fault(await join("Priya", "long enough", "not-an-email")), [400, "InvalidParameterException"]);
  r = await join("Priya", "warm-hands", "Priya@example.com");
  assert.deepEqual([r.status, r.body.UserConfirmed, r.body.UserSub], [200, false, subOf("priya@example.com")]);
  assert.deepEqual(fault(await join("Priya", "warm-hands")), [400, "UsernameExistsException"]);
  assert.deepEqual(fault(await signIn("priya@example.com", "warm-hands")), [400, "UserNotConfirmedException"]);
  const code = await last("priya@example.com", "signup");
  assert.equal(r.body.DemoCode, code);
  assert.match(code, /^\d{6}$/);
  const wrong = code === "000000" ? "111111" : "000000";
  assert.deepEqual(fault(await op("ConfirmSignUp", { Username: "priya@example.com", ConfirmationCode: wrong })), [400, "CodeMismatchException"]);
  r = await op("ResendConfirmationCode", { Username: "priya@example.com" });
  assert.equal(r.body.CodeDeliveryDetails.DeliveryMedium, "EMAIL");
  const resent = await last("priya@example.com", "signup");
  assert.equal(r.body.DemoCode, resent);
  assert.notEqual(resent, code);
  assert.equal((await op("ConfirmSignUp", { Username: "priya@example.com", ConfirmationCode: code })).status, 400);
  assert.equal((await op("ConfirmSignUp", { Username: "priya@example.com", ConfirmationCode: resent })).status, 200);
  assert.deepEqual(await who(await signIn("priya@example.com", "warm-hands")), {
    sub: subOf("priya@example.com"),
    email: "priya@example.com",
    verified: true,
    name: "Priya",
  });
  console.log("PASS local demo shows one code, invalidates the old code after resend and blocks foreign mailbox reads");

  assert.equal((await op("ForgotPassword", { Username: "nobody@example.com" })).status, 200);
  const resetResult = await op("ForgotPassword", { Username: "priya@example.com" });
  const reset = await last("priya@example.com", "reset");
  assert.equal(resetResult.body.DemoCode, reset);
  const confirm = (Password: string, ConfirmationCode = reset) =>
    op("ConfirmForgotPassword", { Username: "priya@example.com", ConfirmationCode, Password });
  assert.deepEqual(fault(await confirm("new-mittens", wrong === reset ? code : wrong)), [400, "CodeMismatchException"]);
  assert.deepEqual(fault(await confirm("short")), [400, "InvalidPasswordException"]);
  assert.equal((await confirm("new-mittens")).status, 200);
  assert.deepEqual(fault(await signIn("priya@example.com", "warm-hands")), [400, "NotAuthorizedException"]);
  assert.equal((await signIn("priya@example.com", "new-mittens")).status, 200);

  const temporary = await last("lead@example.com", "invite");
  r = await signIn("lead@example.com", temporary);
  assert.equal(r.body.ChallengeName, "NEW_PASSWORD_REQUIRED");
  assert.equal(JSON.parse(r.body.ChallengeParameters.userAttributes).name, "lead");
  const respond = (Session: string, NEW_PASSWORD: string) =>
    op("RespondToAuthChallenge", {
      ChallengeName: "NEW_PASSWORD_REQUIRED",
      Session,
      ChallengeResponses: { USERNAME: "lead@example.com", NEW_PASSWORD, "userAttributes.name": "Lead Person" },
    });
  assert.deepEqual(fault(await respond(r.body.Session, "short")), [400, "InvalidPasswordException"]);
  assert.deepEqual(await who(await respond(r.body.Session, "lead-the-way")), {
    sub: subOf("lead@example.com"),
    email: "lead@example.com",
    verified: true,
    name: "Lead Person",
  });
  assert.deepEqual(fault(await respond(r.body.Session, "lead-the-way")), [400, "NotAuthorizedException"]);
  assert.equal((await signIn("lead@example.com", "lead-the-way")).status, 200);
  assert(!(await mailbox()).some((m) => m.to === "aarav@example.com"));
  const jwks = await (await fetch(base + cfg.userPoolId + "/.well-known/jwks.json")).json();
  assert.deepEqual(jwks, local.jwks);
  local.server.close();
  console.log("PASS local password reset by code, and an invited coordinator sets a password and name at first sign-in");
}

{
  const { emails } = await import("./auth");
  const setup = await import("./scripts/auth-setup");
  const pool = setup.poolInput();
  assert.deepEqual(pool.UsernameAttributes, ["email"]);
  assert.deepEqual(pool.AutoVerifiedAttributes, ["email"]);
  assert(pool.Schema.some((a) => a.Name === "name" && a.Required));
  assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly, false);
  assert.equal(pool.VerificationMessageTemplate.DefaultEmailOption, "CONFIRM_WITH_CODE");
  assert.deepEqual(pool.AccountRecoverySetting.RecoveryMechanisms, [
    { Name: "verified_email", Priority: 1 },
  ]);
  const update: Record<string, unknown> = setup.poolUpdate("pool-1");
  assert.equal(update.UserPoolId, "pool-1");
  for (const fixed of ["PoolName", "UsernameAttributes", "UsernameConfiguration", "Schema"])
    assert(!(fixed in update), fixed + " can't change after creation");
  for (const kept of ["AutoVerifiedAttributes", "AdminCreateUserConfig", "AccountRecoverySetting", "Policies"])
    assert.deepEqual(update[kept], pool[kept as keyof typeof pool], kept + " must not reset");
  const web = setup.clientInput("pool-1");
  assert.equal(web.GenerateSecret, false);
  assert.deepEqual(web.ExplicitAuthFlows, ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]);
  assert.deepEqual([web.RefreshTokenValidity, web.TokenValidityUnits.RefreshToken], [30, "days"]);
  const webUpdate: Record<string, unknown> = setup.clientUpdate("pool-1", "client-1");
  assert.equal(webUpdate.ClientId, "client-1");
  assert.equal(webUpdate.RefreshTokenValidity, 30);
  assert(!("GenerateSecret" in webUpdate));
  assert.deepEqual(setup.inviteInput("pool-1", "lead@example.com"), {
    UserPoolId: "pool-1",
    Username: "lead@example.com",
    DesiredDeliveryMediums: ["EMAIL"],
    UserAttributes: [
      { Name: "email", Value: "lead@example.com" },
      { Name: "email_verified", Value: "true" },
      { Name: "name", Value: "lead" },
    ],
  });
  assert.deepEqual(emails(" Lead@Example.com,\nsecond@example.org  not-an-email\n"), [
    "lead@example.com",
    "second@example.org",
  ]);
  console.log("PASS auth:setup asks for an email pool with sign-up, code checks, email recovery, 30-day sessions and emailed coordinator invites");
}

{
  const { routeChanges, routeMessage } = await import("./alert");
  const before = storyBoard(2); // collected, every item has a stop
  const after = storyBoard(3); // Paharganj cut from 10 to 4
  const changed = routeChanges(before, after, "Aarav");
  assert.deepEqual(
    changed.map((r) => r.id),
    ["run1"],
  );
  assert.equal(routeChanges(before, after, "Meera").length, 0);
  assert.equal(routeChanges(after, after, "Aarav").length, 0);
  assert.equal(routeChanges(null, after, "Aarav").length, 0);
  assert.equal(routeChanges(storyBoard(1), storyBoard(1), "Aarav").length, 0);
  assert.equal(
    routeMessage(before, after, changed[0]),
    "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop",
  );
  console.log(
    "PASS routeChanges flags only the carrier's newly unassigned run",
  );
}

{
  const { hindiLabel, mapRequest, styleUrl } = await import("./street");
  const local = new URL(styleUrl(true, {}), "http://127.0.0.1");
  assert.equal(local.origin + local.pathname, "http://127.0.0.1/aws/maps/v2/styles/Standard/descriptor");
  assert.deepEqual(Object.fromEntries(local.searchParams), { "color-scheme": "Dark", "political-view": "IND" });
  const config = { VITE_LOCATION_KEY: "v1.public.test", VITE_LOCATION_REGION: "ap-south-1" };
  const site = new URL(styleUrl(false, config));
  assert.equal(site.origin + site.pathname, "https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Standard/descriptor");
  assert.deepEqual(Object.fromEntries(site.searchParams), {
    "color-scheme": "Light",
    "political-view": "IND",
    key: "v1.public.test",
  });
  const tile = site.origin + "/v2/tiles/1?size=2";
  assert.equal(mapRequest(tile, config)?.url, tile + "&key=v1.public.test");
  assert.equal(mapRequest(site.href, config), undefined);
  assert.equal(mapRequest(tile, {}), undefined);
  assert.equal(mapRequest("https://other.amazonaws.com/v2/tiles", config), undefined);
  assert.equal(mapRequest("https://other.example/" + tile, config), undefined);
  const reads = (f: unknown, name: string): boolean =>
    Array.isArray(f) && ((f[0] === "get" && f[1] === name) || f.some((x) => reads(x, name)));
  let named = 0;
  for (const [id, field] of mapLabels.labels as [string, unknown][]) {
    const hi = hindiLabel(field);
    if (!reads(field, "name:en")) {
      assert.deepEqual(hi, field, id);
      continue;
    }
    named++;
    assert(reads(hi, "name:hi") && reads(hi, "name") && !reads(hi, "name:en"), id);
  }
  assert(named >= 30);
  assert.deepEqual(hindiLabel(["coalesce", ["get", "name:en"], ["get", "name"]]), [
    "coalesce",
    ["get", "name:hi"],
    ["get", "name"],
  ]);
  console.log("PASS map style address and " + named + " Amazon label layers prefer Hindi names");
}

{
  const s = storyBoard();
  s.runs[0].team = {
    partner: "Meera",
    joined: true,
    chat: [{ who: "Aarav", text: "Done", time: t0 + 5500 }],
  };
  s.rev = 12;
  const code = trackingCode("b0");
  const beforeAll = counts(s);
  const beforePerItem = ["Blankets", "Jackets · S", "Jackets · M", "Jackets · L", "Jackets · XL"].map(
    (it) => counts(s, it),
  );
  const early = storyBoard();
  for (const b of early.bundles) b.time = t0;
  for (const r of early.runs) {
    for (const d of r.drops) d.time = t0 + 6000;
    for (const e of r.log ?? []) e.time = t0 + 6000;
  }
  assert.equal(archive(early, t0 + 6000 + 119 * 60000, 120).length, 0);

  get(s.bundles, "b11").time = t0 + 6000 + 60 * 60000;
  for (const d of get(s.runs, "r4").drops) d.time = t0 + 6000 + 60 * 60000;
  for (const e of get(s.runs, "r4").log ?? []) e.time = t0 + 6000 + 60 * 60000;
  const archived = archive(s, t0 + 6000 + 121 * 60000, 120);
  assert.equal(archived.length, 1);
  assert.equal(archived[0].pk, "track#" + code.replace("-", ""));
  assert.equal(findByCode(s, code), undefined);
  assert.deepEqual(counts(s), beforeAll);
  assert.deepEqual(
    ["Blankets", "Jackets · S", "Jackets · M", "Jackets · L", "Jackets · XL"].map(
      (it) => counts(s, it),
    ),
    beforePerItem,
  );
  apply(
    s,
    "/donations",
    { role: "Coordinator", who: "Ananya", item: "Blankets", point: "p0", q: 3, op: "post-arch" },
    t0 + 6000 + 122 * 60000,
  );
  assert.equal(counts(s)[4], beforeAll[4] + 3);

  const slice = archived[0].data;
  const found = findByCode(slice, code)!;
  assert.equal(found.id, "b0");
  assert.equal(
    status(slice, found),
    "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
  );
  assert(journey(slice, found).some((e) => e.text === "6 received at Yamuna Night Shelter"));
  assert(slice.runs.every((r) => r.who === "" && r.team === undefined));
  assert(!JSON.stringify(slice).includes("Aarav"));
  assert(!JSON.stringify(slice).includes("Meera"));

  const ret = seed();
  for (const b of ret.bundles) b.time = t0;
  for (const r of ret.runs) {
    for (const d of r.drops) d.time = t0;
    for (const e of r.log ?? []) e.time = t0;
  }
  apply(ret, "/bundles/b0/claim", { ...volunteer, need: "n0", op: "ret-r1" }, t0 + 1000);
  apply(ret, "/runs/ret-r1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(ret, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, t0 + 3000);
  apply(ret, "/requests/n1", { role: "Shelter", who: "s1", q: 0, v: 1 }, t0 + 3500);
  apply(ret, "/runs/ret-r1/deliver", { role: "Shelter", who: "s0", need: "n0", v: 3 }, t0 + 4000);
  apply(ret, "/runs/ret-r1/return", { ...volunteer, v: 4, op: "ret-child" }, t0 + 5000);
  assert.equal(family(ret, get(ret.bundles, "ret-child")).root.id, "b0");
  get(ret.bundles, "b11").time = t0 + 3 * 3600000;
  assert.equal(archive(ret, t0 + 3 * 3600000, 120).length, 0);
  apply(ret, "/requests/n1", { role: "Shelter", who: "s1", q: 10, v: 2 }, t0 + 6000);
  apply(ret, "/bundles/ret-child/claim", { ...volunteer, need: "n1", op: "ret-r2" }, t0 + 7000);
  apply(ret, "/runs/ret-r2/pickup", { ...volunteer, v: 1 }, t0 + 8000);
  apply(ret, "/runs/ret-r2/deliver", { role: "Shelter", who: "s1", need: "n1", v: 2 }, t0 + 9000);
  const beforeRetCounts = counts(ret);
  const beforeRetStatus = status(ret, get(ret.bundles, "b0"));
  get(ret.bundles, "b11").time = t0 + 9000 + 121 * 60000;
  const retArch = archive(ret, t0 + 9000 + 121 * 60000, 120);
  assert.equal(retArch.length, 1);
  assert.deepEqual(counts(ret), beforeRetCounts);
  assert.equal(
    status(retArch[0].data, findByCode(retArch[0].data, code)!),
    beforeRetStatus,
  );

  const transit = storyBoard(2);
  const liveSlice = familySlice(transit, get(transit.bundles, "b0"));
  assert.equal(status(liveSlice, get(liveSlice.bundles, "b0")), "On the way to Paharganj Shelter");
  assert.equal(liveSlice.runs[0].who, "");

  const many = seed();
  apply(many, "/requests/n0", { role: "Shelter", who: "s0", q: 500, v: 1 }, t0);
  for (let i = 0; i < 25; i++) {
    const bid = "bulk-b-" + i;
    const rid = "bulk-r-" + i;
    apply(many, "/donations", { role: "Coordinator", who: "Ananya", item: "Blankets", point: "p0", q: 2, op: bid }, t0 + i);
    apply(many, "/bundles/" + bid + "/claim", { ...volunteer, need: "n0", op: rid }, t0 + i);
    apply(many, "/runs/" + rid + "/pickup", { ...volunteer, v: 1 }, t0 + i);
    apply(many, "/runs/" + rid + "/deliver", { role: "Shelter", who: "s0", need: "n0", v: 2 }, t0 + i);
  }
  const beforeBulk = counts(many);
  const batch1 = archive(many, t0 + 200 * 60000, 120);
  assert.equal(batch1.length, 20);
  assert.deepEqual(counts(many), beforeBulk);
  const batch2 = archive(many, t0 + 200 * 60000, 120);
  assert.equal(batch2.length, 6);
  assert.deepEqual(counts(many), beforeBulk);
  console.log("PASS 2h archiving, counts invariance, return families, live slice and 20-family cap");
}

{
  const s = seed(),
    [hub, , rajendra] = s.points,
    [paharganj, yamuna] = s.sites;
  let sent: { op: Op; input: any }[] = [],
    fail = false;
  useAsk(async (op, input) => {
    sent.push({ op, input });
    if (fail) throw Object.assign(Error("Rate exceeded"), { name: "ThrottlingException" });
    return recorded(op, input);
  });
  const raw = (recordings.calls as any[]).filter((c) => c.op === "routes");
  const near = (a: number[], b: { lat: number; lng: number }) =>
    Math.hypot(a[0] - b.lat, a[1] - b.lng) < 0.002;
  const minutes = (c: any) => Math.ceil(c.output.Routes[0].Summary.Duration / 60);

  const [car, first] = route(hub, [paharganj], "car");
  const r = await car;
  assert.equal(first, false);
  assert.equal(r.km, Math.round(raw[0].output.Routes[0].Summary.Distance / 100) / 10);
  assert.equal(r.minutes, minutes(raw[0]));
  assert.deepEqual(r.legs, [r.minutes]);
  assert.deepEqual(r.order, [0]);
  assert(r.path.length > 50 && near(r.path[0], hub) && near(r.path.at(-1)!, paharganj));
  assert.deepEqual(
    sent.map((x) => x.op),
    ["routes"],
  );
  const asked = sent[0].input;
  assert.deepEqual(
    [asked.TravelMode, asked.DepartNow, asked.Traffic.Usage, asked.TravelStepType],
    ["Car", true, "UseTrafficData", "TurnByTurn"],
  );
  assert(asked.Languages.includes("en") && asked.Languages.includes("hi"));
  const exit = raw[0].output.Routes[0].Legs[0].VehicleLegDetails.TravelSteps.find(
    (x: any) => x.RoundaboutExitStepDetails,
  );
  const turn = r.steps[0].find((x) => x.type === "RoundaboutExit")!;
  assert.deepEqual(
    [turn.m, turn.exit, turn.en],
    [exit.Distance, exit.RoundaboutExitStepDetails.RelativeExit, exit.NextRoad.RoadName[0].Value],
  );
  assert.match(turn.hi!, /^[\u0900-\u097F ]+$/);
  assert(r.steps[0].every((x) => x.type && x.m >= 0));
  assert.equal((await route(hub, [paharganj], "scooter")[0]).minutes, minutes(raw[1]));

  sent = [];
  const [again, hit] = route(point("28.65103,77.19002"), [paharganj], "car");
  assert.equal(hit, true);
  assert.deepEqual(await again, r);
  assert.equal(sent.length, 0);
  const now = Date.now;
  Date.now = () => now() + 301000;
  assert.equal(route(hub, [paharganj], "car")[1], false);
  Date.now = now;
  assert.equal(sent.length, 1);

  sent = [];
  const best = await route(rajendra, [paharganj, yamuna], "car")[0];
  assert.deepEqual(
    sent.map((x) => x.op),
    ["optimize", "routes"],
  );
  assert.deepEqual([...best.order].sort(), [0, 1]);
  assert.equal(best.legs.length, 2);
  assert.equal(best.minutes, minutes(raw[2]));
  assert(near(best.path[0], rajendra) && near(best.path.at(-1)!, [paharganj, yamuna][best.order[1]]));
  assert.deepEqual(sent[1].input.Origin, [rajendra.lng, rajendra.lat]);
  assert(best.steps.every((leg) => leg.length > 0));
  sent = [];
  const kept = await route(rajendra, [yamuna, paharganj], "car", true)[0];
  assert.deepEqual(kept.order, [0, 1]);
  assert.deepEqual(
    sent.map((x) => [x.op, x.input.Waypoints?.[0].Position]),
    [["routes", [yamuna.lng, yamuna.lat]]],
  );
  assert(near(kept.path[0], rajendra));

  fail = true;
  await assert.rejects(route(hub, [yamuna], "scooter")[0], { name: "ThrottlingException" });
  fail = false;
  const [retry, cachedFailure] = route(hub, [yamuna], "scooter");
  assert.equal(cachedFailure, false);
  assert.equal((await retry).legs.length, 1);

  sent = [];
  const spots = await suggest("Lajpat Nagar")[0];
  assert(spots.length > 0 && spots.every((x) => x.title && x.lat > 28.4 && x.lat < 28.9 && x.lng > 76.8 && x.lng < 77.4));
  assert.deepEqual(sent[0].input.Filter.IncludeCountries, ["IND"]);
  assert.equal(sent[0].input.BiasPosition, undefined);
  assert.deepEqual(sent[0].input.Filter.BoundingBox, [68, 6, 98, 38]);
  assert.equal(suggest("Lajpat Nagar", hub)[1], false);
  assert.deepEqual(sent[1].input.BiasPosition, [hub.lng, hub.lat]);
  assert.equal(sent[1].input.Filter.BoundingBox, undefined);
  assert.equal(suggest("Lajpat Nagar", hub)[1], true);
  const where = await reverse(paharganj)[0];
  assert.match(where!.address, /Delhi/);
  assert.deepEqual(point("28.651049,77.190049"), { lat: 28.651, lng: 77.19 });
  assert.throws(() => point("51.5,-0.12"), /outside India/);
  assert.deepEqual(point("23.036134567891,72.561234567891"), { lat: 23.0361, lng: 72.5612 });
  assert.throws(() => point("28.6"), /Invalid location/);
  console.log("PASS recorded Amazon routes, optimized stops, Hindi steps, 5-minute cache, failures and places");

  const [ahmedabad] = await suggest("Ahmedabad")[0];
  const manual = await resolveArea({ placeId: ahmedabad.placeId, lat: 0, lng: 0 });
  assert.deepEqual(manual, { lat: 23.0225, lng: 72.5714, name: "Ahmedabad" });
  assert.equal(sent.at(-1)!.input.IntendedUse, "Storage");
  const fix = { lat: 23.031234, lng: 72.566543 };
  assert.deepEqual(await resolveArea(fix), { ...fix, name: "Ahmedabad" });
  assert.equal(sent.at(-1)!.input.IntendedUse, "Storage");
  assert.deepEqual(sent.at(-1)!.input.QueryPosition, [fix.lng, fix.lat]);
  const origin = await storedPosition("fixture-navrangpura");
  const destination = await storedPosition("fixture-paldi");
  assert((await route(origin, [destination], "car")[0]).minutes > 0);
  await assert.rejects(resolveArea({ lat: NaN, lng: 72 }), /India/);
  await assert.rejects(resolveArea({ placeId: "" }), /suggestions/);
  useAsk(async (op, input) => {
    const abroad = { PlaceId: input.PlaceId, Position: [85.32, 27.72],
      Address: { Locality: "Kathmandu", Country: { Code3: "NPL" } } };
    return op === "getPlace" ? abroad : { ResultItems: [abroad] };
  });
  await assert.rejects(storedPosition("foreign"), /India/);
  await assert.rejects(resolveArea({ lat: 27.72, lng: 85.32 }), /India/);
  useAsk(recorded);
  console.log("PASS regional search caching, manual and GPS area resolution, islands and country verification");
}

export { storyBoard };
import "./notification-test";
