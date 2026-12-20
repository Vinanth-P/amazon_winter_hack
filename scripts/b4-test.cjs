const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
const capture = process.env.CAPTURE || "";
const route = require("../fixtures/location.json")
  .calls.find((c) => c.op === "routes")
  .output.Routes[0].Legs[0].Geometry.LineString;

const btn = (p, name) => p.getByRole("button", { name, exact: true });

async function sign(p, group, name) {
  await p.goto(base + "/?signin");
  const dialog = p.getByRole("dialog");
  await dialog.getByText("local stand-in").waitFor();
  await btn(dialog, group).click();
  await btn(dialog, name).click();
  await dialog
    .getByLabel("Password", { exact: true })
    .fill(process.env.DEMO_PASSWORD || "blanket2026");
  await btn(dialog, "Sign in as " + name).click();
  await p.locator(".profile").waitFor();
}

async function shot(p, name) {
  if (!capture) return;
  fs.mkdirSync(capture, { recursive: true });
  await p.screenshot({ path: path.join(capture, name + ".png") });
}

async function fits(p, label) {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Horizontal overflow on " + label,
  );
}

function meters([lng1, lat1], [lng2, lat2]) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) *
      Math.cos(lat2 * rad) *
      Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(h, 1)));
}

function pickSteps(pts, count) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + meters(pts[i - 1], pts[i]));
  const total = cum.at(-1);
  const out = [pts[0]];
  for (let i = 1; i <= count; i++) {
    const target = (total * 0.8 * i) / count;
    let idx = cum.findIndex((d) => d >= target);
    if (idx < 0) idx = pts.length - 1;
    out.push(pts[idx]);
  }
  return out;
}

