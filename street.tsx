import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { ArrowUpRight, Route } from "lucide-react";
import { type Board, type Run, type Place } from "./model";
import { directions, roadPlan, routeStops, travel } from "./roads";

export function tiles(map: L.Map, error: () => void, ready: () => void) {
  L.tileLayer(
    import.meta.env.VITE_MAP_TILES ||
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      maxZoom: 19,
      attribution:
        '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    },
  )
    .on("tileerror", error)
    .on("tileload", ready)
    .addTo(map);
}

export function MiniMap({
  points,
  path,
}: {
  points: Place[];
  path?: [number, number][];
}) {
  const ref = useRef<HTMLDivElement>(null),
    [missing, warn] = useState(false);
  const signature = JSON.stringify([points, path]);
  useEffect(() => {
    const map = L.map(ref.current!, {
      scrollWheelZoom: false,
      attributionControl: false,
      zoomSnap: 0.25,
    });
    L.control.attribution({ prefix: false }).addTo(map);
    tiles(
      map,
      () => warn(true),
      () => warn(false),
    );
    if (path) {
      L.polyline(path, { color: "#fff", weight: 8 }).addTo(map);
      L.polyline(path, { color: "#1763bf", weight: 5 }).addTo(map);
    }
    const ll = points.map((p): L.LatLngTuple => [p.lat, p.lng]);
    points.forEach((p, i) => {
      L.marker(ll[i], {
        title: p.name,
        icon: L.divIcon({
          html: points.length === 1 ? "●" : i ? String(i) : "A",
          className: "streetPin",
          iconSize: [28, 28],
        }),
      })
        .addTo(map)
        .bindTooltip(
          Object.assign(document.createElement("span"), {
            textContent: p.name,
          }),
        );
    });
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(path || ll, {
        padding: [28, 28],
        maxZoom: 15,
        animate: false,
      });
    };
    const obs = new ResizeObserver(fit);
    obs.observe(ref.current!);
    fit();
    return () => {
      obs.disconnect();
      map.remove();
    };
  }, [signature]);
  return (
    <div className="streetMap">
      <div ref={ref} />
      {missing && (
        <small role="status">
          Street tiles unavailable. Check your connection.
        </small>
      )}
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
