const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const { setTimeout: pause } = require("node:timers/promises");
const assert = require("node:assert/strict");
const port = Number(process.env.SETUP_PORT || 5448);
const base = "http://127.0.0.1:" + port;
const app = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/dev-local.ts"],
  {
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      AWS_SAM_LOCAL: "true",
      DB_URL: "http://127.0.0.1:18141",
      TABLE: "BlanketSetup" + Date.now(),
      PORT: String(port),
      COGNITO_LOCAL_PORT: String(port + 4000),
      COORDINATORS: "",
      SEED: "empty",
      MAPS: "fixture",
      NO_RELOAD: "1",
      LOCATION: "fixture",
    },
  },
);
let started = false;
app.stdout.on("data", (chunk) => {
  if (chunk.toString().includes(base)) started = true;
  process.stdout.write(chunk);
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
const errors = [];
let browser;
async function phone(role, name) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(16000);
  await p.goto(base + (role ? "/?signin" : "/?give"));
  if (!role) return p;
  const dialog = p.getByRole("dialog");
  await dialog.getByText("local stand-in").waitFor();
  await button(dialog, role).click();
  await button(dialog, name).click();
  await dialog
    .getByLabel("Password", { exact: true })
    .fill(process.env.DEMO_PASSWORD || "blanket2026");
  await button(dialog, "Sign in as " + name).click();
  await p.locator(".profile").waitFor();
  return p;
}
async function checkScreen(page, label) {
  await page.evaluate(() => document.fonts.ready);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    label + " overflows",
  );
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + "/" + label + ".png" });
}
async function board() {
  const response = await fetch(base + "/api/board");
  assert(response.ok);
  return response.json();
}
async function street(c, v, count, returned) {
  const guest = await phone();
  await guest.context().grantPermissions(["geolocation"]);
  await guest.context().setGeolocation({ latitude: 28.64283, longitude: 77.21934, accuracy: 10 });
  await guest.goto(base);
  await guest.getByRole("link", { name: "Report people in the cold" }).click();
  await guest.getByTestId("report-locate").click();
  await guest.locator("[name=people]").fill(String(count));
  const note = "Station gate by the yellow sign";
  await guest.locator("[name=note]").fill(note);
  await checkScreen(guest, "report");
  await guest.getByTestId("report-submit").click();
  await guest.getByTestId("report-sent").waitFor();
  await button(c, "Dispatch").click();
  await c.getByTestId("report-count").first().waitFor();
  await c.getByTestId("report-open").first().click();
  await c.getByTestId("street-report").getByText(note, { exact: false }).waitFor();
  await checkScreen(c, "verify");
  await c.getByTestId("report-verify").first().click();
  await c.getByTestId("report-count").first().waitFor({ state: "detached" });
  await button(c, "Inventory").click();
  await button(c, "Add donation").first().click();
  const form = c.getByRole("dialog", { name: "Add donation" });
  await form.locator("[name=q]").fill(String(count));
  await button(form, "Add donation").click();
  const receipt = c.getByRole("dialog", { name: "Donation receipt" });
  const code = await receipt.locator(".code").innerText();
  await button(receipt, "Close").click();
  await button(v, "Pickups").click();
  const offer = v.locator(".pickups .card").filter({ hasText: /Street spot/ });
  await button(offer, "Claim pickup").first().click();
  await button(v, "Confirm pickup").click();
  await button(v, "Nobody here").waitFor();
  await checkScreen(v, "street-stop");
  // The confirmation dialog itself hides the action before the POST completes.
  const committed = v.waitForResponse(res => res.request().method() === "POST" &&
    res.url().endsWith(returned ? "/nobody" : "/deliver"));
  if (returned) {
    await button(v, "Nobody here").click();
    await button(v, "Confirm return to stock").click();
  } else {
    await button(v, "Hand over " + count + " blankets").click();
    await button(v, "Confirm handoff").click();
  }
  assert((await committed).ok());
  await button(v, "Nobody here").waitFor({state:"detached"});
  const s = await board();
  assert(!JSON.stringify(s).includes(note));
  const result = await fetch(base + "/api/track/" + code);
  assert(result.ok);
  const data = await result.json();
  assert(!JSON.stringify(data).includes(note));
  const trip = data.runs.find(r => r.left === 0);
  assert(trip);
  if (returned) {
    assert.equal(trip.returned, count);
    assert.equal(trip.drops.length, 0);
    assert(data.bundles.some((b) => b.state === "Available" && b.q === count));
  } else {
    assert.equal(trip.drops[0].q, count);
    await guest.goto(base + "/?track=" + code);
    await guest.getByText(/Street spot/i).first().waitFor();
    await checkScreen(guest, "street-receipt");
  }
  await guest.close();
  console.log("PASS guest report, verification, pickup and", returned ? "return to stock" : "anonymous street receipt", count);
}
async function run() {
  for (let i = 0; i < 80; i++) {
    assert.equal(app.exitCode, null, "Setup server failed to start");
    if (started) break;
    await pause(250);
  }
  assert(started, "Local setup server did not start");
  const empty = await board();
  for (const key of ["points", "sites", "bundles", "needs", "runs", "events"])
    assert.deepEqual(empty[key], [], "Test requires a new empty board");
  browser = await chromium.launch({ channel: "chrome" });
  const c = await phone("Coordinator", "Ananya Singh");
  await c.getByText("Set up your places", { exact: true }).waitFor();
  const [v, h, d] = await Promise.all([
    phone("Volunteer", "Aarav"),
    phone("Shelter", "Paharganj Shelter"),
    phone(),
  ]);
  await Promise.all([
    checkScreen(c, "setup"),
    checkScreen(v, "volunteer-empty"),
    checkScreen(h, "shelter-empty"),
    checkScreen(d, "donor-empty"),
  ]);
  await d.getByText("No collection points yet").waitFor();
  await d.goto(base + "/");
  await d.getByText("Group inventory").waitFor();
  await checkScreen(d, "landing-empty");
  await d.goto(base + "/?track=BR-0000");
  await d.locator("[name=code]").waitFor();
  await checkScreen(d, "track-empty");
  await d.close();
  for (const [p, label] of [
    [v, "volunteer"],
    [h, "shelter"],
  ]) {
    const nav = p.getByRole("navigation", { name: "Workspace" });
    for (const tab of ["Pickups", "Dispatch", "Inventory", "My runs", "Runs", "Shelters"]) {
      const b = button(nav, tab);
      if (!(await b.count())) continue;
      await b.click();
      await p.locator("[aria-current=page]").filter({ hasText: tab }).waitFor();
      assert((await p.locator("fieldset").innerText()).trim(), label + " " + tab + " is blank");
      await checkScreen(p, label + "-" + tab.toLowerCase().replace(" ", "-"));
    }
    await button(nav, "Activity").click();
    await p.getByText("Donations and deliveries will appear here.").waitFor();
    await button(p.getByRole("dialog"), "Close").click();
  }
  await button(v, "Pickups").click();
  await button(h, "Shelters").click();
  assert.deepEqual(errors, []);
  console.log(
    "PASS new board, coordinator setup and every view for each role with zero places",
  );
  const search = c.getByLabel("Search address");
  const timings = [];
  for (const query of [
    "Kar",
    "Pah",
    "Sar",
    "Karo",
    "Paha",
    "Sara",
    "Karol",
    "Pahar",
    "Sarai",
    "Paharg",
  ]) {
    const start = performance.now();
    await search.fill(query);
    await c
      .locator(".placeResults button")
      .filter({ hasText: query })
      .first()
      .waitFor();
    timings.push(Math.round(performance.now() - start));
  }
  console.log(
    "Local address fixtures, 10 searches, p95",
    Math.max(...timings),
    "ms",
  );
  async function choose(address) {
    await search.fill(address);
    await c
      .locator(".placeResults button")
      .filter({ hasText: address })
      .first()
      .click();
  }
  async function add(kind, address, name) {
    await choose(address);
    await c.getByLabel("Place name").fill(name);
    await c.getByLabel("Opening hours").fill("18:00–23:00");
    const saved = c.waitForResponse(
      (r) =>
        r.url() === base + "/api/places" && r.request().method() === "POST",
    );
    await button(c, "Add " + kind)
      .last()
      .click();
    const res = await saved;
    assert(res.ok(), await res.text());
  }
  await add("collection point", "Karol Bagh", "Karol Bagh Desk");
  await add("shelter", "Paharganj", "Paharganj Night Shelter");
  await button(c, "Places").click();
  await button(c, "Add shelter").click();
  await add("shelter", "Sarai Kale Khan", "Sarai Kale Khan Shelter");
  await button(c, "Edit Sarai Kale Khan Shelter").click();
  await checkScreen(c, "places");
  const staff = c.getByLabel("Staff account");
  const account = staff.locator("option").filter({ hasText: /paharganj/i });
  await staff.selectOption(await account.getAttribute("value"));
  await button(c, "Link staff").click();
  await button(h, "New request").click();
  await h.locator("[name=q]").fill("3");
  await button(h, "Save changes").click();
  await v
    .getByText(/Sarai Kale Khan Shelter/)
    .first()
    .waitFor();
  await checkScreen(v, "new-need");
  console.log(
    "PASS assigned staff posted a new request visible to a volunteer",
  );
  await button(c, "Inventory").click();
  await button(c, "Add donation").first().click();
  const form = c.getByRole("dialog", { name: "Add donation" });
  await form.locator("[name=q]").fill("3");
  await button(form, "Add donation").click();
  await c
    .getByRole("dialog", { name: "Donation receipt" })
    .locator("img.qr")
    .waitFor();
  await v.getByText("Claim pickup", { exact: true }).first().click();
  await button(v, "Confirm pickup").click();
  await button(h, "Confirm receipt · 3").click();
  await v.getByText(/Receipt · 3 delivered/).waitFor();
  await checkScreen(v, "delivered");
  const s = await board();
  assert.equal(s.points.length, 1);
  assert.equal(s.sites.length, 2);
  assert.equal(s.runs[0].drops[0].name, "Sarai Kale Khan Shelter");
  assert.equal(s.runs[0].drops[0].q, 3);
  assert.equal(s.runs[0].left, 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS three blankets from a new collection point to a new shelter with a confirmed receipt",
  );
  await button(c.getByRole("dialog", { name: "Donation receipt" }), "Close").click();
  await street(c, v, 6, false);
  await street(c, v, 2, true);
  assert.deepEqual(errors, []);
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    app.kill();
  });
