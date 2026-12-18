import { useState, useEffect, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Search,
  ArrowLeftRight,
  Activity,
  Moon,
  Sun,
  Bell,
  Building2,
  CircleDot,
  MapPinned,
  ExternalLink,
  CalendarDays,
  LayoutDashboard,
  Package,
  Truck,
  HeartHandshake,
  MapPin,
  ChevronDown,
  Plus,
  PackageCheck,
  ClipboardCheck,
  CheckCircle2,
  ArrowRight,
  ArrowUpRight,
  HandHeart,
  X,
  Warehouse,
  History,
  RotateCcw,
  Clock3,
  UserRound,
  ChevronRight,
  ShieldCheck,
  Route,
  Menu,
  LogOut,
} from "lucide-react";
import { Drawing, Emblem, Skyline, Jacket } from "./art";
import Delhi from "./map";
import {
  Compare,
  comparison,
  practice,
  PracticeProgress,
  PracticeStart,
  tryAction,
  type Step,
} from "./practice";
import { Landing } from "./landing";
import { Give, Intake } from "./intake";
import { RoadPlan } from "./street";
import { Follow, Share, Team } from "./travel";
import { directions } from "./roads";
import { Journey } from "./parts";
import { DonationReceipt, Tracker } from "./track";
import { trackingCode, quantityText } from "./journey";
import { buzz, chime, routeChanges, routeMessage, unlockAudio } from "./alert";
import {
  accessToken,
  clearSession,
  loadSession,
  saveSession,
  type Session,
} from "./session";
import {
  type Account,
  account,
  type Board,
  type Place,
  type Run,
  type Need,
  items,
  people,
  counts,
  seed,
  sum,
  get,
  free,
  incoming,
  propose,
  matches,
  pickupPlan,
} from "./model";
import "@fontsource-variable/inter";
import "@fontsource-variable/instrument-sans";
import "@fontsource/dm-mono/latin-400.css";
import "./style.css";
import "./field.css";
const api = import.meta.env.VITE_API || "/api";
const pages = ["Dispatch", "Inventory", "Runs", "Shelters"],
  icons = [LayoutDashboard, Package, Truck, HeartHandshake];
