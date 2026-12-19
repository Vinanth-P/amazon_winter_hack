import { droppedAt, get, type Board, type Place, type Run } from "./model";
import type { Mode, Point, Route } from "./location";
import { idToken } from "./session";

export function companions(s: Board, r: Run, crew: string[]) {
  const sites = (trip: Run) =>
    Object.keys(trip.alloc).map((n) => get(s.needs, n).site);
  const mine = sites(r),
    hub = get(s.bundles, r.b).point;
  return crew
    .filter((name) => name !== r.who)
    .map((name) => {
      const others = s.runs.filter((t) => t.left && t.who === name);
      const shared = others.find((t) =>
        sites(t).some((id) => mine.includes(id)),
      );
      const sameHub = others.some((t) => get(s.bundles, t.b).point === hub);
      const reason = shared
        ? "Same stop · " +
          get(
            s.sites,
            sites(shared).find((id) => mine.includes(id))!,
          ).name
        : sameHub
          ? "Same pickup point"
          : others.length
            ? "On another run"
            : "";
      return {
        name,
        reason,
        rank: shared ? 0 : sameHub ? 1 : others.length ? 3 : 2,
      };
    })
    .sort((a, b) => a.rank - b.rank);
}

export function directions(stops: Place[], origin?: Place) {
  const ll = (p: Place) => p.lat + "," + p.lng;
  const query = new URLSearchParams({
    api: "1",
    travelmode: "driving",
    destination: ll(stops[stops.length - 1]),
  });
  if (origin) query.set("origin", ll(origin));
  if (stops.length > 1)
    query.set("waypoints", stops.slice(0, -1).map(ll).join("|"));
  return "https://www.google.com/maps/dir/?" + query;
}

const travelKey = "blanket-travel";
export function travel(): Mode {
  try {
    return localStorage.getItem(travelKey) === "scooter" ? "scooter" : "car";
  } catch {
    return "car";
  }
}
export function chooseTravel(mode: Mode) {
  try {
    localStorage.setItem(travelKey, mode);
  } catch {}
}
export async function roadPlan(
  origin: Point,
  stops: Place[],
  keepOrder = false,
  mode = travel(),
  signal?: AbortSignal,
) {
  const ll = (p: Point) => +p.lat.toFixed(5) + "," + +p.lng.toFixed(5);
  const query = new URLSearchParams({
    start: ll(origin),
    stops: stops.map(ll).join("|"),
    mode,
  });
  if (keepOrder) query.set("keep", "1");
  const token = await idToken();
  const res = await fetch(
    (import.meta.env?.VITE_API || "/api") + "/route?" + query,
    {
      headers: token ? { Authorization: "Bearer " + token } : {},
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000),
    },
  );
  if (!res.ok) throw Error("Road route unavailable");
  const route: Route = await res.json();
  return {
    ...route,
    sorted: route.order.map((i) => stops[i]),
    km: route.km.toFixed(1),
  };
}
export function routeStops(s: Board, r: Run) {
  const hub = get(s.points, get(s.bundles, r.b).point);
  const last = r.drops.at(-1);
  const start = last ? (s.sites.find((p) => droppedAt(last, p)) ?? hub) : hub;
  const stops = Object.keys(r.alloc).map((id) =>
    get(s.sites, get(s.needs, id).site),
  );
  return { hub, start, stops };
}
