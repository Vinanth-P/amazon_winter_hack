const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = (
  process.env.BASE_URL || "http://127.0.0.1:" + (process.env.PORT || 5178)
).replace(/\/$/, "");
const paceMs = Number(process.env.PACE_MS ?? 1200);
const capture = process.env.CAPTURE || "";
const password = process.env.DEMO_PASSWORD || "blanket2026";
const headless = process.env.HEADLESS !== "0";

const route = require("../fixtures/location.json")
  .calls.find((c) => c.op === "routes")
  .output.Routes[0].Legs[0].Geometry.LineString;

const btn = (p, name) => p.getByRole("button", { name, exact: true });
const pause = (ms = paceMs) => new Promise((r) => setTimeout(r, ms));

async function shot(p, name) {
  if (!capture) return;
  fs.mkdirSync(capture, { recursive: true });
  await p.screenshot({ path: path.join(capture, name + ".png") });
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
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + meters(pts[i - 1], pts[i]));
  const total = cum.at(-1);
  const out = [pts[0]];
  for (let i = 1; i <= count; i++) {
    const target = (total * 0.78 * i) / count;
    let idx = cum.findIndex((d) => d >= target);
    if (idx < 0) idx = pts.length - 1;
    out.push(pts[idx]);
  }
  return out;
}

const emails = {
  "Ananya Singh": process.env.DEMO_EMAIL_COORDINATOR || "ananya@example.com",
  Aarav: process.env.DEMO_EMAIL_VOL1 || "aarav@example.com",
  Meera: process.env.DEMO_EMAIL_VOL2 || "meera@example.com",
  "Paharganj Shelter": process.env.DEMO_EMAIL_SHELTER1 || "paharganj@example.com",
  "Yamuna Night Shelter": process.env.DEMO_EMAIL_SHELTER2 || "yamuna@example.com",
};

async function sign(p, group, name) {
  if (await p.locator(".profile").count()) {
    await p.locator(".profile").click();
    await btn(p, "Sign out").click();
  }
  await p.goto(base + "/?signin");
  const dialog = p.getByRole("dialog");
  await dialog.waitFor();
  const isLocal = (await dialog.getByText("local stand-in").count()) > 0;
  if (isLocal) {
    await btn(dialog, group).click();
    await btn(dialog, name).click();
    await dialog.getByLabel("Password", { exact: true }).fill(password);
    await btn(dialog, "Sign in as " + name).click();
  } else {
    await dialog.getByLabel("Email", { exact: true }).fill(emails[name]);
    await dialog.getByLabel("Password", { exact: true }).fill(password);
    await btn(dialog, "Sign in").click();
  }
  await p.locator(".profile").waitFor();
}

