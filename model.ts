import { meters } from "./gps";

export const items = [
  "Blankets",
  "Jackets · S",
  "Jackets · M",
  "Jackets · L",
  "Jackets · XL",
];
const initialDrivers = ["Kavya", "Dev", "Riya", "Kabir", "Asha"];
export const people = ["Aarav", "Meera", "Rahul", "Isha", ...initialDrivers];
const siteList: [string, number, number][] = [
  ["Paharganj Shelter", 28.644, 77.216],
  ["Yamuna Night Shelter", 28.628, 77.251],
  ["Mandir Marg Home", 28.625, 77.195],
  ["Nizamuddin Shelter", 28.593, 77.251],
  ["Gole Market Home", 28.633, 77.205],
];
export type Role = "Coordinator" | "Volunteer" | "Shelter";
/** One member of the group, kept in the `people` item under their Cognito sub. */
export type Person = {
  name: string;
  email: string;
  role: Role;
  status: "pending" | "approved" | "suspended" | "rejected";
  owner?: boolean;
  requestedShelter?: string;
  site?: string;
  v: number;
};
export type People = Record<string, Person>;
export type ServiceArea = { name: string; lat: number; lng: number; radiusKm: number };
export type Member = Person & { sub: string; groupName?: string; area?: ServiceArea };
type Profile = Pick<Person, "name" | "email" | "role" | "site">;
/** The name the engine checks: a shelter's site id, anyone else's display name. */
export const whoOf = (p: Omit<Profile, "email">) =>
  p.role === "Shelter" ? (p.site ?? "") : p.name;
const shelterUsers = [
  "paharganj",
  "yamuna",
  "mandir-marg",
  "nizamuddin",
  "gole-market",
];
/** Local demo accounts. The Cognito stand-in knows them and dev:local approves them. */
export const accounts: Profile[] = [
  { email: "ananya@example.com", name: "Ananya Singh", role: "Coordinator" },
  ...people.map((name) => ({
    email: name.toLowerCase() + "@example.com",
    name,
    role: "Volunteer" as const,
  })),
  ...siteList.map(([name], i) => ({
    email: shelterUsers[i] + "@example.com",
    name,
    role: "Shelter" as const,
    site: "s" + i,
  })),
];
/** Works only with the local stand-in, which is the only place it is shown. */
export const demoPassword = "blanket2026";
export type Place = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  hours?: string;
  retired?: boolean;
} & (
  | { kind?: undefined; until?: never; note?: never }
  | { kind: "street"; until: number; note?: string }
);
/** Unverified reports live outside the board. */
export type Report = {
  id: string;
  lat: number;
  lng: number;
  people: number;
  items: string[];
  note?: string;
  time: number;
  until: number;
};
/** 10:00 IST on the next morning after `t`. */
export function nextMorning(t: number) {
  const day = 86400000,
    ten = (10 * 60 - 330) * 60000;
  return (Math.floor((t - ten) / day) + 1) * day + ten;
}
export type Bundle = {
  id: string;
  point: string;
  item: string;
  q: number;
  state: "Available" | "Reserved" | "In transit" | "Closed";
  time?: number;
  from?: string;
};
export type LogEntry = {
  time: number;
  what:
    | "claim"
    | "pickup"
    | "reduce"
    | "reroute"
    | "deliver"
    | "return"
    | "release"
    | "expire";
  q?: number;
  at?: string;
};
export type Need = {
  id: string;
  site: string;
  item: string;
  q: number;
  urgent: boolean;
  v: number;
  time: number;
};
export type Run = {
  // Need currently awaiting a receipt. Arrival does not transfer custody.
  arrivedAtNeed?: string;
  team?: {
    partner: string;
    joined: boolean;
    chat: { who: string; text: string; time: number }[];
  };
  id: string;
  b: string;
  who: string;
  left: number;
  alloc: Record<string, number>;
  expires: number;
  v: number;
  // Public tracking carries only the quantity bound for street stops.
  streetQty?: number;
  drops: { site?: string; street?: true; name: string; q: number; time: number }[];
  returned: number;
  log?: LogEntry[];
};
export type Offer = {
  id: string;
  item: string;
  q: number;
  point: string;
  due: number;
  bundle?: string;
  state:
    "Pending" | "Accepted" | "Declined" | "Cancelled" | "Received" | "Expired";
};
export const droppedAt = (drop: Run["drops"][number], site: Place) =>
  drop.site ? drop.site === site.id : drop.name === site.name;
export type Board = {
  area?: Pick<ServiceArea, "name" | "radiusKm">;
  offers?: Offer[];
  // Approved volunteers' names, sent only to approved members.
  crew?: string[];
  archived?: Record<string, number>;
  tracking?: { pct: number; minutes?: number; at: number; stop?: string };
  points: Place[];
  sites: Place[];
  bundles: Bundle[];
  needs: Need[];
  runs: Run[];
  events: { title: string; detail: string; time: number; type: string; private?: true }[];
  rev: number;
};
export const get = <T extends { id: string }>(a: T[], id: string) => {
  let x = a.find((t) => t.id === id);
  if (!x) throw Error("Record no longer exists");
  return x;
};
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const incoming = (s: Board, n: string) =>
  sum(s.runs.map((r) => r.alloc[n] || 0));
