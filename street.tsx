import { lazy, Suspense, useState } from "react";
import { ArrowUpRight, Route } from "lucide-react";
import { type Board, type Run, type Place } from "./model";
import { directions, roadPlan, routeStops, travel } from "./roads";
import type { Props } from "./map-view";

type Maps = { VITE_LOCATION_KEY?: string; VITE_LOCATION_REGION?: string };
const settings: Maps = {
  VITE_LOCATION_KEY: import.meta.env?.VITE_LOCATION_KEY,
  VITE_LOCATION_REGION: import.meta.env?.VITE_LOCATION_REGION,
};
function mapBase(env: Maps) {
  if (!env.VITE_LOCATION_KEY) return "/aws/maps";
  return `https://maps.geo.${env.VITE_LOCATION_REGION || "ap-south-1"}.amazonaws.com`;
}

export function styleUrl(dark: boolean, env = settings) {
  const query = new URLSearchParams({
    "color-scheme": dark ? "Dark" : "Light",
    "political-view": "IND",
  });
  if (env.VITE_LOCATION_KEY) query.set("key", env.VITE_LOCATION_KEY);
  return mapBase(env) + "/v2/styles/Standard/descriptor?" + query;
}

export function mapRequest(url: string, env = settings) {
  if (!env.VITE_LOCATION_KEY || !url.startsWith(mapBase(env) + "/v2/")) return;
  const target = new URL(url);
  if (target.searchParams.has("key")) return;
  target.searchParams.set("key", env.VITE_LOCATION_KEY);
  return { url: target.href };
}

export const hindiLabel = (field: unknown): unknown =>
  Array.isArray(field)
    ? field[0] === "get" && field[1] === "name:en"
      ? ["get", "name:hi"]
      : field.map(hindiLabel)
    : field;

