const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
  const reset = () =>
    fetch(base + "/api/reset", {
      method: "POST",
      body: JSON.stringify({ role: "Coordinator", op: crypto.randomUUID() }),
    });
  assert((await reset()).ok);
  const browser = await chromium.launch({ channel: "chrome" }),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pages = await Promise.all(
    [1440, 720, 720, 720, 390].map(async (width) => {
      let p = await browser.newPage({ viewport: { width, height: 840 } });
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => console.error(e));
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
  if (await w.getByText("Confirm pickup").count()) {
    [v, w] = [w, v];
    console.log("Meera wins");
  }
  console.log(
    await v.locator(".toast").innerText(),
    await w.locator(".toast").innerText(),
  );
  await pair("race", v, w);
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
  await pair("route");
  await h.context().setOffline(true);
  await h.getByText(/Offline ·/).waitFor();
  assert(await btn(h, "Confirm receipt · 4").isDisabled());
  await h.context().setOffline(false);
  await btn(h, "Confirm receipt · 4").click();
  await v.getByText(/4 received/).waitFor();
  await pair("first");
  await role(h, "Yamuna Night Shelter");
  await btn(h, "Confirm receipt · 6").click();
  await v.getByText(/6 received/).waitFor();
  await pair("last");
  await c
    .locator(".metric")
    .filter({ hasText: "50 items" })
    .waitFor({ timeout: 3000 });
  await shot(c, "final");
  await btn(c, "Inventory").click();
  await shot(c, "audit");
  await browser.close();
  console.log("UI PASS");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
