import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bike, Car, Crosshair, LocateFixed, Minus, Plus, Route, RotateCcw } from "lucide-react";
import { MapView } from "./street";
import { Guidance } from "./Guidance";
import type { Keys } from "./map-view";
import { chooseTravel, roadPlan, travel } from "./roads";
import type { Place } from "./model";
import { hindi } from "./volunteer";
import { arrived, fresh, left, meters, reroute, track, type Fix, type Guide, type Point } from "./gps";
import { progressAlong } from "./positions";
import { idToken } from "./session";

import { api } from "./scope";

async function postLivePosition(runId: string, body: object, signal?: AbortSignal) {
  const token = await idToken();
  if (!token || signal?.aborted) return;
  await fetch(api + "/positions/" + runId, {
    method: "POST",
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
  });
}

type Plan = Awaited<ReturnType<typeof roadPlan>>;
type Gps = "idle" | "finding" | "on" | "weak" | "lost" | "denied" | "off";
export type Leg = { run: string; id: string; from: Place; to: Place };
export type Live = ReturnType<typeof useLive>;
const standalone = location.protocol === "file:" || location.pathname.endsWith("/practice.html");
const demo = standalone || new URLSearchParams(location.search).has("practice");
const demoRoutes = import.meta.env.VITE_DEMO_ROUTES === "1";
const gpsText: Record<Gps, [string, string]> = {
  idle: demoRoutes
    ? ["Uses your location for this demo route.", "इस डेमो मार्ग के लिए आपकी जगह का उपयोग होता है।"]
    : ["Sends your location to Amazon Location for directions.", "रास्ता दिखाने के लिए आपकी जगह Amazon Location को भेजी जाएगी।"],
  finding: ["Finding your position…", "आपकी जगह खोज रहे हैं…"],
  on: ["", ""],
  weak: ["Waiting for a more accurate GPS fix…", "और सटीक GPS का इंतज़ार है…"],
  lost: ["GPS unavailable. Retrying while this page is open.", "GPS नहीं मिला। पेज खुला रहने पर फिर कोशिश करेंगे।"],
  denied: ["Allow location to see yourself on the map.", "नक्शे पर अपनी जगह देखने के लिए लोकेशन की अनुमति दें।"],
  off: ["This browser can’t share its location.", "यह ब्राउज़र लोकेशन नहीं दे सकता।"],
};

function usePlan(points: Place[], on: boolean) {
  const [plan, setPlan] = useState<Plan>();
  const [failed, setFailed] = useState(false);
  const [attempt, again] = useState(0);
  const [mode, setMode] = useState(travel);
  // RouteView remounts for a new set of stops, not for each board refresh.
  const [itinerary] = useState(points);
  useEffect(() => {
    if (!on) return;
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
  }, [itinerary, on, attempt, mode]);
  return {
    plan, failed, mode,
    retry: () => { setFailed(false); again((n) => n + 1); },
    switchMode: () => {
      const next = mode === "car" ? "scooter" : "car";
      chooseTravel(next);
      setMode(next);
      setPlan(undefined);
      setFailed(false);
    },
  };
}

type Ride = {
  key: string;
  run?: string;
  gps: Gps;
  guide: Guide;
  routed: number;
  mode: ReturnType<typeof travel>;
  request?: { from: Point; to: Place };
  plan?: Plan;
  failed?: boolean;
};

function visibility(change: () => void) {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
}

function stopped(run: string) {
  try { return sessionStorage.getItem("gps-paused") === run; } catch { return false; }
}