async function injectGps(p) {
  await p.addInitScript(() => {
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
}

async function readAllItemsRow(coord, expectedDelivered) {
  await btn(coord, "Inventory").click();
  if (expectedDelivered !== undefined) {
    await coord.waitForFunction(
      (want) => {
        const rows = document.querySelectorAll("tbody tr");
        const last = rows[rows.length - 1];
        if (!last) return false;
        const cells = [...last.querySelectorAll("td")].map((td) => td.textContent.trim());
        return cells[0] === "All items" && Number(cells[4]) === want;
      },
      expectedDelivered,
      { timeout: 6000 },
    );
  }
  const cells = await coord
    .locator("tbody tr")
    .last()
    .locator("td")
    .allTextContents();
  assert.equal(cells[0], "All items", "unexpected ledger row: " + JSON.stringify(cells));
  const [avail, resv, transit, delivered, total] = cells.slice(1).map(Number);
  assert.equal(
    avail + resv + transit + delivered,
    total,
    `ledger mismatch: ${avail}+${resv}+${transit}+${delivered} != ${total}`,
  );
  return { avail, resv, transit, delivered, total };
}

async function runStory(browser) {
  const errors = [];
  const contexts = [];
  const mobile = {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  };

  async function openPage(opts) {
    const ctx = await browser.newContext(opts);
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  }

  try {
    const [coord, volA, volB, shelter, donor] = await Promise.all([
      openPage({ viewport: { width: 1280, height: 800 } }),
      openPage(mobile),
      openPage(mobile),
      openPage(mobile),
      openPage(mobile),
    ]);

    await coord.addInitScript(() => {
      window.confirm = () => true;
    });
    await Promise.all([injectGps(volA), injectGps(volB)]);

    // 0:00 Delhi relief night (reset when on local demo board)
    await sign(coord, "Coordinator", "Ananya Singh");
    await coord.locator(".profile").click();
    if (await btn(coord, "Reset local demo").count()) {
      await btn(coord, "Reset local demo").click();
      await coord.getByText(/Demo reset/).waitFor();
    } else {
      await btn(coord, "Close").click();
    }
    await coord.locator(".map .mapView[data-map=ready]").waitFor();
    await pause();
    await shot(coord, "01-dispatch-night");

    await donor.goto(base);
    const sampleHref = await donor
      .getByRole("link", { name: /Follow the sample donation/ })
      .getAttribute("href");
    assert(sampleHref && sampleHref.includes("?track="), "missing sample track link");

    const donorPayloads = [];
    donor.on("response", async (res) => {
      if (!res.url().includes("/api/track/") || !res.ok()) return;
      try {
        donorPayloads.push(await res.text());
      } catch {}
    });

    await Promise.all([
      sign(volA, "Volunteer", "Aarav"),
      sign(volB, "Volunteer", "Meera"),
      sign(shelter, "Shelter", "Paharganj Shelter"),
      donor.goto(base + "/" + sampleHref),
    ]);

    // 0:15 Two volunteers tap Claim on the same 10 blankets at once
    const pickupBtn = (p) =>
      p
        .locator(".card")
        .filter({ hasText: "Karol Bagh Hub" })
        .filter({ hasText: "10 blankets" })
        .getByText("Claim pickup");

    await Promise.all([pickupBtn(volA).waitFor(), pickupBtn(volB).waitFor()]);
    await Promise.all([pickupBtn(volA).click(), pickupBtn(volB).click()]);
    await Promise.all([volA.waitForSelector(".toast"), volB.waitForSelector(".toast")]);
    await Promise.any([
      btn(volA, "Confirm pickup").waitFor(),
      btn(volB, "Confirm pickup").waitFor(),
    ]);
    let winner = volA;
    let loser = volB;
    if (await btn(volB, "Confirm pickup").count()) {
      winner = volB;
      loser = volA;
    }
    assert.equal(await btn(winner, "Confirm pickup").count(), 1);
    assert.equal(await btn(loser, "Confirm pickup").count(), 0);
    assert.match(await loser.locator(".toast").innerText(), /Already claimed/);
    await pause();
    await shot(winner, "02-race-winner");
    await shot(loser, "02-race-loser");
    console.log("PASS 1/5 simultaneous claim race (1 won, 1 saw Already claimed)");

    // 1:30 + 2:15 Pickup, live GPS movement, coordinator dot, shelter ETA, donor 4-step tracker
    await btn(winner, "Confirm pickup").click();
    await btn(winner, "Start GPS").waitFor();
    await winner.locator(".rideTiles[data-map=ready]").waitFor();
    await winner.locator(".routeText b").waitFor();
    await btn(winner, "Start GPS").click();
    await winner.waitForFunction(() => window.hasWatch());

    const steps = pickSteps(route, 6);
    let simTime = Date.now();
    await winner.evaluate(({ pt, t }) => window.fix(pt, t), {
      pt: steps[0],
      t: simTime,
    });

    const coordDot = coord.locator(".map .liveRunDot").first();
    await coordDot.waitFor({ timeout: 8000 });
    const runId = await coordDot.getAttribute("data-run");
    assert(runId, "missing data-run on coordinator live dot");

    await shelter
      .locator(`.incomingLive[data-run="${runId}"] .incomingEta strong`)
      .waitFor({ timeout: 8000 });
    await donor.locator(".trackStages li.done").nth(2).waitFor({ timeout: 8000 });
    await donor.locator(".trackEta strong").waitFor({ timeout: 10000 });

    for (let i = 1; i < steps.length; i++) {
      simTime += 40000;
      const pt = steps[i];
      await winner.evaluate(({ pt, t }) => window.fix(pt, t), { pt, t: simTime });
      await coord.waitForFunction(
        ({ id, lat, lng }) => {
          const el = document.querySelector(`.map .liveRunDot[data-run="${id}"]`);
          if (!el) return false;
          return (
            Math.abs(Number(el.getAttribute("data-lat")) - Number(lat)) < 0.0005 &&
            Math.abs(Number(el.getAttribute("data-lng")) - Number(lng)) < 0.0005
          );
        },
        { id: runId, lat: pt[1].toFixed(5), lng: pt[0].toFixed(5) },
        { timeout: 6000 },
      );
      await pause(Math.min(paceMs, 400));
    }

    const shelterEta = await shelter
      .locator(`.incomingLive[data-run="${runId}"] .incomingEta strong`)
      .innerText();
    assert.match(shelterEta, /Arriving (in \d+ min|soon)/i);
    const donorEta = (await donor.locator(".trackEta").innerText()).replace(/\s+/g, " ");
    assert(donorPayloads.length > 0, "expected /api/track payloads");
    for (const body of donorPayloads) {
      assert(!body.includes("Aarav") && !body.includes("Meera"), "donor leaked volunteer name");
    }

    await shot(winner, "03-volunteer-gps");
    if (await winner.locator(".volLanguage").count()) {
      await winner.locator(".volLanguage").click();
      await pause(Math.min(paceMs, 500));
      await shot(winner, "03-volunteer-gps-hi");
      await winner.locator(".volLanguage").click();
    }
    await shot(coord, "03-coord-live");
    await shot(shelter, "03-shelter-eta");
    await shot(donor, "03-donor-live");
    console.log(
      `PASS 2/5 live GPS + coordinator dot + shelter (${shelterEta}) + donor (${donorEta})`,
    );

    // 0:35 Shelter cuts need 10 -> 4 mid-route, volunteer alerted and reroutes to Yamuna
    await btn(winner, "Pickups").click();
    await shelter
      .locator(".card")
      .filter({ hasText: "10 outstanding" })
      .getByText("Edit request")
      .click();
    await shelter.locator("[name=q]").fill("4");
    await btn(shelter, "Save changes").click();

    await winner
      .getByRole("status")
      .filter({
        hasText:
          "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop",
      })
      .waitFor({ timeout: 5000 });
    await btn(winner, "Shelter needs changed · Review your route").click();
    await btn(winner, "Accept new route").waitFor();
    await pause();
    await shot(winner, "04-reroute-prompt");

    await btn(winner, "Accept new route").click();
    await winner
      .locator(".tripSteps")
      .getByText("Yamuna Night Shelter", { exact: true })
      .waitFor();
    await shelter.getByText("Yamuna Night Shelter", { exact: true }).waitFor();
    await pause();
    await shot(winner, "04-reroute-yamuna");

    await btn(shelter, "Confirm receipt · 4").click();
    await winner.getByText(/4 received/).waitFor();
    await sign(shelter, "Shelter", "Yamuna Night Shelter");
    await btn(shelter, "Confirm receipt · 6").click();
    await winner.getByText(/10 delivered · 2 shelters/).waitFor();
    await donor
      .getByRole("heading", {
        level: 1,
        name: "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
      })
      .waitFor({ timeout: 8000 });
    assert.equal(await donor.locator(".trackStages li.done").count(), 4);
    await pause();
    await shot(donor, "04-donor-delivered");

    const midLedger = await readAllItemsRow(coord, 50);
    assert.deepEqual(midLedger, {
      avail: 118,
      resv: 26,
      transit: 36,
      delivered: 50,
      total: 230,
    });
    console.log("PASS 3/5 shelter cut 10->4, reroute to Yamuna, delivered 4+6 (ledger 230)");

    // 1:55 Guest street report -> coordinator verify -> volunteer delivery
    const guest = await openPage({
      ...mobile,
      permissions: ["geolocation"],
      geolocation: { latitude: 28.64283, longitude: 77.21934, accuracy: 10 },
    });
    const note = "Flyover pillars near Paharganj side";
    await guest.goto(base + "/?report");
    await guest.getByTestId("report-locate").click();
    await guest.locator("[name=people]").fill("6");
    await guest.locator("[name=note]").fill(note);
    await pause();
    await shot(guest, "05-street-report");
    await guest.getByTestId("report-submit").click();
    await guest.getByTestId("report-sent").waitFor();

    await btn(coord, "Dispatch").click();
    await coord.getByTestId("report-count").first().waitFor();
    await coord.getByTestId("report-open").first().click();
    await coord.getByTestId("street-report").getByText(note, { exact: false }).waitFor();
    await pause();
    await shot(coord, "05-coord-verify");
    await coord.getByTestId("report-verify").first().click();
    await coord.getByTestId("report-count").first().waitFor({ state: "detached" });

    await btn(coord, "Inventory").click();
    await btn(coord, "Add donation").first().click();
    const form = coord.getByRole("dialog", { name: "Add donation" });
    await form.locator("[name=q]").fill("6");
    await btn(form, "Add donation").click();
    const receipt = coord.getByRole("dialog", { name: "Donation receipt" });
    const streetCode = await receipt.locator(".code").innerText();
    await btn(receipt, "Close").click();

    await btn(loser, "Pickups").click();
    const streetCard = loser.locator(".pickups .card").filter({ hasText: /Street spot/ });
    await btn(streetCard, "Claim pickup").first().click();
    await btn(loser, "Confirm pickup").click();
    await btn(loser, "Hand over 6 blankets").waitFor();
    await pause();
    await shot(loser, "06-street-stop");
    await btn(loser, "Hand over 6 blankets").click();
    await btn(loser, "Confirm handoff").click();
    await btn(loser, "Nobody here").waitFor({ state: "detached" });

    const pubBoard = await (await fetch(base + "/api/board")).text();
    assert(!pubBoard.includes(note), "public board leaked street report note");
    const trackText = await (
      await fetch(base + "/api/track/" + encodeURIComponent(streetCode))
    ).text();
    assert(!trackText.includes(note), "donor tracker leaked street report note");
    console.log("PASS 4/5 guest street report -> coordinator verify -> volunteer delivery (6 blankets)");

    // 1:00 / Final ledger exactness check
    const finalLedger = await readAllItemsRow(coord, 56);
    assert.deepEqual(finalLedger, {
      avail: 118,
      resv: 26,
      transit: 36,
      delivered: 56,
      total: 236,
    });
    await pause();
    await shot(coord, "07-final-ledger");
    console.log(
      `PASS 5/5 final ledger exact (${finalLedger.avail} + ${finalLedger.resv} + ${finalLedger.transit} + ${finalLedger.delivered} = ${finalLedger.total})`,
    );

    assert.deepEqual(errors, [], "page errors: " + errors.join("; "));
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless });
  try {
    await runStory(browser);
    console.log("STORY PASS");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
