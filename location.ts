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
  type ReverseGeocodeRequest,
  type Address,
  type ReverseGeocodeResponse,
} from "@aws-sdk/client-geo-places";
import { check } from "./engine";
import { inIndia } from "./geography";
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
  { PlaceId: "fixture-ahmedabad", Title: "Ahmedabad", Position: [72.5714, 23.0225], city: "Ahmedabad" },
  { PlaceId: "fixture-navrangpura", Title: "Navrangpura", Position: [72.561, 23.036], city: "Ahmedabad" },
  { PlaceId: "fixture-paldi", Title: "Paldi", Position: [72.563, 23.012], city: "Ahmedabad" },
].map(({ city = "Delhi", ...p }) => ({
  ...p,
  Address: { Locality: city, Country: { Code3: "IND" }, Label: p.Title + ", " + city + ", India (fixture)" },
}));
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
        .map((p) => ({ Title: p.Title, Place: p })),
    };
  }
  if (op === "getPlace") {
    const fixture = fixturePlaces.find((p) => p.PlaceId === input.PlaceId);
    if (fixture) return fixture;
    const sample: SuggestResponse = calls.find((c) => c.op === "suggest")!.output;
    return sample.ResultItems?.find((i) => i.Place?.PlaceId === input.PlaceId)?.Place ?? {};
  }
  if (op === "reverse") {
    const [lng, lat] = input.QueryPosition;
    if (Math.hypot(77.21 - lng, 28.62 - lat) < 0.5)
      return calls.find((c) => c.op === op)!.output;
    const result = fixturePlaces.find(p => Math.hypot(p.Position[0] - lng, p.Position[1] - lat) < 0.3);
    return { ResultItems: result ? [result] : [] };
  }
  const hit = calls.find((c) => c.op === op && plain(c.input) === plain(input));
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
  const m = /^(-?\d{1,2}(?:\.\d{1,16})?),(-?\d{1,3}(?:\.\d{1,16})?)$/.exec(
    String(raw),
  );
  check(m, "Invalid location");
  const [lat, lng] = [m![1], m![2]].map((x) => Math.round(+x * 1e4) / 1e4);
  check(inIndia(lat, lng), "Location outside India");
  return { lat, lng };
}
const at = (p: Point) => [p.lng, p.lat];
const reverseRequest = (p: Point): ReverseGeocodeRequest => ({
  QueryPosition: at(p),
  MaxResults: 1,
  Filter: { IncludePlaceTypes: ["PointAddress", "InterpolatedAddress", "Street", "Locality"] },
  Language: "en",
});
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
export function suggest(text: string, bias?: Point) {
  const key = "suggest|" + (bias ? at(bias) : "") + "|" + text.toLowerCase();
  return cached<Suggestion[]>(key, async () => {
    const raw: SuggestResponse = await ask("suggest", {
      QueryText: text,
      MaxResults: 5,
      // Amazon needs a bias point or a box. Without a group area, search all of India.
      ...(bias ? { BiasPosition: at(bias) } : {}),
      Filter: { IncludeCountries: ["IND"], ...(!bias && { BoundingBox: [68, 6, 98, 38] }) },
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
async function storedPlace(placeId: unknown) {
  check(
    typeof placeId === "string" && /^[\w-]{1,1024}$/.test(placeId),
    "Choose an address from the suggestions.",
  );
  const raw: GetPlaceResponse = await ask("getPlace", {
    PlaceId: String(placeId),
    IntendedUse: "Storage",
    Language: "en",
  } satisfies GetPlaceRequest);
  const [lng, lat] = raw.Position ?? [];
  check(
    raw.PlaceId === placeId && Number.isFinite(lat) && Number.isFinite(lng),
    "Address unavailable. Choose another suggestion.",
  );
  check(inIndia(lat, lng) && indianAddress(raw.Address), "Choose an address in India.");
  return { lat, lng, address: raw.Address };
}
function indianAddress(address?: Address) {
  const country = address?.Country;
  return country?.Code3 ? country.Code3 === "IND" : country?.Code2 === "IN";
}
export async function storedPosition(placeId: string): Promise<Point> {
  const { lat, lng } = await storedPlace(placeId);
  return { lat, lng };
}

export async function resolveArea(input: unknown): Promise<Point & { name: string }> {
  if (!input || typeof input !== "object") throw Error("Choose an address or use GPS.");
  let position: Point, address: Address | undefined;
  if ("placeId" in input) {
    const place = await storedPlace(input.placeId);
    position = { lat: place.lat, lng: place.lng };
    address = place.address;
  } else {
    if (!("lat" in input && "lng" in input &&
      typeof input.lat === "number" && typeof input.lng === "number" && inIndia(input.lat, input.lng)))
      throw Error("Choose a location in India.");
    position = { lat: input.lat, lng: input.lng };
    const raw: ReverseGeocodeResponse = await ask("reverse", {
      ...reverseRequest(position),
      IntendedUse: "Storage",
    } satisfies ReverseGeocodeRequest);
    address = raw.ResultItems?.[0]?.Address;
    check(indianAddress(address), "Could not verify an Indian location. Search for a nearby town.");
  }
  const name = address?.Locality || address?.District || address?.SubRegion?.Name || address?.Region?.Name;
  if (!name) throw Error("Could not identify the area. Search for a nearby town.");
  return { ...position, name };
}
export function reverse(p: Point) {
  return cached<Spot | null>("reverse|" + at(p), async () => {
    const raw: ReverseGeocodeResponse = await ask("reverse", reverseRequest(p));
    const r = raw.ResultItems?.[0];
    if (!indianAddress(r?.Address)) return null;
    return spot(r?.Title, r?.Address?.Label, r?.Position) ?? null;
  });
}
