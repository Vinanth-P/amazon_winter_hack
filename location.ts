import {
  GeoRoutesClient,
  CalculateRoutesCommand,
  OptimizeWaypointsCommand,
  type CalculateRoutesResponse,
  type OptimizeWaypointsResponse,
  type LocalizedString,
  type RouteVehicleTravelStep,
} from "@aws-sdk/client-geo-routes";
import {
  GeoPlacesClient,
  GetPlaceCommand,
  SuggestCommand,
  ReverseGeocodeCommand,
  type GetPlaceRequest,
  type GetPlaceResponse,
  type SuggestResponse,
  type ReverseGeocodeResponse,
} from "@aws-sdk/client-geo-places";
import { check } from "./engine";
import recordings from "./fixtures/location.json";

export type Mode = "car" | "scooter";
export type Point = { lat: number; lng: number };
export type Step = {
  offset?: number;
  type: string;
  m: number;
  dir?: string;
  exit?: number;
  en?: string;
  hi?: string;
};
export type Route = {
  order: number[];
  km: number;
  minutes: number;
  legs: number[];
  path: [number, number][];
  steps: Step[][];
};
export type Spot = { title: string; address: string; lat: number; lng: number };
export type Suggestion = Spot & { placeId: string };
export type Op = "routes" | "optimize" | "suggest" | "reverse" | "getPlace";
type Ask = (op: Op, input: any) => Promise<any>;

const region = process.env.LOCATION_REGION || "ap-south-1";
const delhi = [77.209, 28.6139];
const travel = { car: "Car", scooter: "Scooter" } as const;
let routes: GeoRoutesClient, places: GeoPlacesClient;

export const amazon: Ask = async (op, input) => {
  routes ??= new GeoRoutesClient({ region });
  places ??= new GeoPlacesClient({ region });
  console.log("Amazon Location " + op);
  const { $metadata, ...out } =
    op === "routes"
      ? await routes.send(new CalculateRoutesCommand(input))
      : op === "optimize"
        ? await routes.send(new OptimizeWaypointsCommand(input))
        : op === "suggest"
          ? await places.send(new SuggestCommand(input))
          : op === "getPlace"
            ? await places.send(new GetPlaceCommand(input))
            : await places.send(new ReverseGeocodeCommand(input));
  return out;
};

const plain = (input: any) =>
  JSON.stringify({ ...input, DepartureTime: undefined });
const fixturePlaces = [
  { PlaceId: "fixture-karol", Title: "Karol Bagh", Position: [77.19, 28.651] },
  { PlaceId: "fixture-paharganj", Title: "Paharganj", Position: [77.216, 28.644] },
  { PlaceId: "fixture-sarai", Title: "Sarai Kale Khan", Position: [77.258, 28.589] },
];
export const recorded: Ask = async (op, input) => {
  const calls = recordings.calls as { op: Op; input: any; output: any }[];
  if (op === "suggest") {
    const q = input.QueryText.toLowerCase();
    const matches = (title: string) =>
      title.toLowerCase().includes(q) || q.includes(title.toLowerCase());
    const sample = calls.find((c) => c.op === "suggest" && matches(c.input.QueryText));
    if (sample) return sample.output;
    return {
      ResultItems: fixturePlaces
        .filter((p) => matches(p.Title))
        .map((p) => ({
          Title: p.Title,
          Place: { ...p, Address: { Label: p.Title + ", Delhi, India (fixture)" } },
        })),
    };
  }
  if (op === "getPlace") {
    const fixture = fixturePlaces.find((p) => p.PlaceId === input.PlaceId);
    if (fixture) return fixture;
    const sample: SuggestResponse = calls.find((c) => c.op === "suggest")!.output;
    return sample.ResultItems?.find((i) => i.Place?.PlaceId === input.PlaceId)?.Place ?? {};
  }
  const hit =
    calls.find((c) => c.op === op && plain(c.input) === plain(input)) ??
    (op === "reverse" ? calls.find((c) => c.op === op) : undefined);
  if (hit) return hit.output;
  if (op === "optimize")
    return { OptimizedWaypoints: input.Waypoints, ImpedingWaypoints: [] };
  const pts: number[][] = [
    input.Origin,
    ...(input.Waypoints ?? []).map((w: any) => w.Position),
    input.Destination,
  ];
  const speed = input.TravelMode === "Scooter" ? 5.2 : 3.3;
  const Legs = pts.slice(1).map((p, i) => {
    const q = pts[i],
      Distance = 1300 * Math.hypot((p[1] - q[1]) * 111, (p[0] - q[0]) * 97.6);
    return {
      Geometry: { LineString: [q, p] },
      VehicleLegDetails: {
        Summary: { Overview: { Distance, Duration: Distance / speed } },
        TravelSteps: [],
      },
    };
  });
  const total = (k: "Distance" | "Duration") =>
    Legs.reduce((n, l) => n + l.VehicleLegDetails.Summary.Overview[k], 0);
  return {
    Routes: [
      { Legs, Summary: { Distance: total("Distance"), Duration: total("Duration") } },
    ],
  };
};

