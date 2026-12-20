const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
const errors = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
const dialog = (p) => p.getByRole("dialog", { name: "Messages" });
const message = (p, text) =>
  dialog(p).locator("article").getByText(text, { exact: true });
async function phone(browser, name, entry, width) {
  const p = await browser.newPage({
    viewport: { width, height: width === 360 ? 680 : 820 },
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation", "microphone"],
    geolocation: { latitude: 28.651, longitude: 77.19, accuracy: 10 },
  });
  p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(base + entry);
  const d = p.getByRole("dialog");
  await d.getByText("local stand-in").waitFor();
  await button(d, "Volunteer").click();
  await button(d, name).click();
  await d
    .getByLabel("Password", { exact: true })
    .fill(process.env.DEMO_PASSWORD || "blanket2026");
  await button(d, "Sign in as " + name).click();
  return p;
}
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready);
  assert(
    await p.evaluate(() =>
      [
        ...document.querySelectorAll(".msgEntry button,.msgEntry textarea"),
      ].every((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.width >= 44 &&
          rect.height >= 44 &&
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight &&
          el.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          )
        );
      }),
    ),
    name + " composer controls must be reachable",
  );
  assert(
    await p.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          ".msgDialog[open],.msgLog,.msgList,.msgCompose",
        ),
      ].every((el) => el.scrollWidth <= el.clientWidth + 1),
    ),
    name + " overflow",
  );
  if (process.env.CAPTURE) {
    fs.mkdirSync(process.env.CAPTURE, { recursive: true });
    await p.screenshot({ path: process.env.CAPTURE + "/" + name + ".png" });
  }
}
async function send(p, text) {
  const d = dialog(p);
  const draft = d.getByLabel("Message", { exact: true });
  await draft.fill(text);
  await button(d, "Send message").click();
  await message(p, text).waitFor();
  assert.equal(await draft.inputValue(), "");
}
async function run(browser) {
  const a = await phone(browser, "Aarav", "/?groups", 414);
  await button(a, "Start a relief group").click();
  await a.getByLabel("Group name").fill("Winter Dispatch");
  await button(a, "Create group").click();
  await a.getByText("Set up your places", { exact: true }).waitFor();
  for (const [addr, name, action] of [
    ["Karol Bagh", "City Desk", "Add collection point"],
    ["Paharganj", "Station Shelter", "Add shelter"],
  ]) {
    await a.getByLabel("Search address").fill(addr);
    await a
      .locator(".placeResults button")
      .filter({ hasText: addr })
      .first()
      .click();
    await a.getByLabel("Place name").fill(name);
    await a.getByLabel("Opening hours").fill("18:00–23:00");
    await button(a, action).click();
  }
  await button(a, "People").click();
  await button(a, "Create invitation").click();
  const link = await a.getByLabel("Invitation link").inputValue();
  const v = await phone(browser, "Meera", new URL(link).search, 360);
  await button(v, "Request access").click();
  await v.locator(".waiting").waitFor();
  assert.equal(await button(v, "Messages").count(), 0);
  await button(
    a.locator(".person").filter({ hasText: "Meera" }),
    "Approve",
  ).click();
  await v
    .locator(".membership")
    .filter({ hasText: "Approved as Volunteer" })
    .waitFor();
  await Promise.all([a, v].map((p) => button(p, "Messages").click()));
  const owner = dialog(a),
    vol = dialog(v);
  await button(owner, "Announcements").click();
  await send(a, "Drop-offs until midnight");
  await button(vol, "Announcements").locator("b").waitFor();
  await shot(v, "messages-inbox");
  await button(vol, "Announcements").click();
  await message(v, "Drop-offs until midnight").waitFor();
  assert.equal(await button(vol, "Send message").count(), 0);
  await button(vol, "Mute").click();
  await button(vol, "Unmute").waitFor();
  for (const d of [owner, vol]) {
    await button(d, "All conversations").click();
    await button(d, "Group chat").click();
  }
  await send(a, "Can anyone meet at City Desk?");
  await message(v, "Can anyone meet at City Desk?").waitFor();
  await button(vol, "Reply").click();
  await button(vol, "Add attachment or mention").click();
  await button(vol, "Mention").click();
  await button(vol, "@Aarav").click();
  await vol
    .getByLabel("Message", { exact: true })
    .pressSequentially("Yes, in 5 minutes.");
  await button(vol, "Send message").click();
  await message(a, "@Aarav Yes, in 5 minutes.").waitFor();
  await owner.locator("blockquote").filter({ hasText: "City Desk" }).waitFor();
  await owner.getByText(/Mentioned you/).waitFor();
  await shot(a, "messages-group");
  await button(vol, "Report message").click();
  await vol.getByText("Report sent to coordinators").waitFor();
  console.log(
    "PASS approvals, unread, announcements, mute, group messages, reply, mention and report",
  );
  for (const [d, name] of [
    [owner, "Meera"],
    [vol, "Aarav"],
  ]) {
    await button(d, "All conversations").click();
    await button(d, "Direct messages").click();
    await button(d, name).click();
  }
  await button(vol, "Add attachment or mention").click();
  await button(vol, "My location").click();
  await vol.getByText(/Share once/).waitFor();
  const png = await v.evaluate(
    () => document.createElement("canvas").toDataURL().split(",")[1],
  );
  await vol.locator("input[type=file]").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await button(vol, "Remove photo").waitFor();
  await send(v, "Meet here");
  await message(a, "Meet here").waitFor();
  await owner.getByAltText("Shared photo").waitFor();
  assert.match(
    await owner
      .getByRole("link", { name: "Open shared pin" })
      .getAttribute("href"),
    /28.651,77.19/,
  );
  await shot(v, "messages-direct");
  await button(vol, "Audio call").click();
  await button(a, "Answer").click();
  for (const page of [a, v]) {
    await page
      .locator(".voiceDialog")
      .getByText("Connected", { exact: true })
      .waitFor();
    await page.waitForFunction(() =>
      document
        .querySelector(".voiceDialog audio")
        ?.srcObject?.getAudioTracks()
        .some((track) => track.readyState === "live"),
    );
  }
  if (process.env.CAPTURE)
    await a.screenshot({ path: process.env.CAPTURE + "/messages-audio.png" });
  await button(v, "Hang up").click();
  await a.locator(".voiceDialog").waitFor({ state: "hidden" });
  console.log(
    "PASS audio call, answer, live remote tracks on both phones and hang up",
  );
  await button(owner, "Block").click();
  await button(owner, "Unblock").waitFor();
  assert.equal(await button(owner, "Send message").count(), 0);
  await button(owner, "Unblock").click();
  await button(owner, "Send message").waitFor();
  await button(owner, "Close messages").click();
  await button(a, "Messages").click();
  await owner.locator("summary").filter({ hasText: "Reports" }).click();
  await owner
    .locator("details")
    .getByText(/City Desk/)
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS direct chat, location pin, compressed photo, block, unblock and coordinator reports on 360px and 414px screens",
  );
}
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--use-fake-device-for-media-stream"],
  });
  try {
    await run(browser);
  } catch (err) {
    for (const ctx of browser.contexts())
      for (const page of ctx.pages()) {
        console.error((await page.locator("body").innerText()).slice(-500));
      }
    throw err;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
