import assert from "node:assert/strict";
import "./priority-test";
import "./dispatch-test";
import { directions, companions } from "./roads";
import { seal, unseal, makeSecret } from "./positions";
import { randomUUID } from "node:crypto";
import {
  account,
  accounts,
  counts,
  get,
  people,
  seed,
  type Board,
} from "./model";
import { apply as engine, expire } from "./engine";
import { pickupPlan, incoming } from "./model";
import {
  family,
  findByCode,
  journey,
  normalizeCode,
  status,
  trackingCode,
} from "./journey";
import { archive, familySlice } from "./api";
import { AuthError, bearer, createVerifier, identityFromClaims } from "./auth";
import { accessClaims, issuer } from "./scripts/cognito-local";
import { point, recorded, reverse, route, suggest, useAsk, type Op } from "./location";
import recordings from "./fixtures/location.json";

const apply: typeof engine = (s, path, x, time) =>
  engine(s, path, x, time, people);
const volunteer = { role: "Volunteer", who: "Aarav" };
const t0 = Date.now();
{
  const s = seed();
  const reserve = (id: string, need: string, op: string, who = "Aarav") =>
    apply(s, "/bundles/" + id + "/claim", { ...volunteer, who, need, op }, t0);
  reserve("b0", "n0", "first");
  assert.throws(
    () => reserve("b1", "n3", "second"),
    { message: "Finish or release your current pickup first." },
  );
  assert.equal(get(s.bundles, "b1").state, "Available");
  apply(s, "/runs/first/release", { ...volunteer, v: 1 }, t0);
  reserve("b0", "n0", "other", "Meera");
  reserve("b1", "n3", "second");
  apply(s, "/runs/second/pickup", { ...volunteer, v: 1 }, t0);
  reserve("b3", "n4", "third");
  assert.equal(get(s.bundles, "b1").state, "In transit");
  assert.equal(get(s.bundles, "b3").state, "Reserved");
  console.log("PASS one reservation per volunteer until release or pickup");
}
{
  const s = seed();
  const claim = { ...volunteer, need: "n0", op: "crew-run" };
  assert.throws(() => engine(s, "/bundles/b0/claim", claim, t0, ["Meera"]));
  engine(s, "/bundles/b0/claim", claim, t0, ["Aarav"]);
  const invite = (partner: string) =>
    engine(s, "/runs/crew-run/team", { ...volunteer, intent: "invite", partner }, t0, ["Aarav", "Meera"]);
  assert.throws(() => invite("Riya"), { message: "Choose another volunteer" });
  invite("Meera");
  assert.equal(get(s.runs, "crew-run").team?.partner, "Meera");
  console.log("PASS claims and partners must be volunteers the caller names");
}
{
  const s = seed();
  apply(s, "/bundles/b0/claim", {...volunteer, need: "n0", op: "arrival-test"}, t0);
  const run = get(s.runs, "arrival-test");
  const step = (action: string, who = volunteer.who, need = "n0") =>
    apply(s, "/runs/arrival-test/" + action, {...volunteer, who, need, v: run.v}, t0);
  assert.throws(() => step("arrive"));
  step("pickup");
  const before = counts(s);
  assert.throws(() => step("arrive", "Meera"));
  assert.throws(() => step("arrive", "Aarav", "n1"));
  step("arrive");
  assert.equal(run.arrivedAtNeed, "n0");
  assert.deepEqual(counts(s), before);
  step("leave");
  assert.equal(run.arrivedAtNeed, undefined);
  step("arrive");
  apply(s, "/requests/n0", {role:"Shelter", who:"s0", q:4, v:get(s.needs,"n0").v}, t0);
  assert.equal(run.arrivedAtNeed, undefined);
  step("arrive");
  apply(s, "/runs/arrival-test/deliver", {role:"Shelter", who:"s0", need:"n0", v:run.v}, t0);
  assert.equal(run.left, 6);
  assert.equal(run.arrivedAtNeed, undefined);
  console.log("PASS arrival preserves custody, clears on changes and requires shelter receipt");
}
{
  const s = seed(),
    plan = pickupPlan(s, get(s.bundles, "b2"));
  assert.deepEqual(plan, { n0: 10, n1: 6 });
  assert.deepEqual(pickupPlan(s, get(s.bundles, "b5")), {});
  const claim = (alloc: Record<string, number>) =>
    apply(s, "/bundles/b2/claim", { ...volunteer, op: "two-stops", alloc }, t0);
  assert.throws(() => claim({ n0: 10, n1: 7 }));
  claim(plan);
  assert.equal(incoming(s, "n1"), 6);
  assert.equal(incoming(s, "n0"), 10);
  apply(s, "/requests/n1", { role: "Shelter", who: "s1", v: 2, q: 3 }, t0 + 1);
  assert.equal(get(s.bundles, "b2").state, "Available");
  assert.equal(incoming(s, "n0"), 0);
  assert.throws(() => claim(plan));
  assert.equal(counts(s)[4], 230);
  apply(
    s,
    "/offers",
    {
      op: "night",
      role: "Donor",
      point: "p0",
      q: 1,
      item: "Blankets",
      window: "Today",
      confirmed: true,
    },
    Date.parse("2026-12-18T18:29:00Z"),
  );
  assert(expire(s, Date.parse("2026-12-18T18:30:00Z")));
  assert.equal(s.offers![0].state, "Expired");
  console.log(
    "PASS multi-shelter pickup, changed capacity, full release and Delhi midnight expiry",
  );
}
{
  const s = seed();
  const url = new URL(directions(s.sites.slice(0, 3), s.points[0]));
  assert.equal(url.searchParams.get("origin"), "28.651,77.19");
  assert.equal(
    url.searchParams.get("waypoints"),
    "28.644,77.216|28.628,77.251",
  );
  assert.equal(url.searchParams.get("destination"), "28.625,77.195");
  assert.equal(companions(s, s.runs[1])[0].name, "Kabir");
  const key = makeSecret(),
    fix = { lat: 28.651, lng: 77.19, accuracy: 10, at: t0 };
  const data = await seal(key, "r1", fix);
  assert(!data.includes("28.651"));
  assert.deepEqual(await unseal(key, "r1", data), fix);
  await assert.rejects(unseal(key, "r2", data));
  await assert.rejects(unseal(makeSecret(), "r1", data));
  console.log(
    "PASS directions, same-stop pairing and encrypted positions",
  );
}