let ask: Ask = process.env.LOCATION === "fixture" ? recorded : amazon;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();
export const useAsk = (fn: Ask) => {
  ask = fn;
  cache.clear();
};
function cached<T>(key: string, fn: () => Promise<T>): [Promise<T>, boolean] {
  const now = Date.now(),
    old = cache.get(key);
  if (old && now - old.at < 300000) return [old.value as Promise<T>, true];
  const value = fn();
  cache.delete(key);
  cache.set(key, { at: now, value });
  value.catch(() => cache.get(key)?.value === value && cache.delete(key));
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return [value, false];
}

export function point(raw: unknown): Point {
  const m = /^(-?\d{1,2}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?)$/.exec(
    String(raw),
  );
  check(m, "Invalid location");
  const [lat, lng] = [m![1], m![2]].map((x) => Math.round(+x * 1e4) / 1e4);
  check(lat > 6 && lat < 38 && lng > 68 && lng < 98, "Location outside India");
  return { lat, lng };
}
const at = (p: Point) => [p.lng, p.lat];
const word = (names: LocalizedString[] | undefined, lang: string) =>
  names?.find((n) => n.Language === lang)?.Value;
function step(s: RouteVehicleTravelStep): Step {
  const detail =
    s.TurnStepDetails ??
    s.RoundaboutExitStepDetails ??
    s.RoundaboutEnterStepDetails ??
    s.KeepStepDetails ??
    s.ExitStepDetails ??
    s.RampStepDetails ??
    s.UTurnStepDetails ??
    s.EnterHighwayStepDetails;
  const road = s.NextRoad?.RoadName?.length ? s.NextRoad : s.CurrentRoad;
  const exit =
    s.RoundaboutExitStepDetails?.RelativeExit ??
    (Number(s.ExitNumber?.[0]?.Value) || undefined);
  return {
    type: s.Type!,
    offset: s.GeometryOffset,
    m: s.Distance ?? 0,
    ...(detail?.SteeringDirection && { dir: detail.SteeringDirection }),
    ...(exit && { exit }),
    ...(word(road?.RoadName, "en") && { en: word(road?.RoadName, "en") }),
    ...(word(road?.RoadName, "hi") && { hi: word(road?.RoadName, "hi") }),
  };
}
export function parseRoute(raw: CalculateRoutesResponse, stops: number) {
  const r = raw.Routes?.[0],
    legs = r?.Legs ?? [];
  const path = legs.flatMap((l) =>
    (l.Geometry?.LineString ?? []).map(
      ([lng, lat]) => [+lat.toFixed(5), +lng.toFixed(5)] as [number, number],
    ),
  );
  check(
    r?.Summary &&
      Number.isFinite(r.Summary.Distance) &&
      Number.isFinite(r.Summary.Duration) &&
      legs.length === stops &&
      path.length,
    "Incomplete route",
  );
  return {
    km: Math.round(r!.Summary!.Distance! / 100) / 10,
    minutes: Math.ceil(r!.Summary!.Duration! / 60),
    legs: legs.map((l) =>
      Math.ceil((l.VehicleLegDetails?.Summary?.Overview?.Duration ?? 0) / 60),
    ),
    path,
    steps: legs.map((l) => (l.VehicleLegDetails?.TravelSteps ?? []).map(step)),
  };
}
async function best(start: Point, stops: Point[], mode: Mode) {
  const raw: OptimizeWaypointsResponse = await ask("optimize", {
    Origin: at(start),
    Waypoints: stops.map((p, i) => ({ Id: String(i), Position: at(p) })),
    TravelMode: travel[mode],
    DepartureTime: new Date().toISOString().slice(0, 19) + "Z",
  });
  const order = (raw.OptimizedWaypoints ?? [])
    .map((w) => Number(w.Id))
    .filter((i) => Number.isInteger(i) && i >= 0 && i < stops.length);
  check(
    !raw.ImpedingWaypoints?.length &&
      new Set(order).size === stops.length &&
      order.length === stops.length,
    "No road route reaches every stop",
  );
  return order;
}
export function route(start: Point, stops: Point[], mode: Mode, keep = false) {
  const many = stops.length > 1;
  const key = [mode, many && !keep ? "best" : "keep", ...[start, ...stops].map(at)].join("|");
  return cached<Route>(key, async () => {
    const order = many && !keep ? await best(start, stops, mode) : stops.map((_, i) => i);
    const sorted = order.map((i) => stops[i]);
    const raw = await ask("routes", {
      Origin: at(start),
      Destination: at(sorted.at(-1)!),
      ...(many && { Waypoints: sorted.slice(0, -1).map((p) => ({ Position: at(p) })) }),
      TravelMode: travel[mode],
      DepartNow: true,
      Traffic: { Usage: "UseTrafficData" },
      LegGeometryFormat: "Simple",
      TravelStepType: "TurnByTurn",
      Languages: ["en", "hi"],
    });
    return { order, ...parseRoute(raw, sorted.length) };
  });
}

