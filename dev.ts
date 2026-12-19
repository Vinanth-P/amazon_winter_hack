import { init, handler } from "./api";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, createHmac } from "node:crypto";
import { gzipSync } from "node:zlib";
import { createServer as vite } from "vite";
import { SignatureV4 } from "@smithy/signature-v4";
import { defaultProvider } from "@aws-sdk/credential-provider-node";

type Data = string | ArrayBuffer | ArrayBufferView;
const bytes = (d: Data) =>
  typeof d === "string"
    ? d
    : ArrayBuffer.isView(d)
      ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
      : new Uint8Array(d);
class Sha256 {
  h;
  constructor(secret?: Data) {
    this.h = secret ? createHmac("sha256", bytes(secret)) : createHash("sha256");
  }
  update(d: Data) {
    this.h.update(bytes(d));
  }
  async digest() {
    return new Uint8Array(this.h.digest());
  }
  reset() {}
}
const host = "maps.geo.ap-south-1.amazonaws.com";
const signer = new SignatureV4({
  service: "geo-maps",
  region: "ap-south-1",
  credentials: defaultProvider(),
  sha256: Sha256,
});
// Browser tests and CI have no AWS login, so dev:local draws a blank map.
const mode = process.env.CI ? "fixture" : process.env.MAPS || process.env.LOCATION || "amazon";
const live = mode === "amazon";
if (!live) process.env.VITE_LOCATION_KEY = "";
type Answer = { type: string; cache: string; body: Buffer };
const kept = new Map<string, { until: number; answer: Answer }>();

async function upstream(path: string, search: string): Promise<Answer> {
  const key = path + search;
  const cached = kept.get(key);
  if (cached && cached.until > Date.now()) return cached.answer;
  const signed = await signer.sign({
    method: "GET",
    protocol: "https:",
    hostname: host,
    path,
    query: Object.fromEntries(new URLSearchParams(search)),
    headers: { host },
  });
  const { host: _, ...headers } = signed.headers;
  const r = await fetch("https://" + host + key, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  console.log("Amazon maps " + r.status + " " + path);
  if (!r.ok) throw Error("Amazon maps unavailable");
  const answer = {
    type: r.headers.get("content-type") || "application/octet-stream",
    cache: r.headers.get("cache-control") || "no-cache",
    body: Buffer.from(await r.arrayBuffer()),
  };
  const age = Number(answer.cache.match(/\bmax-age=(\d+)/i)?.[1]);
  if (age > 0 && !/no-cache|no-store/i.test(answer.cache)) {
    if (kept.size >= 128) kept.delete(kept.keys().next().value!);
    kept.set(key, { answer, until: Date.now() + age * 1000 });
  }
  return answer;
}

async function maps(req: IncomingMessage, res: ServerResponse) {
  const u = new URL(req.url!, "http://127.0.0.1");
  const local = req.headers.host || "";
  if (
    req.method !== "GET" ||
    !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(local) ||
    (req.headers.origin && req.headers.origin !== "http://" + local) ||
    req.headers["sec-fetch-site"] === "cross-site" ||
    !u.pathname.startsWith("/aws/maps/v2/")
  ) return res.writeHead(403).end();
  const path = u.pathname.slice("/aws/maps".length);
  let out: Answer;
  if (!live) {
    if (path !== "/v2/styles/Standard/descriptor") return res.writeHead(404).end();
    const light = u.searchParams.get("color-scheme") === "Light";
    out = {
      type: "application/json",
      cache: "no-cache",
      body: Buffer.from(
        JSON.stringify(mode === "osm" ? {
          version: 8,
          sources: {
            streets: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              maxzoom: 19,
              attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
            },
          },
          layers: [{
            id: "streets", type: "raster", source: "streets",
            paint: {
              "raster-saturation": light ? -0.35 : -0.6,
              "raster-brightness-max": light ? 1 : 0.54,
            },
          }],
        } : {
          version: 8,
          sources: {},
          layers: [{ id: "land", type: "background", paint: { "background-color": light ? "#e9eee1" : "#202f26" } }],
        }),
      ),
    };
  } else {
    try {
      out = await upstream(path, u.search);
    } catch {
      return res.writeHead(502, { "content-type": "text/plain" }).end("Amazon maps unavailable");
    }
  }
  let body = out.type.includes("json")
    ? Buffer.from(
        out.body.toString().replace(/https:\/\/(?:[\w-]+\.)+amazonaws\.com\//g, "http://" + local + "/aws/maps/"),
      )
    : out.body;
  const headers: Record<string, string> = { "content-type": out.type, "cache-control": out.cache, vary: "Accept-Encoding" };
  if (!out.type.startsWith("image/") && /gzip/.test(req.headers["accept-encoding"] || "")) {
    body = gzipSync(body);
    headers["content-encoding"] = "gzip";
  }
  res.writeHead(200, headers);
  res.end(body);
}

await init();
const app = await vite({
  cacheDir: "node_modules/.vite-dispatch" + (process.env.PORT || ""),
  optimizeDeps: {
    entries: ["index.html"],
    include: ["react/jsx-dev-runtime", "react/jsx-runtime", "qrcode", "maplibre-gl"],
  },
  server: {
    middlewareMode: true,
    hmr: process.env.PORT ? { port: Number(process.env.PORT) + 20000 } : false,
  },
});
createServer(async (req, res) => {
  if (req.url?.startsWith("/aws/maps/")) return maps(req, res);
  if (!req.url?.startsWith("/api/")) return app.middlewares(req, res);
  const u = new URL(req.url, "http://127.0.0.1");
  let body = "";
  for await (const chunk of req) body += chunk;
  const out = await handler({
    path: u.pathname.slice(4),
    queryStringParameters: Object.fromEntries(u.searchParams),
    httpMethod: req.method,
    requestContext: { http: { sourceIp: req.socket.remoteAddress } },
    headers: req.headers as Record<string, string | undefined>,
    body,
  });
  res.writeHead(out.statusCode, out.headers);
  res.end(
    (out as { isBase64Encoded?: boolean }).isBase64Encoded
      ? Buffer.from(out.body, "base64")
      : out.body,
  );
}).listen(Number(process.env.PORT || 5178), "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + (process.env.PORT || 5178)),
);