// The 10 → 4 + 6 story from the brief, applied in memory.
function storyBoard(steps = 6) {
  const s = seed();
  const run = (action: string, x: object, time: number) =>
    apply(s, "/runs/run1/" + action, x, time);
  const all = [
    () =>
      apply(
        s,
        "/bundles/b0/claim",
        { ...volunteer, need: "n0", op: "run1" },
        t0 + 1000,
      ),
    () => run("pickup", { ...volunteer, v: 1 }, t0 + 2000),
    () =>
      apply(
        s,
        "/requests/n0",
        { role: "Shelter", who: "s0", q: 4, v: 3 },
        t0 + 3000,
      ),
    () => run("reroute", { ...volunteer, v: 3, add: { n1: 6 } }, t0 + 4000),
    () =>
      run(
        "deliver",
        { role: "Shelter", who: "s0", need: "n0", v: 4 },
        t0 + 5000,
      ),
    () =>
      run(
        "deliver",
        { role: "Shelter", who: "s1", need: "n1", v: 5 },
        t0 + 6000,
      ),
  ];
  all.slice(0, steps).forEach((step) => step());
  return s;
}

{
  const s = storyBoard();
  const log = s.runs[0].log ?? [];
  assert.deepEqual(
    log.map((e) => e.what),
    ["claim", "pickup", "reduce", "reroute", "deliver", "deliver"],
  );
  assert.deepEqual(
    log.map((e) => e.time),
    [1000, 2000, 3000, 4000, 5000, 6000].map((d) => t0 + d),
  );
  assert.equal(log[0].at, "Paharganj Shelter");
  assert.equal(log[1].at, "Karol Bagh Hub");
  assert.deepEqual([log[2].q, log[2].at], [6, "Paharganj Shelter"]);
  assert.deepEqual([log[3].q, log[3].at], [6, "Yamuna Night Shelter"]);
  assert.deepEqual(
    [log[4].q, log[4].at, log[5].q, log[5].at],
    [4, "Paharganj Shelter", 6, "Yamuna Night Shelter"],
  );
  console.log("PASS custody log records the 10 → 4 + 6 story");
}

{
  const s = seed();
  apply(
    s,
    "/donations",
    {
      role: "Coordinator",
      who: "Ananya",
      item: "Blankets",
      point: "p0",
      q: 7,
      op: "gift1",
    },
    t0 + 500,
  );
  assert.equal(s.bundles[0].id, "gift1");
  assert.equal(s.bundles[0].time, t0 + 500);
  assert.equal(s.bundles[0].from, undefined);

  apply(
    s,
    "/bundles/b0/claim",
    { ...volunteer, need: "n0", op: "run1" },
    t0 + 1000,
  );
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(
    s,
    "/requests/n0",
    { role: "Shelter", who: "s0", q: 4, v: 3 },
    t0 + 3000,
  );
  apply(
    s,
    "/requests/n1",
    { role: "Shelter", who: "s1", q: 0, v: 1 },
    t0 + 3500,
  );
  const total = counts(s)[4];
  apply(s, "/runs/run1/return", { ...volunteer, v: 3, op: "back1" }, t0 + 4000);
  const back = s.bundles.find((b) => b.id === "back1")!;
  assert.deepEqual(
    [back.q, back.state, back.from, back.time, back.point],
    [6, "Available", "b0", t0 + 4000, "p0"],
  );
  assert.equal(counts(s)[4], total);
  const last = s.runs[0].log!.at(-1)!;
  assert.deepEqual(
    [last.what, last.q, last.at],
    ["return", 6, "Karol Bagh Hub"],
  );
  console.log("PASS donation and return carry time and origin");
}

