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
export default function Delhi({
  s,
  open,
}: {
  s: Board;
  open: (p: Place) => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    [big, set] = useState(false);
  useEffect(() => {
    const m = (map.current = L.map(ref.current!, {
      zoomControl: false,
      scrollWheelZoom: false,
      zoomSnap: 0.1,
      attributionControl: false,
    }));
    L.control.attribution({ prefix: false }).addTo(m);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).addTo(m);
    const coords = (p: Place): L.LatLngTuple => [p.lat, p.lng];
    const all = [...s.points, ...s.sites];
    const fit = () => {
      m.invalidateSize();
      m.fitBounds(all.map(coords), {
        paddingTopLeft: [42, 46],
        paddingBottomRight: [50, 36],
      });
    };
    const obs = new ResizeObserver(fit);
    obs.observe(ref.current!);
    fit();
    function marker(p: Place, type: string, icon: any, label: string) {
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
        .on("click", () => open(p));
    }
    for (let r of s.runs) {
      let b = get(s.bundles, r.b);
      if (b.state !== "In transit" || !r.left) continue;
      for (let id of Object.keys(r.alloc)) {
        let a = get(s.points, b.point),
          z = get(s.sites, get(s.needs, id).site);
        const curve = Array.from({ length: 41 }, (_, i): L.LatLngTuple => {
          let t = i / 40;
          return [
            a.lat + (z.lat - a.lat) * t + 0.006 * Math.sin(t * Math.PI),
            a.lng + (z.lng - a.lng) * t + 0.005 * Math.sin(t * Math.PI),
          ];
        });
        L.polyline(curve, {
          color: "#087f66",
          dashArray: "6 7",
          weight: 3,
        }).addTo(m);
        marker(
          { ...z, lat: curve[20][0], lng: curve[20][1] },
          "truck",
          <Truck size={17} />,
          r.who + " → " + z.name,
        );
      }
    }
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
    return () => {
      obs.disconnect();
      m.remove();
    };
  }, [s.rev]);
  return (
    <section className={"panel map " + (big ? "full" : "")}>
      <div className="heading">
        <h2>Dispatch map</h2>
        <button
          className="icon"
          aria-label="Expand map"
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
          <i />
          Collection point
        </span>
        <span>
          <i />
          Shelter
        </span>
        <span>
          <i />
          In transit
        </span>
      </div>
    </section>
  );
}
