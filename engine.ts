import {
  get,
  items,
  free,
  incoming,
  counts,
  propose,
  people,
  type Board,
  type Run,
  type LogEntry,
} from "./model";
const note = (r: Run, e: Omit<LogEntry, "time">, time: number) =>
  (r.log ??= []).push({ time, ...e });
export function check(
  ok: unknown,
  msg = "This changed. Refresh and try again.",
) {
  if (!ok) throw new Error(msg);
}
export function expire(s: Board, t: number) {
  let changed = false;
  for (const r of s.runs)
    if (r.left && r.expires <= t && get(s.bundles, r.b).state === "Reserved") {
      note(r, { what: "expire", q: r.left }, t);
      get(s.bundles, r.b).state = "Available";
      r.left = 0;
      r.alloc = {};
      r.v++;
      changed = true;
      s.events.unshift({
        title: "Claim expired",
        detail: r.who + " · Stock released",
        time: t,
        type: "release",
      });
    }
  return changed;
}
export function apply(s: Board, path: string, x: any, time = Date.now()) {
  const { q, item, who, role, op } = x,
    [, kind, id, action] = path.split("/");
  const valid = () =>
    check(
      Number.isInteger(q) && q >= 0 && q <= 999,
      "Enter a whole quantity up to 999",
    );
  function log(title: string, detail: string, type: string) {
    s.events.unshift({ title, detail, time, type });
  }
  const coord = () => check(role === "Coordinator", "Switch to Coordinator");
  const shelter = (site: string) =>
    check(
      role === "Shelter" && who === site,
      "Switch to the receiving shelter",
    );
  if (kind === "points") {
    coord();
    check(
      typeof x.name === "string" &&
        x.name.trim().length > 0 &&
        x.name.length < 50 &&
        Math.abs(x.lat - 28.62) < 0.45 &&
        Math.abs(x.lng - 77.21) < 0.45 &&
        Number.isFinite(x.lat) &&
        Number.isFinite(x.lng),
      "Enter a name and coordinates near Delhi",
    );
    check(
      ![...s.sites, ...s.points].some(
        (p) => p.name === x.name.trim() && p.id !== id,
      ),
      "Location name already in use",
    );
    const point = { name: x.name.trim(), lat: x.lat, lng: x.lng, id: id || op };
    if (id) Object.assign(get(s.points, id), point);
    else s.points.push(point);
    log(id ? "Point updated" : "Point added", point.name, "donation");
  } else if (kind === "donations") {
    coord();
    valid();
    check(q && items.includes(item), "Choose an item and positive quantity");
    const p = get(s.points, x.point);
    s.bundles.unshift({
      id: op,
      q,
      item,
      point: p.id,
      state: "Available",
      time,
    });
    log(
      "Donation added",
      q + " " + item.toLowerCase() + " · " + p.name,
      "donation",
    );
  } else if (kind === "requests") {
    valid();
    shelter(who);
    const place = get(s.sites, who);
    if (!id) {
      check(
        q &&
          items.includes(item) &&
          !s.needs.some((n) => n.item === item && n.site === who),
        "Edit the existing request or choose another item",
      );
      s.needs.push({
        id: op,
        site: who,
        item,
        q,
        urgent: !!x.urgent,
        v: 1,
        time,
      });
    } else {
      const n = get(s.needs, id);
      check(n.site === who && n.v === x.v);
      n.q = q;
      n.v++;
      n.urgent = !!x.urgent;
      let excess = incoming(s, id) - q;
      const affected = s.runs
        .filter((r) => r.alloc[id])
        .sort(
          (a, b) =>
            Number(get(s.bundles, b.b).state === "Reserved") -
              Number(get(s.bundles, a.b).state === "Reserved") ||
            b.expires - a.expires,
        );
      for (const r of affected) {
        if (excess <= 0) break;
        const b = get(s.bundles, r.b);
        if (b.state === "Reserved") {
          note(r, { what: "release", q: r.left, at: place.name }, time);
          excess -= r.alloc[id];
          r.left = 0;
          r.alloc = {};
          b.state = "Available";
          log("Claim released", r.who + " · Demand changed", "release");
        } else {
          let d = Math.min(excess, r.alloc[id]);
          note(r, { what: "reduce", q: d, at: place.name }, time);
          r.alloc[id] -= d;
          excess -= d;
          if (!r.alloc[id]) delete r.alloc[id];
        }
        r.v++;
      }
    }
    log(
      "Request updated",
      place.name +
        " · " +
        q +
        " " +
        (id ? get(s.needs, id).item : item).toLowerCase(),
      "request",
    );
  } else if (kind === "bundles") {
    check(role === "Volunteer" && people.includes(who));
    const b = get(s.bundles, id),
      n = get(s.needs, x.need);
    check(
      b.state === "Available",
      "Already claimed. Choose another pickup below.",
    );
    check(
      n.item === b.item && n.q - incoming(s, n.id) >= b.q,
      "Request changed. Choose another match.",
    );
    b.state = "Reserved";
    n.v++;
    s.runs.unshift({
      id: op,
      b: id,
      who,
      left: b.q,
      alloc: { [n.id]: b.q },
      expires: time + 900000,
      v: 1,
      drops: [],
      returned: 0,
      log: [
        { time, what: "claim", q: b.q, at: get(s.sites, n.site).name },
      ],
    });
    log(
      "Pickup claimed",
      who +
        " · " +
        b.q +
        " " +
        b.item.toLowerCase() +
        " · " +
        get(s.points, b.point).name,
      "claim",
    );
  } else {
    const r = get(s.runs, id),
      b = get(s.bundles, r.b);
    check(r.left && x.v === r.v, "Run changed. Review the latest allocation.");
    if (action !== "deliver")
      check(
        role === "Volunteer" && who === r.who,
        "Only the assigned volunteer can do this",
      );
    const reserved = b.state === "Reserved";
    for (const n of Object.keys(r.alloc)) get(s.needs, n).v++;
    r.v++;
    if (action === "release" || action === "pickup") {
      check(reserved);
      if (action === "release") {
        note(r, { what: "release", q: r.left }, time);
        r.left = 0;
        r.alloc = {};
        b.state = "Available";
        log("Claim released", who + " · " + b.item, "release");
      } else {
        b.state = "In transit";
        note(
          r,
          { what: "pickup", q: r.left, at: get(s.points, b.point).name },
          time,
        );
        log(
          "On the way",
          who + " · " + r.left + " " + b.item.toLowerCase(),
          "pickup",
        );
      }
    } else {
      check(b.state === "In transit");
      if (action === "reroute") {
        const add = propose(s, r);
        check(
          Object.keys(add).length &&
            JSON.stringify(add) === JSON.stringify(x.add),
          "Route changed. Review the new suggestion.",
        );
        for (const [k, v] of Object.entries(add)) {
          r.alloc[k] = (r.alloc[k] || 0) + v;
          get(s.needs, k).v++;
          note(
            r,
            { what: "reroute", q: v, at: get(s.sites, get(s.needs, k).site).name },
            time,
          );
        }
        log(
          "Route updated",
          who +
            " · " +
            Object.values(add).reduce((a, b) => a + b, 0) +
            " reassigned",
          "pickup",
        );
      } else if (action === "return") {
        const amount = free(r);
        check(amount > 0);
        r.left -= amount;
        r.returned += amount;
        s.bundles.unshift({
          ...b,
          id: op,
          state: "Available",
          q: amount,
          from: b.from ?? b.id,
          time,
        });
        note(
          r,
          { what: "return", q: amount, at: get(s.points, b.point).name },
          time,
        );
        log(
          "Return confirmed",
          who + " · " + amount + " at " + get(s.points, b.point).name,
          "donation",
        );
      } else {
        const n = get(s.needs, x.need);
        shelter(n.site);
        const amount = r.alloc[n.id];
        check(amount > 0 && n.q >= amount);
        const name = get(s.sites, n.site).name;
        n.q -= amount;
        r.left -= amount;
        delete r.alloc[n.id];
        r.drops.push({ name, q: amount, time });
        note(r, { what: "deliver", q: amount, at: name }, time);
        log(
          "Delivery confirmed",
          amount + " " + b.item.toLowerCase() + " · " + name,
          "deliver",
        );
      }
      if (!r.left) b.state = "Closed";
    }
  }
  for (const item of items) {
    const [a, b, c, d, total] = counts(s, item);
    check(total === a + b + c + d, "Stock imbalance");
  }
  for (const n of s.needs) check(n.q >= incoming(s, n.id), "Overallocated");
}