{
  const s = seed();
  const claimed = (b: Board) =>
    b.runs.filter((r) => r.log?.[0]?.what === "claim");
  assert.equal(claimed(s).length, s.runs.length);
  assert(s.bundles.every((b) => typeof b.time === "number" && b.time < t0 + 1));
  for (const r of s.runs) {
    const donated = s.bundles.find((b) => b.id === r.b)!.time!;
    assert(
      r.log!.every((e) => e.time > donated),
      "custody after donation",
    );
  }
  assert.deepEqual(
    s.runs.map((r) => r.log!.map((e) => e.what).join(" ")),
    ["claim", "claim", "claim pickup", "claim pickup", "claim pickup deliver"],
  );
  console.log("PASS sample data has donation times and matching custody logs");
}

{
  const s = seed();
  const pattern = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
  const codes = s.bundles.map((b) => trackingCode(b.id));
  assert(
    codes.every((c) => pattern.test(c)),
    codes.join(" "),
  );
  assert.equal(trackingCode("b0"), trackingCode("b0"));
  const many = [
    ...codes,
    ...Array.from({ length: 1000 }, () => trackingCode(randomUUID())),
  ];
  assert(many.every((c) => pattern.test(c)));
  assert.equal(new Set(many).size, many.length);
  console.log("PASS tracking codes are stable and distinct");
}

{
  assert.equal(normalizeCode(" ab-o1 IL "), "AB0111");
  const s = seed();
  const code = trackingCode("b0");
  assert.equal(findByCode(s, code.toLowerCase().replace("-", " "))?.id, "b0");
  assert.equal(
    findByCode(s, code.replace(/0/g, "o").replace(/1/g, "I"))?.id,
    "b0",
  );
  const unknown = "ZZZZ-ZZZZ";
  if (!s.bundles.some((b) => trackingCode(b.id) === unknown))
    assert.equal(findByCode(s, unknown), undefined);
  assert.equal(findByCode(s, ""), undefined);
  console.log("PASS findByCode normalises input");
}

{
  const s = storyBoard();
  const story = journey(s, get(s.bundles, "b0"));
  assert.deepEqual(
    story.map((e) => e.text),
    [
      "Donated at Karol Bagh Hub · 10 blankets",
      "Claimed by a volunteer for Paharganj Shelter",
      "Collected by a volunteer",
      "Paharganj Shelter now needs fewer · 6 waiting for a new stop",
      "6 rerouted to Yamuna Night Shelter",
      "4 received at Paharganj Shelter",
      "6 received at Yamuna Night Shelter",
    ],
  );
  assert.deepEqual(
    story.map((e) => e.kind),
    ["donate", "claim", "pickup", "reduce", "reroute", "deliver", "deliver"],
  );
  assert(!JSON.stringify(story).includes("Aarav"));
  console.log(
    "PASS journey tells the 10 → 4 + 6 story without volunteer names",
  );
}

{
  const s = seed();
  const at = (b: Board) => status(b, get(b.bundles, "b0"));
  assert.equal(at(s), "Waiting for a volunteer");
  assert.equal(at(storyBoard(1)), "Claimed · collection pending");
  assert.equal(at(storyBoard(2)), "On the way to Paharganj Shelter");
  assert.equal(
    at(storyBoard(3)),
    "On the way to Paharganj Shelter · 6 waiting for a new stop",
  );
  assert.equal(
    at(storyBoard(5)),
    "On the way to Yamuna Night Shelter · 4 delivered",
  );
  assert.equal(
    at(storyBoard()),
    "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
  );
  console.log("PASS status lines");
}

{
  const s = seed();
  apply(
    s,
    "/bundles/b0/claim",
    { ...volunteer, need: "n0", op: "run1" },
    t0 + 1000,
  );
  apply(s, "/runs/run1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(
    s,
    "/requests/n0",
    { role: "Shelter", who: "s0", q: 4, v: 3 },
    t0 + 3000,
  );
  apply(
    s,
    "/requests/n1",
    { role: "Shelter", who: "s1", q: 0, v: 1 },
    t0 + 3500,
  );
  apply(
    s,
    "/runs/run1/deliver",
    { role: "Shelter", who: "s0", need: "n0", v: 3 },
    t0 + 4000,
  );
  apply(s, "/runs/run1/return", { ...volunteer, v: 4, op: "back1" }, t0 + 5000);
  const b0 = get(s.bundles, "b0");
  assert.equal(
    status(s, b0),
    "Delivered · 4 to Paharganj Shelter · 6 back in stock at Karol Bagh Hub",
  );
  assert.equal(
    journey(s, b0).at(-1)!.text,
    "6 back in stock at Karol Bagh Hub",
  );
  const back = findByCode(s, trackingCode("back1"))!;
  assert.equal(back.id, "back1");
  assert.deepEqual(journey(s, back), journey(s, b0));
  console.log("PASS returned stock stays on the donor's journey");
}

