import http from "node:http";
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import config from "../cognito.json";
import {
  accounts,
  demoPassword,
  incoming,
  items,
  type Account,
  type Board,
} from "../model";
import { trackingCode } from "../journey";

const port = Number(process.env.PORT || 5178);
const idp =
  process.env.COGNITO_ENDPOINT ||
  "http://127.0.0.1:" + (process.env.COGNITO_LOCAL_PORT || 9229) + "/";
const password = process.env.DEMO_PASSWORD || demoPassword;
const durationSec = Number(process.env.SIM_DURATION_SEC || 600);
const targetRuns = Number(process.env.SIM_RUNS || 200);
const quietSec =
  durationSec >= 120 ? 60 : Math.max(4, Math.floor(durationSec * 0.1));
const activeSec = Math.max(6, durationSec - quietSec);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
const tokens = new Map<string, string>();

async function token(username: string) {
  const hit = tokens.get(username);
  if (hit) return hit;
  const r = await fetch(idp, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: config.clientId,
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  });
  if (!r.ok) throw new Error("Auth failed for " + username + ": " + (await r.text()));
  const access = (await r.json()).AuthenticationResult.AccessToken as string;
  tokens.set(username, access);
  return access;
}

type Resp = {
  status: number;
  wireBytes: number;
  plainBytes: number;
  ms: number;
  gzipped: boolean;
  cache?: string;
  data: any;
};