async function exercise(browser) {
  const errors = [];
  const contexts = [];
  async function openPage(opts) {
    const ctx = await browser.newContext(opts);
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  }

  try {
    const mobile = {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    };
    const [coord, vol, shelter, donor] = await Promise.all([
      openPage({ viewport: { width: 1280, height: 800 } }),
      openPage(mobile),
      openPage(mobile),
      openPage(mobile),
    ]);

    await coord.addInitScript(() => {
      window.confirm = () => true;
    });
    await vol.addInitScript(() => {
      let serial = 0;
      const watches = new Map();
      window.hasWatch = () => watches.size > 0;
      Object.defineProperty(navigator, "geolocation", {
        value: {
          watchPosition(fn) {
            watches.set(++serial, fn);
            return serial;
          },
          clearWatch(id) {
            watches.delete(id);
          },
          getCurrentPosition() {},
        },
      });
      window.fix = ([longitude, latitude], timestamp, accuracy = 10, heading = 95) => {
        for (const fn of watches.values())
          fn({ timestamp, coords: { longitude, latitude, accuracy, heading } });
      };
    });

    await sign(coord, "Coordinator", "Ananya Singh");
    await coord.locator(".profile").click();
    await btn(coord, "Reset local demo").click();
    await coord.getByText(/Demo reset/).waitFor();
    await coord.locator(".map .mapView[data-map=ready]").waitFor();

    await donor.goto(base);
    const sampleHref = await donor
      .getByRole("link", { name: /Follow the sample donation/ })
      .getAttribute("href");
    assert(sampleHref && sampleHref.includes("?track="), "missing sample track link");

    const donorResponses = [];
    donor.on("response", async (res) => {
      if (!res.url().includes("/api/track/") || !res.ok()) return;
      try {
        const text = await res.text();
        donorResponses.push({ text, json: JSON.parse(text) });
      } catch {}
    });

    await Promise.all([
      sign(vol, "Volunteer", "Aarav"),
      sign(shelter, "Shelter", "Paharganj Shelter"),
      donor.goto(base + "/" + sampleHref),
    ]);

    await vol
      .locator(".card")
      .filter({ hasText: "Karol Bagh Hub" })
      .filter({ hasText: "10 blankets" })
      .getByText("Claim pickup")
      .click();
    await shelter.locator(".incomingLive").getByText("Pickup claimed").first().waitFor();
    await btn(vol, "Confirm pickup").click();
    await shelter.getByText("Waiting for volunteer GPS").first().waitFor();
    await shelter.locator(".incomingLive .mapView[data-map=ready]").first().waitFor();

    await vol.locator(".rideTiles[data-map=ready]").waitFor();
    await vol.locator(".routeText b").waitFor();

    await btn(vol, "Stop GPS").waitFor();
    await vol.waitForFunction(() => window.hasWatch());

    const steps = pickSteps(route, 10);
    const totalMoveM = Math.round(meters(steps[0], steps.at(-1)));
    const firstLegM = Math.round(meters(steps[0], steps[2]));
    assert(firstLegM >= 300, "expected >= 300 m early move, got " + firstLegM);

    let simTime = Date.now();
    await vol.evaluate(({ pt, t }) => window.fix(pt, t), { pt: steps[0], t: simTime });

    await btn(vol, "Share trip").click();
    const shareLink = await vol.getByLabel("Live trip link").inputValue();
    const shareToken = new URL(shareLink).searchParams.get("follow");
    assert(shareToken && shareToken.length >= 16, "bad share link: " + shareLink);

    const follow = await openPage(mobile);
    await follow.goto(shareLink);

    const coordDot = coord.locator(".map .liveRunDot").first();
    await coordDot.waitFor({ timeout: 8000 });
    const runId = await coordDot.getAttribute("data-run");
    assert(runId, "missing data-run on coordinator dot");

    await shelter.locator(`.incomingLive[data-run="${runId}"] .incomingEta strong`).waitFor({ timeout: 8000 });
    await shelter.locator(`.incomingLive[data-run="${runId}"] .liveRunDot`).waitFor({ timeout: 8000 });
    const initialShelterEta = await shelter
      .locator(`.incomingLive[data-run="${runId}"] .incomingEta strong`)
      .innerText();
    const initialMin = Number(initialShelterEta.match(/(\d+)\s*min/)?.[1]);
    assert(Number.isFinite(initialMin) && initialMin > 0, "bad initial shelter ETA: " + initialShelterEta);

    await follow.locator(`.liveRunDot[data-run="${runId}"]`).waitFor({ timeout: 8000 });
    await follow.getByText(/On the way to Paharganj Shelter/).waitFor();

    await donor.locator(".trackStages li.done").nth(2).waitFor({ timeout: 8000 });
    await donor.locator(".trackMapCard .mapView[data-map=ready]").waitFor({ timeout: 10000 });
    await donor.locator(".trackEta strong").waitFor({ timeout: 10000 });

    await donor.getByText(/Suggested road route/).waitFor();
    await follow.getByText(/Suggested road route/).waitFor();
    assert.equal(await donor.locator(".progressPin").count(), 0);
    const delays = [];
    const postedPoints = [];
    for (let i = 1; i <= 10; i++) {
      const pt = steps[i];
      simTime += 40000;
      const expectedLat = pt[1].toFixed(5);
      const expectedLng = pt[0].toFixed(5);
      postedPoints.push(pt);
      const started = Date.now();
      await vol.evaluate(({ pt, t }) => window.fix(pt, t), { pt, t: simTime });
      await coord.waitForFunction(
        ({ id, lat, lng }) => {
          const el = document.querySelector(`.map .liveRunDot[data-run="${id}"]`);
          if (!el) return false;
          const curLat = Number(el.getAttribute("data-lat"));
          const curLng = Number(el.getAttribute("data-lng"));
          return (
            Math.abs(curLat - Number(lat)) < 0.00025 &&
            Math.abs(curLng - Number(lng)) < 0.00025
          );
        },
        { id: runId, lat: expectedLat, lng: expectedLng },
        { timeout: 6000 },
      );
      const dt = Date.now() - started;
      delays.push(dt);
      assert(dt <= 6000, `Move ${i} took ${dt} ms (> 6000 ms)`);
      if (i < 10) await coord.waitForTimeout(250);
    }

    const sorted = [...delays].sort((a, b) => a - b);
    const p50 = Math.round((sorted[4] + sorted[5]) / 2);
    const p95 = Math.round(sorted[9]);
    console.log(
      `PERF coord delay over 10 moves (${totalMoveM} m): p50=${p50} ms, p95=${p95} ms, all=[${delays.join(",")}]`,
    );
    assert(p95 <= 6000, `p95 ${p95} ms exceeded 6000 ms`);

    await shelter.waitForFunction(
      ({ id, prev }) => {
        const el = document.querySelector(`.incomingLive[data-run="${id}"] .incomingEta strong`);
        if (!el) return false;
        const m = el.textContent.match(/(\d+)\s*min/);
        return (m && Number(m[1]) < prev) || /Arriving soon/i.test(el.textContent);
      },
      { id: runId, prev: initialMin },
      { timeout: 8000 },
    );
    const updatedShelterEta = await shelter
      .locator(`.incomingLive[data-run="${runId}"] .incomingEta strong`)
      .innerText();
    console.log(
      `PASS shelter ETA updated from "${initialShelterEta}" to "${updatedShelterEta}"`,
    );

    await donor.waitForFunction(
      () => {
        const el = document.querySelector(".trackEta span");
        if (!el) return false;
        const m = el.textContent.match(/(\d+)%/);
        return m && Number(m[1]) >= 40;
      },
      null,
      { timeout: 10000 },
    );
    const donorEtaText = await donor.locator(".trackEta").innerText();
    console.log("PASS donor tracking shows progress and ETA:", donorEtaText.replace(/\s+/g, " "));

    await follow.waitForFunction(
      ({ id, lat }) => {
        const el = document.querySelector(`.liveRunDot[data-run="${id}"]`);
        return el && Math.abs(Number(el.getAttribute("data-lat")) - Number(lat)) < 0.0005;
      },
      { id: runId, lat: steps[10][1].toFixed(5) },
      { timeout: 8000 },
    );

    await shot(coord, "b4-coord");
    await shot(shelter, "b4-shelter");
    await shot(donor, "b4-donor");
    await shot(follow, "b4-follow");

    await coord.locator(`.map .liveRunDot[data-run="${runId}"]`).click();
    const runDialog = coord.getByRole("dialog", { name: "Run details" });
    await runDialog.waitFor();
    await runDialog.getByText(/Aarav · 10 blankets/).waitFor();
    await btn(runDialog, "Close").click();
    console.log("PASS tapping coordinator live dot opens run details");

    assert(donorResponses.length >= 2, "expected multiple /api/track responses, got " + donorResponses.length);
    const publicCoords = ["28.651", "77.19", "28.644", "77.216"];
    for (const { text, json } of donorResponses) {
      assert(!text.includes("Aarav"), "donor response leaked volunteer name");
      if (json.tracking) {
        assert.equal(json.tracking.lat, undefined, "donor tracking leaked lat");
        assert.equal(json.tracking.lng, undefined, "donor tracking leaked lng");
        assert.equal(json.tracking.accuracy, undefined, "donor tracking leaked accuracy");
        assert.equal(json.tracking.heading, undefined, "donor tracking leaked heading");
      }
      // The simulated driver follows the fixture road, so the public road itself
      // contains matching points. Verify its entire shape independently.
      if (json.path) {
        assert.deepEqual(Object.keys(json).sort(), ["key", "path"]);
        assert.deepEqual(json.path, route.map(([lng, lat]) => [+lat.toFixed(5), +lng.toFixed(5)]));
        assert.equal(json.key, "28.651,77.19,28.644,77.216");
        continue;
      }
      for (const [lng, lat] of postedPoints) {
        const lat4 = lat.toFixed(4);
        const lng4 = lng.toFixed(4);
        if (!publicCoords.some((c) => lat4.startsWith(c)))
          assert(!text.includes(lat4), `donor response leaked volunteer lat ${lat4}`);
        if (!publicCoords.some((c) => lng4.startsWith(c)))
          assert(!text.includes(lng4), `donor response leaked volunteer lng ${lng4}`);
      }
    }
    console.log(
      `PASS donor privacy verified across ${donorResponses.length} /api/track responses (0 volunteer coords, 0 names)`,
    );

    await fits(vol, "volunteer");
    await fits(shelter, "shelter");
    await fits(donor, "donor");
    await fits(follow, "follow");

    await btn(shelter, "Confirm receipt · 10").click();
    await follow.getByRole("heading", { name: "This trip has ended" }).waitFor({ timeout: 8000 });
    const endedRes = await fetch(base + "/api/follow/" + encodeURIComponent(shareToken));
    assert.equal(endedRes.status, 404, "share token did not return 404 after delivery");
    await coord.locator(`.map .liveRunDot[data-run="${runId}"]`).waitFor({
      state: "detached",
      timeout: 8000,
    });
    await donor.getByRole("heading", { name: /Delivered/ }).waitFor({ timeout: 8000 });
    assert.equal(await donor.locator(".trackStages li.done").count(), 4);
    console.log("PASS delivery ends share token (404), removes live dot and completes donor 4 stages");
    assert.deepEqual(errors, [], "page errors: " + errors.join("; "));
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await exercise(browser);
    console.log("B4 PASS");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
