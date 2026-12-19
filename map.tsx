import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Warehouse,
  Route,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Heart,
  MapPin,
  MapPinCheck,
} from "lucide-react";
import { type Board, get, sum, incoming, type Place, type Report } from "./model";
import { isFresh, isStale, type Position } from "./positions";
import { MapView } from "./street";
import type { Keys, Line, Pin } from "./map-view";
import { roadPlan, routeStops } from "./roads";
import { practice } from "./practice";
export default function DispatchMap({
  s,
  open,
  run,
  reports,
  review,
  positions = [],
}: {
  s: Board;
  run: (id: string) => void;
  open: (p: Place) => void;
  reports: Report[];
  review: (id: string) => void;
  positions?: Position[];
}) {
  const keys = useRef<Keys>(null),
    [big, set] = useState(false),
    [layer, choose] = useState("All");
  const trips = s.runs.filter((r) => r.left && Object.keys(r.alloc).length);
  const points = s.points.filter((p) => !p.retired);
  const sites = s.sites.filter((p) => !p.retired);
  const selected = trips.find((r) => r.id === layer);
  const stops = selected ? routeStops(s, selected) : undefined;
  const key = JSON.stringify(stops);
  const [route, show] = useState<Awaited<ReturnType<typeof roadPlan>>>();
  const [problem, fail] = useState(false);
  useEffect(() => {
    let live = true;
    show(undefined);
    fail(false);
    if (stops)
      roadPlan(stops.start, stops.stops)
        .then((data) => {
          if (live) show(data);
        })
        .catch(() => {
          if (live) fail(true);
        });
    else if (!["All", "Collections", "Shelters", "In transit"].includes(layer))
      choose("All");
    return () => {
      live = false;
    };
  }, [key, layer]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") set(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const pins: Pin[] = [],
    lines: Line[] = [];
  const coords = (p: Place): [number, number] => [p.lat, p.lng];
  function marker(
    p: Place,
    type: string,
    icon: ReactNode,
    label: string,
    id?: string,
  ) {
    if (layer === "In transit" && !id) return;
    pins.push({
      lat: p.lat,
      lng: p.lng,
      label,
      className: "pin " + type,
      body: icon,
      onClick: () => (id ? run(id) : open(p)),
    });
  }
  if (layer === "All" || layer === "In transit")
    for (let r of s.runs) {
      let b = get(s.bundles, r.b);
      if (b.state !== "In transit" || !r.left) continue;
      for (let id of Object.keys(r.alloc)) {
        let a = get(s.points, b.point),
          z = get(s.sites, get(s.needs, id).site);
        lines.push({
          path: [coords(a), coords(z)],
          color: "--link",
          width: 4,
          dash: true,
          label: r.who + " → " + z.name + " · View run",
          onClick: () => run(r.id),
        });
        if (layer === "In transit")
          marker(z, "home", <Route size={17} />, r.who + " → " + z.name, r.id);
      }
    }
  if (stops && selected) {
    if (route)
      lines.push({
        path: route.path,
        color: "--route",
        casing: "--casing",
        onClick: () => run(selected.id),
      });
    marker(
      stops.start,
      "hub",
      <Route size={17} />,
      stops.start.name,
      selected.id,
    );
    (route?.sorted || stops.stops).forEach((p, i) =>
      marker(p, "home", <b>{i + 1}</b>, p.name, selected.id),
    );
  }
  if (!stops && layer !== "Shelters")
    points.forEach((p) =>
      marker(
        p,
        "hub",
        <Warehouse size={18} />,
        p.name +
          " · " +
          sum(
            s.bundles
              .filter((b) => b.point === p.id && b.state === "Available")
              .map((b) => b.q),
          ) +
          " available",
      ),
    );
  if (!stops && layer !== "Collections")
    sites.filter((p) => layer !== "Shelters" || p.kind !== "street").forEach((p) => {
      const needs = s.needs.filter((n) => n.site === p.id);
      const urgent = needs.some((n) => n.urgent && n.q > incoming(s, n.id));
      marker(
        p,
        p.kind === "street" ? "street" : urgent ? "home urgentShelter" : "home",
        p.kind === "street" ? <MapPinCheck /> : <Heart size={17} fill="currentColor" />,
        p.name + " · " + sum(needs.map((n) => n.q - incoming(s, n.id))) +
          " needed" + (urgent ? " · Urgent" : ""),
      );
    });
  if (layer === "All")
    for (const r of reports)
      pins.push({
        lat: r.lat,
        lng: r.lng,
        label: "Street report · " + r.people + (r.people === 1 ? " person" : " people"),
        className: "pin report",
        body: <MapPin />,
        onClick: () => review(r.id),
      });
  const now = Date.now();
  const livePositions = positions.filter((pos) => {
    if (!isFresh(pos.at, now)) return false;
    const activeRun = s.runs.find(
      (r) => r.id === pos.runId && r.left > 0 && get(s.bundles, r.b).state === "In transit",
    );
    if (!activeRun) return false;
    return layer === "All" || layer === "In transit" || layer === pos.runId;
  });
  for (const pos of livePositions) {
    const stale = isStale(pos.at, now);
    pins.push({
      lat: pos.lat,
      lng: pos.lng,
      label:
        (pos.who ?? "Volunteer") +
        (pos.minutes !== undefined ? " · ~" + pos.minutes + " min" : "") +
        (stale ? " · Signal fading" : " · Live"),
      className: "liveRunDot" + (stale ? " stale" : ""),
      live: true,
      body: (
        <>
          <span className="dotCore" />
          <b className="dotArrow" />
        </>
      ),
      data: {
        run: pos.runId,
        lat: pos.lat.toFixed(5),
        lng: pos.lng.toFixed(5),
        at: String(pos.at),
        ...(Number.isFinite(pos.heading)
          ? { heading: String(Math.round(pos.heading!)) }
          : {}),
      },
      style: Number.isFinite(pos.heading)
        ? { "--heading": pos.heading + "deg" }
        : undefined,
      onClick: () => run(pos.runId),
    });
  }
  const all = stops
    ? [...(route?.path || []), coords(stops.start), ...stops.stops.map(coords)]
    : [...points, ...sites].map(coords);
  return (
    <section className={"panel map " + (big ? "full" : "")}>
      <div className="heading">
        <h2>{practice ? "Practice map" : "Dispatch map"}</h2>
        <select
          value={layer}
          aria-label="Map filter"
          onChange={(e) => choose(e.target.value)}
        >
          <option value="All">All locations</option>
          <option>Collections</option>
          <option>Shelters</option>
          <option>In transit</option>
          {!practice && trips.length > 0 && (
            <optgroup label="Driving routes">
              {trips.map((r) => (
                <option value={r.id} key={r.id}>
                  Roads · {r.who} · {r.left} items
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          className="icon"
          aria-label={big ? "Collapse map" : "Expand map"}
          onClick={() => set(!big)}
        >
          {big ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="geo">
        <MapView
          ref={keys}
          className="h-full"
          pins={pins}
          lines={lines}
          fit={all}
          pad={{ top: 46, bottom: 36, left: 42, right: 50 }}
        />
        <div className="zoom">
          <button aria-label="Zoom in" onClick={() => keys.current?.zoom(1)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => keys.current?.zoom(-1)}>
            <Minus />
          </button>
        </div>
      </div>
      {selected ? (
        <button className="legend roadLabel" onClick={() => run(selected.id)}>
          <Route />
          {selected.who} ·{" "}
          {route
            ? route.km + " km · ~" + route.minutes + " min · " +
              (import.meta.env.VITE_DEMO_ROUTES === "1" ? "demo route" : "live traffic")
            : problem
              ? "Roads unavailable · View run"
              : "Finding roads…"}
        </button>
      ) : (
        <div className="legend">
          <span>
            <Warehouse />
            Collection point
          </span>
          <span>
            <Heart fill="currentColor" />
            Shelter
          </span>
          {layer === "All" && reports.length > 0 && <span className="reportKey"><MapPin /> Street report</span>}
          {layer === "All" && sites.some((p) => p.kind === "street") && <span className="streetKey"><MapPinCheck /> Street stop</span>}
          <span>
            <Route />
            Assigned stops
          </span>
          {livePositions.length > 0 && (
            <span className="liveKey">
              <i />
              Live run
            </span>
          )}
        </div>
      )}
    </section>
  );
}