{
  const s = storyBoard();
  const b0 = get(s.bundles, "b0");
  delete b0.time;
  delete s.runs[0].log;
  const texts = journey(s, b0).map((e) => e.text);
  assert(texts.includes("4 received at Paharganj Shelter"), texts.join(" | "));
  assert.equal(texts[0], "Donated at Karol Bagh Hub · 10 blankets");
  console.log("PASS journey falls back to drops on older boards");
}

{
  assert.equal(accounts.length, 15);
  const names = accounts.map((a) => a.username);
  assert.equal(new Set(names).size, 15);
  assert(names.every((u) => u === u.toLowerCase() && /^[a-z-]+$/.test(u)));
  for (const p of people)
    assert.deepEqual(
      [account(p.toLowerCase())?.who, account(p.toLowerCase())?.role],
      [p, "Volunteer"],
    );
  const sites = seed().sites;
  const shelters = accounts.filter((a) => a.role === "Shelter");
  assert.deepEqual(
    shelters.map((a) => [a.who, a.name]),
    sites.map((x) => [x.id, x.name]),
  );
  assert.deepEqual(
    shelters.map((a) => a.username),
    ["paharganj", "yamuna", "mandir-marg", "nizamuddin", "gole-market"],
  );
  assert.deepEqual(account("ananya"), {
    username: "ananya",
    who: "Ananya",
    role: "Coordinator",
    name: "Ananya Singh",
  });
  assert.equal(account("AARAV")?.who, "Aarav");
  assert.equal(account("nobody"), undefined);
  console.log("PASS roster maps every app identity once");
}

{
  assert.equal(bearer({ Authorization: "Bearer abc.def" }), "abc.def");
  assert.equal(bearer({ authorization: "Bearer abc.def" }), "abc.def");
  assert.equal(bearer({ AUTHORIZATION: "Bearer x" }), "x");
  assert.equal(bearer({ authorization: "abc.def" }), undefined);
  assert.equal(bearer({ authorization: "Bearer " }), undefined);
  assert.equal(bearer({}), undefined);
  assert.equal(bearer(undefined), undefined);
  assert.deepEqual(
    identityFromClaims({ username: "aarav", "cognito:groups": ["Volunteer"] }),
    { username: "aarav", who: "Aarav", role: "Volunteer", name: "Aarav" },
  );
  assert.equal(
    identityFromClaims({ username: "paharganj", "cognito:groups": ["Shelter"] })
      .who,
    "s0",
  );
  for (const claims of [
    { username: "aarav", "cognito:groups": ["Coordinator"] },
    { username: "aarav" },
    { username: "mallory", "cognito:groups": ["Volunteer"] },
    { "cognito:groups": ["Volunteer"] },
  ])
    assert.throws(() => identityFromClaims(claims), AuthError);
  console.log("PASS bearer tokens and Cognito claims map to app identities");
}

{
  const cfg = {
    region: "ap-south-1",
    userPoolId: "ap-south-1_testpool1",
    clientId: "testclient123",
  };
  const keys = issuer();
  const verifier = createVerifier(cfg);
  verifier.cacheJwks(keys.jwks);
  const claims = (over = {}, ttl = 3600) => ({
    ...accessClaims(cfg, "aarav", ["Volunteer"], ttl),
    ...over,
  });
  const good = keys.sign(claims());
  assert.deepEqual(await verifier.verify(good), {
    username: "aarav",
    who: "Aarav",
    role: "Volunteer",
    name: "Aarav",
  });
  const [head, body, sig] = good.split(".");
  const raised = Buffer.from(
    JSON.stringify({
      ...JSON.parse(Buffer.from(body, "base64url").toString()),
      username: "ananya",
      "cognito:groups": ["Coordinator"],
    }),
  ).toString("base64url");
  const impostor = issuer(keys.jwks.keys[0].kid);
  const bad = {
    expired: keys.sign(claims({}, -60)),
    "another app": keys.sign(claims({ client_id: "otherclient" })),
    "ID token": keys.sign(claims({ token_use: "id" })),
    "another pool": keys.sign(
      claims({
        iss: "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_other",
      }),
    ),
    tampered: head + "." + raised + "." + sig,
    "wrong key": impostor.sign(claims()),
    garbage: "not-a-token",
  };
  for (const [why, token] of Object.entries(bad))
    await assert.rejects(verifier.verify(token), AuthError, why);
  console.log("PASS access tokens are verified against the pool's keys");
}