export function Missing({ pins }: Pick<Props, "pins">) {
  return (
    <div className="mapMissing" role="status">
      <span>
        {document.documentElement.lang === "hi"
          ? "नक्शा उपलब्ध नहीं"
          : "Map unavailable"}
      </span>
      {pins.length > 0 && (
        <ol>
          {pins.map((p, i) => (
            <li key={i}>
              {p.onClick ? <button className="link" onClick={p.onClick}>{p.label}</button> : p.label}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

type Boot = {
  me?: Promise<Response>;
  board?: Promise<Response>;
  style?: { url: string; res: Promise<Response> };
};
const styles = new Map<string, Promise<any>>();
let warmStop: AbortController | undefined;
function warmSignal() {
  if (!warmStop && typeof window !== "undefined") {
    warmStop = new AbortController();
    const stop = () => warmStop?.abort();
    window.addEventListener("beforeunload", stop);
    window.addEventListener("pagehide", stop);
  }
  return warmStop?.signal;
}
function warmAsset(url: string, signal = warmSignal()) {
  if (signal?.aborted) return;
  fetch(mapRequest(url)?.url ?? url, { signal }).catch(() => {});
}

export function warmGlyphs(spec: any, signal?: AbortSignal) {
  if (typeof spec?.glyphs !== "string" || !Array.isArray(spec.layers)) return;
  const hi = typeof document !== "undefined" && document.documentElement.lang === "hi";
  const fonts = new Set<string>();
  for (const l of spec.layers) {
    const f = l.layout?.["text-font"];
    if (Array.isArray(f) && f.length === 1 && typeof f[0] === "string") fonts.add(f[0]);
  }
  for (const font of fonts) {
    const stack = encodeURI(font);
    warmAsset(spec.glyphs.replace("{fontstack}", stack).replace("{range}", "0-255"), signal);
    if (hi) warmAsset(spec.glyphs.replace("{fontstack}", stack).replace("{range}", "2304-2559"), signal);
  }
}

let mapChunk: Promise<{ default: (p: Props) => any }> | undefined;
const getMapChunk = () =>
  (mapChunk ??= import("./map-view").catch(() => ({
    default: (p: Props) => (
      <div className={"mapView " + (p.className ?? "")} data-map="missing">
        <Missing pins={p.pins} />
      </div>
    ),
  })));
const Drawn = lazy(getMapChunk);

export function loadStyle(url: string, fresh = false) {
  if (!fresh && styles.has(url)) return styles.get(url)!;
  const boot = typeof window !== "undefined" ? (window as { __boot?: Boot }).__boot : undefined;
  const pre = !fresh && boot?.style?.url === url ? boot.style.res : undefined;
  if (pre && boot) delete boot.style;
  const signal = warmSignal();
  const job = (pre ?? fetch(url, { signal })).then(async (r) => {
    if (!r.ok) throw Error();
    const spec = await r.json();
    if (typeof spec.sprite === "string") {
      const sfx = typeof devicePixelRatio === "number" && devicePixelRatio > 1 ? "@2x" : "";
      const timer = setTimeout(() => {
        warmAsset(spec.sprite + sfx + ".json", signal);
        warmAsset(spec.sprite + sfx + ".png", signal);
      }, 1500);
      signal?.addEventListener("abort", () => clearTimeout(timer), { once: true });
      getMapChunk().then(() => clearTimeout(timer));
    }
    return spec;
  });
  job.catch(() => {
    if (styles.get(url) === job) styles.delete(url);
  });
  styles.set(url, job);
  return job;
}

export function warmMap() {
  if (location.protocol === "file:" || location.pathname.endsWith("/practice.html")) return;
  getMapChunk();
  loadStyle(styleUrl(document.documentElement.dataset.theme !== "day")).catch(() => {});
}

export function MapView(p: Props) {
  return (
    <Suspense
      fallback={
        <div className={"mapView " + (p.className ?? "")} data-map="loading" />
      }
    >
      <Drawn {...p} />
    </Suspense>
  );
}

export function MiniMap({
  points,
  path,
}: {
  points: Place[];
  path?: [number, number][];
}) {
  return (
    <div className="streetMap">
      <MapView
        pins={points.map((p, i) => ({
          lat: p.lat,
          lng: p.lng,
          label: p.name,
          className: "streetPin",
          body: points.length === 1 ? "●" : i ? String(i) : "A",
        }))}
        lines={path ? [{ path, color: "--route", casing: "--casing" }] : []}
        fit={path}
        pad={28}
      />
    </div>
  );
}

export function RoadPlan({ s, r }: { s: Board; r: Run }) {
  const { hub, start, stops } = routeStops(s, r);
  const [plan, show] = useState<Awaited<ReturnType<typeof roadPlan>>>(),
    [loading, set] = useState(false),
    [issue, fail] = useState(false);
  if (!stops.length)
    return (
      <a
        className="textLink"
        target="_blank"
        rel="noreferrer"
        href={directions([hub])}
      >
        Directions back to {hub.name} ↗
      </a>
    );
  const next = plan?.sorted ?? stops;
  async function planTrip() {
    set(true);
    fail(false);
    try {
      show(await roadPlan(start, stops));
    } catch {
      fail(true);
    } finally {
      set(false);
    }
  }
  return (
    <div className="tripTools">
      <div className="tripLinks">
        {!plan && (
          <button className="secondary" disabled={loading} onClick={planTrip}>
            <Route />
            {loading ? "Finding roads…" : "Plan road route"}
          </button>
        )}
        <a
          className="textLink"
          target="_blank"
          rel="noreferrer"
          href={directions(next, start)}
        >
          Google Maps <ArrowUpRight />
        </a>
      </div>
      {!plan && (
        <small>
          {issue
            ? "Road route unavailable. Open Google Maps for directions."
            : "Preview from " + start.name + " using public stops only."}
        </small>
      )}
      {plan && (
        <>
          <b>
            {plan.km} km · about {plan.minutes} min by {travel()}
          </b>
          <MiniMap points={[start, ...next]} path={plan.path} />
          <div className="legList">
            <p>A · {start.name}</p>
            {next.map((p, i) => (
              <p key={p.id}>
                {i + 1} · {p.name} <span>{plan.legs[i]} min</span>
              </p>
            ))}
          </div>
          <small>
            {stops.length > 1 ? "Fastest order for these stops. " : ""}Amazon
            Location · live traffic. Excludes handoff time.
          </small>
          <a
            className="textLink"
            target="_blank"
            rel="noreferrer"
            href={directions([next[0]])}
          >
            Navigate to next stop from my location ↗
          </a>
        </>
      )}
    </div>
  );
}
