import assert from "node:assert/strict";
import { apply } from "./engine";
import { counts, matches, seed, whoOf, type Board } from "./model";
import { routeStops } from "./roads";
import { seedDemo, subOf } from "./scripts/cognito-local";

const staff = subOf("paharganj@example.com");
const demo = seedDemo({}, true)!;
assert.equal(whoOf(demo[staff]), "");
demo[staff].site = "assigned";
assert.equal(seedDemo(demo, true), null);
assert.equal(whoOf(demo[staff]), "assigned");

const s: Board = { points: [], sites: [], runs: [], bundles: [], needs: [], events: [], rev: 0 };
const coord = { role: "Coordinator", who: "Ananya" },
  volunteer = { role: "Volunteer", who: "Aarav" },
  gift = { item: "Blankets", q: 3 },
  hours = "Open all night";
const change = (path: string, data: object) => apply(s, path, data, Date.now(), ["Aarav"]);
const hub = { ...coord, kind: "point", name: "Karol Bagh", hours, lat: 28.651, lng: 77.19 };
assert.throws(() => change("/places", { ...hub, ...volunteer }));
assert.throws(() => change("/places", { ...hub, lat: 0 }));
assert.throws(() => change("/places", { ...hub, kind: "other" }));
assert.throws(() => change("/places", { ...hub, name: " " }));
assert.throws(() => change("/places", { ...hub, hours: " " }));
change("/places", hub);
assert.throws(() => change("/places", { ...hub, name: " karol bagh " }));
const shelter = { ...coord, kind: "shelter", name: "Paharganj", hours, lat: 28.644, lng: 77.216 };
change("/places", shelter);
const point = s.points[0].id,
  site = s.sites[0].id,
  receiver = { role: "Shelter", who: site },
  retirePoint = "/places/" + point + "/retire",
  retireSite = "/places/" + site + "/retire",
  edit = "/places/" + site + "/edit";
assert.notEqual(site, point);
assert.throws(() => change(edit, { ...shelter, ...receiver }));
assert.throws(() => change(retirePoint, volunteer));

const offer = { ...gift, point, op: "offer", role: "Donor", window: "Today", confirmed: true };
change("/offers", offer);
assert.throws(() => change(retirePoint, coord));
change("/offers/offer/accept", coord);
assert.throws(() => change(retirePoint, coord));
change("/offers/offer/receive", { ...coord, op: "bundle" });
assert.throws(() => change(retirePoint, coord));
change("/requests", { ...receiver, ...gift, op: "need" });
assert.throws(() => change(retireSite, coord));
assert.equal(matches(s, s.bundles[0]).length, 1);
const claim = { ...volunteer, need: "need", op: "run" };
for (const inactive of [s.points[0], s.sites[0]]) {
  inactive.retired = true;
  assert.deepEqual(matches(s, s.bundles[0]), []);
  assert.throws(() => change("/bundles/bundle/claim", claim));
  delete inactive.retired;
}
change("/bundles/bundle/claim", claim);
assert.throws(() => change(retireSite, coord));
change("/runs/run/pickup", { ...volunteer, v: 1 });
assert.throws(() => change(retireSite, coord));
assert.throws(() => change(retirePoint, coord));
change("/runs/run/deliver", { ...receiver, v: 2, need: "need" });
change(edit, { ...coord, name: "North Shelter", hours, lat: 0, lng: 0 });
assert.equal(routeStops(s, s.runs[0]).start.id, site);
assert.equal(s.sites[0].lat, shelter.lat);
change(retireSite, coord);
change(retirePoint, coord);
assert.throws(() => change("/offers", offer));
assert.throws(() => change("/donations", { ...coord, ...gift, point }));
assert.throws(() => change("/requests", { ...receiver, ...gift, item: "Jackets · S" }));
assert.throws(() => change("/requests/need", { ...receiver, q: 2, v: s.needs[0].v }));
assert.throws(() => change(edit, shelter));
assert.equal(s.runs[0].drops[0].name, "Paharganj");
assert.deepEqual(counts(s), [0, 0, 0, 3, 3]);
change("/places", { ...shelter, name: "South Shelter" });
assert.notEqual(s.sites[1].id, site);

const legacy = seed();
apply(legacy, "/places/s3/edit", { ...coord, name: "New name", hours });
assert.equal(routeStops(legacy, legacy.runs[4]).start.id, "s3");
assert.equal(legacy.runs[4].drops[0].name, "Nizamuddin Shelter");
console.log("PASS new places, active work blocks retirement, stale claims fail and renamed shelters retain receipts");