{
  const { handler } = await import("./api");
  const body = JSON.stringify({
    item: "Blankets",
    point: "p0",
    q: 5,
    op: randomUUID(),
  });
  const none = await handler({ path: "/donations", httpMethod: "POST", body });
  assert.equal(none.statusCode, 401);
  assert.deepEqual(JSON.parse(none.body), { error: "Sign in to continue" });
  assert.match(none.headers["Access-Control-Allow-Headers"], /Authorization/);
  const forged = await handler({
    path: "/donations",
    httpMethod: "POST",
    headers: { authorization: "Bearer not-a-token" },
    body,
  });
  assert.equal(forged.statusCode, 401);
  console.log("PASS changes without a valid sign-in get 401");
}

{
  const { needsRenewal } = await import("./session");
  const now = Date.now();
  assert.equal(needsRenewal(now + 59_000, now), true);
  assert.equal(needsRenewal(now + 61_000, now), false);
  assert.equal(needsRenewal(now - 1, now), true);
  console.log("PASS sessions renew within a minute of expiry");
}

{
  const { accessToken, clearSession, loadSession, saveSession, RenewalUnavailable } =
    await import("./session");
  const expired = { username: "aarav", access: "old", refresh: "valid", expires: 0 };
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const originalFetch = globalThis.fetch;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  try {
    for (const failure of [
      async () => { throw new TypeError("offline"); },
      async () => Response.json({ __type: "TooManyRequestsException" }, { status: 400 }),
      async () => Response.json({ __type: "UserNotFoundException" }, { status: 400 }),
    ]) {
      saveSession(expired);
      globalThis.fetch = failure;
      await assert.rejects(accessToken(), RenewalUnavailable);
      assert.deepEqual(loadSession(), expired);
    }
    saveSession(expired);
    globalThis.fetch = async () =>
      Response.json({ __type: "NotAuthorizedException" }, { status: 400 });
    assert.equal(await accessToken(), null);
    assert.equal(loadSession(), null);

    saveSession(expired);
    const accepted = () =>
      Response.json({ AuthenticationResult: { AccessToken: "new", ExpiresIn: 3600 } });
    globalThis.fetch = async () => accepted();
    const pending = accessToken();
    clearSession();
    assert.equal(await pending, null);
    assert.equal(loadSession(), null);
    saveSession(expired);
    assert.equal(await accessToken(), "new");
    assert.equal(loadSession()?.refresh, "valid");
    console.log("PASS temporary renewal failures keep sessions and late replies cannot undo sign-out");
  } finally {
    globalThis.fetch = originalFetch;
    clearSession();
    if (storage) Object.defineProperty(globalThis, "sessionStorage", storage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
}

{
  const { startCognitoLocal } = await import("./scripts/cognito-local");
  const cfg = {
    region: "ap-south-1",
    userPoolId: "ap-south-1_testpool1",
    clientId: "testclient123",
  };
  const local = await startCognitoLocal({
    port: 0,
    password: "pw-for-test",
    cfg,
  });
  const auth = (flow: string, params: object, clientId = cfg.clientId) =>
    fetch("http://127.0.0.1:" + local.port + "/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: flow,
        ClientId: clientId,
        AuthParameters: params,
      }),
    });
  const verifier = createVerifier(cfg);
  verifier.cacheJwks(local.jwks);
  let r = await auth("USER_PASSWORD_AUTH", {
    USERNAME: "Aarav",
    PASSWORD: "pw-for-test",
  });
  assert.equal(r.status, 200);
  const first = (await r.json()).AuthenticationResult;
  assert.equal(first.ExpiresIn, 3600);
  assert.equal((await verifier.verify(first.AccessToken)).who, "Aarav");
  r = await auth("USER_PASSWORD_AUTH", { USERNAME: "aarav", PASSWORD: "nope" });
  assert.deepEqual(
    [r.status, (await r.json()).__type],
    [400, "NotAuthorizedException"],
  );
  r = await auth("USER_PASSWORD_AUTH", {
    USERNAME: "mallory",
    PASSWORD: "pw-for-test",
  });
  assert.deepEqual(
    [r.status, (await r.json()).__type],
    [400, "NotAuthorizedException"],
  );
  r = await auth(
    "USER_PASSWORD_AUTH",
    { USERNAME: "aarav", PASSWORD: "pw-for-test" },
    "other",
  );
  assert.equal(r.status, 400);
  r = await auth("REFRESH_TOKEN_AUTH", { REFRESH_TOKEN: first.RefreshToken });
  const renewed = (await r.json()).AuthenticationResult;
  assert.equal((await verifier.verify(renewed.AccessToken)).username, "aarav");
  assert.equal(renewed.RefreshToken, undefined);
  r = await auth("REFRESH_TOKEN_AUTH", { REFRESH_TOKEN: "made-up" });
  assert.equal(r.status, 400);
  const jwks = await (
    await fetch(
      "http://127.0.0.1:" +
        local.port +
        "/" +
        cfg.userPoolId +
        "/.well-known/jwks.json",
    )
  ).json();
  assert.deepEqual(jwks, local.jwks);
  local.server.close();
  console.log(
    "PASS local Cognito stand-in signs in, renews and refuses wrong passwords",
  );
}

