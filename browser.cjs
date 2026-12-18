const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
  const post = async (path, data) => {
    const response = await fetch(base + "/api" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, op: crypto.randomUUID() }),
    });
    assert(response.ok, await response.text());
  };
  const reset = () => post("/reset", { role: "Coordinator" });
  await reset();
  const errors = [];
  const browser = await chromium.launch({ channel: "chrome" }),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pages = await Promise.all(
    [1440, 720, 720, 720, 390].map(async (width) => {
      let p = await browser.newPage({ viewport: { width, height: 840 } });
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base);
      await p.waitForSelector(".brand");
      return p;
    }),
  );
  let [c, v, w, h, m] = pages;
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  async function role(p, name) {
    await p.locator(".profile").click();
    await btn(p, name).click();
  }
  async function shot(p, num) {
    await sleep(250);
    if (process.env.CAPTURE)
      await p.screenshot({ path: process.env.CAPTURE + "/" + num + ".png" });
  }
  async function pair(n, a = v, b = h) {
    await shot(a, n + "a");
    await shot(b, n + "b");
  }
  // Exercise the edge cases before resetting for the recorded race.
  await btn(m, "Inventory").click();
  await m.evaluate(() => document.fonts.ready);
  for (const width of [320, 375, 376, 378, 380, 390, 412]) {
    await m.setViewportSize({ width, height: 840 });
    if (!(await m.locator(".profile .avatar").isVisible()))
      errors.push("Invisible role switcher at " + width);
    const visible = await m
      .locator("tbody tr")
      .first()
      .evaluate((row) => {
        const panel = row.closest("section").getBoundingClientRect();
        return [...row.cells].every((cell) => {
          const box = cell.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.left >= panel.left &&
            box.right <= panel.right &&
            cell.scrollWidth <= cell.clientWidth + 1
          );
        });
      });
    if (!visible) errors.push("Clipped inventory at " + width);
  }
  await m.setViewportSize({ width: 390, height: 840 });
  await shot(m, "phone-inventory");
  await btn(m, "Dispatch").click();
  await btn(c, "Runs").click();
  await btn(c, "Receipts").click();
  if (!(await c.getByText(/40 delivered · 1 shelter\b/).count()))
    errors.push("Single-shelter receipt uses plural");
  await btn(c, "Dispatch").click();
  await v.locator(".profile").click();
  const names = await v
    .getByRole("dialog")
    .getByRole("button")
    .allTextContents();
  for (const volunteer of ["Kavya", "Dev", "Riya", "Kabir", "Asha"])
    if (!names.includes(volunteer))
      errors.push("Missing volunteer " + volunteer);
  await btn(v, "Close").click();
  assert.deepEqual(errors, []);
  await role(h, "Gole Market Home");
  await h
    .locator(".request")
    .filter({ hasText: "12 outstanding" })
    .getByText("Edit request")
    .click();
  await h.locator("[name=q]").fill("6");
  await btn(h, "Save changes").click();
  await role(v, "Riya");
  await btn(v, "My runs").click();
  await btn(v, "Accept new route").click();
  await v.getByText("Paharganj Shelter", { exact: true }).waitFor();
  await reset();
  await post("/bundles/b0/claim", {
    role: "Volunteer",
    who: "Aarav",
    need: "n0",
  });
  await c.locator("tr").filter({ hasText: "Aarav" }).click();
  await c.getByRole("dialog", { name: "Run details" }).waitFor();
  const refreshed = c.waitForResponse(
    async (r) =>
      r.url() === base + "/api/board" &&
      !(await r.json()).runs.some((run) => run.who === "Aarav"),
  );
  await reset();
  await refreshed;
  await c.getByRole("dialog").waitFor({ state: "hidden", timeout: 5000 });
  assert(await btn(c, "Inventory").isVisible(), "Reset blanked dispatch");
  await c.getByRole("status").filter({ hasText: "no longer" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS mobile inventory, profiles, receipt grammar, seeded reroute and cross-session reset",
  );
  await Promise.all(
    pages.map(async (p) => {
      await p.reload();
      await p.locator(".brand").waitFor();
      await p.evaluate(() => window.scrollTo(0, 0));
    }),
  );
  await role(v, "Aarav");
  await role(w, "Meera");
  await role(h, "Paharganj Shelter");
  await shot(c, "board");
  await shot(m, "mobile");
  assert.equal(await m.evaluate(() => document.body.scrollWidth), 390);
  await btn(c, "Inventory").click();
  await shot(c, "inventory");
  await btn(c, "Dispatch").click();
  const target = (p) =>
    p
      .locator(".card")
      .filter({ hasText: "Karol Bagh Hub" })
      .filter({ hasText: "10 blankets" })
      .getByText("Claim pickup");
  await pair("before", v, w);
  await Promise.all([target(v).click(), target(w).click()]);
  await Promise.all([v.waitForSelector(".toast"), w.waitForSelector(".toast")]);
  await Promise.any([v, w].map((p) => btn(p, "Confirm pickup").waitFor()));
  if (await btn(w, "Confirm pickup").count()) {
    [v, w] = [w, v];
  }
  console.log(
    await v.locator(".toast").innerText(),
    await w.locator(".toast").innerText(),
  );
  await pair("race", v, w);
  assert.equal(await btn(v, "Confirm pickup").count(), 1);
  assert.equal(await btn(w, "Confirm pickup").count(), 0);
  assert.match(await w.locator(".toast").innerText(), /Already claimed/);
  await btn(v, "Confirm pickup").click();
  await h.getByText("Confirm receipt · 10").waitFor({ timeout: 3000 });
  await m
    .locator(".metric")
    .filter({ hasText: "46 items" })
    .waitFor({ timeout: 3000 });
  await pair("pickup");
  await h
    .locator(".card")
    .filter({ hasText: "10 outstanding" })
    .getByText("Edit request")
    .click();
  await h.locator("[name=q]").fill("4");
  await pair("edit");
  const start = Date.now();
  await btn(h, "Save changes").click();
  await btn(v, "Accept new route").waitFor({ timeout: 3000 });
  console.log("redistribution visible in", Date.now() - start, "ms");
  await pair("change");
  await btn(v, "Accept new route").click();
  await v.getByText("Yamuna Night Shelter", { exact: true }).waitFor();
  await h.getByText("Yamuna Night Shelter", { exact: true }).waitFor();
  if (process.env.CAPTURE)
    await h.locator(".toast").waitFor({ state: "hidden" });
  await pair("route");
  await h.context().setOffline(true);
  await h.getByText(/Offline ·/).waitFor();
  assert(await btn(h, "Confirm receipt · 4").isDisabled());
  await shot(h, "offline");
  await h.context().setOffline(false);
  await btn(h, "Confirm receipt · 4").click();
  await v.getByText(/4 received/).waitFor();
  await pair("first");
  await role(h, "Yamuna Night Shelter");
  await shot(h, "yamuna");
  await btn(h, "Confirm receipt · 6").click();
  await v.getByText(/6 received/).waitFor();
  await v.getByText(/10 delivered · 2 shelters/).waitFor();
  await pair("last");
  await c
    .locator(".metric")
    .filter({ hasText: "50 items" })
    .waitFor({ timeout: 3000 });
  await shot(c, "final");
  await btn(c, "Inventory").click();
  assert.deepEqual(
    await c.locator("tbody tr").last().locator("td").allTextContents(),
    ["All items", "118", "26", "36", "50", "230"],
  );
  await shot(c, "audit");
  assert.deepEqual(errors, []);
  await browser.close();
  console.log("UI PASS");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