const spot = (title = "", address = "", pos?: number[]): Spot | undefined =>
  pos && { title, address, lat: pos[1], lng: pos[0] };
export function suggest(text: string) {
  return cached<Suggestion[]>("suggest|" + text.toLowerCase(), async () => {
    const raw: SuggestResponse = await ask("suggest", {
      QueryText: text,
      MaxResults: 5,
      BiasPosition: delhi,
      Filter: { IncludeCountries: ["IND"] },
      AdditionalFeatures: ["Core"],
      Language: "en",
    });
    return (raw.ResultItems ?? []).flatMap((i) => {
      const placeId = i.Place?.PlaceId,
        result = spot(i.Title, i.Place?.Address?.Label, i.Place?.Position);
      return result && placeId ? [{ ...result, placeId }] : [];
    });
  });
}
export async function storedPosition(placeId: string): Promise<Point> {
  check(
    typeof placeId === "string" && /^[\w-]{1,1024}$/.test(placeId),
    "Choose an address from the suggestions.",
  );
  const raw: GetPlaceResponse = await ask("getPlace", {
    PlaceId: placeId,
    IntendedUse: "Storage",
    Language: "en",
  } satisfies GetPlaceRequest);
  const [lng, lat] = raw.Position ?? [];
  check(
    raw.PlaceId === placeId && Number.isFinite(lat) && Number.isFinite(lng),
    "Address unavailable. Choose another suggestion.",
  );
  return { lat, lng };
}
export function reverse(p: Point) {
  return cached<Spot | null>("reverse|" + at(p), async () => {
    const raw: ReverseGeocodeResponse = await ask("reverse", {
      QueryPosition: at(p),
      MaxResults: 1,
      Filter: { IncludePlaceTypes: ["PointAddress", "InterpolatedAddress", "Street"] },
      Language: "en",
    });
    const r = raw.ResultItems?.[0];
    return spot(r?.Title, r?.Address?.Label, r?.Position) ?? null;
  });
}
