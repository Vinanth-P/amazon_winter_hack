import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Warehouse,
  HeartHandshake,
  Truck,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Heart,
} from "lucide-react";
import { type Board, get, sum, incoming, type Place } from "./model";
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
    [big, set] = useState(false),
    [layer, choose] = useState("All");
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
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
        maxZoom: 19,
      }).addTo(m);
    const coords = (p: Place): L.LatLngTuple => [p.lat, p.lng];
    const all = [...s.points, ...s.sites].map(coords);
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
      if (layer === "In transit" && type !== "truck") return;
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
          const curve = Array.from({ length: 41 }, (_, i): L.LatLngTuple => {
            let t = i / 40;
            return [
              a.lat +
                (z.lat - a.lat) * t +
                (Math.abs(z.lat - a.lat) < 0.02 ? 0.019 : 0.003) *
                  Math.sin(t * Math.PI),
              a.lng +
                (z.lng - a.lng) * t +
                (Math.abs(z.lat - a.lat) < 0.02 ? -0.008 : 0.016) *
                  Math.sin(t * Math.PI),
            ];
          });
          all.push(...curve);
          L.polyline(curve, { color: "white", opacity: 0.94, weight: 6 }).addTo(
            m,
          );
          L.polyline(curve, {
            color: "#ad5228",
            dashArray: "5 6",
            weight: 3,
          }).addTo(m);
          marker(
            { ...z, lat: curve[20][0], lng: curve[20][1] },
            "truck",
            <Truck size={17} />,
            r.who + " → " + z.name,
            r.id,
          );
        }
      }
    if (layer !== "Shelters")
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
    if (layer !== "Collections")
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
  }, [s.rev, layer]);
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
          <Truck />
          In transit
        </span>
      </div>
    </section>
  );
}
