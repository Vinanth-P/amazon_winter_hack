const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const base = process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2])).href
  : "http://127.0.0.1:" + (process.env.PORT || 5178) + "/";
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(6000);
    const errors = [],
      traffic = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (
        r.url().includes("/api/") ||
        (base.startsWith("file:") && /^https?:/.test(r.url()))
      )
        traffic.push(r.url());
    });
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const role = async (name) => {
      await p.locator(".profile").click();
      await click(name);
    };
    const fits = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await p.goto(base + "?compare");
    await p.locator("h1").first().waitFor();
    assert.match(
      await p.locator("h1").first().innerText(),
      /same pickup/i,
      "Comparison missing",
    );
    const score = async () => p.locator(".trialCount").allTextContents();
    assert.deepEqual(await score(), ["3 / 11", "0 / 11", "0 / 11"]);
    await fits();
    const slider = p.getByRole("slider", { name: /message delay/i });
    await slider.press("Home");
    assert.deepEqual(await score(), ["0 / 11", "0 / 11", "0 / 11"]);
    await slider.press("End");
    assert.deepEqual(await score(), ["10 / 11", "0 / 11", "0 / 11"]);
    await p.goto(base + "?practice");
    await click("Start practice");
    await p
      .locator(".card")
      .filter({ hasText: "10 blankets" })
      .getByText("Claim pickup")
      .click();
    await click("Confirm pickup");
    await p
      .getByText(/6 in custody/)
      .first()
      .waitFor();
    await p
      .getByText(/6 still needed/)
      .first()
      .waitFor();
    await click("Accept new route");
    for (const [site, q] of [
      ["Paharganj Shelter", 4],
      ["Yamuna Night Shelter", 6],
    ]) {
      await role(site);
      await click("Confirm receipt · " + q);
    }
    await role("Aarav");
    await click("My runs");
    await p.getByText(/10 delivered · 2 shelters/).waitFor();
    const downloading = p.waitForEvent("download");
    await click("Save timings");
    const record = JSON.parse(
      await fs.readFile(await (await downloading).path(), "utf8"),
    );
    assert.deepEqual(
      record.steps.map((s) => s.action),
      ["claim", "pickup", "reroute", "deliver", "deliver"],
    );
    assert(
      record.steps.every(
        (s, i) => s.ms >= 0 && (!i || s.ms >= record.steps[i - 1].ms),
      ),
    );
    assert.deepEqual(record.received, [4, 6]);
    await fits();
    await p.reload();
    await p.getByRole("button", { name: "Start practice" }).waitFor();
    assert.deepEqual(traffic, []);
    assert.deepEqual(errors, []);
    console.log(
      "PASS comparison thresholds and coordinator approval, practice 10 → 4 + 6, timing export, clean reload and no backend traffic",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
