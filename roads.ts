import { get, people, type Board, type Place, type Run } from "./model";

export function companions(s: Board, r: Run) {
  const sites = (trip: Run) =>
    Object.keys(trip.alloc).map((n) => get(s.needs, n).site);
  const mine = sites(r),
    hub = get(s.bundles, r.b).point;
  return people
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

// Fixed start, open end. At most five shelters. One-way streets can make A→B and B→A different.
export function fastest(times: (number | null)[][]) {
  const n = times.length;
  if (n < 2 || n > 6 || !times.every((row) => row.length === n))
    throw Error("Invalid road matrix");
  let best = Infinity,
    order: number[] = [];
  function visit(i: number, route: number[], cost: number) {
    if (cost >= best) return;
    if (route.length === n - 1) {
      best = cost;
      order = route;
      return;
    }
    for (let j = 1; j < n; j++) {
      const dt = times[i][j];
      if (dt !== null && Number.isFinite(dt) && dt >= 0 && !route.includes(j))
        visit(j, [...route, j], cost + dt);
    }
  }
  visit(0, [], 0);
  if (!order.length) throw Error("No road route reaches every stop");
  return order;
}

let queue: Promise<void> = Promise.resolve();
function osrm(path: string) {
  const url =
    (
      import.meta.env?.VITE_ROUTER_URL || "https://router.project-osrm.org"
    ).replace(/\/$/, "") + path;
  const req = queue.then(async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw Error("Road service unavailable");
    const data = await res.json();
    if (data.code !== "Ok") throw Error("No road route");
    return data;
  });
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1100));
  queue = req.then(pause, pause);
  return req;
}
export async function roadPlan(origin: Place, stops: Place[], keepOrder = false) {
  const all = [origin, ...stops],
    coords = (points: Place[]) =>
      points.map((p) => p.lng + "," + p.lat).join(";");
  const order =
    keepOrder || stops.length === 1
      ? stops.map((_, i) => i + 1)
      : fastest(
          (
            await osrm(
              "/table/v1/driving/" + coords(all) + "?annotations=duration",
            )
          ).durations,
        );
  const sorted = order.map((i) => all[i]);
  const route = (
    await osrm(
      "/route/v1/driving/" +
        coords([origin, ...sorted]) +
        "?overview=full&geometries=geojson",
    )
  ).routes[0];
  const path: [number, number][] = route.geometry.coordinates.map(
    ([lng, lat]: number[]) => [lat, lng],
  );
  if (
    !path.length ||
    !Number.isFinite(route.distance) ||
    !Number.isFinite(route.duration) ||
    route.legs.length !== sorted.length
  )
    throw Error("Incomplete directions");
  return {
    sorted,
    path,
    km: (route.distance / 1000).toFixed(1),
    minutes: Math.ceil(route.duration / 60),
    legs: route.legs.map((leg: { duration: number }) =>
      Math.ceil(leg.duration / 60),
    ) as number[],
  };
}
export function routeStops(s: Board, r: Run) {
  const hub = get(s.points, get(s.bundles, r.b).point);
  const last = r.drops.at(-1);
  const start = last ? (s.sites.find((p) => p.name === last.name) ?? hub) : hub;
  const stops = Object.keys(r.alloc).map((id) =>
    get(s.sites, get(s.needs, id).site),
  );
  return { hub, start, stops };
}
