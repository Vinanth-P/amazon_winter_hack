import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Bike, Car, Crosshair, Minus, Plus, Route, RotateCcw } from "lucide-react";
import { tiles } from "./street";
import { chooseTravel, roadPlan, travel } from "./roads";
import type { Place } from "./model";
import { hindi } from "./volunteer";

type Plan = Awaited<ReturnType<typeof roadPlan>>;
const standalone = location.protocol === "file:" || location.pathname.endsWith("/practice.html");
const demo = standalone || new URLSearchParams(location.search).has("practice");

export function RideMap({ points, hi, pickup = true, roads = true }: {
  points: Place[]; hi: boolean; pickup?: boolean; roads?: boolean;
}) {
  // Board polling replaces objects even when the displayed route hasn't changed.
  return <RouteView key={JSON.stringify([points, pickup])} points={points} hi={hi} pickup={pickup} roads={roads} />;
}

function RouteView({points, hi, pickup, roads}: {points: Place[]; hi: boolean; pickup: boolean; roads: boolean}) {
  const ref = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const reset = useRef(() => {});
  const [plan, setPlan] = useState<Plan>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [mode, setMode] = useState(travel);
  // Road routes are paid Amazon calls, so the API serves them only to approved people.
  const route = points.length > 1 && !demo && roads;
  // RouteView remounts for a new set of stops, not for each board refresh.
  const [itinerary] = useState(points);
  useEffect(() => {
    if (!route) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await roadPlan(itinerary[0], itinerary.slice(1), true, mode);
        if (current) setPlan(result);
      } catch {
        if (current) setFailed(true);
      }
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [itinerary, route, attempt, mode]);

  useEffect(() => {
    if (!ref.current || standalone) return;
    const view = L.map(ref.current, {
      zoomControl: false, attributionControl: false, scrollWheelZoom: false,
      zoomSnap: 0.1, zoomAnimation: false, dragging: !L.Browser.mobile,
    });
    map.current = view;
    L.control.attribution({prefix:false}).addTo(view);
    tiles(view, () => setMissing(true), () => setLoaded(true));
    const coords: L.LatLngTuple[] = points.map(p => [p.lat, p.lng]);
    if (plan) {
      L.polyline(plan.path, {color: "#fff", weight: 8, opacity: .86}).addTo(view);
      L.polyline(plan.path, {color: "#1860ed", weight: 5}).addTo(view);
    }
    points.forEach((p, i) => {
      const dot = document.createElement("span");
      dot.textContent = i ? String(i) : pickup ? "A" : "✓";
      dot.dataset.letter = dot.textContent;
      const marker = L.marker(coords[i], {
        title: p.name,
        icon: L.divIcon({className: "ridePin " + (i ? "dropPin" : ""), html: dot, iconSize:[34,34], iconAnchor:[17,30]})
      }).addTo(view);
      const name = document.createElement("span");
      name.textContent = dot.textContent + " · " + (hi ? hindi(p.name) : p.name);
      marker.bindTooltip(name, {
        className:"ridePlace", direction: i % 2 ? "bottom" : "top",
        offset: [0, i % 2 ? 6 : -36], permanent: points.length < 4 && (i !== 1 || points.length === 2 || view.getSize().x > 600),
      });
    });
    const fit = () => {
      view.invalidateSize();
      const small = view.getSize().y < 320;
      view.fitBounds(plan?.path ?? coords, {
        paddingTopLeft:[Math.min(view.getSize().x * .25,135),small ? 68 : 115],
        paddingBottomRight:[Math.min(view.getSize().x * .30,135),small ? 98 : 116],
        maxZoom:15, animate:false,
      });
    };
    reset.current = fit;
    const observer = new ResizeObserver(fit);
    observer.observe(ref.current);
    fit();
    return () => {observer.disconnect(); view.remove(); map.current = null;};
  }, [hi, plan]);

  return <div className="rideGeo" aria-label={hi ? "यात्रा का नक्शा" : "Trip map"} role="region">
    {!standalone && <div ref={ref} className="rideTiles" />}
    {(standalone || (!loaded && missing)) && (
      <div className="rideFallback">
        <span>{hi ? "ऑफ़लाइन · पड़ाव" : "Offline · Stop order"}</span>
        <ol>{points.map((p,i) => <li key={i}>{hi ? hindi(p.name) : p.name}</li>)}</ol>
      </div>
    )}
    {!standalone && <div className="mapKeys">
      <button aria-label={hi ? "बड़ा करें" : "Zoom in"} onClick={() => map.current?.zoomIn()}><Plus /></button>
      <button aria-label={hi ? "छोटा करें" : "Zoom out"} onClick={() => map.current?.zoomOut()}><Minus /></button>
      <button aria-label={hi ? "पूरा रास्ता" : "Fit route"} onClick={() => reset.current()}><Crosshair /></button>
    </div>}
    {route && <div className="mapDistance" aria-live="polite">
      <Route />
      {plan ? <span className="routeText">
          <b>{plan.km} km · ~{plan.minutes} {hi ? "मिनट" : "min"}</b>
          <small>Amazon Location · {hi ? "लाइव ट्रैफ़िक" : "live traffic"}</small>
        </span>
        : failed ? <>
          {hi ? "सड़क मार्ग नहीं मिला" : "Road route unavailable"}
          <button onClick={() => { setFailed(false); retry(n => n + 1); }}>
            <RotateCcw />{hi ? "फिर कोशिश करें" : "Retry"}
          </button>
        </> : (hi ? "सड़क मार्ग खोज रहे हैं…" : "Finding road route…")}
      <button aria-label={hi ? "वाहन बदलें" : "Switch to " + (mode === "car" ? "scooter" : "car")} onClick={() => {
        const next = mode === "car" ? "scooter" : "car";
        chooseTravel(next);
        setMode(next);
        setPlan(undefined);
        setFailed(false);
      }}>
        {mode === "car" ? <Car /> : <Bike />}
        {mode === "car" ? (hi ? "कार" : "Car") : (hi ? "स्कूटर" : "Scooter")}
      </button>
    </div>}
    {plan && <small className="routeCredit">{hi ? "रास्ते" : "Routes"} · Amazon Location</small>}
  </div>;
}
