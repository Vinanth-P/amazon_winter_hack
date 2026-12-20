// A relief group outside Delhi, set up from a phone in Ahmedabad: the area
// comes from GPS or a city search, places from GPS or address search, and
// places or street reports outside the area are refused.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const navrangpura = { latitude: 23.036134567891, longitude: 72.561234567891, accuracy: 15 };
const errors = [];
let browser;

async function phone(entry, at = navrangpura) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    ...(at && { geolocation: at, permissions: ["geolocation"] }),
  });
  const p = await context.newPage();
  p.setDefaultTimeout(17000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + entry);
  return p;
}
async function signIn(p, name) {
  const d = p.getByRole("dialog");
  await d.getByText("local stand-in").waitFor();
  await button(d, "Volunteer").click();
  await button(d, name).click();
  await d.getByLabel("Password", { exact: true }).fill(process.env.DEMO_PASSWORD || "blanket2026");
  await button(d, "Sign in as " + name).click();
}
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " overflows");
  if (process.env.CAPTURE) await p.screenshot({ path: process.env.CAPTURE + "/india-" + name + ".png" });
}
async function addBySearch(p, address, name, action) {
  await p.getByLabel("Search address").fill(address);
  await p.locator(".placeResults button").filter({ hasText: address }).first().click();
  await p.getByLabel("Place name").fill(name);
  await p.getByLabel("Opening hours").fill("18:00–23:00");
  await button(p, action).click();
}
const board = async (id) => (await fetch(base + "/api/g/" + id + "/board")).json();
const report = (id, at) => fetch(base + "/api/g/" + id + "/reports", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ...at, people: 2, items: ["Blankets"], note: "", op: crypto.randomUUID() }),
});

async function run() {
  browser = await chromium.launch({ channel: "chrome" });
  const owner = await phone("/?groups");
  await signIn(owner, "Aarav");
  await button(owner, "Start a relief group").click();
  await owner.getByLabel("Group name").fill("Ahmedabad Winter Drive");
  await button(owner, "Use my location").click();
  await owner.locator(".areaLocation").filter({ hasText: "Ahmedabad" }).waitFor();
  await owner.getByLabel("Radius (km)").fill("15");
  await shot(owner, "area");
  await button(owner, "Create group").click();
  await owner.getByText("Set up your places", { exact: true }).waitFor();
  const id = new URL(owner.url()).searchParams.get("group");
  await owner.getByText("Ahmedabad · 15 km service radius").waitFor();
  assert.deepEqual((await board(id)).area, { name: "Ahmedabad", radiusKm: 15 });
  console.log("PASS group area set from phone GPS outside Delhi");

  await addBySearch(owner, "Karol Bagh", "Too Far Desk", "Add collection point");
  await owner.getByRole("alert").filter({ hasText: /Outside this group’s 15 km area around Ahmedabad/ }).waitFor();
  await button(owner, "Change").click();
  await owner.getByTestId("place-locate").click();
  await owner.getByText("GPS accuracy ±15 m").waitFor();
  await owner.getByLabel("Place name").fill("Navrangpura Collection Desk");
  await owner.getByLabel("Opening hours").fill("08:00–23:00");
  await button(owner, "Add collection point").click();
  await addBySearch(owner, "Paldi", "Paldi Night Shelter", "Add shelter");
  await owner.getByRole("heading", { name: "Dispatch board", exact: true }).waitFor();
  const b = await board(id);
  assert.equal(b.points.length, 1);
  assert.deepEqual([b.points[0].lat, b.points[0].lng], [navrangpura.latitude, navrangpura.longitude]);
  assert.equal(b.sites[0].name, "Paldi Night Shelter");
  assert(Math.abs(b.sites[0].lat - 23.012) < 0.01 && Math.abs(b.sites[0].lng - 72.563) < 0.01);
  await owner.getByText(/Ahmedabad Winter Drive · Ahmedabad · 15 km/).waitFor();
  await shot(owner, "dispatch");
  console.log("PASS Delhi address refused, collection point by GPS and shelter by search in Ahmedabad");

  assert.equal((await report(id, { lat: 23.02, lng: 72.57 })).status, 200);
  const far = await report(id, { lat: 28.64, lng: 77.21 });
  assert.equal(far.status, 409);
  assert.match((await far.json()).error, /Outside this group’s 15 km area/);
  console.log("PASS street report inside the area accepted and one in Delhi refused");

  const donor = await phone("/?give&group=" + id, { latitude: 23.0145, longitude: 72.5641, accuracy: 20 });
  await donor.getByText("Ahmedabad · Donor drop-off").waitFor();
  await button(donor, "Find nearest point on this device").click();
  await donor.getByRole("status").filter({ hasText: /Navrangpura Collection Desk/ }).waitFor();
  await shot(donor, "donor");
  console.log("PASS donor in Ahmedabad finds the group's nearest collection point");

  await button(owner, "People").click();
  await button(owner, "Change operating area").click();
  await owner.getByLabel("Radius (km)").fill("16");
  const updated = donor.waitForResponse(async response => {
    const url = new URL(response.url());
    if (url.pathname !== "/api/g/" + id + "/board" || !url.searchParams.has("rev")) return false;
    return (await response.json()).area?.radiusKm === 16;
  });
  await button(owner, "Save area").click();
  await Promise.all([
    updated,
    owner.getByText(/Ahmedabad Winter Drive · Ahmedabad · 16 km/).waitFor(),
  ]);
  console.log("PASS coordinator radius edit reaches an already open guest page");

  const other = await phone("/?groups", null);
  await signIn(other, "Meera");
  await button(other, "Start a relief group").click();
  await other.getByLabel("Group name").fill("Maninagar Night Watch");
  await other.getByLabel("City or address").fill("Ahmedabad");
  await other.locator(".placeResults button").filter({ hasText: "Ahmedabad" }).first().click();
  await other.locator(".areaLocation").filter({ hasText: "Ahmedabad" }).waitFor();
  await button(other, "Create group").click();
  await other.getByText("Set up your places", { exact: true }).waitFor();
  const second = new URL(other.url()).searchParams.get("group");
  assert.deepEqual((await board(second)).area, { name: "Ahmedabad", radiusKm: 30 });
  console.log("PASS group area chosen by city search without location permission");
  assert.deepEqual(errors, []);
}
run().catch(async (e) => {
  console.error(e, errors);
  for (const ctx of browser?.contexts() || []) {
    const p = ctx.pages()[0];
    if (p) console.error((await p.locator("body").innerText()).replace(/[a-f0-9]{32}/g, "[id]").slice(0, 500));
  }
  process.exitCode = 1;
}).finally(async () => browser?.close());
