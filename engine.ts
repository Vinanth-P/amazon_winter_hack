import {
  get,
  items,
  free,
  incoming,
  counts,
  droppedAt,
  propose,
  pickupPlan,
  type Board,
  type Place,
  type Run,
  type LogEntry,
} from "./model";
import { quantityText } from "./journey";
const note = (r: Run, e: Omit<LogEntry, "time">, time: number) =>
  (r.log ??= []).push({ time, ...e });
export function check(
  ok: unknown,
  msg = "This changed. Refresh and try again.",
) {
  if (!ok) throw new Error(msg);
}
function active(places: Place[], id: string) {
  const place = get(places, id);
  check(!place.retired, "This place has been retired.");
  return place;
}
export function expire(s: Board, t: number) {
  let changed = false;
  for (const gift of s.offers ?? []) {
    if (gift.due <= t && ["Pending", "Accepted"].includes(gift.state)) {
      gift.state = "Expired";
      changed = true;
    }
  }
  for (const r of s.runs)
    if (r.left && r.expires <= t && get(s.bundles, r.b).state === "Reserved") {
      note(r, { what: "expire", q: r.left }, t);
      get(s.bundles, r.b).state = "Available";
      r.left = 0;
      delete r.team;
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
export function apply(
  s: Board,
  path: string,
  x: any,
  time = Date.now(),
  crew: readonly string[] = [],
) {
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
  if (kind === "offers") {
    const offers = (s.offers ??= []);
    if (!id) {
      valid();
      check(
        role === "Donor" && q && items.includes(item) && x.confirmed === true,
        "Confirm the items and permission to donate.",
      );
      check(["Today", "Tomorrow"].includes(x.window), "Choose a drop-off day");
      check(
        offers.filter((o) => o.state === "Pending" || o.state === "Accepted")
          .length < 40,
        "The collection queue is full. Try again later.",
      );
      // Local midnight at the end of the chosen day in Delhi (UTC+05:30).
      const offset = 330 * 60000,
        day = 86400000;
      const due =
        (Math.floor((time + offset) / day) +
          (x.window === "Tomorrow" ? 2 : 1)) *
          day -
        offset;
      s.offers = [
        {
          id: op,
          item,
          q,
          point: active(s.points, x.point).id,
          due,
          state: "Pending",
        },
        ...offers.filter((o) => o.due > time - 7 * day),
      ];
    } else {
      const o = get(offers, id);
      check(
        o.state === "Accepted" || o.state === "Pending",
        "Offer is already closed",
      );
      if (action === "cancel") {
        check(role === "Donor");
        o.state = "Cancelled";
      } else {
        coord();
        if (action === "receive") {
          check(o.state === "Accepted", "Accept this offer first");
          o.state = "Received";
          o.bundle = op;
          return apply(
            s,
            "/donations",
            { op, who, role, item: o.item, point: o.point, q: o.q },
            time,
          );
        }
        check(
          o.state === "Pending" &&
            (action === "accept" || action === "decline"),
        );
        o.state = action === "accept" ? "Accepted" : "Declined";
      }
    }
  } else if (kind === "places") {
    coord();
    const all = [...s.sites, ...s.points];
    if (action === "retire") {
      const place = active(all, id);
      check(
        !s.offers?.some((o) => o.point === id && ["Pending", "Accepted"].includes(o.state)),
        "Finish the open donation offers here first.",
      );
      check(
        !s.bundles.some((b) => b.point === id && b.state !== "Closed"),
        "Deliver the remaining stock and finish all pickups here first.",
      );
      check(
        !s.runs.some((r) => r.left && (
          Object.keys(r.alloc).some((n) => get(s.needs, n).site === id) ||
          r.drops.some((d) => droppedAt(d, place))
        )),
        "Finish the active runs here first.",
      );
      check(!s.needs.some((n) => n.site === id && n.q), "Close open requests here first.");
      place.retired = true;
      log("Place retired", place.name, "place");
    } else {
      const name = typeof x.name === "string" ? x.name.trim() : "",
        hours = typeof x.hours === "string" ? x.hours.trim() : "";
      check(name && name.length <= 60, "Enter a name up to 60 characters.");
      check(hours && hours.length <= 100, "Enter opening hours up to 100 characters.");
      check(
        !all.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase()),
        "Location name already in use",
      );
      if (id) {
        check(action === "edit");
        const place = active(all, id);
        for (const r of s.runs)
          for (const d of r.drops)
            if (!d.site && d.name === place.name) d.site = id;
        Object.assign(place, { name, hours });
      } else {
        check(x.kind === "point" || x.kind === "shelter", "Choose a collection point or shelter.");
        const { lat, lng } = x;
        check(
          Number.isFinite(lat) && Number.isFinite(lng) &&
            Math.abs(lat - 28.62) < 0.45 && Math.abs(lng - 77.21) < 0.45,
          "Choose an address near Delhi.",
        );
        const places = x.kind === "point" ? s.points : s.sites;
        let key: string;
        do key = x.kind[0] + crypto.randomUUID().slice(0, 8);
        while (all.some((p) => p.id === key));
        places.push({ id: key, name, hours, lat, lng });
      }
      log(id ? "Place updated" : "Place added", name, "place");
    }
  } else if (kind === "donations") {
    coord();
    valid();
    check(q && items.includes(item), "Choose an item and positive quantity");
    const p = active(s.points, x.point);
    s.bundles.unshift({
      id: op,
      q,
      item,
      point: p.id,
      state: "Available",
      time,
    });
    log("Donation added", quantityText(q, item) + " · " + p.name, "donation");
  } else if (kind === "requests") {
    valid();
    shelter(who);
    const place = active(s.sites, who);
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
          delete r.team;
          r.alloc = {};
          b.state = "Available";
          log("Claim released", r.who + " · Demand changed", "release");
        } else {
          let d = Math.min(excess, r.alloc[id]);
          note(r, { what: "reduce", q: d, at: place.name }, time);
          if (r.arrivedAtNeed === id) delete r.arrivedAtNeed;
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
    check(role === "Volunteer" && crew.includes(who));
    const b = get(s.bundles, id);
    active(s.points, b.point);
    check(
      b.state === "Available",
      "Already claimed. Choose another pickup below.",
    );
    check(
      !s.runs.some(
        (r) => r.who === who && r.left && get(s.bundles, r.b).state === "Reserved",
      ),
      "Finish or release your current pickup first.",
    );
    let alloc: Record<string, number>;
    if (x.alloc) {
      alloc = pickupPlan(s, b);
      check(
        Object.keys(alloc).length > 1 &&
          JSON.stringify(alloc) === JSON.stringify(x.alloc),
        "Request changed. Review the stops again.",
      );
    } else {
      const n = get(s.needs, x.need);
      active(s.sites, n.site);
      check(
        n.item === b.item && n.q - incoming(s, n.id) >= b.q,
        "Request changed. Choose another match.",
      );
      alloc = { [n.id]: b.q };
    }
    b.state = "Reserved";
    const destinations = Object.entries(alloc).map(([k, qty]) => {
      const n = get(s.needs, k);
      n.v++;
      return (
        (Object.keys(alloc).length > 1 ? qty + " to " : "") +
        get(s.sites, n.site).name
      );
    });
    s.runs.unshift({
      id: op,
      b: id,
      who,
      left: b.q,
      alloc,
      expires: time + 900000,
      v: 1,
      drops: [],
      returned: 0,
      log: [{ time, what: "claim", q: b.q, at: destinations.join(", ") }],
    });
    log(
      "Pickup claimed",
      who +
        " · " +
        quantityText(b.q, b.item) +
        " · " +
        get(s.points, b.point).name,
      "claim",
    );
  } else {
    const r = get(s.runs, id),
      b = get(s.bundles, r.b);
    if (action === "team") {
      check(
        r.left &&
          (role === "Coordinator" ||
            (role === "Volunteer" && crew.includes(who))),
        "Run unavailable",
      );
      const lead = role === "Volunteer" && who === r.who;
      const team = r.team;
      if (x.intent === "invite") {
        check(
          lead && !team && crew.includes(x.partner) && who !== x.partner,
          "Choose another volunteer",
        );
        r.team = { partner: x.partner, joined: false, chat: [] };
      } else {
        if (!team) throw Error("Invitation ended");
        const invited = role === "Volunteer" && who === team.partner;
        if (x.intent === "join") {
          check(invited && !team.joined);
          check(
            !s.runs.some(
              (other) =>
                other.left && other.team?.joined && other.team.partner === who,
            ),
            "Already helping on another run",
          );
          team.joined = true;
        } else if (x.intent === "leave") {
          check(lead || invited);
          delete r.team;
        } else {
          check(
            x.intent === "message" &&
              team.joined &&
              (lead || invited || role === "Coordinator"),
            "Join the run first",
          );
          check(
            typeof x.text === "string" && x.text.trim() && x.text.length <= 160,
            "Enter a message up to 160 characters",
          );
          team.chat = [
            ...team.chat.slice(-11),
            { who, text: x.text.trim(), time },
          ];
        }
      }
      return;
    }
    check(r.left && x.v === r.v, "Run changed. Review the latest allocation.");
    if (action === "deliver")
      check(
        !r.arrivedAtNeed || r.arrivedAtNeed === x.need,
        "The volunteer is at another stop.",
      );
    else
      check(
        role === "Volunteer" && who === r.who,
        "Only the assigned volunteer can do this",
      );
    const reserved = b.state === "Reserved";
    if (action === "leave") {
      check(b.state === "In transit" && r.arrivedAtNeed);
      delete r.arrivedAtNeed;
      r.v++;
      log("Arrival cancelled", who, "pickup");
      return;
    }
    if (action === "arrive") {
      check(b.state === "In transit" && !r.arrivedAtNeed);
      const n = get(s.needs, x.need);
      check(r.alloc[n.id] > 0);
      r.arrivedAtNeed = n.id;
      r.v++;
      log("Volunteer arrived", who + " · " + get(s.sites, n.site).name, "pickup");
      return;
    }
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
        log("On the way", who + " · " + quantityText(r.left, b.item), "pickup");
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
          if (r.arrivedAtNeed === k) delete r.arrivedAtNeed;
          r.alloc[k] = (r.alloc[k] || 0) + v;
          get(s.needs, k).v++;
          note(
            r,
            {
              what: "reroute",
              q: v,
              at: get(s.sites, get(s.needs, k).site).name,
            },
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
        if (r.arrivedAtNeed === n.id) delete r.arrivedAtNeed;
        delete r.alloc[n.id];
        r.drops.push({ site: n.site, name, q: amount, time });
        note(r, { what: "deliver", q: amount, at: name }, time);
        log(
          "Delivery confirmed",
          quantityText(amount, b.item) + " · " + name,
          "deliver",
        );
      }
      if (!r.left) b.state = "Closed";
    }
    if (!r.left) delete r.team;
  }
  for (const item of items) {
    const [a, b, c, d, total] = counts(s, item);
    check(total === a + b + c + d, "Stock imbalance");
  }
  for (const n of s.needs) check(n.q >= incoming(s, n.id), "Overallocated");
}
