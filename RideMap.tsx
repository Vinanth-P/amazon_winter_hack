import { useEffect, useRef, useState } from "react";
import { Bike, Car, Crosshair, Minus, Plus, Route, RotateCcw } from "lucide-react";
import { MapView } from "./street";
import type { Keys } from "./map-view";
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
  const keys = useRef<Keys>(null);
  const [plan, setPlan] = useState<Plan>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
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

  const pins = points.map((p, i) => {
    const letter = i ? String(i) : pickup ? "A" : "✓";
    const named = points.length < 4 && (i !== 1 || points.length === 2 || innerWidth > 990);
    return {
      lat: p.lat, lng: p.lng, label: letter + " · " + (hi ? hindi(p.name) : p.name),
      className: "ridePin" + (i ? " dropPin" : pickup ? "" : " donePin"), anchor: "bottom" as const,
      body: <span data-letter={letter} />, tip: named ? i % 2 ? "bottom" as const : "top" as const : undefined,
    };
  });

  return <div className="rideGeo" aria-label={hi ? "यात्रा का नक्शा" : "Trip map"} role="region">
    {standalone ? (
      <div className="rideFallback">
        <span>{hi ? "ऑफ़लाइन · पड़ाव" : "Offline · Stop order"}</span>
        <ol>{points.map((p,i) => <li key={i}>{hi ? hindi(p.name) : p.name}</li>)}</ol>
      </div>
    ) : <>
      <MapView ref={keys} className="rideTiles" pins={pins} fit={plan?.path}
        lines={plan ? [{path: plan.path, color: "--route", casing: "--casing", width: 6}] : []}
        pad={(w, h) => ({top: h < 320 ? 84 : 110, bottom: h < 320 ? 44 : 84, left: Math.min(w * .2, 110), right: Math.min(w * .3, 130)})} />
      <div className="mapKeys">
        <button className="zoomKey" aria-label={hi ? "बड़ा करें" : "Zoom in"} onClick={() => keys.current?.zoom(1)}><Plus /></button>
        <button className="zoomKey" aria-label={hi ? "छोटा करें" : "Zoom out"} onClick={() => keys.current?.zoom(-1)}><Minus /></button>
        <button aria-label={hi ? "पूरा रास्ता" : "Fit route"} onClick={() => keys.current?.fit()}><Crosshair /></button>
      </div>
    </>}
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
  </div>;
}
