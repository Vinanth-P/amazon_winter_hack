// Local integration exercise, with an optional live road-service check and browser recording.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
const film = process.env.RECORD_FIELD;
const live = process.env.LIVE_MAP === "1";
const recorded = require("./fixtures/location.json").calls.filter(
  (c) => c.op === "routes",
);
const minutes = (c) => Math.ceil(c.output.Routes[0].Summary.Duration / 60);
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dwell = async (ms) => film && delay(ms);
async function shot(p, name) {
  if (process.env.CAPTURE)
    await p.screenshot({ path: process.env.CAPTURE + "/" + name + ".png" });
}
async function mark(p, n) {
  if (!film) return;
  await p.evaluate((x) => {
    const dot =
      document.getElementById("chapter") || document.createElement("div");
    dot.id = "chapter";
    dot.style.cssText =
      "position:fixed;top:0;left:0;width:12px;height:12px;z-index:99999;background:rgb(" +
      [x, x, x].join(",") +
      ")";
    document.body.append(dot);
  }, n * 50);
}
async function fits(p) {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Horizontal overflow on " + p.url().split("?")[0],
  );
}
async function login(p, role, name) {
  await p.goto(base);
  await btn(p, "Sign in").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByText("local stand-in").waitFor();
  await btn(dialog, role).click();
  await btn(dialog, name).click();
  await dialog
    .getByLabel("Password", { exact: true })
    .fill(process.env.DEMO_PASSWORD || "blanket2026");
  await btn(dialog, "Sign in as " + name).click();
  await p.locator(".profile").waitFor();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const tabs = [];
  async function tab(name) {
    const size = { width: 900, height: 800 };
    const context = await browser.newContext({
      viewport: size,
      recordVideo: film && name ? { dir: film, size } : undefined,
      geolocation: { latitude: 28.65112, longitude: 77.19034, accuracy: 12 },
      permissions: ["geolocation"],
    });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    if (!live)
      await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
    tabs.push({ p, name, context });
    return p;
  }
  try {
    const [d, c, a, m] = await Promise.all(
      ["donor", "desk", "lead", "partner"].map(tab),
    );
    await Promise.all([
      d.goto(base),
      login(c, "Coordinator", "Ananya Singh"),
      login(a, "Volunteer", "Aarav"),
      login(m, "Volunteer", "Meera"),
    ]);
    c.on("dialog", (dialog) => dialog.accept());
    await c.locator(".profile").click();
    await btn(c, "Reset local demo").click();
    await c.getByText(/Demo reset/).waitFor();
    // The previous session can have a different two-stop bundle until its next poll.
    await Promise.all([a.reload(), m.reload()]);
    await a.locator(".pickups").waitFor();
    await shot(a, "volunteer-home");
    await btn(a.locator(".card").filter({ hasText: "16 blankets" }), "Claim 2 stops").click();
    await a.locator(".tripSteps").getByText("Yamuna Night Shelter", { exact: true }).waitFor();
    await a.locator(".tripSteps").getByText("Paharganj Shelter", { exact: true }).waitFor();
    await c.getByLabel("Map filter").selectOption("r2");
    await c.getByText(/Riya · .*km · ~\d+ min · live traffic/).waitFor();
    await c.getByLabel("Map filter").selectOption("All");
    await btn(a, "Plan road route").click();
    await a.getByText(/Fastest order.*live traffic/).waitFor();
    await a
      .getByText("about " + minutes(recorded[2]) + " min by car", { exact: false })
      .waitFor();
    await a
      .locator(".streetMap")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await dwell(900);
    await shot(a, "two-roads");
    console.log(
      "PASS dashboard route and optimized two-stop Amazon route",
      await a.getByText(/min by car/).textContent(),
    );
    await btn(a, "Release claim").click();
    await btn(a, "Confirm release").click();
    await a
      .getByText(/Claim released/)
      .first()
      .waitFor();
    await btn(a, "Pickups").click();
    await shot(d, "landing");
    await d.getByRole("link", { name: "Offer a donation" }).click();
    await d.getByLabel("Or search your area").fill("Lajpat");
    await btn(d, "Lajpat Nagar, Delhi, India").click();
    await d
      .getByText("Lodhi Road Centre is closest to Lajpat Nagar, Delhi, India", {
        exact: false,
      })
      .waitFor();
    assert.equal(
      await d.getByLabel("Collection point").inputValue(),
      await d.getByRole("option", { name: "Lodhi Road Centre" }).getAttribute("value"),
    );
    await btn(d, "Find nearest point on this device").click();
    await d.getByText(/Karol Bagh Hub is closest/).waitFor();
    await d.getByRole("checkbox").check();
    await d.getByLabel(/Drop-off by/).selectOption("Tomorrow");
    await btn(d, "Send offer").scrollIntoViewIfNeeded();
    await dwell(800);
    await shot(d, "give");
    await fits(d);
    await mark(d, 1);
    await dwell(2600);
    await btn(d, "Send offer").click();
    await d.getByRole("heading", { name: "Pending" }).waitFor();
    await btn(c, "Accept offer").waitFor();
    assert.equal(
      await d.locator(".offerCode").textContent(),
      await c.locator(".deskRow code").textContent(),
    );
    await mark(d, 2);
    await mark(c, 1);
    await shot(c, "desk");
    await dwell(2400);
    await btn(c, "Accept offer").click();
    await d.getByRole("heading", { name: "Accepted" }).waitFor();
    await dwell(1450);
    await btn(c, "Confirm drop-off").click();
    const receipt = c.getByRole("dialog", { name: "Donation receipt" });
    await receipt.locator("img.qr").waitFor();
    await d.getByRole("heading", { name: "Received" }).waitFor();
    const track = d.getByRole("link", { name: "Track my donation" });
    assert(
      (await track.getAttribute("href")).endsWith(
        await receipt.locator(".code").textContent(),
      ),
    );
    await shot(d, "received");
    await dwell(3200);
    await mark(c, 2);
    await mark(d, 3);
    console.log(
      "PASS donor area search, donor geolocation, one blanket, coordinated intake, QR receipt and matching donor code",
    );
    await btn(receipt, "Close").click();
    const pickup = a
      .locator(".pickups .card")
      .filter({ has: a.locator("h3").filter({ hasText: /^1 blanket$/ }) })
      .first();
    await shot(a, "offer-pickup");
    await btn(pickup, "Claim pickup").click();
    await btn(a, "Confirm pickup").waitFor();
    await a.getByText(/Going solo/).click();
    await a.locator('select[name="partner"]').selectOption("Meera");
    await mark(a, 1);
    await dwell(1700);
    await btn(a, "Invite partner").click();
    await m.getByText(/Aarav invited you/).click();
    await btn(m, "Join run").waitFor();
    await btn(m, "Join run").scrollIntoViewIfNeeded();
    await mark(m, 1);
    await dwell(1800);
    await btn(m, "Join run").click();
    await m
      .getByLabel("Team message")
      .fill("Meet at the hub? I can help carry.");
    await btn(m, "Send message").click();
    await a.getByText("Meet at the hub? I can help carry.").waitFor();
    await a.getByLabel("Team message").fill("Yes, see you at Karol Bagh.");
    await btn(a, "Send message").click();
    await m.getByText("Yes, see you at Karol Bagh.").waitFor();
    assert.equal(await btn(m, "Confirm pickup").count(), 0);
    await shot(m, "partner");
    await m.getByText("Call a teammate").click();
    await m.getByLabel("Teammate number").fill("2025550142");
    assert.equal(
      await m
        .getByRole("link", { name: "Call", exact: true })
        .getAttribute("href"),
      "tel:2025550142",
    );
    await m.getByText("Call a teammate").click();
    await btn(a, "Confirm pickup").click();
    await btn(m, "Plan road route").waitFor();
    await mark(a, 2);
    await mark(m, 2);
    await m.getByText("In transit", { exact: true }).first().waitFor();
    if (live) {
      await btn(m, "Plan road route").click();
      await m.getByText(/min by car/).waitFor();
      await m.locator(".streetMap img.leaflet-tile-loaded").first().waitFor();
      await m
        .locator(".streetMap")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      console.log(
        "PASS live Amazon route and street tiles",
        await m.getByText(/min by car/).textContent(),
      );
      await dwell(1700);
      await shot(m, "roads");
    }
    await a
      .getByText("Meet at the hub? I can help carry.")
      .scrollIntoViewIfNeeded();
    await mark(a, 3);
    await mark(m, 3);
    await dwell(4300);
    await mark(a, 4);
    await mark(m, 4);
    await a.route("**/api/route?**", (r) => r.abort());
    await btn(a, "Plan road route").click();
    await a.getByText("Road route unavailable. Open Google Maps for directions.").waitFor();
    assert(
      (
        await a.getByRole("link", { name: "Google Maps", exact: true }).getAttribute("href")
      ).includes("destination="),
    );
    console.log(
      "PASS run invitation, partner acceptance, chat, dial link, sole carrier controls and unavailable router fallback",
    );
    await btn(a, "Share live location").click();
    const link = await a.getByLabel("Private location link").inputValue();
    const follower = await tab();
    await follower.goto(link);
    await follower.getByText("28.65112, 77.19034").waitFor();
    await btn(follower, "Show on street map").click();
    await follower.locator(".streetPin").waitFor();
    await a
      .context()
      .setGeolocation({
        latitude: 28.65172,
        longitude: 77.19119,
        accuracy: 10,
      });
    await follower.getByText("28.65172, 77.19119").waitFor({ timeout: 30000 });
    await btn(a, "Stop sharing").click();
    await follower.getByText(/No recent position/).waitFor();
    console.log(
      "PASS two simulated GPS fixes decrypted across browsers, then explicit revocation",
    );
    const h = await tab();
    await login(h, "Shelter", "Paharganj Shelter");
    await btn(h, "Confirm receipt · 1").click();
    await a.getByText(/Receipt · 1 delivered/).waitFor();
    await m
      .getByText("Meet at the hub? I can help carry.")
      .waitFor({ state: "detached" });
    await track.click();
    await d.getByRole("heading", { name: /Delivered/ }).waitFor();
    for (const p of [a, m, d, c]) {
      await p.setViewportSize({ width: 360, height: 820 });
      await fits(p);
    }
    await d.goto(base + "/?give");
    await d.context().clearPermissions();
    await btn(d, "Find nearest point on this device").click();
    await d.getByText(/Location unavailable/).waitFor();
    await d.getByRole("checkbox").waitFor();
    await fits(d);
    await shot(d, "give-mobile");
    console.log(
      "PASS one blanket delivered and tracked, chat closed, 360px layouts",
    );
    assert.deepEqual(errors, []);
  } catch (e) {
    await Promise.all(
      tabs.map(({ p, name }) => shot(p, "failure-" + (name || "guest"))),
    );
    throw e;
  } finally {
    await Promise.all(
      tabs.map(async ({ p, context, name }) => {
        const v = p.video();
        await context.close();
        if (v && name) await v.saveAs(film + "/" + name + ".webm");
      }),
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