const roles = ["Coordinator", "Volunteer", "Shelter"];
const inventoryColumns = [
  "Available",
  "Reserved",
  "In transit",
  "Delivered",
  "Donated",
];
const types: any = {
  claim: [ClipboardCheck, "blue"],
  donation: [Package, "gold"],
  pickup: [Truck, "purple"],
  deliver: [CheckCircle2, "green"],
  request: [HandHeart, "pink"],
  release: [History, "blue"],
};
const sessionEnded = "Your session ended. Sign in again.";
const time = (t: number) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
function App({
  me,
  onSignOut,
}: {
  me: Account | null;
  onSignOut: (notice?: string) => void;
}) {
  const [startTime] = useState(() => performance.now());
  const [steps, record] = useState<Step[]>([]);
  const [night, toggle] = useState(
    document.documentElement.dataset.theme !== "day",
  );
  function switchTheme() {
    const mode = night ? "day" : "night";
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem("blanket-theme", mode);
    } catch {}
    toggle(!night);
  }
  const modeButton = (
    <button
      className="theme"
      title={night ? "Use light mode" : "Use dark mode"}
      aria-label={night ? "Use light mode" : "Use dark mode"}
      onClick={switchTheme}
    >
      {night ? <Sun /> : <Moon />}
    </button>
  );

  const [s, set] = useState<Board>(seed),
    [ready, readySet] = useState(practice),
    [offline, off] = useState(false),
    [busy, wait] = useState(false),
    [page, go] = useState(me?.role === "Shelter" ? 3 : 0),
    [role, R] = useState<string>(me ? me.role : roles[1]),
    [who, W] = useState(me ? me.who : "Aarav"),
    [modal, M] = useState(""),
    [selected, S] = useState(""),
    [msg, tell] = useState(""),
    [filter, F] = useState("All"),
    [site, P] = useState("p0"),
    [latest, T] = useState(Date.now());
  const [search, query] = useState(""),
    [category, categorySet] = useState("All items"),
    [runState, runSet] = useState("All");
  const itemOK = (item: string) =>
    category === "All items" || item.startsWith(category);
  const contains = (text: string) =>
    text.toLowerCase().includes(search.trim().toLowerCase());
  useEffect(() => {
    query("");
    categorySet("All items");
    window.scrollTo(0, 0);
  }, [page, role, who]);
  useEffect(() => {
    if (!modal) return;
    const before = document.activeElement as HTMLElement;
    const dlg = document.querySelector<HTMLElement>(".dialog")!;
    const focusable = () =>
      Array.from(
        dlg.querySelectorAll<HTMLElement>(
          "button:enabled,input:enabled,select:enabled,a[href]",
        ),
      );
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const list = focusable(),
        first = list[0],
        last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    };
    focusable()[0]?.focus();
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", trap);
      before?.focus({ preventScroll: true });
    };
  }, [modal]);
  const retry = useRef({ key: "", op: "" }),
    version = useRef(0),
    timer = useRef(0);
  const accountModal = practice ? "Switch role" : "Account";
  const coord = role === roles[0],
    vol = role === roles[1],
    sh = role === roles[2];
  function notify(text: string) {
    tell(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tell(""), 4800);
  }
  // Tell a carrier the moment a shelter's cut leaves items without a stop.
  const seen = useRef<Board | null>(null);
  const [flagged, flag] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const prev = seen.current;
    seen.current = s;
    if (!prev || !vol || practice) return;
    const changed = routeChanges(prev, s, who);
    if (!changed.length) return;
    buzz();
    chime();
    notify(routeMessage(prev, s, changed[0]));
    if (document.hidden || page !== 2) flag(true);
  }, [s, ready]);
  useEffect(() => {
    const clear = () => {
      if (!document.hidden && page === 2) flag(false);
    };
    clear();
    document.addEventListener("visibilitychange", clear);
    return () => document.removeEventListener("visibilitychange", clear);
  }, [page]);
  useEffect(() => {
    document.title =
      (flagged ? "● Route changed · " : "") + "Blanket Run · Delhi dispatch";
  }, [flagged]);
  useEffect(() => {
    document.addEventListener("pointerdown", unlockAudio);
    return () => document.removeEventListener("pointerdown", unlockAudio);
  }, []);
  const selectedRun =
    modal === "Run details" ? s.runs.find((r) => r.id === selected) : undefined;
  useEffect(() => {
    if (modal === "Run details" && !selectedRun) {
      M("");
      notify("This run is no longer on the board. Showing the latest data.");
    }
  }, [modal, selectedRun]);
  async function refresh() {
    try {
      const token = await accessToken();
      if (!token) return onSignOut(sessionEnded);
      const resp = await fetch(api + "/board", {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(5000),
      });
      if (resp.status === 401) return onSignOut(sessionEnded);
      if (!resp.ok) throw Error();
      const data: Board = await resp.json();
      set((old) => (old.rev > data.rev ? old : data));
      readySet(true);
      off(false);
      T(Date.now());
    } catch {
      off(true);
    }
  }
  useEffect(() => {
    if (!practice) refresh();
    const i = practice ? undefined : setInterval(refresh, 2000);
    function close(e: KeyboardEvent) {
      if (e.key === "Escape") M("");
    }
    window.addEventListener("keydown", close);
    return () => {
      clearInterval(i);
      window.removeEventListener("keydown", close);
    };
  }, []);
  function switchTo(r: string, w: string) {
    tell("");
    R(r);
    W(w);
    go(r === roles[2] ? 3 : 0);
    M("");
    F("All");
  }
  function open(m: string, id = "", v = 0) {
    version.current = v;
    S(id);
    M(m);
  }
  async function send(path: string, x: any = {}, next = page) {
    if (busy || offline) return;
    if (practice) {
      try {
        const result = tryAction(s, path, {
          ...x,
          who,
          role,
          op: crypto.randomUUID(),
        });
        set(result.next);
        if (result.action)
          record([
            ...steps,
            {
              action: result.action,
              ms: Math.round(performance.now() - startTime),
            },
          ]);
        T(Date.now());
        notify(result.event.title + " · " + result.event.detail);
        go(next);
        F("All");
        M("");
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Please retry the action.",
        );
      }
      return;
    }
    wait(true);
    const key = JSON.stringify([path, x, role, who]);
    if (retry.current.key !== key)
      retry.current = { key, op: crypto.randomUUID() };
    try {
      const token = await accessToken();
      if (!token) return onSignOut(sessionEnded);
      const res = await fetch(api + path, {
        method: /^\/(requests|points)\//.test(path) ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ ...x, op: retry.current.op }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) return onSignOut(sessionEnded);
      const body = await res.json();
      if (res.status >= 500) throw Error();
      retry.current.key = "";
      if (res.ok) {
        notify(body.event.title + " · " + body.event.detail);
        go(next);
        F("All");
      } else notify(body.error);
      if (!path.endsWith("/team")) M("");
      await refresh();
      if (res.ok && (path === "/donations" || path.endsWith("/receive")))
        open("Donation receipt", body.op);
      return res.ok;
    } catch {
      off(true);
      notify("No confirmation received. Check the board before retrying.");
    } finally {
      wait(false);
    }
  }
  if (!ready)
    return (
      <div className="p-12">
        {offline
          ? "Dispatch unavailable. Check the local server and DynamoDB."
          : "Connecting to Delhi dispatch…"}
      </div>
    );
  const display = sh ? get(s.sites, who).name : who;
  const numbers = counts(s),
    mine = s.runs.filter(
      (r) => (r.who === who || r.team?.partner === who) && r.left,
    );
  const place = (id: string) => get([...s.points, ...s.sites], id);
  const name = (id: string) => place(get(s.needs, id).site).name;
  const needs = s.needs.filter((n) => !sh || n.site === who);
  const choices = s.bundles
    .filter((b) => b.state === "Available")
    .map((b) => {
      const alloc = pickupPlan(s, b);
      const stops = Object.keys(alloc);
      return {
        b,
        alloc,
        stops,
        m: matches(s, b).find((x) => x.n.id === stops[0]),
      };
    })
    .filter((x) => x.m && (!practice || x.stops.length === 1))
    .sort(
      (a, b) =>
        Number(b.m!.n.urgent) - Number(a.m!.n.urgent) ||
        a.stops.length - b.stops.length ||
        a.m!.km - b.m!.km ||
        a.m!.n.time - b.m!.n.time,
    );
  const active = s.runs.filter((r) => r.left);
  const custody = active.filter(
    (r) => free(r) > 0 && (!vol || r.who === who) && !sh,
  );
  const urgent = needs.filter((n) => n.urgent && n.q > incoming(s, n.id));
  const alerts = custody.length + urgent.length;
  const alertButton = (
    <button
      className="alerts"
      aria-label={"Needs attention, " + alerts}
      title="Needs attention"
      onClick={() => open("Needs attention")}
    >
      <Bell />
      {alerts > 0 && <i />}
    </button>
  );
  const blankets = counts(s, "Blankets");
  const shownNeeds = needs
    .filter((n) => itemOK(n.item) && contains(name(n.id) + " " + n.item))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const shownChoices = choices.filter(
    ({ b, stops }) =>
      itemOK(b.item) &&
      contains(
        b.item + " " + place(b.point).name + " " + stops.map(name).join(" "),
      ),
  );
  const toolbar = (placeholder: string) => (
    <div className="tools">
      <div className="search">
        <Search />
        <input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={search}
          onChange={(e) => query(e.target.value)}
        />
      </div>
      <select
        aria-label="Item category"
        value={category}
        onChange={(e) => categorySet(e.target.value)}
      >
        {["All items", "Blankets", "Jackets"].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </div>
  );
  const noMatches = (
    <div className="noMatches">
      No matches found.{" "}
      <button
        className="link"
        onClick={() => {
          query("");
          categorySet("All items");
        }}
      >
        Clear filters
      </button>
    </div>
  );
  function feed(all = false) {
    return (
      <div className="feed">
        {s.events.slice(0, all ? 60 : 5).map((e, i) => {
          let [I, color] = types[e.type] || types.claim;
          const min = Math.floor((latest - e.time) / 60000);
          return (
            <div className="event" key={i}>
              <span className={"badge " + color}>
                <I />
              </span>
              <div className="grow min-w-0">
                <div className="flex justify-between gap-1 items-center">
                  <b>{e.title}</b>
                  <small>
                    {all
                      ? time(e.time)
                      : min < 1
                        ? "Just now"
                        : min < 60
                          ? min + "m ago"
                          : time(e.time)}
                  </small>
                </div>
                <p>{e.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  function table(runs: Run[]) {
    return (
      <div className="overflow-auto">
        <table>
          <thead>
            <tr>
              {[
                "Volunteer",
                "Pickup point",
                "Destination",
                "Bundle",
                "Status",
                "",
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => {
              let b = get(s.bundles, r.b);
              return (
                <tr key={r.id} onClick={() => open("Run details", r.id)}>
                  <td>
                    <span className="initial">{r.who[0]}</span>
                    {r.who}
                  </td>
                  <td>{place(b.point).name}</td>
                  <td>
                    {Object.keys(r.alloc).map(name).join(", ") ||
                      "Awaiting route"}
                  </td>
                  <td>{quantityText(r.left, b.item)}</td>
                  <td>
                    <span
                      className={
                        "pill " +
                        (free(r)
                          ? "gold"
                          : b.state === "Reserved"
                            ? "blue"
                            : "green")
                      }
                    >
                      {free(r) ? "Route change" : b.state}
                    </span>
                  </td>
                  <td>
                    <button aria-label="View run">
                      <ChevronRight />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!runs.length && <p className="p-6">No active runs</p>}
      </div>
    );
  }
  function run(r: Run) {
    const b = get(s.bundles, r.b),
      add = propose(s, r),
      recipients = new Set(r.drops.map((d) => d.name)).size,
      reserved = b.state === "Reserved",
      own = vol && who === r.who;
    const act = (action: string, extra = {}) =>
      send("/runs/" + r.id + "/" + action, { v: r.v, ...extra });
    return (
      <section
        key={r.id}
        className={"panel card runCard " + (free(r) ? "changed" : "")}
      >
        <div className="flex justify-between items-center">
          <b>
            {r.who} · {quantityText(b.q, b.item)}
          </b>
          <span className={"pill " + (r.left && reserved ? "gold" : "green")}>
            {r.left
              ? b.state
              : r.returned
                ? "Returned"
                : r.drops.length
                  ? "Delivered"
                  : "Released"}
          </span>
        </div>
        <div className="allocation" aria-label="Bundle allocation">
          {[
            ...Object.entries(r.alloc).map(([k, q]) => ({ label: name(k), q })),
            ...r.drops.map((d) => ({ label: d.name + " received", q: d.q })),
            { label: "In custody", q: free(r) },
            { label: "Returned", q: r.returned },
          ].map((x, i) =>
            x.q > 0 ? (
              <span
                key={i}
                title={x.label}
                className={x.label === "In custody" ? "excess" : ""}
                style={{ flex: x.q }}
              >
                {x.q}
              </span>
            ) : null,
          )}
        </div>
        <p>
          <Warehouse /> Pickup · {place(b.point).name}
        </p>
        {reserved && r.left > 0 && <p>Collect by {time(r.expires)} IST</p>}
        {Object.entries(r.alloc).map(([id, q]) => (
          <div className="line" key={id}>
            <span>{name(id)}</span>
            <b>{q}</b>
            {sh && get(s.needs, id).site === who && !reserved && (
              <button
                className="primary"
                onClick={() => act("deliver", { need: id })}
              >
                Confirm receipt · {q}
              </button>
            )}
          </div>
        ))}
        {r.drops.map((d, i) => (
          <div key={i} className="line received">
            <CheckCircle2 />
            {d.name} · {d.q} received · {time(d.time)} IST
          </div>
        ))}
        {!r.left && r.drops.length > 0 && (
          <div className="notice">
            <b>
              Receipt · {sum(r.drops.map((d) => d.q))} delivered · {recipients}{" "}
              {recipients === 1 ? "shelter" : "shelters"}
            </b>
            <p>
              {new Date(r.drops[0].time).toLocaleDateString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              · {r.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
        )}
        {r.returned > 0 && <p>{r.returned} returned to collection</p>}
        {own && r.left > 0 && reserved && (
          <div className="actions">
            <button className="primary" onClick={() => act("pickup")}>
              Confirm pickup
            </button>
            <button onClick={() => act("release")}>Release claim</button>
          </div>
        )}
        {free(r) > 0 && (
          <div className="notice">
            <b>Needs changed · {free(r)} in custody</b>
            {Object.entries(add).map(([id, q]) => (
              <p key={id}>
                Suggested · {q} → {name(id)} ·{" "}
                {get(s.needs, id).q - incoming(s, id)} still needed
              </p>
            ))}
            {!Object.keys(add).length && (
              <p>
                No matching shelter yet. Keep the items or return them to the
                pickup point.
              </p>
            )}
            {own && (
              <div className="actions">
                {!!Object.keys(add).length && (
                  <button
                    className="primary"
                    onClick={() => act("reroute", { add })}
                  >
                    Accept new route
                  </button>
                )}
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Have you physically returned " + free(r) + " items?",
                      )
                    )
                      act("return");
                  }}
                >
                  Confirm return
                </button>
              </div>
            )}
          </div>
        )}
        {own && !reserved && r.left > 0 && (
          <p>At handoff, ask each shelter to confirm receipt.</p>
        )}
        {!practice && r.left > 0 && (
          <>
            <RoadPlan key={JSON.stringify([r.v, place(b.point)])} s={s} r={r} />
            {(own || coord || r.team?.partner === who) && (
              <Team
                r={r}
                s={s}
                who={who}
                send={(x) => send("/runs/" + r.id + "/team", x)}
              />
            )}
            {own && !reserved && <Share id={r.id} />}
          </>
        )}
      </section>
    );
  }
  function point(p: Place) {
    return (
      <section className="panel card" key={p.id}>
        <h3>{p.name}</h3>
        <p>
          Collection point · {p.lat}, {p.lng}
        </p>
        {!practice && (
          <a
            className="textLink"
            href={directions([p])}
            target="_blank"
            rel="noreferrer"
          >
            Directions to pickup <ArrowUpRight />
          </a>
        )}
        {items.map((item) => {
          let a = s.bundles.filter((b) => b.item === item && b.point === p.id);
          let qty = (st: string) =>
            sum(a.filter((b) => b.state === st).map((b) => b.q));
          return qty("Available") + qty("Reserved") > 0 ? (
            <div key={item} className="line">
              <b>{item}</b>
              <span>
                {qty("Available")} available · {qty("Reserved")} held
              </span>
            </div>
          ) : null;
        })}
        {coord && (
          <div className="actions">
            <button
              onClick={() => {
                P(p.id);
                open("Add donation");
              }}
            >
              Add donation
            </button>
            <button onClick={() => open("Edit point", p.id)}>Edit point</button>
          </div>
        )}
      </section>
    );
  }
  function request(n: Need) {
    const inc = incoming(s, n.id);
    return (
      <section className="panel card request" key={n.id}>
        <div className="flex justify-between">
          <h3>{name(n.id)}</h3>
          {n.urgent && <span className="pill pink">Urgent</span>}
        </div>
        <p>
          {n.item} · {n.q} outstanding
        </p>
        <div className="line">
          <b>{n.q - inc} still needed</b>
          <span>{inc} incoming</span>
        </div>
        <progress
          aria-label="Incoming share of request"
          max={n.q || 1}
          value={inc}
        />
        {sh && (
          <button
            className="secondary"
            onClick={() => open("Edit request", n.id, n.v)}
          >
            Edit request
          </button>
        )}
      </section>
    );
  }
  const selectedNeed = s.needs.find((n) => n.id === selected),
    pt = s.points.find((p) => p.id === selected);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (modal.includes("point"))
      return send("/points" + (selected ? "/" + selected : ""), {
        name: data.name,
        lat: Number(data.lat),
        lng: Number(data.lng),
      });
    if (modal === "Add donation")
      return send("/donations", {
        point: data.point,
        item: data.item,
        q: Number(data.q),
      });
    send("/requests" + (selected ? "/" + selected : ""), {
      item: data.item,
      v: version.current,
      q: Number(data.q),
      urgent: !!data.urgent,
    });
  }
  const donation = modal === "Add donation";
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => go(0)}>
            <Emblem />
            Blanket Run
          </button>
          <nav aria-label="Workspace">
            <small>Workspace</small>
            {pages.map((p, i) => {
              let I = icons[i];
              return (
                <button
                  key={p}
                  aria-current={page === i ? "page" : undefined}
                  className={page === i ? "chosen" : ""}
                  onClick={() => {
                    runSet("All");
                    go(i);
                    F("All");
                  }}
                >
                  <I />
                  {vol && i === 0 ? "Pickups" : vol && i === 2 ? "My runs" : p}
                </button>
              );
            })}
            <button
              className="history"
              onClick={() => open("Activity history")}
            >
              <Activity />
              Activity
            </button>
          </nav>
          <div className="city">
            <div>
              <MapPin /> New Delhi, India
            </div>
            <small>Winter relief network</small>
            <Skyline />
          </div>
          <div className="mobileTools">
            {alertButton}
            {modeButton}
          </div>
          <button className="switch" onClick={() => open(accountModal)}>
            {practice ? <ArrowLeftRight /> : <UserRound />}
            {accountModal}
          </button>
          <button
            title={accountModal}
            className="profile"
            onClick={() => open(accountModal)}
          >
            <span className="avatar">
              {display[0]}
              {coord ? "S" : ""}
            </span>
            <span className="text-left">
              <b>{coord ? "Ananya Singh" : display}</b>
              <small>{role}</small>
            </span>
            <ChevronDown />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="utility">
          <span>
            <MapPin />
            New Delhi <span className="sep">/</span> {role} workspace
          </span>
          <div>
            <span>
              <CalendarDays />
              {new Date(latest).toLocaleDateString("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "Asia/Kolkata",
              })}
            </span>
            {modeButton}
            {alertButton}
            <button
              title="Activity history"
              aria-label="Activity history"
              onClick={() => open("Activity history")}
            >
              <History />
            </button>
          </div>
        </div>
        {offline && (
          <div className="notice">
            Offline · Showing saved data. Actions paused until reconnection.
          </div>
        )}
        {practice && <PracticeProgress board={s} steps={steps} />}
        <div className="title" data-enter="">
          <div>
            <div className="flex gap-3 items-center">
              <h1>
                {
                  [
                    vol ? "Find a pickup" : "Dispatch board",
                    "Inventory",
                    vol ? "My runs" : "Delivery runs",
                    sh ? display : "Shelter requests",
                  ][page]
                }
              </h1>
              {!offline && !practice && (
                <span className="live">
                  <i />
                  Live
                </span>
              )}
            </div>
            <p>
              {
                [
                  vol
                    ? "Pickup to shelter · straight-line distances"
                    : sh
                      ? "Manage incoming supplies and outstanding requests"
                      : s.points.length +
                        " collection points · " +
                        s.sites.length +
                        " shelters · " +
                        active.length +
                        " active runs",
                  numbers[4] +
                    " items donated across " +
                    s.points.length +
                    " collection points",
                  vol
                    ? mine.length +
                      (mine.length === 1 ? " active run" : " active runs")
                    : active.length +
                      " active runs · " +
                      active.filter((r) => free(r)).length +
                      " awaiting reroute",
                  sh
                    ? "Manage incoming supplies and outstanding requests"
                    : sum(needs.map((n) => n.q - incoming(s, n.id))) +
                      " items still needed across " +
                      s.sites.length +
                      " shelters",
                ][page]
              }
            </p>
          </div>
          {coord && (
            <button className="primary" onClick={() => open("Add donation")}>
              <Plus />
              Add donation
            </button>
          )}
          {sh && (
            <button className="primary" onClick={() => open("New request")}>
              <Plus />
              New request
            </button>
          )}
          {vol && page !== 2 && (
            <button className="primary" onClick={() => go(2)}>
              My runs ({mine.length}) <ArrowRight />
            </button>
          )}
        </div>
        <fieldset disabled={busy || offline}>
          {!practice && coord && (page === 0 || page === 1) && (
            <Intake s={s} send={send} />
          )}
          {!practice &&
            vol &&
            page !== 2 &&
            mine
              .filter((r) => r.team?.partner === who)
              .map((r) => (
                <button
                  key={r.id}
                  className="notice mb-4"
                  onClick={() => {
                    F("All");
                    go(2);
                  }}
                >
                  {r.team?.joined
                    ? "Paired with " + r.who
                    : r.who + " invited you to travel together"}{" "}
                  <ArrowRight />
                </button>
              ))}
          {vol && mine.some((r) => free(r)) && page !== 2 && (
            <button className="notice mb-4" onClick={() => go(2)}>
              Shelter needs changed · Review your route <ArrowRight />
            </button>
          )}
          {coord && page === 0 && (
            <>
              <div className="metrics">
                {["Available", "Reserved", "In transit", "Delivered"].map(
                  (text, i) => {
                    return (
                      <button
                        className="metric"
                        key={text}
                        onClick={() => {
                          go(i === 0 ? 1 : 2);
                          F(i === 3 ? "Receipts" : "Active");
                          runSet(i === 1 || i === 2 ? text : "All");
                        }}
                      >
                        <div>
                          <p>{text}</p>
                          <strong key={numbers[i]}>{numbers[i]}</strong>{" "}
                          <small>items</small>
                        </div>
                        <Drawing i={i} />
                        <div className="mix">
                          <span>{blankets[i]} blankets</span>
                          <i /> <span>{numbers[i] - blankets[i]} jackets</span>
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
              <div className="dashboard">
                <Delhi
                  s={s}
                  open={(p) => open(p.name, p.id)}
                  run={(id) => open("Run details", id)}
                />
                <section className="panel activity">
                  <div className="heading">
                    <h2>Live activity</h2>
                    <button
                      className="link"
                      onClick={() => open("Activity history")}
                    >
                      View all <ArrowUpRight />
                    </button>
                  </div>
                  {feed()}
                </section>
              </div>
              <section className="panel runsTable mt-5">
                <div className="heading">
                  <h2>
                    Active runs <span className="count">{active.length}</span>
                  </h2>
                  <button className="link" onClick={() => go(2)}>
                    View runs <ArrowRight />
                  </button>
                </div>
                {table([...active].sort((a, b) => free(b) - free(a)))}
              </section>
            </>
          )}
          {vol && page === 0 && (
            <>
              {toolbar("Search pickup or shelter")}
              <div className="cards pickups">
                {!shownChoices.length && choices.length > 0 && noMatches}
                {shownChoices.map(({ b, m, stops, alloc }) => (
                  <section className="panel card" key={b.id}>
                    <div className="flex justify-between">
                      <h3>
                        {b.item === "Blankets" ? <Drawing i={0} /> : <Jacket />}
                        {quantityText(b.q, b.item)}
                      </h3>
                      {m!.n.urgent && <span className="pill pink">Urgent</span>}
                    </div>
                    <p>
                      <CircleDot />
                      {place(b.point).name}
                    </p>
                    <p>
                      <MapPin />
                      {stops.length > 1
                        ? stops
                            .map((id) => alloc[id] + " → " + name(id))
                            .join(" · ")
                        : name(m!.n.id) +
                          " · " +
                          m!.km.toFixed(1) +
                          " km direct"}
                    </p>
                    <button
                      className="primary"
                      onClick={() =>
                        send(
                          "/bundles/" + b.id + "/claim",
                          stops.length > 1 ? { alloc } : { need: m!.n.id },
                          2,
                        )
                      }
                    >
                      {stops.length > 1
                        ? "Claim " + stops.length + " stops"
                        : "Claim pickup"}
                    </button>
                  </section>
                ))}
                {!choices.length && (
                  <p>No full bundles match open requests yet.</p>
                )}
              </div>
            </>
          )}
          {page === 1 && (
            <>
              <section className="panel inventory mb-5">
                <table aria-label="Inventory by item">
                  <thead>
                    <tr>
                      {["Item", ...inventoryColumns].map((x) => (
                        <th key={x} scope="col">
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...items, "All items"].map((x, i) => (
                      <tr key={x}>
                        <td>
                          <b>{x}</b>
                        </td>
                        {counts(s, items[i]).map((q, j) => (
                          <td key={j} data-label={inventoryColumns[j]}>
                            {q}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <div className="sectionTitle">
                <h2>Collection points</h2>
                {coord && (
                  <button
                    className="secondary"
                    onClick={() => open("Add point")}
                  >
                    <Plus />
                    Add point
                  </button>
                )}
              </div>
              <div className="cards">{s.points.map(point)}</div>
            </>
          )}
          {page === 2 && (
            <>
              <div className="actions tabs mb-5">
                {["All", "Active", "Receipts"].map((f) => (
                  <button
                    key={f}
                    className={filter === f ? "primary" : "secondary"}
                    onClick={() => {
                      F(f);
                      runSet("All");
                    }}
                  >
                    {f}
                  </button>
                ))}
                {filter === "Active" && (
                  <select
                    aria-label="Run status"
                    value={runState}
                    onChange={(e) => runSet(e.target.value)}
                  >
                    <option value="All">All statuses</option>
                    <option>Reserved</option>
                    <option>In transit</option>
                  </select>
                )}
              </div>
              <div className="cards">
                {!s.runs.some(
                  (r) =>
                    (!vol || r.who === who || r.team?.partner === who) &&
                    (filter !== "Active" ||
                      runState === "All" ||
                      get(s.bundles, r.b).state === runState) &&
                    (filter === "All" ||
                      (filter === "Active" ? r.left : r.drops.length)),
                ) && <p>No matching runs yet.</p>}
                {s.runs
                  .filter(
                    (r) =>
                      (!vol || r.who === who || r.team?.partner === who) &&
                      (filter !== "Active" ||
                        runState === "All" ||
                        get(s.bundles, r.b).state === runState) &&
                      (filter === "All" ||
                        (filter === "Active" ? r.left : r.drops.length)),
                  )
                  .sort((a, b) => free(b) - free(a))
                  .map(run)}
              </div>
              {vol && !mine.length && (
                <button className="secondary mt-4" onClick={() => go(0)}>
                  Find a pickup
                </button>
              )}
            </>
          )}
          {(page === 3 || (sh && page === 0)) && (
            <>
              {sh && (
                <>
                  <h2 className="mb-4">Incoming deliveries</h2>
                  <div className="cards mb-6">
                    {!active.some((r) =>
                      Object.keys(r.alloc).some(
                        (id) => get(s.needs, id).site === who,
                      ),
                    ) && <p>No deliveries assigned yet.</p>}
                    {active
                      .filter((r) =>
                        Object.keys(r.alloc).some(
                          (id) => get(s.needs, id).site === who,
                        ),
                      )
                      .sort((a, b) => free(b) - free(a))
                      .map(run)}
                  </div>
                </>
              )}
              <h2 className="mb-4">
                {sh ? "Your requests" : "Requests by shelter"}
              </h2>
              {toolbar("Search shelter or item")}
              <div className="cards">
                {shownNeeds.length ? shownNeeds.map(request) : noMatches}
              </div>
            </>
          )}
        </fieldset>
        <footer>
          Demo data · Fictional locations and volunteers{" "}
          {coord && (
            <a className="link" href="?compare">
              Compare pickup methods
            </a>
          )}
          <button onClick={() => open(accountModal)}>{accountModal}</button>
        </footer>
      </main>
      {modal && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) M("");
          }}
        >
          <section
            className="panel dialog"
            role="dialog"
            aria-modal="true"
            aria-label={modal}
          >
            <div className="heading">
              <h2>{modal}</h2>
              <button aria-label="Close" onClick={() => M("")}>
                <X />
              </button>
            </div>
            <fieldset disabled={busy} className="content">
              {modal === "Account" && me ? (
                <>
                  <p className="mb-5">
                    Signed in as <b>{me.name}</b> ({me.role.toLowerCase()}).
                    This tab keeps its own sign-in, so you can open another tab
                    as someone else to follow a handoff from both sides.
                  </p>
                  <div className="actions mb-5">
                    <button onClick={() => onSignOut()}>
                      <LogOut />
                      Sign out
                    </button>
                  </div>
                  <a
                    className="link mb-5"
                    href="./?signin"
                    target="_blank"
                    rel="noopener"
                  >
                    <ExternalLink /> Open another session
                  </a>
                  <a
                    className="link mb-5"
                    href="?practice"
                    target="_blank"
                    rel="noopener"
                  >
                    Try a solo practice run <ArrowUpRight />
                  </a>
                  {coord && api === "/api" && (
                    <button
                      onClick={() => {
                        if (
                          confirm("Replace the local board with sample data?")
                        )
                          send("/reset", {}, 0);
                      }}
                    >
                      <RotateCcw />
                      Reset local demo
                    </button>
                  )}
                </>
              ) : modal === "Switch role" ? (
                <>
                  {!practice && (
                    <>
                      <p className="mb-5">
                        Choose who you’re working as. Open a second window to
                        follow a handoff from both sides.
                      </p>
                      <a
                        className="link mb-5"
                        href="./"
                        target="_blank"
                        rel="noopener"
                      >
                        <ExternalLink /> Open another session
                      </a>
                      <a
                        className="link mb-5"
                        href="?practice"
                        target="_blank"
                        rel="noopener"
                      >
                        Try a solo practice run <ArrowUpRight />
                      </a>
                    </>
                  )}
                  {roles.map((r, i) => (
                    <div key={r} className="mb-4">
                      <h3>{r}</h3>
                      <div className="actions">
                        {(i === 0
                          ? ["Ananya"]
                          : i === 1
                            ? people
                            : s.sites.map((p) => p.id)
                        ).map((w) => (
                          <button
                            key={w}
                            className={who === w ? "primary" : "secondary"}
                            onClick={() => switchTo(r, w)}
                          >
                            {i === 2 ? place(w).name : w}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {coord && !practice && api === "/api" && (
                    <button
                      onClick={() => {
                        if (
                          confirm("Replace the local board with sample data?")
                        )
                          send("/reset", {}, 0);
                      }}
                    >
                      <RotateCcw />
                      Reset local demo
                    </button>
                  )}
                </>
              ) : modal === "Needs attention" ? (
                <div className="attention">
                  {!alerts && (
                    <p>No urgent shortages or route changes right now.</p>
                  )}
                  {custody.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => open("Run details", r.id)}
                    >
                      <Route />
                      <span>
                        <b>{r.who} needs a new stop</b>
                        <small>
                          {free(r)} {get(s.bundles, r.b).item.toLowerCase()}{" "}
                          still in custody
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                  {urgent.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        open(name(n.id), n.site);
                      }}
                    >
                      <HandHeart />
                      <span>
                        <b>{name(n.id)}</b>
                        <small>
                          {n.q - incoming(s, n.id)} {n.item.toLowerCase()} still
                          needed · Urgent
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              ) : modal === "Activity history" ? (
                feed(true)
              ) : modal === "Donation receipt" ? (
                <DonationReceipt s={s} id={selected} />
              ) : modal === "Run details" ? (
                selectedRun && (
                  <>
                    {run(selectedRun)}
                    <div className="runHistory">
                      <h3>Custody history</h3>
                      <Journey s={s} bundle={get(s.bundles, selectedRun.b)} />
                      {!practice && (
                        <a
                          className="link"
                          href={"?track=" + trackingCode(selectedRun.b)}
                          target="_blank"
                          rel="noopener"
                        >
                          Track donation {trackingCode(selectedRun.b)}{" "}
                          <ArrowUpRight />
                        </a>
                      )}
                    </div>
                  </>
                )
              ) : modal === pt?.name ? (
                point(pt!)
              ) : s.sites.some((p) => p.name === modal) ? (
                needs.filter((n) => n.site === selected).map(request)
              ) : (
                <form onSubmit={submit}>
                  {modal.includes("point") ? (
                    <>
                      <label>
                        Point name
                        <input
                          name="name"
                          required
                          maxLength={49}
                          defaultValue={pt?.name}
                        />
                      </label>
                      <label>
                        Latitude
                        <input
                          type="number"
                          step="any"
                          name="lat"
                          defaultValue={pt?.lat ?? 28.62}
                          required
                        />
                      </label>
                      <label>
                        Longitude
                        <input
                          type="number"
                          step="any"
                          name="lng"
                          defaultValue={pt?.lng ?? 77.21}
                          required
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      {donation && (
                        <label>
                          Collection point
                          <select name="point" defaultValue={site}>
                            {s.points.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        Item
                        <select
                          name="item"
                          disabled={!!selectedNeed}
                          defaultValue={selectedNeed?.item}
                        >
                          {items.map((i) => (
                            <option key={i}>{i}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {donation
                          ? "Bundle quantity"
                          : "Outstanding need, including incoming items"}
                        <input
                          type="number"
                          name="q"
                          min={selectedNeed ? 0 : 1}
                          max={999}
                          required
                          defaultValue={selectedNeed?.q ?? 10}
                        />
                      </label>
                      {!donation && (
                        <label>
                          <input
                            type="checkbox"
                            name="urgent"
                            defaultChecked={selectedNeed?.urgent}
                          />{" "}
                          Urgent
                        </label>
                      )}
                    </>
                  )}
                  <button className="primary w-full">
                    {donation ? modal : "Save changes"}
                  </button>
                </form>
              )}
            </fieldset>
          </section>
        </div>
      )}
      {msg && (
        <div role="status" className="toast">
          {msg}
        </div>
      )}
    </>
  );
}
function Workspace() {
  const [started, begin] = useState(false);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [notice, setNotice] = useState("");
  if (comparison) return <Compare />;
  if (practice)
    return started ? (
      <App me={null} onSignOut={() => {}} />
    ) : (
      <PracticeStart start={() => begin(true)} />
    );
  const params = new URLSearchParams(location.search);
  if (params.has("give")) return <Give id={params.get("give")!} />;
  if (params.has("follow")) return <Follow id={params.get("follow")!} />;
  const tracking = params.get("track");
  if (tracking !== null) return <Tracker code={tracking} />;
  const me = session ? account(session.username) : undefined;
  if (!me)
    return (
      <Landing
        notice={notice}
        onSignedIn={(s) => {
          saveSession(s);
          setNotice("");
          setSession(s);
        }}
      />
    );
  return (
    <App
      key={me.username}
      me={me}
      onSignOut={(why) => {
        clearSession();
        setNotice(why ?? "");
        setSession(null);
      }}
    />
  );
}
createRoot(document.getElementById("root")!).render(<Workspace />);
