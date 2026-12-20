const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const url = "http://127.0.0.1:" + (process.env.PORT || 5178);
const route = require("../fixtures/location.json").calls.find((c) => c.op === "routes").output.Routes[0].Legs[0].Geometry.LineString;
const btn = (p, name) => p.getByRole("button", { name, exact: true });
async function sign(p, group, name) {
  await p.goto(url + "/?signin");
  const dialog = p.getByRole("dialog");
  await dialog.getByText("local stand-in").waitFor();
  await btn(dialog, group).click();
  await btn(dialog, name).click();
  await dialog.getByLabel("Password", {exact:true}).fill(process.env.DEMO_PASSWORD || "blanket2026");
  await btn(dialog, "Sign in as " + name).click();
  await p.locator(".profile").waitFor();
}

async function exercise(browser) {
  const p = await browser.newPage({viewport:{width:390,height:660}, isMobile:true, hasTouch:true});
  p.setDefaultTimeout(15000);
  const c = await browser.newPage();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  let sends = 0;
  p.on("request", r => {
    if (r.url().includes("/api/positions/") && r.method() === "POST" && !r.postDataJSON()?.stop) sends++;
  });
  await c.addInitScript(() => { window.confirm = () => true; });
  await sign(c, "Coordinator", "Ananya Singh");
  await c.locator(".profile").click();
  await btn(c, "Reset local demo").click();
  await c.getByText(/Demo reset/).waitFor();
  await c.close();
  await p.addInitScript(() => {
    let serial = 0;
    window.spoken = [];
    Object.defineProperty(window, "speechSynthesis", { value: {
      speak(u) { window.spoken.push([u.lang, u.text]); },
      cancel() {},
    }});
    const watches = new Map();
    window.hasWatch = () => watches.size > 0;
    window.hiddenForTest = (hidden) => {
      Object.defineProperty(document, "hidden", {value:hidden, configurable:true});
      document.dispatchEvent(new Event("visibilitychange"));
    };
    Object.defineProperty(navigator, "geolocation", { value: {
      watchPosition(fn) { watches.set(++serial, fn); return serial; },
      clearWatch(id) { watches.delete(id); },
      getCurrentPosition() {},
    }});
    window.fix = ([longitude, latitude], timestamp, accuracy = 10) => {
      for (const fn of watches.values()) fn({timestamp, coords:{longitude, latitude, accuracy, heading:94}});
    };
    window.move = async ({point, time}) => {
      const dot = () => document.querySelector(".meDot")?.style.transform;
      const prev = dot();
      const start = performance.now();
      window.fix(point, time);
      do {
        await new Promise(requestAnimationFrame);
        if (dot() && dot() !== prev) return performance.now() - start;
      } while(performance.now() - start < 2500);
      throw Error("GPS marker did not move");
    };
  });
  await sign(p, "Volunteer", "Aarav");
  await p.locator(".card").filter({hasText:"Karol Bagh Hub"}).filter({hasText:"10 blankets"}).getByText("Claim pickup").click();
  await btn(p,"Confirm pickup").click();

  await p.waitForFunction(() => window.hasWatch());
  await p.locator(".rideTiles[data-map=ready]").waitFor();
  await p.locator(".routeText b").waitFor();
  assert.equal(await p.getByRole("link",{name:"Navigate in Google Maps"}).count(),0);
  await btn(p, "Stop GPS").waitFor();
  await p.locator(".riderTabs").getByText("Inventory").click();
  await p.locator(".gpsBanner").waitFor();
  assert(await p.evaluate(() => window.hasWatch()));
  await btn(p, "GPS on · View run").click();
  await p.locator(".routeText b").waitFor();
  await p.evaluate(point => window.fix(point, Date.now(), 300), route[0]);
  assert.equal(await p.locator(".meDot").count(),0);
  const times = [];
  let mins = Infinity;
  const at = Date.now();
  for(let i=0;i<20;i++) {
    const point=route[Math.floor(i * (route.length - 1) / 21)];
    const time = at + i * 35000;
    times.push(await p.evaluate(opts => window.move(opts),{point,time}));
    const text = await p.locator(".routeText b").innerText();
    const n = Number(text.match(/(\d+) min/)?.[1]);
    assert(n <= mins + 2,text);
    mins=n;
    if(i===0) {
      await p.locator(".meDot[data-heading]").waitFor();
      await p.locator(".turnGuide").getByText(/Turn left/).waitFor();
      await btn(p,"Voice on").click();
      await btn(p,"Repeat instruction").click();
      const calls = await p.evaluate(() => window.spoken);
      assert.equal(calls.length, 2);
      assert.equal(calls[0][0], "en-IN");
      assert.match(calls[0][1], /Turn left.*Saraswati Marg/);
      assert.deepEqual(calls[0], calls[1]);
      await p.waitForTimeout(600);
      await p.mouse.move(145,296);
      await p.mouse.down();
      await p.mouse.move(230,320,{steps:10});
      await p.mouse.up();
      await btn(p,"Recenter").click();
      await p.waitForTimeout(500);
    }
    if (i===8 && process.env.CAPTURE) await p.screenshot({path:process.env.CAPTURE+"/ride.png"});
    await p.waitForTimeout(460);
  }
  const sorted = times.slice().sort((a,b) => a-b);
  const speech = await p.evaluate(() => window.spoken.map(s=>s[1]));
  assert(speech.some(x=>x.includes("Turn right")));
  assert(speech.some(x=>x.includes("roundabout")));
  await btn(p,"Mute").click();
  console.log("PASS next turn, browser speech requests, repeat, roundabout and mute");
  console.log("GPS marker p95 over 20 simulated fixes", Math.round(sorted[18]), "ms");
  assert(sorted[18]<300);
  assert(sends>0);
  await p.evaluate(t => window.fix([77.21575,28.644], t),at+20*35000);
  await p.waitForTimeout(450);
  assert.equal(await p.locator(".arrivedHere").count(),0);
  const arrived = Date.now();
  await p.evaluate(t => window.fix([77.216,28.644], t),at+21*35000);
  await p.locator(".arrivedHere").getByText(/Paharganj Shelter/).waitFor({timeout:5000});
  assert.equal(await p.evaluate(() => window.spoken.length), speech.length);
  console.log("PASS two nearby fixes show arrival after", Date.now()-arrived, "ms, handoff remains manual");
  if(process.env.CAPTURE) await p.screenshot({path:process.env.CAPTURE+"/arrival.png"});
  await btn(p, "Stop GPS").click();
  await p.waitForFunction(() => !window.hasWatch());
  await p.locator(".meDot").waitFor({state:"detached"});
  await btn(p, "Start GPS").click();
  await p.waitForFunction(() => window.hasWatch());
  await p.evaluate(point => window.fix(point, Date.now()),route[0]);
  await btn(p,"Share trip").click();
  await p.getByLabel("Live trip link").waitFor();
  await p.waitForTimeout(1000);
  assert(sends>0);
  await p.evaluate(() => window.hiddenForTest(true));
  await p.waitForFunction(() => !window.hasWatch());
  const paused = sends;
  await p.waitForTimeout(4500);
  assert.equal(sends,paused);
  const start = Date.now();
  await p.evaluate(() => window.hiddenForTest(false));
  await p.waitForFunction(() => window.hasWatch());
  const resumed = p.waitForResponse(r=>r.url().includes("/api/positions/") && r.request().method()==="POST" && r.ok() && !r.request().postDataJSON()?.stop,{timeout:9500});
  await p.evaluate(point => window.fix(point, Date.now()),route[1]);
  await resumed;
  assert(Date.now()-start<10000);
  console.log("PASS tracking paused while hidden and shared again in",Date.now()-start,"ms");
  await btn(p,"Stop sharing").click();
  assert.deepEqual(errors,[]);
}
(async () => {
  const browser=await chromium.launch({channel:"chrome"});
  try { await exercise(browser); }
  catch (error) {
    const p=browser.contexts()[0]?.pages()[0];
    if(p) console.error((await p.locator("body").innerText()).slice(0,520));
    throw error;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