{
  const { emails } = await import("./auth");
  const setup = await import("./scripts/auth-setup");
  const pool = setup.poolInput();
  assert.deepEqual(pool.UsernameAttributes, ["email"]);
  assert.deepEqual(pool.AutoVerifiedAttributes, ["email"]);
  assert(pool.Schema.some((a) => a.Name === "name" && a.Required));
  assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly, false);
  assert.equal(pool.VerificationMessageTemplate.DefaultEmailOption, "CONFIRM_WITH_CODE");
  assert.deepEqual(pool.AccountRecoverySetting.RecoveryMechanisms, [
    { Name: "verified_email", Priority: 1 },
  ]);
  const update: Record<string, unknown> = setup.poolUpdate("pool-1");
  assert.equal(update.UserPoolId, "pool-1");
  for (const fixed of ["PoolName", "UsernameAttributes", "UsernameConfiguration", "Schema"])
    assert(!(fixed in update), fixed + " can't change after creation");
  for (const kept of ["AutoVerifiedAttributes", "AdminCreateUserConfig", "AccountRecoverySetting", "Policies"])
    assert.deepEqual(update[kept], pool[kept as keyof typeof pool], kept + " must not reset");
  const web = setup.clientInput("pool-1");
  assert.equal(web.GenerateSecret, false);
  assert.deepEqual(web.ExplicitAuthFlows, ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]);
  assert.deepEqual([web.RefreshTokenValidity, web.TokenValidityUnits.RefreshToken], [30, "days"]);
  const webUpdate: Record<string, unknown> = setup.clientUpdate("pool-1", "client-1");
  assert.equal(webUpdate.ClientId, "client-1");
  assert.equal(webUpdate.RefreshTokenValidity, 30);
  assert(!("GenerateSecret" in webUpdate));
  assert.deepEqual(setup.inviteInput("pool-1", "lead@example.com"), {
    UserPoolId: "pool-1",
    Username: "lead@example.com",
    DesiredDeliveryMediums: ["EMAIL"],
    UserAttributes: [
      { Name: "email", Value: "lead@example.com" },
      { Name: "email_verified", Value: "true" },
      { Name: "name", Value: "lead" },
    ],
  });
  assert.deepEqual(emails(" Lead@Example.com,\nsecond@example.org  not-an-email\n"), [
    "lead@example.com",
    "second@example.org",
  ]);
  console.log("PASS auth:setup asks for an email pool with sign-up, code checks, email recovery, 30-day sessions and emailed coordinator invites");
}

{
  const { routeChanges, routeMessage } = await import("./alert");
  const before = storyBoard(2); // collected, every item has a stop
  const after = storyBoard(3); // Paharganj cut from 10 to 4
  const changed = routeChanges(before, after, "Aarav");
  assert.deepEqual(
    changed.map((r) => r.id),
    ["run1"],
  );
  assert.equal(routeChanges(before, after, "Meera").length, 0);
  assert.equal(routeChanges(after, after, "Aarav").length, 0);
  assert.equal(routeChanges(null, after, "Aarav").length, 0);
  assert.equal(routeChanges(storyBoard(1), storyBoard(1), "Aarav").length, 0);
  assert.equal(
    routeMessage(before, after, changed[0]),
    "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop",
  );
  console.log(
    "PASS routeChanges flags only the carrier's newly unassigned run",
  );
}

