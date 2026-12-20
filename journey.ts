import { hindi } from "./volunteer";
import {
  droppedAt,
  free,
  get,
  sum,
  type Board,
  type Bundle,
  type LogEntry,
  type Run,
} from "./model";

// Crockford base32: no I, L, O or U, so codes read cleanly aloud and on paper.
const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function hash(text: string, seed: number) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A short, stable code for a donation, such as K7Q2-M9XD (40 bits). */
export function trackingCode(id: string) {
  let n = hash(id, 0x811c9dc5) * 256 + (hash(id, 0x9e3779b9) & 255);
  let code = "";
  for (let i = 0; i < 8; i++) {
    code = alphabet[n % 32] + code;
    n = Math.floor(n / 32);
  }
  return code.slice(0, 4) + "-" + code.slice(4);
}

export const normalizeCode = (input: string) =>
  input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");

export function findByCode(s: Board, input: string) {
  const code = normalizeCode(input);
  if (code.length !== 8) return undefined;
  return s.bundles.find((b) => trackingCode(b.id).replace("-", "") === code);
}

/** "10 blankets", "1 jacket (M)". */
export function quantityText(q: number, item: string) {
  const [kind, size] = item.split(" · ");
  const word = kind.toLowerCase();
  return (
    q +
    " " +
    (q === 1 ? word.replace(/s$/, "") : word) +
    (size ? " (" + size + ")" : "")
  );
}

// A donation and any stock returned from it share one journey.
export function family(s: Board, b: Bundle) {
  const root = (b.from && s.bundles.find((x) => x.id === b.from)) || b;
  const members = [
    root,
    ...s.bundles.filter((x) => x.from === root.id && x.id !== root.id),
  ];
  const runs = s.runs.filter((r) => members.some((m) => m.id === r.b));
  return { root, members, runs };
}

export type Step = {
  time: number;
  text: string;
  kind: LogEntry["what"] | "donate";
};

const say: Record<LogEntry["what"], (e: LogEntry) => string> = {
  claim: (e) => "Claimed by a volunteer for " + e.at,
  pickup: () => "Collected by a volunteer",
  reduce: (e) => e.at + " now needs fewer · " + e.q + " waiting for a new stop",
  reroute: (e) => e.q + " rerouted to " + e.at,
  deliver: (e) => e.q + " received at " + e.at,
  return: (e) => e.q + " back in stock at " + e.at,
  release: (e) =>
    e.at
      ? e.at + " needs changed · claim released"
      : "Claim released · available again",
  expire: () => "Claim expired · available again",
};

const sayHindi: typeof say = {
  claim: e => hindi(e.at ?? "स्थल") + " के लिए पिकअप बुक हुआ",
  pickup: () => "स्वयंसेवक ने सामान ले लिया",
  reduce: e => hindi(e.at ?? "स्थल") + " की माँग घटी · " + e.q + " के लिए नया आश्रय चाहिए",
  reroute: e => e.q + " के लिए नया पड़ाव · " + hindi(e.at ?? "स्थल"),
  deliver: e => hindi(e.at ?? "स्थल") + " को मिले · " + e.q,
  return: e => hindi(e.at ?? "स्थल") + " में वापस आए · " + e.q,
  release: () => "बुकिंग रद्द · फिर उपलब्ध",
  expire: () => "बुकिंग का समय खत्म · फिर उपलब्ध",
};

/** Oldest first. Volunteers stay anonymous: donors see "a volunteer". */
export function journey(s: Board, b: Bundle, hi = false): Step[] {
  const { root, runs } = family(s, b);
  const steps: Step[] = [
    {
      time: root.time ?? 0,
      kind: "donate",
      text:
        hi ? `दान · ${hindi(get(s.points, root.point).name)} · ${root.q} ${hindi(root.item)}` : "Donated at " +
        get(s.points, root.point).name +
        " · " +
        quantityText(root.q, root.item),
    },
  ];
  for (const r of runs) {
    // Boards saved before custody logs existed still have their receipts.
    const log: LogEntry[] =
      r.log ??
      r.drops.map((d) => ({ time: d.time, what: "deliver", q: d.q, at: d.name }));
    for (const e of log)
      steps.push({ time: e.time, kind: e.what, text: (hi ? sayHindi : say)[e.what](e) });
  }
  return steps.sort((x, y) => x.time - y.time);
}

const list = (a: string[]) =>
  a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.at(-1) : a[0];

/** One line for the donor: where their items are right now. */
export function status(s: Board, b: Bundle) {
  const { root, members, runs } = family(s, b);
  const state = (r: Run) => get(s.bundles, r.b).state;
  const delivered = new Map<string, number>();
  for (const r of runs)
    for (const d of r.drops)
      delivered.set(d.name, (delivered.get(d.name) ?? 0) + d.q);
  const moving = runs.filter((r) => r.left > 0 && state(r) === "In transit");
  if (moving.length) {
    const to = [
      ...new Set(
        moving.flatMap((r) => [
          ...Object.keys(r.alloc).map((n) => get(s.sites, get(s.needs, n).site).name),
          ...(r.streetQty ? ["Street spot"] : []),
        ]),
      ),
    ];
    const loose = sum(moving.map(free)),
      total = sum([...delivered.values()]);
    return [
      to.length ? "On the way to " + list(to) : "Collected",
      loose ? loose + " waiting for a new stop" : "",
      total ? total + " delivered" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (members.some((m) => m.state === "Reserved"))
    return "Claimed · collection pending";
  const point = get(s.points, root.point).name;
  const stocked = members.filter((m) => m !== root && m.state === "Available");
  const back = stocked.length
    ? sum(stocked.map((m) => m.q)) + " back in stock at " + point
    : "";
  if (delivered.size)
    return [
      "Delivered · " +
        [...delivered].map(([name, q]) => q + " to " + name).join(", "),
      back,
    ]
      .filter(Boolean)
      .join(" · ");
  if (back) return "Returned to " + point + " · waiting for a volunteer";
  return "Waiting for a volunteer";
}

/** Only resolve stops already present on the public receipt. */
export function receiptStops(board: Board, id: string) {
  const fam = family(board, get(board.bundles, id));
  const moving = fam.runs.find(r => r.left && get(board.bundles, r.b).state === "In transit");
  const run = moving ?? fam.runs.find(r => r.left);
  const origin = board.points.find(p => p.id === (run ? get(board.bundles, run.b) : fam.root).point);
  const sites = board.sites.filter(p => p.kind !== "street");
  const stop = board.tracking?.stop;
  if (run) {
    const next = run.arrivedAtNeed || Object.keys(run.alloc)[0];
    const site = board.needs.find(n => n.id === next)?.site;
    const dest = stop ? sites.find(p => p.name === stop && stop !== "Street spot")
      : run.streetQty ? undefined : sites.find(p => p.id === site);
    return { origin, dest };
  }
  const drop = fam.runs.flatMap(r => r.drops).sort((a,b) => b.time - a.time)[0];
  return { origin, dest: drop && sites.find(p => droppedAt(drop, p)) };
}