function request(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; gzip?: boolean } = {},
): Promise<Resp> {
  return new Promise((resolve, reject) => {
    const payload =
      opts.body !== undefined ? Buffer.from(JSON.stringify(opts.body)) : undefined;
    const headers: Record<string, string | number> = {};
    if (opts.token) headers.Authorization = "Bearer " + opts.token;
    if (opts.gzip !== false) headers["Accept-Encoding"] = "gzip";
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = payload.byteLength;
    }
    const t0 = performance.now();
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        headers,
        agent,
        timeout: 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const ms = performance.now() - t0;
          const raw = Buffer.concat(chunks);
          const gzipped =
            String(res.headers["content-encoding"] || "").toLowerCase() === "gzip";
          try {
            const plain = gzipped ? gunzipSync(raw) : raw;
            const text = plain.toString("utf8");
            resolve({
              status: res.statusCode ?? 0,
              wireBytes: raw.byteLength,
              plainBytes: plain.byteLength,
              ms,
              gzipped,
              cache: res.headers["x-cache"] as string | undefined,
              data: text ? JSON.parse(text) : null,
            });
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Request timeout " + path)));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const coordinator = accounts.find((a) => a.role === "Coordinator")!;
const volunteers = accounts.filter((a) => a.role === "Volunteer");
const shelters = accounts.filter((a) => a.role === "Shelter");

await Promise.all(accounts.map((a) => token(a.username)));

const resetRes = await request("POST", "/api/reset", {
  token: await token(coordinator.username),
  body: { op: randomUUID() },
});
if (resetRes.status !== 200)
  throw new Error("Reset failed: " + JSON.stringify(resetRes.data));

const initial = await request("GET", "/api/board", {
  token: await token(coordinator.username),
});
if (initial.status !== 200) throw new Error("Night setup could not read the board");
const seed = initial.data as Board;
for (const run of seed.runs) {
  if (!run.left || !seed.bundles.some(b=>b.id===run.b && b.state==="Reserved")) continue;
  const owner = volunteers.find(v=>v.who===run.who);
  if (!owner) throw new Error("Demo claim has no matching owner");
  const released=await request("POST","/api/runs/"+run.id+"/release",{
    token: await token(owner.username),
    body: {op:randomUUID(), v:run.v},
  });
  if(released.status!==200)throw new Error("Could not release the demo reservation");
}

const probe = await request("GET", "/api/board?rev=0", {
  token: await token(coordinator.username),
});
const revSupported = probe.status === 200;

const screens: {
  account: Account;
  lastRev?: number;
  busy: boolean;
  stopped: boolean;
  timer?: ReturnType<typeof setInterval>;
}[] = [
  coordinator,
  ...shelters,
  ...Array.from({ length: 24 }, (_, i) => volunteers[i % volunteers.length]),
].map((account) => ({ account, busy: false, stopped: false }));

let totalRequests = 0;
let errorCount = 0;
let quietWireBytes = 0;
let quietPolls = 0;
let inQuiet = false;
let completedRuns = 0;
let routeRequests = 0;
const failures: string[] = [];
let routeMisses = 0;
const boardLatencies: number[] = [];
const earlyCodes: { run: number; bundle: string; code: string; atSec: number }[] = [];
const inFlightPolls = new Set<Promise<void>>();

async function call(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; gzip?: boolean } = {},
) {
  totalRequests++;
  try {
    const r = await request(method, path, opts);
    if (r.status < 200 || r.status >= 300) {
      errorCount++;
      failures.push(method + " " + path.split("?")[0] + " " + r.status + " " + r.data?.error);
    }
    return r;
  } catch (e) {
    errorCount++;
    failures.push(method + " " + path.split("?")[0] + " " + e);
    throw e;
  }
}

async function routeView(
  who: Account,
  start: { lat: number; lng: number },
  stop: { lat: number; lng: number },
  mode: string,
) {
  const q = new URLSearchParams({
    start: start.lat + "," + start.lng,
    stops: stop.lat + "," + stop.lng,
    mode,
    keep: "1",
  });
  const r = await call("GET", "/api/route?" + q, { token: await token(who.username) });
  routeRequests++;
  if (r.cache === "miss") routeMisses++;
}

async function pollScreen(s: (typeof screens)[number]) {
  if (s.busy || s.stopped) return;
  s.busy = true;
  const task = (async () => {
    const q =
      revSupported && s.lastRev !== undefined ? "?rev=" + s.lastRev : "";
    totalRequests++;
    try {
      const r = await request("GET", "/api/board" + q, {
        token: await token(s.account.username),
        gzip: true,
      });
      if (r.status < 200 || r.status >= 300) {
        errorCount++;
        failures.push("GET /api/board " + r.status + " " + r.data?.error);
        return;
      }
      boardLatencies.push(r.ms);
      if (inQuiet) {
        quietWireBytes += r.wireBytes;
        quietPolls++;
      }
      if (typeof r.data?.rev === "number") s.lastRev = r.data.rev;
    } catch (e) {
      errorCount++;
      failures.push("GET /api/board " + e);
    } finally {
      s.busy = false;
    }
  })();
  inFlightPolls.add(task);
  await task;
  inFlightPolls.delete(task);
}

const simStart = performance.now();

for (let i = 0; i < screens.length; i++) {
  const screen = screens[i];
  setTimeout(() => {
    if (screen.stopped) return;
    void pollScreen(screen);
    screen.timer = setInterval(() => void pollScreen(screen), 2000);
  }, Math.round((i * 2000) / screens.length));
}

const writeSpanMs = Math.max(2000, (activeSec - 12) * 1000);
const stepPauseMs = Math.min(250, Math.max(10, Math.floor(writeSpanMs / (targetRuns * 10))));
const shelterLocks = shelters.map(() => Promise.resolve());
const volunteerLocks = volunteers.map(() => Promise.resolve());

function withLocks<T>(sIdx: number, vIdx: number, fn: () => Promise<T>): Promise<T> {
  const prev = Promise.all([shelterLocks[sIdx], volunteerLocks[vIdx]]);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const next = prev.then(() => gate);
  shelterLocks[sIdx] = next;
  volunteerLocks[vIdx] = next;
  return prev.then(fn).finally(release);
}

const runTasks: Promise<void>[] = [];
for (let idx = 0; idx < targetRuns; idx++) {
  const startAtMs = Math.floor((idx * writeSpanMs) / targetRuns);
  const sIdx = idx % shelters.length;
  const vIdx = idx % volunteers.length;
  const shelter = shelters[sIdx];
  const volunteer = volunteers[vIdx];
  const item = items[(idx + Math.floor(idx / shelters.length)) % items.length];
  const point = "p" + (idx % 4);
  const q = 5 + (idx % 10);

  runTasks.push(
    (async () => {
      const waitMs = startAtMs - (performance.now() - simStart);
      if (waitMs > 0) await sleep(waitMs);
      await withLocks(sIdx, vIdx, async () => {
        const snap = await call("GET", "/api/board", {
          token: await token(coordinator.username),
        });
        if (snap.status !== 200) return;
        const board = snap.data as Board;
        const existing = board.needs.find(
          (n) => n.site === shelter.who && n.item === item,
        );
        let needId: string;
        if (!existing) {
          const op = randomUUID();
          const created = await call("POST", "/api/requests", {
            token: await token(shelter.username),
            body: { op, item, q: 900, urgent: idx % 20 === 0 },
          });
          if (created.status !== 200) return;
          needId = op;
        } else if (
          existing.q - incoming(board, existing.id) < q + 150 ||
          idx % 25 === 0
        ) {
          const updated = await call("PATCH", "/api/requests/" + existing.id, {
            token: await token(shelter.username),
            body: {
              op: randomUUID(),
              item,
              q: 900,
              v: existing.v,
              urgent: existing.urgent,
            },
          });
          if (updated.status !== 200) return;
          needId = existing.id;
        } else {
          needId = existing.id;
        }

        const hub = board.points.find((p) => p.id === point)!;
        const site = board.sites.find((p) => p.id === shelter.who)!;
        const mode = vIdx % 2 ? "scooter" : "car";
        const bundleId = randomUUID();
        const don = await call("POST", "/api/donations", {
          token: await token(coordinator.username),
          body: { op: bundleId, point, item, q },
        });
        if (don.status !== 200) return;
        await sleep(stepPauseMs);

        await routeView(volunteer, hub, site, mode);
        const runId = randomUUID();
        const claimed = await call("POST", "/api/bundles/" + bundleId + "/claim", {
          token: await token(volunteer.username),
          body: { op: runId, need: needId },
        });
        if (claimed.status !== 200) return;
        await routeView(volunteer, hub, site, mode);
        if (idx % 10 === 0) await routeView(coordinator, hub, site, "car");
        await sleep(stepPauseMs);

        const picked = await call("POST", "/api/runs/" + runId + "/pickup", {
          token: await token(volunteer.username),
          body: { op: randomUUID(), v: 1 },
        });
        if (picked.status !== 200) return;
        await routeView(volunteer, hub, site, mode);
        await sleep(stepPauseMs);

        const delivered = await call("POST", "/api/runs/" + runId + "/deliver", {
          token: await token(shelter.username),
          body: { op: randomUUID(), need: needId, v: 2 },
        });
        if (delivered.status !== 200) return;

        completedRuns++;
        const atSec = Number(((performance.now() - simStart) / 1000).toFixed(1));
        if (atSec <= 120 || earlyCodes.length < 8) {
          earlyCodes.push({
            run: idx + 1,
            bundle: bundleId,
            code: trackingCode(bundleId),
            atSec,
          });
        }
      });
    })(),
  );
}

await Promise.all(runTasks);

const untilQuietMs = activeSec * 1000 - (performance.now() - simStart);
if (untilQuietMs > 0) await sleep(untilQuietMs);

inQuiet = true;
const quietStart = performance.now();
await sleep(quietSec * 1000);
inQuiet = false;
const quietMinutes = (performance.now() - quietStart) / 60000;

for (const s of screens) {
  s.stopped = true;
  if (s.timer) clearInterval(s.timer);
}
await Promise.all([...inFlightPolls]);

for (let i = 0; i < 3; i++) {
  const snap = await call("GET", "/api/board", {
    token: await token(coordinator.username),
  });
  if (snap.status !== 200) break;
  const board = snap.data as Board;
  const need = board.needs.find((n) => n.site === shelters[i % shelters.length].who);
  if (!need) break;
  await call("PATCH", "/api/requests/" + need.id, {
    token: await token(shelters[i % shelters.length].username),
    body: {
      op: randomUUID(),
      item: need.item,
      q: need.q >= 990 ? 900 : need.q + 1,
      v: need.v,
      urgent: need.urgent,
    },
  });
}

const totalSec = (performance.now() - simStart) / 1000;
const finalBoard = await request("GET", "/api/board", {
  token: await token(coordinator.username),
  gzip: false,
});

boardLatencies.sort((a, b) => a - b);
const percentile = (p: number) =>
  boardLatencies.length
    ? boardLatencies[
        Math.min(
          boardLatencies.length - 1,
          Math.max(0, Math.ceil(boardLatencies.length * p) - 1),
        )
      ]
    : 0;

const wireBytesPerScreenPerMin = Math.round(
  quietWireBytes / screens.length / quietMinutes,
);
const rps = totalRequests / totalSec;
const sampleCode = earlyCodes[0]?.code ?? "NONE";

console.log("=== Blanket Run Night Simulation ===");
console.log("Duration (s):", totalSec.toFixed(1));
console.log("Polling screens:", screens.length, "| rev query supported:", revSupported);
console.log("Completed runs:", completedRuns, "/", targetRuns);
console.log("Error / non-2xx count:", errorCount, failures.slice(0, 5));
console.log("Final board size (bytes):", finalBoard.plainBytes);
console.log(
  "Response body bytes / signed-in screen / min (unchanged):",
  wireBytesPerScreenPerMin,
  "(" + (wireBytesPerScreenPerMin / 1024).toFixed(2) + " KB across " + quietPolls + " quiet polls)",
);
console.log("Overall requests / sec:", rps.toFixed(2), "(" + totalRequests + " total requests)");
console.log(
  "GET /board latency p50 / p95 (ms):",
  percentile(0.5).toFixed(2),
  "/",
  percentile(0.95).toFixed(2),
);
console.log(
  "Route requests:",
  routeRequests,
  "| Amazon route calls (cache misses):",
  routeMisses,
  "| per completed run:",
  (routeMisses / Math.max(1, completedRuns)).toFixed(2),
);
console.log("Sample tracking code (min 0-2):", sampleCode);
console.log(
  "Early tracking codes:",
  earlyCodes
    .slice(0, 5)
    .map((c) => `${c.code} (bundle=${c.bundle}, t=${c.atSec}s)`)
    .join(", "),
);

agent.destroy();
if (
  completedRuns !== targetRuns ||
  errorCount > 0 ||
  routeMisses / Math.max(1, completedRuns) > 6
)
  process.exit(1);