{
  const s = storyBoard();
  s.runs[0].team = {
    partner: "Meera",
    joined: true,
    chat: [{ who: "Aarav", text: "Done", time: t0 + 5500 }],
  };
  s.rev = 12;
  const code = trackingCode("b0");
  const beforeAll = counts(s);
  const beforePerItem = ["Blankets", "Jackets · S", "Jackets · M", "Jackets · L", "Jackets · XL"].map(
    (it) => counts(s, it),
  );
  const early = storyBoard();
  for (const b of early.bundles) b.time = t0;
  for (const r of early.runs) {
    for (const d of r.drops) d.time = t0 + 6000;
    for (const e of r.log ?? []) e.time = t0 + 6000;
  }
  assert.equal(archive(early, t0 + 6000 + 119 * 60000, 120).length, 0);

  get(s.bundles, "b11").time = t0 + 6000 + 60 * 60000;
  for (const d of get(s.runs, "r4").drops) d.time = t0 + 6000 + 60 * 60000;
  for (const e of get(s.runs, "r4").log ?? []) e.time = t0 + 6000 + 60 * 60000;
  const archived = archive(s, t0 + 6000 + 121 * 60000, 120);
  assert.equal(archived.length, 1);
  assert.equal(archived[0].pk, "track#" + code.replace("-", ""));
  assert.equal(findByCode(s, code), undefined);
  assert.deepEqual(counts(s), beforeAll);
  assert.deepEqual(
    ["Blankets", "Jackets · S", "Jackets · M", "Jackets · L", "Jackets · XL"].map(
      (it) => counts(s, it),
    ),
    beforePerItem,
  );
  apply(
    s,
    "/donations",
    { role: "Coordinator", who: "Ananya", item: "Blankets", point: "p0", q: 3, op: "post-arch" },
    t0 + 6000 + 122 * 60000,
  );
  assert.equal(counts(s)[4], beforeAll[4] + 3);

  const slice = archived[0].data;
  const found = findByCode(slice, code)!;
  assert.equal(found.id, "b0");
  assert.equal(
    status(slice, found),
    "Delivered · 4 to Paharganj Shelter, 6 to Yamuna Night Shelter",
  );
  assert(journey(slice, found).some((e) => e.text === "6 received at Yamuna Night Shelter"));
  assert(slice.runs.every((r) => r.who === "" && r.team === undefined));
  assert(!JSON.stringify(slice).includes("Aarav"));
  assert(!JSON.stringify(slice).includes("Meera"));

  const ret = seed();
  for (const b of ret.bundles) b.time = t0;
  for (const r of ret.runs) {
    for (const d of r.drops) d.time = t0;
    for (const e of r.log ?? []) e.time = t0;
  }
  apply(ret, "/bundles/b0/claim", { ...volunteer, need: "n0", op: "ret-r1" }, t0 + 1000);
  apply(ret, "/runs/ret-r1/pickup", { ...volunteer, v: 1 }, t0 + 2000);
  apply(ret, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, t0 + 3000);
  apply(ret, "/requests/n1", { role: "Shelter", who: "s1", q: 0, v: 1 }, t0 + 3500);
  apply(ret, "/runs/ret-r1/deliver", { role: "Shelter", who: "s0", need: "n0", v: 3 }, t0 + 4000);
  apply(ret, "/runs/ret-r1/return", { ...volunteer, v: 4, op: "ret-child" }, t0 + 5000);
  assert.equal(family(ret, get(ret.bundles, "ret-child")).root.id, "b0");
  get(ret.bundles, "b11").time = t0 + 3 * 3600000;
  assert.equal(archive(ret, t0 + 3 * 3600000, 120).length, 0);
  apply(ret, "/requests/n1", { role: "Shelter", who: "s1", q: 10, v: 2 }, t0 + 6000);
  apply(ret, "/bundles/ret-child/claim", { ...volunteer, need: "n1", op: "ret-r2" }, t0 + 7000);
  apply(ret, "/runs/ret-r2/pickup", { ...volunteer, v: 1 }, t0 + 8000);
  apply(ret, "/runs/ret-r2/deliver", { role: "Shelter", who: "s1", need: "n1", v: 2 }, t0 + 9000);
  const beforeRetCounts = counts(ret);
  const beforeRetStatus = status(ret, get(ret.bundles, "b0"));
  get(ret.bundles, "b11").time = t0 + 9000 + 121 * 60000;
  const retArch = archive(ret, t0 + 9000 + 121 * 60000, 120);
  assert.equal(retArch.length, 1);
  assert.deepEqual(counts(ret), beforeRetCounts);
  assert.equal(
    status(retArch[0].data, findByCode(retArch[0].data, code)!),
    beforeRetStatus,
  );

  const transit = storyBoard(2);
  const liveSlice = familySlice(transit, get(transit.bundles, "b0"));
  assert.equal(status(liveSlice, get(liveSlice.bundles, "b0")), "On the way to Paharganj Shelter");
  assert.equal(liveSlice.runs[0].who, "");

  const many = seed();
  apply(many, "/requests/n0", { role: "Shelter", who: "s0", q: 500, v: 1 }, t0);
  for (let i = 0; i < 25; i++) {
    const bid = "bulk-b-" + i;
    const rid = "bulk-r-" + i;
    apply(many, "/donations", { role: "Coordinator", who: "Ananya", item: "Blankets", point: "p0", q: 2, op: bid }, t0 + i);
    apply(many, "/bundles/" + bid + "/claim", { ...volunteer, need: "n0", op: rid }, t0 + i);
    apply(many, "/runs/" + rid + "/pickup", { ...volunteer, v: 1 }, t0 + i);
    apply(many, "/runs/" + rid + "/deliver", { role: "Shelter", who: "s0", need: "n0", v: 2 }, t0 + i);
  }
  const beforeBulk = counts(many);
  const batch1 = archive(many, t0 + 200 * 60000, 120);
  assert.equal(batch1.length, 20);
  assert.deepEqual(counts(many), beforeBulk);
  const batch2 = archive(many, t0 + 200 * 60000, 120);
  assert.equal(batch2.length, 6);
  assert.deepEqual(counts(many), beforeBulk);
  console.log("PASS 2h archiving, counts invariance, return families, live slice and 20-family cap");
}