export function useLive(leg: Leg | undefined) {
  const key = leg ? JSON.stringify([leg.run, leg.id, leg.from.id, leg.from.lat, leg.from.lng, leg.to.lat, leg.to.lng]) : "";
  const visible = useSyncExternalStore(visibility, () => !document.hidden);
  const [ride, set] = useState<Ride>(() => ({ key: "", gps: "idle", guide: fresh, mode: travel(), routed: 0 }));
  const { run, guide, mode, request, plan, failed, gps } = ride;
  const active = gps !== "idle" && gps !== "off" && gps !== "denied";
  if (key !== ride.key) {
    const same = leg && leg.run === run;
    const keep = same && active;
    set({
      key, run: leg?.run, gps: same ? gps : !leg || stopped(leg.run) ? "idle"
        : navigator.geolocation ? "finding" : "off", mode: same ? mode : travel(),
      guide: keep ? { ...guide, near: 0, off: 0 } : fresh,
      routed: same ? ride.routed : 0,
      request: leg && { from: keep && guide.fix && visible ? guide.fix : leg.from, to: leg.to },
    });
  }

  useEffect(() => {
    if (!request) return;
    const cancel = new AbortController();
    const stop = () => cancel.abort();
    if ("at" in request.from) {
      if (document.hidden) stop();
      document.addEventListener("visibilitychange", stop);
    }
    roadPlan(request.from, [request.to], true, mode, cancel.signal).then(
      (p) => set((r) => r.request === request
        ? { ...r, plan: p, request: undefined, guide: { ...r.guide, off: 0 } } : r),
      () => set((r) => r.request === request ? { ...r, failed: true, request: undefined, plan: undefined } : r),
    );
    return () => {
      stop();
      document.removeEventListener("visibilitychange", stop);
    };
  }, [request, mode]);

  useEffect(() => {
    if (!active || !visible || !leg) return;
    const to = leg.to;
    let watching = true;
    const opts = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
    const take = (pos: GeolocationPosition) => {
      if (!watching || document.hidden) return;
      const c = pos.coords, now = Date.now();
      const fix: Fix = { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, at: pos.timestamp, heading: c.heading ?? undefined };
      set((r) => {
        if (r.key !== key) return r;
        const next = track(r.guide, fix, r.plan?.path ?? [], to);
        if (next === r.guide) return c.accuracy > 75 ? { ...r, gps: "weak" } : r;
        const state: Ride = { ...r, gps: "on", guide: next };
        if (!r.request && reroute(next, r.routed, now))
          return { ...state, routed: now, request: { from: fix, to } };
        return state;
      });
    };
    const fail = (e: GeolocationPositionError) => {
      if (!watching || document.hidden) return;
      set((r) => e.code === 1 ? { ...r, gps: "denied", guide: fresh } : { ...r, gps: "lost" });
    };
    const id = navigator.geolocation.watchPosition(take, fail, opts);
    return () => {
      watching = false;
      navigator.geolocation.clearWatch(id);
    };
  }, [key, active, visible]);

  useEffect(() => {
    if (!run || !visible || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined, on = true;
    navigator.wakeLock.request("screen").then((l) => {
      if (on && !document.hidden) lock = l;
      else void l.release();
    }, () => {});
    return () => {
      on = false;
      void lock?.release();
    };
  }, [run, visible]);

  const togo = plan && guide.dot ? left(plan.path, plan.minutes, guide.dot) : undefined;
  const sent = useRef<{ run: string; lat: number; lng: number; postedAt: number } | null>(null);
  const pausedAt = useRef(0);
  const latestPos = useRef<{ leg?: Leg; pos?: Fix; togo?: ReturnType<typeof left>; planKm?: number }>({});
  latestPos.current = {
    leg,
    pos: guide.dot ?? guide.fix,
    togo,
    planKm: plan ? Number(plan.km) : undefined,
  };
  const pushRef = useRef<() => void>(null);

  useEffect(() => {
    if (demo || !active || !leg) {
      pushRef.current = null;
      return;
    }
    if (!visible) {
      pausedAt.current = latestPos.current.pos?.at ?? 0;
      sent.current = null;
      pushRef.current = null;
      return;
    }
    const ac = new AbortController();
    let busy = false,
      queued = false;
    const push = () => {
      if (ac.signal.aborted || document.hidden) return;
      if (busy) {
        queued = true;
        return;
      }
      const { leg: cur, pos, togo: rem, planKm } = latestPos.current;
      if (!cur || !pos) return;
      if (pausedAt.current && pos.at <= pausedAt.current) return;
      const prev = sent.current;
      const now = Date.now();
      const first = !prev || prev.run !== cur.run;
      const moved = !first && meters(prev, pos) >= 25;
      const due = !first && now - prev.postedAt >= 5000;
      if (!first && !moved && !due) return;
      const fallback = progressAlong(cur.from, cur.to, pos);
      const km = rem ? Math.round(rem.km * 10) / 10 : fallback.km;
      const minutes = rem ? rem.minutes : fallback.minutes;
      const pct =
        rem && planKm
          ? Math.max(0, Math.min(100, Math.round((1 - rem.km / planKm) * 100)))
          : fallback.pct;
      pausedAt.current = 0;
      busy = true;
      sent.current = { run: cur.run, lat: pos.lat, lng: pos.lng, postedAt: now };
      postLivePosition(
        cur.run,
        {
          lat: pos.lat,
          lng: pos.lng,
          accuracy: pos.accuracy,
          ...(Number.isFinite(pos.heading) && { heading: pos.heading }),
          at: pos.at,
          minutes,
          km,
          pct,
          stopId: cur.id,
        },
        ac.signal,
      )
        .catch(() => {})
        .finally(() => {
          busy = false;
          if (queued && !ac.signal.aborted) {
            queued = false;
            push();
          }
        });
    };
    pushRef.current = push;
    push();
    const timer = window.setInterval(push, 5000);
    return () => {
      ac.abort();
      clearInterval(timer);
      pushRef.current = null;
    };
  }, [leg?.run, active, visible]);

  useEffect(() => {
    pushRef.current?.();
  }, [guide.dot?.lat, guide.dot?.lng, guide.dot?.at, leg?.id]);

  function route(mode: Ride["mode"], from: Point) {
    if (leg) set({ ...ride, mode, failed: false, plan: undefined, request: { from, to: leg.to } });
  }

  return {
    leg, plan, failed, mode, gps, active, visible, routing: !!request,
    togo,
    dot: guide.dot,
    fix: guide.fix,
    arrived: arrived(guide),
    toggle: () => {
      try {
        if (leg && active) sessionStorage.setItem("gps-paused", leg.run);
        else sessionStorage.removeItem("gps-paused");
      } catch { /* The in-memory toggle still works in private browsing. */ }
      if (!active) return set({ ...ride, gps: navigator.geolocation ? "finding" : "off" });
      if (leg && !demo) {
        sent.current = null;
        pausedAt.current = 0;
        postLivePosition(leg.run, { stop: true }).catch(() => {});
      }
      set({ ...ride, gps: "idle", guide: fresh, failed: false, plan: undefined,
        request: leg && { from: leg.from, to: leg.to } });
    },
    retry: () => leg && route(mode, guide.fix ?? leg.from),
    switchMode: () => {
      const next = mode === "car" ? "scooter" : "car";
      chooseTravel(next);
      if (leg) route(next, guide.fix ?? leg.from);
    },
  };
}

export function Handle({ lift, set, hi }: { lift: number; set: (n: number) => void; hi: boolean }) {
  const swipe = useRef({ y: 0, moved: false });
  return <button className="sheetHandle" aria-label={lift < 2 ? (hi ? "पैनल ऊपर करें" : "Show more") : (hi ? "पैनल नीचे करें" : "Show less")}
    onPointerDown={(e) => { swipe.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerUp={(e) => {
      const dy = e.clientY - swipe.current.y;
      if (Math.abs(dy) < 12) return;
      swipe.current.moved = true;
      set(Math.max(0, Math.min(2, lift + (dy < 0 ? 1 : -1) * (Math.abs(dy) > 160 ? 2 : 1))));
    }}
    onClick={() => { if (!swipe.current.moved) set(lift === 2 ? 0 : lift + 1); swipe.current.moved = false; }} />;
}

export function RideMap({ points, hi, pickup = true, roads = true, live }: {
  points: Place[]; hi: boolean; pickup?: boolean; roads?: boolean; live?: Live;
}) {
  // Board polling replaces objects even when the displayed route hasn't changed.
  return <RouteView key={live?.leg?.run ?? JSON.stringify([points, pickup])} points={points} hi={hi} pickup={pickup} roads={roads} live={live} />;
}

function RouteView({points, hi, pickup, roads, live}: {points: Place[]; hi: boolean; pickup: boolean; roads: boolean; live?: Live}) {
  const keys = useRef<Keys>(null);
  const [follow, setFollow] = useState(true);
  // Road routes are paid Amazon calls, so the API serves them only to approved people.
  const overview = usePlan(points, points.length > 1 && !demo && roads && !live);
  const r = live ?? overview;
  const route = !!live || (points.length > 1 && !demo && roads);
  const path = live?.togo?.rest ?? r.plan?.path;
  const note = live ? gpsText[live.gps][hi ? 1 : 0] : "";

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
      <MapView ref={keys} className="rideTiles" pins={pins} fit={r.plan?.path}
        lines={path ? [{path, color: "--route", casing: "--casing", width: 6}] : []}
        me={live?.dot} follow={follow} onDrag={() => live?.dot && setFollow(false)}
        pad={live
          ? (w, h) => ({
              top: innerWidth <= 990 ? Math.min(h * .38, 116) : 80,
              bottom: innerWidth <= 990 ? Math.min(h * .26, 74) : 56,
              left: Math.min(w * .15, 80), right: Math.min(w * .15, 80),
            })
          : (w, h) => ({top: h < 320 ? 84 : 110, bottom: h < 320 ? 44 : 84, left: Math.min(w * .2, 110), right: Math.min(w * .3, 130)})} />
      <div className="mapKeys">
        <button className="zoomKey" aria-label={hi ? "बड़ा करें" : "Zoom in"} onClick={() => keys.current?.zoom(1)}><Plus /></button>
        <button className="zoomKey" aria-label={hi ? "छोटा करें" : "Zoom out"} onClick={() => keys.current?.zoom(-1)}><Minus /></button>
        {live?.dot && !follow
          ? <button className="recenter" aria-label={hi ? "मेरी जगह" : "Recenter"} onClick={() => setFollow(true)}><LocateFixed />{hi ? "मेरी जगह" : "Recenter"}</button>
          : <button aria-label={hi ? "पूरा रास्ता" : "Fit route"} onClick={() => { if (live?.dot) setFollow(false); keys.current?.fit(); }}><Crosshair /></button>}
      </div>
    </>}
    {route && <div className="mapDistance" aria-live="polite">
      <Route />
      {r.plan ? <span className="routeText">
          <b>{live?.arrived ? (hi ? "आप पहुँच गए" : "You’ve arrived")
            : live?.togo ? `~${live.togo.minutes} ${hi ? "मिनट" : "min"} · ${live.togo.km.toFixed(1)} km ${hi ? "बाकी" : "left"}`
            : `${r.plan.km} km · ~${r.plan.minutes} ${hi ? "मिनट" : "min"}`}</b>
          <small>{demoRoutes ? (hi ? "डेमो मार्ग" : "Demo route") : "Amazon Location · " + (hi ? "लाइव ट्रैफ़िक" : "live traffic")}</small>
        </span>
        : r.failed ? <>
          {hi ? "सड़क मार्ग नहीं मिला" : "Road route unavailable"}
          <button onClick={r.retry}>
            <RotateCcw />{hi ? "फिर कोशिश करें" : "Retry"}
          </button>
        </> : (hi ? "सड़क मार्ग खोज रहे हैं…" : "Finding road route…")}
      <button aria-label={hi ? "वाहन बदलें" : "Switch to " + (r.mode === "car" ? "scooter" : "car")} onClick={r.switchMode}>
        {r.mode === "car" ? <Car /> : <Bike />}
        {r.mode === "car" ? (hi ? "कार" : "Car") : (hi ? "स्कूटर" : "Scooter")}
      </button>
    </div>}
    {live && <div className="mapNote">
      <button onClick={() => { setFollow(true); live.toggle(); }}>
        <LocateFixed />
        {live.active ? (hi ? "GPS बंद करें" : "Stop GPS") : (hi ? "GPS चालू करें" : "Start GPS")}
      </button>
      {note && <span role="status">{note}</span>}
      {live.active && <Guidance live={live} hi={hi} />}
    </div>}
  </div>;
}
