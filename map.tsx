import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
import { tiles } from "./street";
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
  const ref = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    [missing, warn] = useState(false),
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
  const geography = JSON.stringify([
    s.points,
    s.sites,
    s.bundles,
    s.needs,
    s.runs.map((r) => [r.id, r.v]),
  ]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") set(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  useEffect(() => {
    const m = (map.current = L.map(ref.current!, {
      zoomControl: false,
      zoomAnimation: false,
      scrollWheelZoom: false,
      zoomSnap: 0.1,
      attributionControl: false,
    }));
    L.control.attribution({ prefix: false }).addTo(m);
    if (!practice)
      tiles(
        m,
        () => warn(true),
        () => warn(false),
      );
    const coords = (p: Place): L.LatLngTuple => [p.lat, p.lng];
    const all = stops
      ? [...(route?.path || []), stops.start, ...stops.stops].map((p) =>
          Array.isArray(p) ? p : coords(p),
        )
      : [...s.points, ...s.sites].map(coords);
    const fit = () => {
      m.invalidateSize();
      m.fitBounds(all, {
        animate: false,
        paddingTopLeft: [42, 46],
        paddingBottomRight: [50, 36],
      });
    };
    const obs = new ResizeObserver(fit);

    function marker(
      p: Place,
      type: string,
      icon: any,
      label: string,
      id?: string,
    ) {
      if (layer === "In transit" && !id) return;
      L.marker(coords(p), {
        title: label,
        icon: L.divIcon({
          html: renderToStaticMarkup(icon),
          className: "pin " + type,
          iconSize: [34, 34],
        }),
      })
        .addTo(m)
        .bindTooltip(
          Object.assign(document.createElement("span"), { textContent: label }),
        )
        .on("click", () => (id ? run(id) : open(p)));
    }
    if (layer === "All" || layer === "In transit")
      for (let r of s.runs) {
        let b = get(s.bundles, r.b);
        if (b.state !== "In transit" || !r.left) continue;
        for (let id of Object.keys(r.alloc)) {
          let a = get(s.points, b.point),
            z = get(s.sites, get(s.needs, id).site);
          const link = L.polyline([coords(a), coords(z)], {
            color: "#ad5228",
            dashArray: "6 6",
            weight: 4,
          }).addTo(m);
          link
            .bindTooltip(
              Object.assign(document.createElement("span"), {
                textContent: r.who + " → " + z.name + " · View run",
              }),
            )
            .on("click", () => run(r.id));
          if (layer === "In transit")
            marker(
              z,
              "home",
              <Route size={17} />,
              r.who + " → " + z.name,
              r.id,
            );
        }
      }
    if (stops && selected) {
      if (route) {
        L.polyline(route.path, { weight: 8, color: "white" }).addTo(m);
        L.polyline(route.path, { weight: 5, color: "#1763bf" })
          .addTo(m)
          .on("click", () => run(selected.id));
      }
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
    obs.observe(ref.current!);
    fit();
    return () => {
      obs.disconnect();
      m.remove();
    };
  }, [geography, layer, route]);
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
        <div ref={ref} className="h-full" />
        <div className="zoom">
          <button aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
            <Minus />
          </button>
        </div>
      </div>
      {missing && (
        <small role="status">
          Street tiles unavailable. Open a run for directions.
        </small>
      )}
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
