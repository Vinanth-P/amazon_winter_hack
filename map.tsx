import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Warehouse,
  Route,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Heart,
} from "lucide-react";
import { type Board, get, sum, incoming, type Place } from "./model";
import { MapView } from "./street";
import type { Keys, Line, Pin } from "./map-view";
import { roadPlan, routeStops } from "./roads";
import { practice } from "./practice";
export default function Delhi({
  s,
  open,
  run,
}: {
  s: Board;
  run: (id: string) => void;
  open: (p: Place) => void;
}) {
  const keys = useRef<Keys>(null),
    [big, set] = useState(false),
    [layer, choose] = useState("All");
  const trips = s.runs.filter((r) => r.left && Object.keys(r.alloc).length);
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
    s.points.forEach((p) =>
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
    s.sites.forEach((p) =>
      marker(
        p,
        "home",
        <Heart size={17} fill="currentColor" />,
        p.name +
          " · " +
          sum(
            s.needs
              .filter((n) => n.site === p.id)
              .map((n) => n.q - incoming(s, n.id)),
          ) +
          " needed",
      ),
    );
  const all = stops
    ? [...(route?.path || []), coords(stops.start), ...stops.stops.map(coords)]
    : [...s.points, ...s.sites].map(coords);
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
            ? route.km + " km · ~" + route.minutes + " min · live traffic"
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
          <span>
            <Route />
            Assigned stops
          </span>
        </div>
      )}
    </section>
  );
}