export const free = (r: Run) => r.left - sum(Object.values(r.alloc)) - (r.streetQty ?? 0);
type Spot = Pick<Place, "lat" | "lng">;
export const dist = (a: Spot, b: Spot) => meters(a, b) / 1000;
export function matches(s: Board, b: Bundle) {
  const point = get(s.points, b.point);
  if (point.retired) return [];
  return s.needs
    .filter((n) => n.item === b.item && n.q > 0)
    .flatMap((n) => {
      const site = get(s.sites, n.site),
        room = n.q - incoming(s, n.id);
      return site.retired || room <= 0 ? [] : [{ n, room, km: dist(point, site) }];
    })
    .sort(
      (a, b) =>
        Number(b.n.urgent) - Number(a.n.urgent) ||
        a.km - b.km ||
        a.n.time - b.n.time,
    );
}
function allocate(candidates: ReturnType<typeof matches>, left: number) {
  const add: Record<string, number> = {};
  for (const { room, n } of candidates) {
    if (!left) break;
    add[n.id] = Math.min(left, room);
    left -= add[n.id];
  }
  return add;
}
export function propose(s: Board, r: Run) {
  return allocate(matches(s, get(s.bundles, r.b)), free(r));
}
export function pickupPlan(s: Board, b: Bundle): Record<string, number> {
  const options = matches(s, b);
  const one = options.find((x) => x.room >= b.q);
  if (one) return { [one.n.id]: b.q };
  const plan = allocate(options, b.q);
  return sum(Object.values(plan)) === b.q ? plan : {};
}
export type PickupFilter = { kind: "point" | "need"; id: string };
export function serves(point: string, alloc: Run["alloc"], filter: PickupFilter | null) {
  if (!filter) return true;
  return filter.kind === "point" ? point === filter.id : alloc[filter.id] > 0;
}
export function counts(s: Board, item?: string) {
  const bundles = s.bundles.filter((b) => !item || b.item === item),
    runs = s.runs.filter((r) => bundles.some((b) => b.id === r.b)),
    arch = item
      ? (s.archived?.[item] ?? 0)
      : sum(Object.values(s.archived ?? {}));
  const stock = (state: string) =>
    sum(bundles.filter((b) => b.state === state).map((b) => b.q));
  return [
    stock("Available"),
    stock("Reserved"),
    sum(
      runs
        .filter((r) => get(bundles, r.b).state === "In transit")
        .map((r) => r.left),
    ),
    sum(runs.flatMap((r) => r.drops.map((d) => d.q))) + arch,
    sum(bundles.map((b) => b.q)) - sum(runs.map((r) => r.returned)) + arch,
  ];
}
export function seed(): Board {
  const t = Date.now(),
    places = (a: [string, number, number][], p: string) =>
      a.map(([name, lat, lng], i) => ({ name, lat, lng, id: p + i }));
  const points = places(
    [
      ["Karol Bagh Hub", 28.651, 77.19],
      ["Lodhi Road Centre", 28.58, 77.222],
      ["Rajendra Place", 28.636, 77.173],
      ["Daryaganj Hub", 28.645, 77.243],
    ],
    "p",
  );
  const sites = places(siteList, "s");
  const bundles: Bundle[] = [10, 12, 16, 20, 14, 24, 32, 8, 18, 12, 24, 40].map(
    (q, i) => ({
      id: "b" + i,
      point: "p" + [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3][i],
      item: items[[0, 2, 0, 3, 1, 0, 4, 0, 2, 0, 0, 1][i]],
      q,
      time: i === 6 ? t - 180000 : t - (120 - i * 5) * 60000,
      state:
        i < 7
          ? "Available"
          : i < 9
            ? "Reserved"
            : i < 11
              ? "In transit"
              : "Closed",
    }),
  );
  const needs: Need[] = [10, 6, 32, 24, 30, 8, 18, 12, 24, 0].map((q, i) => ({
    q,
    id: "n" + i,
    site: "s" + [0, 1, 2, 3, 4, 1, 2, 4, 0, 3][i],
    item: items[[0, 0, 4, 2, 3, 0, 2, 0, 0, 1][i]],
    urgent: i === 0,
    time: t - 5000000 + i,
    v: 1,
  }));
  // combine duplicate shelter/item needs
  needs[5].site = "s3";
  needs[8].site = "s2";
  const siteOf = (n: string) => get(sites, get(needs, n).site).name;
  const runs: Run[] = bundles.slice(7).map((b, i) => {
    const to = i === 4 ? sites[3].name : siteOf("n" + (5 + i));
    const [claimed, collected] = [[1], [2], [20, 6], [25, 10], [40, 30]][i];
    const log: LogEntry[] = [
      { time: t - claimed * 60000, what: "claim", q: b.q, at: to },
    ];
    if (collected)
      log.push({
        time: t - collected * 60000,
        what: "pickup",
        q: b.q,
        at: get(points, b.point).name,
      });
    if (i === 4) log.push({ time: t - 720000, what: "deliver", q: 40, at: to });
    return {
      id: "r" + i,
      b: b.id,
      who: initialDrivers[i],
      left: i === 4 ? 0 : b.q,
      alloc: i === 4 ? {} : { ["n" + (5 + i)]: b.q },
      expires: t + (14 - i) * 60000,
      v: 1,
      returned: 0,
      drops: i === 4 ? [{ q: 40, name: sites[3].name, time: t - 720000 }] : [],
      log,
    };
  });
  const events = [
    ["Pickup claimed", "Kavya · 8 blankets · Daryaganj Hub", "claim"],
    ["Donation added", "32 jackets · Rajendra Place", "donation"],
    ["On the way", "Riya · 12 blankets → Gole Market Home", "pickup"],
    ["Request updated", "Paharganj Shelter · 10 blankets", "request"],
    ["Delivery confirmed", "40 jackets · Nizamuddin Shelter", "deliver"],
    ["Pickup claimed", "Dev · 18 jackets · Karol Bagh Hub", "claim"],
  ].map(([title, detail, type], i) => ({
    title,
    detail,
    type,
    time: t - [1, 3, 6, 9, 12, 14][i] * 60000,
  }));
  return { points, sites, runs, needs, bundles, events, rev: 0 };
}
