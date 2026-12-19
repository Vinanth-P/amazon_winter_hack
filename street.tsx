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

const Drawn = lazy(() =>
  import("./map-view").catch(() => ({
    default: (p: Props) => (
      <div className={"mapView " + (p.className ?? "")} data-map="missing">
        <Missing pins={p.pins} />
      </div>
    ),
  })),
);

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
