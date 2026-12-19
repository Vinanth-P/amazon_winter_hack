import assert from "node:assert/strict";
import { routeChanges } from "./alert";
import { apply } from "./engine";
import { free, get, people, pickupPlan, seed, serves, type PickupFilter } from "./model";

const volunteer = { role: "Volunteer", who: "Aarav" };
{
  const s = seed();
  apply(s, "/bundles/b2/claim", { ...volunteer, op: "split", alloc: { n0: 10, n1: 6 } }, Date.now(), people);
  const run = get(s.runs, "split");
  apply(s, "/runs/split/pickup", { ...volunteer, v: run.v });
  apply(s, "/runs/split/arrive", { ...volunteer, v: run.v, need: "n0" });
  const receive = (who: string, need: string) =>
    apply(s, "/runs/split/deliver", { role: "Shelter", who, need, v: run.v });
  const before = structuredClone(s);
  assert.throws(() => receive("s1", "n1"));
  assert.deepEqual(s, before);
  receive("s0", "n0");
  assert.equal(run.left, 6);
  assert.equal(run.arrivedAtNeed, undefined);
  receive("s1", "n1");
  assert.equal(get(s.bundles, "b2").state, "Closed");
  console.log("PASS only the current stop can confirm arrival, then direct receipt works");
}
{
  const s = seed();
  apply(s, "/bundles/b0/claim", { ...volunteer, op: "cuts", need: "n0" }, Date.now(), people);
  const run = get(s.runs, "cuts");
  apply(s, "/runs/cuts/pickup", { ...volunteer, v: run.v });
  for (const [q, loose] of [[4, 6], [0, 10]]) {
    const before = structuredClone(s);
    apply(s, "/requests/n0", { role: "Shelter", who: "s0", q, v: get(s.needs, "n0").v });
    assert.deepEqual(routeChanges(before, s, volunteer.who).map(free), [loose]);
    assert.deepEqual(routeChanges(s, s, volunteer.who), []);
  }
  const before = structuredClone(s);
  apply(s, "/runs/cuts/reroute", { ...volunteer, v: run.v, add: { n1: 6 } });
  assert.deepEqual(routeChanges(before, s, volunteer.who), []);
  console.log("PASS successive cuts alert for 6 then 10 blankets, unchanged routes and reroutes stay quiet");
}
{
  const s = seed();
  const pickups = (filter: PickupFilter) =>
    s.bundles
      .filter(b => b.state === "Available" && serves(b.point, pickupPlan(s, b), filter))
      .map(b => b.id);
  assert.deepEqual(pickups({ kind: "need", id: "n6" }), []);
  assert.deepEqual(pickups({ kind: "need", id: "n2" }), ["b6"]);
  assert.deepEqual(pickups({ kind: "need", id: "n1" }), ["b2"]);
  assert.deepEqual(pickups({ kind: "point", id: "p2" }), ["b2", "b6"]);
  console.log("PASS pickups match exact requests, split stops and collection points");
}
