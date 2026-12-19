const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:" + (process.env.PORT || 5178);
const button = (p, name) => p.getByRole("button", { name, exact: true });
const errors = [];
let browser;
async function phone(name, entry = "/?groups") {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  p.setDefaultTimeout(17000);
  p.on("pageerror", e => errors.push(e.message));
  p.on("dialog", d => d.accept());
  await p.goto(base + entry);
  const d = p.getByRole("dialog");
  await d.getByText("local stand-in").waitFor();
  if (!name) {
    await button(d,"New here? Create account").click();
    await button(d,"Join as a volunteer").click();
    await d.getByLabel("Name").fill("New applicant");
    await d.getByLabel("Email").fill("applicant-" + Date.now() + "@example.com");
    await d.getByLabel("Password",{exact:true}).fill("warm-hands");
    await button(d,"Create account").click();
    const code = await d.locator(".demoCode code").innerText();
    assert.match(code,/^\d{6}$/);
    await d.getByLabel("6-digit code").fill(code);
    await button(d,"Confirm email").click();
    return p;
  }
  await button(d, "Volunteer").click();
  await button(d, name).click();
  await d.getByLabel("Password", {exact:true}).fill(process.env.DEMO_PASSWORD || "blanket2026");
  await button(d, "Sign in as " + name).click();
  return p;
}
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " overflow");
  if (process.env.CAPTURE) await p.screenshot({path: process.env.CAPTURE + "/" + name + ".png"});
}
async function create(owner, name) {
  await button(owner,"Start a relief group").click();
  await owner.getByLabel("Group name").fill(name);
  await shot(owner,"picker");
  await button(owner,"Create group").click();
  await owner.getByText("Set up your places", {exact:true}).waitFor();
  const id = new URL(owner.url()).searchParams.get("group");
  assert.match(id, /^[0-9a-f]{32}$/);
  return id;
}
async function place(p, address, name, action) {
  await p.getByLabel("Search address").fill(address);
  await p.locator(".placeResults button").filter({hasText:address}).first().click();
  await p.getByLabel("Place name").fill(name);
  await p.getByLabel("Opening hours").fill("18:00–23:00");
  await button(p, action).click();
}
async function run() {
  browser = await chromium.launch({channel:"chrome"});
  const owner = await phone("Aarav");
  const group = await create(owner, "Delhi Relief");
  await place(owner,"Karol Bagh","City Desk","Add collection point");
  await place(owner,"Paharganj","Station Shelter","Add shelter");
  await owner.getByRole("heading",{name:"Dispatch board",exact:true}).waitFor();
  await button(owner,"People").click();
  await button(owner,"Create invitation").click();
  await owner.getByAltText("Invitation QR code").waitFor();
  const link = await owner.getByLabel("Invitation link").inputValue();
  const code = await owner.getByLabel("Invitation code").inputValue();
  assert.equal(new URL(link).searchParams.get("invite"),code);
  const guest = await owner.getByRole("link",{name:"Donate",exact:true}).getAttribute("href");
  assert.equal(new URL(guest).searchParams.get("group"), group);
  await shot(owner,"invitation");
  const member = await phone("Aarav", "/?groups&for=give");
  const destination = member.locator(".groupRow").filter({hasText:"Delhi Relief"}).and(member.locator('a[href*="'+group+'"]'));
  await destination.click();
  assert.equal(new URL(member.url()).searchParams.get("group"),group);
  await member.getByText("Give a blanket or jacket",{exact:true}).waitFor();
  await member.context().close();
  console.log("PASS signed-in donation opens the selected group's form");
  const v = await phone("Meera",new URL(link).search);
  await button(v,"Request access").click();
  await v.locator(".waiting").waitFor();
  assert.equal(await button(v,"Claim pickup").count(),0);
  const row = name => owner.locator(".person").filter({hasText:name});
  await button(row("Meera"),"Approve").click();
  await v.locator(".membership").filter({hasText:"Approved as Volunteer"}).waitFor();
  const bell = v.getByRole("button",{name:/^Needs attention,/});
  await bell.click();
  await v.locator("[data-notice=approved]").first().waitFor();
  await shot(v,"notifications");
  await button(v,"Mark all as read").click();
  await v.reload();
  await bell.click();
  await v.locator("[data-notice=approved][data-read=true]").first().waitFor();
  await button(v.getByRole("dialog"),"Close").click();
  console.log("PASS group creation, invitation QR, volunteer approval and persistent read state");
  const h = await phone("Riya");
  await button(h,"Register a shelter").click();
  await h.getByLabel("Invitation code").fill(code);
  await h.getByLabel("Shelter name").fill("Station Shelter");
  await button(h,"Request access").click();
  await button(row("Riya"),"Approve as shelter staff").click();
  await button(h,"New request").waitFor();
  const rejected = await phone(null,new URL(link).search);
  assert.equal(await rejected.getByLabel("Invitation code").inputValue(),code);
  await button(rejected,"Request access").click();
  await button(row("New applicant"),"Reject").click();
  await rejected.locator(".waiting").filter({hasText:/declined/}).waitFor();
  await button(owner,"Revoke all invitations").click();
  await owner.getByText("All invitations revoked.").waitFor();
  await rejected.goto(link);
  await button(rejected,"Request access").click();
  await rejected.getByRole("alert").filter({hasText:/revoked/}).waitFor();
  console.log("PASS shelter approval, rejection and revoked link");
  await button(row("Meera"),"Make coordinator").click();
  await owner.getByLabel("New owner").selectOption({index:1});
  await button(owner,"Transfer ownership").click();
  await owner.getByRole("heading",{name:"Delhi Relief · Unlisted"}).waitFor({state:"detached"});
  await button(owner,"People").click();
  await row("Meera").getByText(/Owner/).waitFor();
  await owner.goto(base+"/?groups");
  const second=await create(owner,"Second Group");
  assert.notEqual(group,second);
  assert.equal((await (await fetch(base+"/api/g/"+second+"/board")).json()).points.length,0);
  assert.equal((await (await fetch(base+"/api/g/"+group+"/board")).json()).points[0].name,"City Desk");
  assert.deepEqual(errors,[]);
  console.log("PASS ownership transfer and independent boards");
}
run().catch(async e=>{
  console.error(e,errors);
  for (const ctx of browser?.contexts()||[]) {
    const p=ctx.pages()[0];
    if(p)console.error((await p.locator("body").innerText()).replace(/[a-f0-9]{32}/g,"[id]").slice(0,450));
  }
  process.exitCode=1;
}).finally(async()=>browser?.close());