{
  const s = seed(),
    [hub, , rajendra] = s.points,
    [paharganj, yamuna] = s.sites;
  let sent: { op: Op; input: any }[] = [],
    fail = false;
  useAsk(async (op, input) => {
    sent.push({ op, input });
    if (fail) throw Object.assign(Error("Rate exceeded"), { name: "ThrottlingException" });
    return recorded(op, input);
  });
  const raw = (recordings.calls as any[]).filter((c) => c.op === "routes");
  const near = (a: number[], b: { lat: number; lng: number }) =>
    Math.hypot(a[0] - b.lat, a[1] - b.lng) < 0.002;
  const minutes = (c: any) => Math.ceil(c.output.Routes[0].Summary.Duration / 60);

  const [car, first] = route(hub, [paharganj], "car");
  const r = await car;
  assert.equal(first, false);
  assert.equal(r.km, Math.round(raw[0].output.Routes[0].Summary.Distance / 100) / 10);
  assert.equal(r.minutes, minutes(raw[0]));
  assert.deepEqual(r.legs, [r.minutes]);
  assert.deepEqual(r.order, [0]);
  assert(r.path.length > 50 && near(r.path[0], hub) && near(r.path.at(-1)!, paharganj));
  assert.deepEqual(
    sent.map((x) => x.op),
    ["routes"],
  );
  const asked = sent[0].input;
  assert.deepEqual(
    [asked.TravelMode, asked.DepartNow, asked.Traffic.Usage, asked.TravelStepType],
    ["Car", true, "UseTrafficData", "TurnByTurn"],
  );
  assert(asked.Languages.includes("en") && asked.Languages.includes("hi"));
  const exit = raw[0].output.Routes[0].Legs[0].VehicleLegDetails.TravelSteps.find(
    (x: any) => x.RoundaboutExitStepDetails,
  );
  const turn = r.steps[0].find((x) => x.type === "RoundaboutExit")!;
  assert.deepEqual(
    [turn.m, turn.exit, turn.en],
    [exit.Distance, exit.RoundaboutExitStepDetails.RelativeExit, exit.NextRoad.RoadName[0].Value],
  );
  assert.match(turn.hi!, /^[\u0900-\u097F ]+$/);
  assert(r.steps[0].every((x) => x.type && x.m >= 0));
  assert.equal((await route(hub, [paharganj], "scooter")[0]).minutes, minutes(raw[1]));

  sent = [];
  const [again, hit] = route(point("28.65103,77.19002"), [paharganj], "car");
  assert.equal(hit, true);
  assert.deepEqual(await again, r);
  assert.equal(sent.length, 0);
  const now = Date.now;
  Date.now = () => now() + 301000;
  assert.equal(route(hub, [paharganj], "car")[1], false);
  Date.now = now;
  assert.equal(sent.length, 1);

  sent = [];
  const best = await route(rajendra, [paharganj, yamuna], "car")[0];
  assert.deepEqual(
    sent.map((x) => x.op),
    ["optimize", "routes"],
  );
  assert.deepEqual([...best.order].sort(), [0, 1]);
  assert.equal(best.legs.length, 2);
  assert.equal(best.minutes, minutes(raw[2]));
  assert(near(best.path[0], rajendra) && near(best.path.at(-1)!, [paharganj, yamuna][best.order[1]]));
  assert.deepEqual(sent[1].input.Origin, [rajendra.lng, rajendra.lat]);
  assert(best.steps.every((leg) => leg.length > 0));
  sent = [];
  const kept = await route(rajendra, [yamuna, paharganj], "car", true)[0];
  assert.deepEqual(kept.order, [0, 1]);
  assert.deepEqual(
    sent.map((x) => [x.op, x.input.Waypoints?.[0].Position]),
    [["routes", [yamuna.lng, yamuna.lat]]],
  );
  assert(near(kept.path[0], rajendra));

  fail = true;
  await assert.rejects(route(hub, [yamuna], "scooter")[0], { name: "ThrottlingException" });
  fail = false;
  const [retry, cachedFailure] = route(hub, [yamuna], "scooter");
  assert.equal(cachedFailure, false);
  assert.equal((await retry).legs.length, 1);

  sent = [];
  const spots = await suggest("Lajpat Nagar")[0];
  assert(spots.length > 0 && spots.every((x) => x.title && x.lat > 28.4 && x.lat < 28.9 && x.lng > 76.8 && x.lng < 77.4));
  assert.deepEqual(sent[0].input.Filter.IncludeCountries, ["IND"]);
  assert(near([sent[0].input.BiasPosition[1], sent[0].input.BiasPosition[0]], { lat: 28.614, lng: 77.209 }));
  const where = await reverse(paharganj)[0];
  assert.match(where!.address, /Delhi/);
  assert.deepEqual(point("28.651049,77.190049"), { lat: 28.651, lng: 77.19 });
  assert.throws(() => point("51.5,-0.12"), /outside India/);
  assert.throws(() => point("28.6"), /Invalid location/);
  console.log("PASS recorded Amazon routes, optimized stops, Hindi steps, 5-minute cache, failures and places");
}

export { storyBoard };
