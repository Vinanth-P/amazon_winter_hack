const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  { clientId } = require("./cognito.json");
(async () => {
  const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
  // Sign-in goes to the local Cognito stand-in started by `npm run dev:local`.
  const idp = process.env.COGNITO_ENDPOINT || "http://127.0.0.1:9229/";
  const password = process.env.DEMO_PASSWORD || "blanket2026";
  const tokens = {};
  async function token(username) {
    if (tokens[username]) return tokens[username];
    const r = await fetch(idp, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: clientId,
        AuthParameters: { USERNAME: username + "@example.com", PASSWORD: password },
      }),
    });
    if (!r.ok) throw new Error(await r.text());
    return (tokens[username] = (await r.json()).AuthenticationResult.IdToken);
  }
  const post = async (path, data, username = "ananya") => {
    const response = await fetch(base + "/api" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (await token(username)),
      },
      body: JSON.stringify({ ...data, op: crypto.randomUUID() }),
    });
    assert(response.ok, await response.text());
  };
  const reset = () => post("/reset", {});
  await reset();
  const errors = [];
  const browser = await chromium.launch({ channel: "chrome" }),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const heading = "Every donated blanket, accounted for.";
  const landing = (p) =>
    p.getByRole("heading", { level: 1, name: heading }).waitFor();
  const pages = await Promise.all(
    [1440, 720, 720, 720, 390].map(async (width) => {
      let p = await browser.newPage({ viewport: { width, height: 840 } });
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base);
      await landing(p);
      return p;
    }),
  );
  let [c, v, w, h, m] = pages;
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const roster = {
    ananya: ["Coordinator", "Ananya Singh"],
    aarav: ["Volunteer", "Aarav"],
    meera: ["Volunteer", "Meera"],
    riya: ["Volunteer", "Riya"],
    paharganj: ["Shelter", "Paharganj Shelter"],
    yamuna: ["Shelter", "Yamuna Night Shelter"],
    "gole-market": ["Shelter", "Gole Market Home"],
  };
  async function openSignIn(p, username) {
    const [group, label] = roster[username];
    if (await p.locator(".profile").count()) {
      await p.locator(".profile").click();
      await btn(p, "Sign out").click();
    }
    await landing(p);
    await btn(p, "Sign in").click();
    const dialog = p.getByRole("dialog", { name: "Sign in" });
    // Never type the demo password into a page that talks to the real pool.
    await dialog.getByText("local stand-in").waitFor();
    await btn(dialog, group).click();
    await btn(dialog, label).click();
    return { dialog, label };
  }
  async function signIn(p, username) {
    const { dialog, label } = await openSignIn(p, username);
    await dialog.getByLabel("Password", { exact: true }).fill(password);
    await btn(dialog, "Sign in as " + label).click();
    await p.locator(".profile").waitFor();
  }
  {
    const { dialog, label } = await openSignIn(c, "ananya");
    await dialog.getByLabel("Password", { exact: true }).fill("not-the-password");
    await btn(dialog, "Sign in as " + label).click();
    await dialog.getByText("Wrong email or password").waitFor();
    await dialog.getByLabel("Password", { exact: true }).fill(password);
    await btn(dialog, "Sign in as " + label).click();
    await c.locator(".profile").waitFor();
  }
  {
    const { dialog } = await openSignIn(v, "riya");
    const names = await dialog.getByRole("button").allTextContents();
    for (const volunteer of ["Kavya", "Dev", "Riya", "Kabir", "Asha"])
      if (!names.includes(volunteer))
        errors.push("Missing volunteer " + volunteer);
    await btn(dialog, "Close").click();
  }
  await c.locator(".profile").click();
  const [another] = await Promise.all([
    c.context().waitForEvent("page"),
    c.getByRole("link", { name: "Open another session" }).click(),
  ]);
  await landing(another);
  await another.close();
  await btn(c, "Close").click();
  await signIn(m, "ananya");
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
  assert.deepEqual(errors, []);
  await signIn(h, "gole-market");
  await h
    .locator(".request")
    .filter({ hasText: "12 outstanding" })
    .getByText("Edit request")
    .click();
  await h.locator("[name=q]").fill("6");
  await btn(h, "Save changes").click();
  await signIn(v, "riya");
  await btn(v, "My runs").click();
  await btn(v, "Accept new route").click();
  await v.locator(".tripSteps").getByText("Paharganj Shelter", { exact: true }).waitFor();
  await reset();
  await post("/bundles/b0/claim", { need: "n0" }, "aarav");
  await c.locator("tr").filter({ hasText: "Aarav" }).click();
  await c.getByRole("dialog", { name: "Run details" }).waitFor();
  const refreshed = c.waitForResponse(
    async (r) =>
      r.url().split("?")[0] === base + "/api/board" &&
      (await r.json()).runs?.every((run) => run.who !== "Aarav") === true,
  );
  await reset();
  await refreshed;
  await c.getByRole("dialog").waitFor({ state: "hidden", timeout: 5000 });
  assert(await btn(c, "Inventory").isVisible(), "Reset blanked dispatch");
  await c.getByRole("status").filter({ hasText: "no longer" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS sign-in, wrong password, mobile inventory, receipt grammar, seeded reroute and cross-session reset",
  );
  await signIn(w, "meera");
  const target = (p) =>
    p
      .locator(".card")
      .filter({ hasText: "Karol Bagh Hub" })
      .filter({ hasText: "10 blankets" })
      .getByText("Claim pickup");
  await target(w).click();
  await btn(w, "Release claim").click();
  await btn(w, "Keep claim").click();
  await btn(w, "Confirm pickup").waitFor();
  await btn(w, "Release claim").click();
  await btn(w, "Confirm release").waitFor();
  const publicBoard = await (await fetch(base + "/api/board")).json();
  assert.equal(publicBoard.bundles.find((b) => b.id === "b0").state, "Reserved");
  await btn(w, "Confirm release").click();
  await w.getByRole("status").filter({ hasText: "Claim released" }).waitFor();
  await btn(w, "Pickups").click();
  await target(w).waitFor();
  console.log("PASS release requires confirmation and can be cancelled");
  await reset();
  await Promise.all(
    pages.map(async (p) => {
      await p.reload();
      await p.locator(".brand, .riderBrand").waitFor();
      await p.evaluate(() => window.scrollTo(0, 0));
    }),
  );
  await signIn(v, "aarav");
  await signIn(h, "paharganj");
  await shot(c, "board");
  await shot(m, "mobile");
  assert.equal(await m.evaluate(() => document.body.scrollWidth), 390);
  await btn(c, "Inventory").click();
  await shot(c, "inventory");
  await btn(c, "Dispatch").click();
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
  // Recorded Amazon answers for Karol Bagh Hub to Paharganj Shelter.
  const [car, scooter] = require("./fixtures/location.json")
    .calls.filter((c) => c.op === "routes")
    .map((c) => "~" + Math.ceil(c.output.Routes[0].Summary.Duration / 60) + " min");
  assert.notEqual(car, scooter);
  const chip = v.locator(".mapDistance");
  await chip.getByText(/Demo route/i).waitFor();
  await chip.getByText(car).waitFor();
  const map = v.locator(".rideTiles[data-map=ready]");
  await map.waitFor();
  const drawn = await map.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const style = performance.getEntriesByType("resource").find((r) => r.name.includes("/v2/styles/Standard/descriptor"));
    const pins = [...el.querySelectorAll(".mapPin")].map((p) => p.getBoundingClientRect());
    return {
      style: style && new URL(style.name).search,
      pins: pins.length,
      inside: pins.filter((r) => r.x + r.width / 2 > box.left && r.x + r.width / 2 < box.right && r.bottom > box.top && r.bottom < box.bottom).length,
    };
  });
  // Fieldwork opens in light mode. Keep coverage for both map styles.
  assert.equal(drawn.style, "?color-scheme=Light&political-view=IND");
  assert(drawn.pins >= 2 && drawn.inside === drawn.pins, JSON.stringify(drawn));
  const darkStyle = v.waitForResponse((response) => {
    const url = new URL(response.url());
    return response.ok() &&
      url.pathname.endsWith("/v2/styles/Standard/descriptor") &&
      url.searchParams.get("color-scheme") === "Dark" &&
      url.searchParams.get("political-view") === "IND";
  });
  await btn(v, "Use dark mode").click();
  await darkStyle;
  await map.waitFor();
  await btn(chip, "Switch to scooter").click();
  await chip.getByText(scooter).waitFor();
  await v.reload();
  await v.locator(".mapDistance").getByText(scooter).waitFor();
  await btn(v.locator(".mapDistance"), "Switch to car").click();
  await chip.getByText(car).waitFor();
  await btn(v, "Confirm pickup").click();
  await h.getByText("Confirm receipt · 10").waitFor({ timeout: 3000 });
  await m
    .locator(".metric")
    .filter({ hasText: "46 items" })
    .waitFor({ timeout: 3000 });
  await pair("pickup");
  const session = () => v.evaluate(() => JSON.parse(sessionStorage.getItem("blanket-session")));
  const before = await session();
  const reconnecting = v.getByText("Reconnecting", { exact: true });
  await v.context().setOffline(true);
  await v.evaluate(() => {
    const s = JSON.parse(sessionStorage.getItem("blanket-session"));
    sessionStorage.setItem("blanket-session", JSON.stringify({ ...s, expires: Date.now() - 1 }));
  });
  await Promise.all([sleep(20_000), reconnecting.waitFor()]);
  assert.equal((await session()).username, before.username);
  assert(await reconnecting.isVisible());
  assert(await btn(v, "I’ve arrived at the shelter").isDisabled());
  await v.context().setOffline(false);
  await reconnecting.waitFor({ state: "hidden" });
  const renewed = await session();
  assert.equal(renewed.username, before.username);
  assert.notEqual(renewed.id, before.id);
  assert(renewed.expires > Date.now());
  console.log("PASS expired session renewed after 20 seconds offline");
  // The carrier is looking at another page when the shelter's need drops.
  await btn(v, "Pickups").click();
  await h
    .locator(".card")
    .filter({ hasText: "10 outstanding" })
    .getByText("Edit request")
    .click();
  await h.locator("[name=q]").fill("4");
  await pair("edit");
  const start = Date.now();
  await btn(h, "Save changes").click();
  await v
    .getByRole("status")
    .filter({
      hasText:
        "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop",
    })
    .waitFor({ timeout: 3000 });
  console.log("route change alert in", Date.now() - start, "ms");
  assert.match(await v.title(), /^● Route changed/);
  await btn(v, "Shelter needs changed · Review your route").click();
  await btn(v, "Accept new route").waitFor();
  assert.doesNotMatch(await v.title(), /^●/);
  await pair("change");
  await btn(v, "Accept new route").click();
  await v.locator(".tripSteps").getByText("Yamuna Night Shelter", { exact: true }).waitFor();
  await h.getByText("Yamuna Night Shelter", { exact: true }).waitFor();
  if (process.env.CAPTURE)
    await h.locator(".toast").waitFor({ state: "hidden" });
  await pair("route");
  await h.context().setOffline(true);
  await h.getByText(/Offline ·/).waitFor();
  assert(await btn(h, "Confirm receipt · 4").isDisabled());
  await shot(h, "offline");
  await h.context().setOffline(false);
  await btn(v, "I’ve arrived at the shelter").click();
  await h.getByText("Volunteer arrived · Check the count").waitFor();
  await btn(h, "Confirm receipt · 4").click();
  await v.getByText(/4 received/).waitFor();
  await pair("first");
  await signIn(h, "yamuna");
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
  // Donors follow a donation by its code, without signing in or seeing names.
  const donor = await browser.newPage({ viewport: { width: 720, height: 840 } });
  donor.on("pageerror", (e) => errors.push(e.message));
  await donor.goto(base);
  // The landing must not claim AWS hosting while it runs on this machine.
  await donor
    .getByText(
      "This demo runs the handler on this computer, with DynamoDB Local.",
    )
    .waitFor({ timeout: 5000 });
  const sample = await donor
    .getByRole("link", { name: /Follow the sample donation/ })
    .getAttribute("href");
  await donor.goto(base + "/" + sample);
  await donor
    .getByRole("heading", {
      level: 1,
      name: "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
    })
    .waitFor();
  assert.equal(
    await donor.locator(".ticket .code").innerText(),
    decodeURIComponent(sample.split("=")[1]),
  );
  await donor.getByText("6 received at Yamuna Night Shelter").first().waitFor();
  const page = await donor.locator("body").innerText();
  for (const name of ["Aarav", "Meera"])
    assert(!page.includes(name), "Tracking page shows a volunteer's name");
  await shot(donor, "tracker");
  await donor.goto(base + "/?track=zzzz zzzz");
  await donor.getByText("No donation found for that code.").waitFor();
  await donor.close();
  // A new donation gets a receipt with a tracking code and QR code.
  await btn(c, "Dispatch").click();
  await btn(c, "Add donation").first().click();
  const form = c.getByRole("dialog", { name: "Add donation" });
  await form.getByLabel("Collection point").selectOption({ label: "Lodhi Road Centre" });
  await form.getByLabel("Bundle quantity").fill("7");
  await btn(form, "Add donation").click();
  const receipt = c.getByRole("dialog", { name: "Donation receipt" });
  await receipt.getByText(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/).waitFor();
  await receipt.getByText("7 blankets at Lodhi Road Centre").waitFor();
  await receipt.locator('img[alt="QR code for the tracking link"]').waitFor();
  await btn(receipt, "Copy link").waitFor();
  await shot(c, "receipt");
  await btn(receipt, "Close").click();
  // Use the same demo code and notifications a local tester sees.
  const email = "new" + Date.now() + "@example.com";
  const joiner = await browser.newPage({ viewport: { width: 390, height: 844 } });
  joiner.on("pageerror", (e) => errors.push(e.message));
  let routes = 0;
  joiner.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/route") routes++;
  });
  await joiner.goto(base + "/?signin");
  await btn(joiner.getByRole("dialog"), "New here? Create account").click();
  const create = joiner.getByRole("dialog", { name: "Create account" });
  await create.getByText("Apply as a volunteer.").waitFor();
  await create.getByText(/No email is sent/).waitFor();
  await create.getByLabel("Name").fill("Nisha");
  await create.getByLabel("Email").fill(email);
  await create.getByLabel("Password", { exact: true }).fill("warm-hands");
  await btn(create, "Create account").click();
  const confirmEmail = joiner.getByRole("dialog", { name: "Confirm email" });
  await confirmEmail.getByText(email, { exact: false }).waitFor();
  const demoCode = confirmEmail.locator(".demoCode code");
  const firstCode = await demoCode.innerText();
  assert.match(firstCode, /^\d{6}$/);
  await btn(confirmEmail, "Resend code").click();
  await joiner.waitForFunction(old => document.querySelector(".demoCode code")?.textContent !== old, firstCode);
  const latest = await demoCode.innerText();
  assert.match(latest, /^\d{6}$/);
  assert.notEqual(firstCode, latest);
  await confirmEmail.getByLabel("6-digit code").fill(latest);
  const submitted = Date.now();
  await btn(confirmEmail, "Confirm email").click();
  await joiner.getByText("Waiting for a coordinator to approve you").waitFor();
  assert.equal(await joiner.getByText("Claim pickup").count(), 0);
  await m.locator(".toast").filter({ hasText: "New application" }).waitFor();
  console.log("Coordinator application alert in", Date.now() - submitted, "ms");
  await m.getByRole("button", { name: /^Needs attention,/ }).click();
  await m.locator(".attention button").filter({ hasText: "Review in People" }).click();
  assert.equal(routes, 0, "No road requests before approval");
  const approvedAt = Date.now();
  await btn(m.locator(".person").filter({ hasText: email }), "Approve").click();
  await joiner.locator(".notice.membership").filter({ hasText: "Approved as Volunteer" }).waitFor();
  console.log("Applicant approval notice in", Date.now() - approvedAt, "ms");
  await joiner.getByText("Claim pickup").first().waitFor({ timeout: 5000 });
  await joiner.getByRole("button", { name: /^Needs attention,/ }).click();
  await joiner.locator(".attention").getByText("Approved as Volunteer").waitFor();
  await joiner.close();
  console.log("PASS demo code, resend, coordinator bell and applicant approval before pickup");
  // A session the API no longer accepts sends the person back to sign in.
  await w.evaluate(() => {
    const s = JSON.parse(sessionStorage.getItem("blanket-session"));
    const [head, body] = s.id.split(".");
    sessionStorage.setItem(
      "blanket-session",
      JSON.stringify({ ...s, id: head + "." + body + ".forged" }),
    );
  });
  const ended = w.getByText("Your session ended. Sign in again.").waitFor();
  await Promise.race([
    ended,
    w.getByText("Claim pickup").first().click({ timeout: 5000 }).catch(() => {}),
  ]);
  await ended;
  await landing(w);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log("UI PASS");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
