import {
  get,
  items,
  free,
  incoming,
  counts,
  dist,
  droppedAt,
  nextMorning,
  propose,
  pickupPlan,
  type Board,
  type Need,
  type Place,
  type Report,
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
const near = (lat: unknown, lng: unknown) =>
  typeof lat === "number" && typeof lng === "number" &&
  Math.abs(lat - 28.62) < 0.45 && Math.abs(lng - 77.21) < 0.45;
const round = (x: number) => Math.round(x * 1000) / 1000;
const recipient = (p: Place) => p.kind === "street" ? "Street spot" : p.name;
export function newReport(x: any, id: string, time: number): Report {
  check(near(x.lat, x.lng), "Choose a spot in Delhi.");
  check(
    Number.isInteger(x.people) && x.people >= 1 && x.people <= 50,
    "Enter how many people, from 1 to 50.",
  );
  check(
    Array.isArray(x.items) && x.items.length &&
      new Set(x.items).size === x.items.length &&
      x.items.every((i: unknown) => typeof i === "string" && items.includes(i)),
    "Choose what they need.",
  );
  const text =
    typeof x.note === "string" ? x.note.replace(/\s+/g, " ").trim() : "";
  check(text.length <= 140, "Keep the landmark under 140 characters.");
  return {
    id,
    lat: round(x.lat),
    lng: round(x.lng),
    people: x.people,
    items: items.filter((i) => x.items.includes(i)),
    ...(text && { note: text }),
    time,
    until: nextMorning(time),
  };
}
function settle(s: Board, time: number) {
  let changed = false;
  const closed = new Set<string>();
  for (const p of s.sites) {
    if (p.kind !== "street") continue;
    const mine = s.needs.filter((n) => n.site === p.id);
    if (p.until <= time)
      for (const n of mine) {
        const held = incoming(s, n.id);
        if (n.q > held) {
          n.q = held;
          n.v++;
          changed = true;
        }
      }
    if (mine.some((n) => n.q)) continue;
    if (!p.retired) {
      p.retired = true;
      delete p.note;
      changed = true;
      s.events.unshift({ title: "Street report closed", detail: p.name, time, type: "request", private: true });
    }
    // A split run starts its next leg at the previous drop.
    if (p.until <= time || !s.runs.some((r) => r.left && r.drops.at(-1)?.site === p.id))
      closed.add(p.id);
  }
  if (closed.size) {
    s.needs = s.needs.filter((n) => !closed.has(n.site));
    s.sites = s.sites.filter((p) => !closed.has(p.id));
    changed = true;
  }
  return changed;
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
  return settle(s, t) || changed;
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
  function log(title: string, detail: string, type: string, hidden = false) {
    const event: Board["events"][number] = { title, detail, time, type };
    if (hidden) event.private = true;
    s.events.unshift(event);
  }
  const coord = () => check(role === "Coordinator", "Switch to Coordinator");
  const shelter = (site: string) =>
    check(
      role === "Shelter" && who === site,
      "Switch to the receiving shelter",
    );
  // Lowers a need to `q`. Claims not yet collected are released first, then the newest runs carry less.
  function cut(n: Need, q: number, at: string) {
    n.q = q;
    n.v++;
    let excess = incoming(s, n.id) - q;
    const affected = s.runs
      .filter((r) => r.alloc[n.id])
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
        note(r, { what: "release", q: r.left, at }, time);
        excess -= r.alloc[n.id];
        r.left = 0;
        delete r.team;
        r.alloc = {};
        b.state = "Available";
        log("Claim released", r.who + " · Demand changed", "release");
      } else {
        let d = Math.min(excess, r.alloc[n.id]);
        note(r, { what: "reduce", q: d, at }, time);
        if (r.arrivedAtNeed === n.id) delete r.arrivedAtNeed;
        r.alloc[n.id] -= d;
        excess -= d;
        if (!r.alloc[n.id]) delete r.alloc[n.id];
      }
      r.v++;
    }
  }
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
    check(!id || get(all, id).kind !== "street", "This is a temporary street stop.");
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
        check(near(lat, lng), "Choose an address near Delhi.");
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
    check(place.kind !== "street");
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
      n.urgent = !!x.urgent;
      cut(n, q, place.name);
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
  } else if (kind === "reports") {
    check(
      role === "Coordinator" || (role === "Volunteer" && crew.includes(who)),
      "Only approved volunteers and coordinators can verify reports.",
    );
    const r: Report = x.report;
    check(r.until > time, "This report has expired.");
    if (role !== "Coordinator")
      check(
        near(x.at?.lat, x.at?.lng) && dist(x.at, r) <= 0.2,
        "Go within 200 m of the report to verify it.",
      );
    check(s.sites.filter((p) => p.kind === "street" && !p.retired).length < 40,
      "40 street stops are active. Finish a stop before verifying another report.");
    let key: string;
    do key = "t" + crypto.randomUUID().slice(0, 8);
    while (s.sites.some((p) => p.id === key || p.name === "Street spot · " + key.slice(1, 5).toUpperCase()));
    const name = "Street spot · " + key.slice(1, 5).toUpperCase();
    s.sites.push({
      id: key,
      name,
      lat: r.lat,
      lng: r.lng,
      kind: "street",
      until: r.until,
      ...(r.note && { note: r.note }),
    });
    r.items.forEach((item, i) =>
      s.needs.push({ id: key + "-" + i, site: key, item, q: r.people, urgent: true, v: 1, time }),
    );
    log(
      "Street report verified",
      name + " · " + r.people + (r.people === 1 ? " person" : " people"),
      "request",
      true,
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
    let expires = time + 900000;
    const destinations = Object.entries(alloc).map(([k, qty]) => {
      const n = get(s.needs, k), site = get(s.sites, n.site);
      if (site.kind === "street") {
        check(site.until > time, "This report has expired.");
        expires = Math.min(expires, site.until);
      }
      n.v++;
      return (
        (Object.keys(alloc).length > 1 ? qty + " to " : "") +
        recipient(site)
      );
    });
    s.runs.unshift({
      id: op,
      b: id,
      who,
      left: b.q,
      alloc,
      expires,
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
    // A reroute or another shelter's receipt advances the entire run. A shelter
    // can still confirm its unchanged count, once, before it has any drops here.
    const unchangedStop = action === "deliver" && role === "Shelter"
      && Number.isInteger(x.v) && x.v >= 2 && x.v < r.v
      && b.state === "In transit" && x.expectedQty > 0 && x.expectedQty === r.alloc[x.need]
      && get(s.needs, x.need).site === who && !r.drops.some(d => d.site === who);
    check(r.left && (x.v === r.v || unchangedStop), "Run changed. Review the latest allocation.");
    if (action === "deliver" || action === "nobody")
      check(
        !r.arrivedAtNeed || r.arrivedAtNeed === x.need,
        "The volunteer is at another stop.",
      );
    if (action !== "deliver")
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
      const site = get(s.sites, n.site);
      log("Volunteer arrived", who + " · " + site.name, "pickup", site.kind === "street");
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
              at: recipient(get(s.sites, get(s.needs, k).site)),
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
      } else if (action === "return" || action === "nobody") {
        const point = get(s.points, b.point).name;
        let amount = free(r);
        if (action === "nobody") {
          const n = get(s.needs, x.need), spot = get(s.sites, n.site);
          amount = r.alloc[n.id];
          check(spot.kind === "street" && amount > 0);
          delete r.alloc[n.id];
          delete r.arrivedAtNeed;
          // Other couriers still hold their items until they reroute or return them.
          for (const m of s.needs) if (m.site === spot.id) cut(m, 0, recipient(spot));
          log(
            "Nobody at the street spot",
            spot.name + " · " + amount + " back in stock at " + point,
            "release",
            true,
          );
        } else {
          check(amount > 0);
          log("Return confirmed", who + " · " + amount + " at " + point, "donation");
        }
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
        note(r, { what: "return", q: amount, at: point }, time);
      } else {
        const n = get(s.needs, x.need);
        const site = get(s.sites, n.site);
        if (site.kind === "street")
          check(
            role === "Volunteer" && who === r.who,
            "Only the assigned volunteer can do this",
          );
        else shelter(n.site);
        const amount = r.alloc[n.id];
        check(amount > 0 && n.q >= amount);
        n.q -= amount;
        r.left -= amount;
        if (r.arrivedAtNeed === n.id) delete r.arrivedAtNeed;
        delete r.alloc[n.id];
        r.drops.push({
          site: n.site, name: site.name, q: amount, time,
          ...(site.kind === "street" && { street: true as const }),
        });
        note(r, { what: "deliver", q: amount, at: recipient(site) }, time);
        log(
          "Delivery confirmed",
          quantityText(amount, b.item) + " · " + site.name,
          "deliver",
          site.kind === "street",
        );
      }
      if (!r.left) b.state = "Closed";
    }
    if (!r.left) delete r.team;
  }
  settle(s, time);
  for (const item of items) {
    const [a, b, c, d, total] = counts(s, item);
    check(total === a + b + c + d, "Stock imbalance");
  }
  for (const n of s.needs) check(n.q >= incoming(s, n.id), "Overallocated");
}
