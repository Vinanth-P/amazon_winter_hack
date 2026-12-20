import { native, useAndroid } from "./android";
import { Messages } from "./Messages";
import { CallHost } from "./VoiceCall";
import { useRoadPreview } from "./RoadPreview";
import { lazy, Suspense, useState, useEffect, useReducer, useRef, type FormEvent } from "react";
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
  Heart,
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
  Users,
} from "lucide-react";
import { Drawing, Emblem, Skyline, Jacket } from "./art";
import {
  Compare,
  comparison,
  practice,
  PracticeProgress,
  PracticeStart,
  tryAction,
  type Step,
} from "./practice";
import { TripStops } from "./TripStops";
import { MapView, warmMap } from "./street";
import { People, usePeople } from "./people";
import { directions } from "./roads";
import { demoBoard, Journey, usePositions, useReports } from "./parts";
import { poll } from "./poll";
import { isFresh, isStale } from "./positions";
import { nextAction } from "./priority";
import { trackingCode, quantityText } from "./journey";
import { buzz, chime, routeChanges, routeMessage, unlockAudio } from "./alert";
import {
  clearSession,
  idToken,
  loadSession,
  RenewalUnavailable,
  saveSession,
  type Session,
} from "./session";
import {
  type Board,
  type Member,
  type Place,
  type Run,
  type Need,
  type PickupFilter,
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
  serves,
  whoOf,
} from "./model";
import "@fontsource-variable/inter";
import "@fontsource-variable/instrument-sans";
import "@fontsource/dm-mono/latin-400.css";
import devanagari from "@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2?url";
import { hindi, hindiEvent } from "./volunteer";
import "./style.css";
import "./front.css";
import "./field.css";
import "./trip.css";
import "./rider.css";
import "./report.css";
import { RiderBar, PickupOffer, Availability, RiderEmpty } from "./Rider";
import { Handle, RideMap, useLive } from "./RideMap";
import { routeStops } from "./roads";
const Places = lazy(() => import("./places"));
const DispatchMap = lazy(() => import("./map"));
const Landing = lazy(() => import("./landing").then((m) => ({ default: m.Landing })));
const Give = lazy(() => import("./intake").then((m) => ({ default: m.Give })));
const ReportForm = lazy(() => import("./report"));
const StreetReport = lazy(() => import("./report").then((m) => ({ default: m.StreetReport })));
const Intake = lazy(() => import("./intake").then((m) => ({ default: m.Intake })));
const Follow = lazy(() => import("./travel").then((m) => ({ default: m.Follow })));
const Share = lazy(() => import("./travel").then((m) => ({ default: m.Share })));
const Team = lazy(() => import("./travel").then((m) => ({ default: m.Team })));
const DonationReceipt = lazy(() => import("./track").then((m) => ({ default: m.DonationReceipt })));
const Tracker = lazy(() => import("./track").then((m) => ({ default: m.Tracker })));
import { api, groupId, groupUrl, invalidGroup } from "./scope";
import { useNotifications, NotificationCenter } from "./notifications";
import "./notifications.css";
import "./fieldwork.css";
const GroupPicker = lazy(() => import("./groups").then(m => ({default: m.GroupPicker})));
const GuestStart = lazy(() => import("./groups").then(m => ({default: m.GuestStart})));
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
  place: [MapPinned, "blue"],
  release: [History, "blue"],
};
const sessionEnded = "Your session ended. Sign in again.";
let hindiFont = false;
function loadHindiFont() {
  if (hindiFont || location.protocol === "file:") return;
  hindiFont = true;
  for (const family of ["Inter Variable", "Instrument Sans Variable"]) {
    const face = new FontFace(family, `url(${devanagari}) format("woff2-variations")`, {
      weight: "100 900",
      display: "swap",
      unicodeRange: "U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20B9,U+25CC,U+A8E0-A8FF",
    });
    face.loaded.catch(() => {});
    document.fonts.add(face);
  }
}
const time = (t: number) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
function SessionLinks({ href, hi = false }: { href: string; hi?: boolean }) {
  return (
    <div className="sessionLinks mb-5">
      <a href={href} target="_blank" rel="noopener">
        <ExternalLink /> {hi ? hindi("Open another session") : "Open another session"}
      </a>
      <a href="?practice" target="_blank" rel="noopener">
        <ArrowUpRight /> {hi ? hindi("Try a solo practice run") : "Try a solo practice run"}
      </a>
    </div>
  );
}

function App({
  me,
  onSignOut,
  recheck = () => {},
  accessChanged = false,
  boot,
}: {
  me: Member | null;
  onSignOut: (notice?: string) => void;
  recheck?: () => void;
  accessChanged?: boolean;
  boot?: () => Promise<Response> | undefined;
}) {
  // Until a coordinator approves them, a person browses pickups as a volunteer and can't change anything.
  const approved = !me || me.status === "approved";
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
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem("blanket-volunteer-language") || "en"; }
    catch { return "en"; }
  });
  const themeControl = (hi: boolean) => (
    <button
      className="theme"
      title={hi ? hindi(night ? "Use light mode" : "Use dark mode") : night ? "Use light mode" : "Use dark mode"}
      aria-label={hi ? hindi(night ? "Use light mode" : "Use dark mode") : night ? "Use light mode" : "Use dark mode"}
      onClick={switchTheme}
    >
      {night ? <Sun /> : <Moon />}
    </button>
  );

  const [s, set] = useState<Board>(seed),
    [ready, readySet] = useState(practice),
    [connection, setConnection] = useState<"online" | "offline" | "throttled" | "reconnecting">("online"),
    [busy, wait] = useState(false),
    [tab, go] = useState(approved && me?.role === "Shelter" ? 3 : 0),
    [role, R] = useState<string>(me && approved ? me.role : roles[1]),
    [who, W] = useState(me ? (approved ? whoOf(me) : me.name) : "Aarav"),
    [modal, M] = useState(""),
    [selected, S] = useState(""),
    [msg, tell] = useState(""),
    [filter, F] = useState("All"),
    [site, P] = useState(""),
    [latest, T] = useState(Date.now());
  const [search, query] = useState(""),
    [category, categorySet] = useState("All items"),
    [runState, runSet] = useState("All");
  const offline = connection === "offline" || connection === "reconnecting";
  const manage = role === roles[0] && !!me;
  const points = s.points.filter((p) => !p.retired);
  const sites = s.sites.filter((p) => !p.retired && (approved || p.kind !== "street"));
  const shelters = sites.filter((p) => p.kind !== "street");
  const setup = manage && (!s.points.length || !s.sites.some((p) => p.kind !== "street"));
  const page = setup && tab !== 4 ? 5 : tab;
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState("");
  const [pickupFilter, setPickupFilter] = useState<PickupFilter | null>(null);
  const [focusRun, setFocusRun] = useState("");
  const initialBoard = useRef(true),
    lastRev = useRef<number | undefined>(undefined);
  const [selectedStops, setSelectedStops] = useState<Record<string, string>>({});
  const [lift, setLift] = useState(0);
  const sheet = useRef<HTMLElement>(null);
  const scrollHome = () => {
    sheet.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  };
  const itemOK = (item: string) =>
    category === "All items" || item.startsWith(category);
  const contains = (text: string) =>
    text.toLowerCase().includes(search.trim().toLowerCase());
  useEffect(() => {
    lastRev.current = undefined;
  }, [role, who]);
  useEffect(() => {
    query("");
    categorySet("All items");
    scrollHome();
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
  const [members, review] = usePeople(manage, recheck);
  const waiting = members?.filter((p) => p.status === "pending").length ?? 0;
  const applications = waiting === 1 ? "1 pending application" : waiting + " pending applications";
  const [showApproval, setShowApproval] = useState(accessChanged && approved);
  const previousApplicants = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!members) return;
    const before = previousApplicants.current;
    const pending = members.filter(p => p.status === "pending").map(p => p.sub);
    previousApplicants.current = new Set(pending);
    if (before && pending.some(sub => !before.has(sub))) notify("New application · Review in People");
  }, [members]);
  const coord = role === roles[0],
    vol = role === roles[1],
    sh = role === roles[2];
  const { reports, reload, unavailable } = useReports(!!me && approved && (coord || vol), recheck);
  // Mirror the API's position visibility. An empty feed would otherwise read
  // the board and validate membership every two seconds even on idle nights.
  const positions = usePositions(!practice && !!me && approved && ready && (coord || sh) &&
    s.runs.some(r => r.left && get(s.bundles, r.b).state === "In transit" &&
      (coord || Object.keys(r.alloc).some(id => get(s.needs, id).site === who))));
  const hi = vol && language === "hi";
  const city = me?.area?.name || (practice || demoBoard ? (hi ? "दिल्ली" : "Delhi") : (hi ? "भारत" : "India"));
  const notices = useNotifications({ me, board: ready && !practice ? s : null, members, positions, now: latest, hi });
  const t = (text: string) => hi ? hindi(text) : text;
  const modeButton = themeControl(hi);
  const languageButton = vol && (
    <button className="volLanguage" lang={hi ? "en" : "hi"} onClick={() => {
      const next = hi ? "en" : "hi";
      setLanguage(next);
      try { localStorage.setItem("blanket-volunteer-language", next); } catch {}
    }}>
      {hi ? "English" : "हिन्दी"}
    </button>
  );
  useEffect(() => {
    document.documentElement.lang = hi ? "hi" : "en";
    if (hi) loadHindiFont();
    return () => { document.documentElement.lang = "en"; };
  }, [hi]);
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
    notify(routeMessage(prev, s, changed[0], hi));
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
      (flagged ? hi ? "● रास्ता बदला · " : "● Route changed · " : "") + "Blanket Run · " + city;
  }, [flagged, hi, city]);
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
  const mounted = useRef(true);
  function endSession() {
    if (mounted.current) onSignOut(sessionEnded);
  }
  const boardPoll = useRef<ReturnType<typeof poll> | undefined>(undefined);
  async function refresh(): Promise<void | false> {
    try {
      const token = await idToken();
      if (!token) return endSession();
      const q =
        lastRev.current !== undefined ? "?rev=" + lastRev.current : "";
      const resp = await ((q ? undefined : boot?.()) ??
        fetch(api + "/board" + q, {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.timeout(5000),
        }));
      if (resp.status === 401) return endSession();
      if (resp.status === 429 || resp.status === 503) {
        setConnection("throttled");
        return false;
      }
      if (!resp.ok) throw Error();
      const data: Board | { rev: number; same: true } = await resp.json();
      lastRev.current = data.rev;
      if (!("same" in data)) {
        if (initialBoard.current) {
          initialBoard.current = false;
          if (vol && data.runs.some((r: Run) => r.who === who && r.left))
            go(2);
        }
        set((old) => (old.rev > data.rev ? old : data));
      }
      readySet(true);
      setConnection("online");
      T(Date.now());
    } catch (error) {
      if (error instanceof RenewalUnavailable) {
        // idToken already backs off for up to eight seconds across all feeds.
        // Check its result at the normal board interval instead of backing off twice.
        setConnection("reconnecting");
        return;
      }
      setConnection("offline");
      return false;
    }
  }
  useEffect(() => {
    mounted.current = true;
    if (!practice) boardPoll.current = poll(refresh, approved ? 2000 : 10000);
    function close(e: KeyboardEvent) {
      if (e.key === "Escape") M("");
    }
    window.addEventListener("keydown", close);
    return () => {
      mounted.current = false;
      boardPoll.current?.stop();
      clearTimeout(timer.current);
      window.removeEventListener("keydown", close);
    };
  }, []);
  function switchTo(r: string, w: string) {
    lastRev.current = undefined;
    setPaused(false);
    setPickupFilter(null);
    setFocusRun("");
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
  async function send(path: string, x: any = {}, next = page, fail = notify) {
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
        if (path.endsWith("/claim")) setFocusRun(result.next.runs[0].id);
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
      const token = await idToken();
      if (!token) return endSession();
      const res = await fetch(api + path, {
        method: path.startsWith("/requests/") ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ ...x, op: retry.current.op }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) return endSession();
      if (res.status === 403) recheck();
      const body = await res.json();
      if (res.status >= 500) throw Error();
      retry.current.key = "";
      if (res.ok) {
        if (path.endsWith("/claim")) setFocusRun(body.op);
        notify(body.event.title + " · " + body.event.detail);
        go(next);
        F("All");
      } else fail(body.error);
      const report = path.startsWith("/reports/");
      if (report) reload();
      if (!path.endsWith("/team") && (!report || res.ok)) M("");
      await boardPoll.current?.refresh();
      if (res.ok && (path === "/donations" || path.endsWith("/receive")))
        open("Donation receipt", body.op);
      return res.ok;
    } catch (error) {
      if (error instanceof RenewalUnavailable) return setConnection("reconnecting");
      setConnection("offline");
      fail("No confirmation received. Check the board before retrying.");
    } finally {
      wait(false);
    }
  }
  const connectionNotice = {
    online: "",
    reconnecting: t("Reconnecting"),
    throttled: t("Busy, retrying"),
    offline: ready
      ? t("Offline · Showing saved data. Actions paused until reconnection.")
      : "Dispatch unavailable. Check the local server and DynamoDB.",
  }[connection];
  const siteOf = (id: string) => get(s.sites, get(s.needs, id).site);
  const nextNeed = (r: Run) => r.arrivedAtNeed || (r.alloc[selectedStops[r.id]] ? selectedStops[r.id] : Object.keys(r.alloc)[0]);
  const visibleRuns = s.runs.filter(r =>
    (!vol || r.who === who || r.team?.partner === who) &&
    (filter !== "Active" || runState === "All" || get(s.bundles, r.b).state === runState) &&
    (filter === "All" || (filter === "Active" ? r.left : r.drops.length))
  ).sort((a,b) => Number(!!b.left) - Number(!!a.left) ||
    Number(b.id === focusRun) - Number(a.id === focusRun) || free(b) - free(a));
  const trip = visibleRuns.find(r => r.left);
  // Sharing follows custody, even when the volunteer opens another tab in the app.
  const carrying = vol && ready && !practice && approved
    ? s.runs.find(r => r.left && r.who === who && get(s.bundles, r.b).state === "In transit")
    : undefined;
  const leg = carrying && nextNeed(carrying);
  const live = useLive(leg ? { run: carrying.id, id: leg, from: routeStops(s, carrying).start, to: siteOf(leg) } : undefined);
  const chatEnabled = !!(groupId && me && approved && !practice);
  const androidTracking = useAndroid(live, hi, chatEnabled && notices.prefs.desktop && !notices.prefs.muted.includes("chat"));
  useEffect(() => {
    if (!live.arrived) return;
    setLift((height) => Math.max(height, 1));
    sheet.current?.querySelector(".arrivedHere")?.scrollIntoView({ block: "nearest" });
  }, [live.arrived]);
  if (!ready)
    return (
      <div className="p-12" role="status">
        {connectionNotice || "Connecting to dispatch…"}
      </div>
    );
  const shelter = sh ? shelters.find((p) => p.id === who) : undefined;
  const approval = (hi ? "स्वयंसेवक के रूप में मंज़ूरी मिली" : "Approved as " + role) +
    (shelter ? " · " + shelter.name : "");
  const streetCount = sites.length - shelters.length;
  const display = shelter?.name ?? me?.name ?? who;
  const numbers = counts(s),
    mine = s.runs.filter(
      (r) => (r.who === who || r.team?.partner === who) && r.left,
    );
  const place = (id: string) => get([...s.points, ...s.sites], id);
  const name = (id: string) => place(get(s.needs, id).site).name;
  const needs = s.needs.filter((n) => (!sh || n.site === who) && sites.some((p) => p.id === n.site));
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
    .filter((x) => x.m && (!practice || x.stops.length === 1) &&
      (approved || x.stops.every((id) => siteOf(id).kind !== "street")))
    .sort(
      (a, b) =>
        Number(b.m!.n.urgent) - Number(a.m!.n.urgent) ||
        a.stops.length - b.stops.length ||
        a.m!.km - b.m!.km ||
        a.m!.n.time - b.m!.n.time,
    );
  const active = s.runs.filter((r) => r.left);
  const priority = coord && page === 0 ? nextAction(s) : undefined;
  const custody = active.filter(
    (r) => free(r) > 0 && (!vol || r.who === who) && !sh,
  );
  const urgent = needs.filter((n) => n.urgent && n.q > incoming(s, n.id));
  const alerts = notices.unread || custody.length + urgent.length + waiting + Number(showApproval);
  const inbox = chatEnabled && me && <Messages key={groupId+me.sub} me={me} board={s} hi={hi}
    positions={positions} desktop={notices.prefs.desktop} muted={notices.prefs.muted.includes("chat")} />;
  const alertButton = (
    <button
      className="alerts"
      aria-label={t("Needs attention") + ", " + alerts + (notices.unread ? (hi ? " अपठित" : " unread") : "")}
      title={t("Needs attention")}
      onClick={() => open("Needs attention")}
    >
      <Bell />
      {alerts > 0 && <i />}
    </button>
  );
  const blankets = counts(s, "Blankets");
  const shownNeeds = needs
    .filter((n) => itemOK(n.item) && contains([name(n.id), n.item, t(name(n.id)), t(n.item)].join(" ")))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const waitingNeeds = vol && !choices.length ? shownNeeds.filter((n) => n.q > incoming(s, n.id)) : [];
  const shownChoices = choices.filter(
    ({ b, stops, alloc }) =>
      serves(b.point, alloc, pickupFilter) && itemOK(b.item) &&
      contains(
        [b.item, place(b.point).name, ...stops.map(name)].flatMap(x => [x, t(x)]).join(" "),
      ),
  );
  const offer = shownChoices.find(x => x.b.id === preview) ?? shownChoices[0];
  const ranked = offer ? [offer, ...shownChoices.filter(x => x !== offer)] : [];
  function mapPoints() {
    if (page === 0 && offer && !paused) return [place(offer.b.point), ...offer.stops.map(siteOf)];
    if (page === 2 && trip) {
      const { start, hub } = routeStops(s, trip);
      const ids = Object.keys(trip.alloc);
      const first = nextNeed(trip);
      return first ? [start, siteOf(first), ...ids.filter(id => id !== first).map(siteOf)] : [hub];
    }
    return [];
  }
  const pins = vol ? mapPoints() : [];
  const running = page === 2 && !!trip && trip.id === carrying?.id && pins.length > 1;
  const navigate = (id: number) => {
    runSet("All");
    setPickupFilter(null);
    F("All");
    go(id);
    scrollHome();
  };
  function matchingLink(target: PickupFilter) {
    const count = choices.filter(x => serves(x.b.point, x.alloc, target)).length;
    if (!count) return null;
    return (
      <button className="areaLink" onClick={() => {
        M("");
        navigate(0);
        setPaused(false);
        setPickupFilter(target);
      }}>
        {hi ? "पिकअप देखें" : "View pickups"} ({count}) <ArrowRight />
      </button>
    );
  }
  const toolbar = (placeholder: string) => (
    <div className="tools">
      <div className="search">
        <Search />
        <input
          type="search"
          aria-label={t(placeholder)}
          placeholder={t(placeholder)}
          value={search}
          onChange={(e) => query(e.target.value)}
        />
      </div>
      <select
        aria-label={t("Item category")}
        value={category}
        onChange={(e) => categorySet(e.target.value)}
      >
        {["All items", "Blankets", "Jackets"].map((x) => (
          <option key={x} value={x}>{t(x)}</option>
        ))}
      </select>
    </div>
  );
  const noMatches = (
    <div className="noMatches">
      {t("No matches found.")}{" "}
      <button
        className="link"
        onClick={() => {
          query("");
          categorySet("All items");
          setPickupFilter(null);
        }}
      >
        {t("Clear filters")}
      </button>
    </div>
  );
  function feed(all = false) {
    if (!s.events.length)
      return <p className="p-5">{hi ? "दान और डिलीवरी की जानकारी यहाँ दिखेगी।" : "Donations and deliveries will appear here."}</p>;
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
                  <b>{t(e.title)}</b>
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
                <p>{hi ? hindiEvent(e.detail) : e.detail}</p>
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
                  <td>{t(place(b.point).name)}</td>
                  <td>
                    {Object.keys(r.alloc).map(name).join(", ") ||
                      "Awaiting route"}
                  </td>
                  <td>{hi ? r.left + " " + t(b.item) : quantityText(r.left, b.item)}</td>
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
      own = vol && who === r.who,
      guiding = own && r.left > 0,
      livePos = sh && shelter && !reserved
        ? positions.find((p) => p.runId === r.id && isFresh(p.at, latest))
        : undefined;
    const act = (action: string, extra = {}) =>
      send("/runs/" + r.id + "/" + action, { v: r.v, ...extra });
    return (
      <section
        key={r.id}
        className={"panel card runCard " + (guiding ? "guiding " : "") + (free(r) ? "changed" : "")}
      >
        {vol && r.left > 0 && trip?.id !== r.id && page === 2 && !modal && (
          <button className="link" onClick={() => {setFocusRun(r.id); scrollHome()}}>
            <MapPinned /> {hi ? "नक्शा देखें" : "Show this run on map"}
          </button>
        )}
        <div className="flex justify-between items-center">
          <b>
            {r.who} · {hi ? b.q + " " + t(b.item) : quantityText(b.q, b.item)}
          </b>
          <span className={"pill " + (r.left && reserved ? "gold" : "green")}>
            {t(r.left
              ? b.state
              : r.returned
                ? "Returned"
                : r.drops.length
                  ? "Delivered"
                  : "Released")}
          </span>
        </div>
        <div className="allocation" aria-label={t("Bundle allocation")}>
          {[
            ...Object.entries(r.alloc).map(([k, q]) => ({ label: name(k), q })),
            ...r.drops.map((d) => ({ label: hi ? t(d.name) + " को मिला" : d.name + " received", q: d.q })),
            { label: "In custody", q: free(r) },
            { label: "Returned", q: r.returned },
          ].map((x, i) =>
            x.q > 0 ? (
              <span
                key={i}
                title={t(x.label)}
                className={x.label === "In custody" ? "excess" : ""}
                style={{ flex: x.q }}
              >
                {x.q}
              </span>
            ) : null,
          )}
        </div>
        {sh && shelter && r.left > 0 && Object.keys(r.alloc).some(id => get(s.needs, id).site === who) &&
          <IncomingMap r={r} shelter={shelter} hub={place(b.point)} reserved={reserved} livePos={livePos} latest={latest} practice={practice} />}
        {!guiding && <>
        <p>
          <Warehouse /> {t("Pickup")} · {t(place(b.point).name)}
        </p>
        {reserved && r.left > 0 && <p>{hi ? `${time(r.expires)} IST तक सामान लें` : `Collect by ${time(r.expires)} IST`}</p>}
        {Object.entries(r.alloc).map(([id, q]) => (
          <div className="line" key={id}>
            <span>{t(name(id))}</span>
            <b>{q}</b>
            {r.arrivedAtNeed === id && (coord || (sh && get(s.needs, id).site === who)) && (
              <strong className="arrivalFlag">Volunteer arrived · Check the count</strong>
            )}
            {sh && get(s.needs, id).site === who && !reserved && (
              r.arrivedAtNeed && r.arrivedAtNeed !== id ? (
                <span>The volunteer is at another stop.</span>
              ) : (
                <button
                  className="primary"
                  onClick={() => act("deliver", { need: id, expectedQty: q })}
                >
                  Confirm receipt · {q}
                </button>
              )
            )}
          </div>
        ))}
        {r.drops.map((d, i) => (
          <div key={i} className="line received">
            <CheckCircle2 />
            {t(d.name)} · {d.q} {hi ? "प्राप्त" : "received"} · {time(d.time)} IST
          </div>
        ))}
        </>}
        {!r.left && r.drops.length > 0 && (
          <div className="notice">
            <b>
              {t("Receipt")} · {sum(r.drops.map((d) => d.q))} {hi ? "पहुँचाए गए" : "delivered"} · {recipients}{" "}
              {r.drops.some((d) => d.street)
                ? hi ? "पड़ाव" : recipients === 1 ? "stop" : "stops"
                : hi ? "आश्रय" : recipients === 1 ? "shelter" : "shelters"}
            </b>
            <p>
              {new Date(r.drops[0].time).toLocaleDateString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              · {r.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
        )}
        {r.returned > 0 && <p>{r.returned} {hi ? "संग्रह केंद्र पर लौटाए गए" : "returned to collection"}</p>}
        {free(r) > 0 && (
          <div className="notice">
            <b>{hi ? `माँग बदल गई · ${free(r)} आपके पास हैं` : `Needs changed · ${free(r)} in custody`}</b>
            {Object.entries(add).map(([id, q]) => (
              <p key={id}>
                {hi ? "सुझाव" : "Suggested"} · {q} → {t(name(id))} ·{" "}
                {get(s.needs, id).q - incoming(s, id)} {hi ? "और चाहिए" : "still needed"}
              </p>
            ))}
            {!Object.keys(add).length && (
              <p>
                {hi ? "अभी कोई उपयुक्त आश्रय नहीं मिला। सामान अपने पास रखें या संग्रह केंद्र पर लौटाएँ।" : "No matching shelter yet. Keep the items or return them to the pickup point."}
              </p>
            )}
            {own && (
              <div className="actions">
                {!!Object.keys(add).length && (
                  <button
                    className="primary"
                    onClick={() => act("reroute", { add })}
                  >
                    {t("Accept new route")}
                  </button>
                )}
                <button
                  onClick={() => {
                    if (
                      confirm(
                        hi ? `क्या आपने ${free(r)} वस्तुएँ संग्रह केंद्र पर लौटा दी हैं?` : "Have you physically returned " + free(r) + " items?",
                      )
                    )
                      act("return");
                  }}
                >
                  {t("Confirm return")}
                </button>
              </div>
            )}
          </div>
        )}
        {guiding && (
          <TripStops board={s} run={r} hi={hi} practice={practice} deadline={time(r.expires)} act={act}
            gps={running && carrying?.id === r.id ? live : undefined}
            arrived={carrying?.id === r.id && live.arrived}
            visitShelter={practice && r.arrivedAtNeed ? () => switchTo(roles[2], siteOf(r.arrivedAtNeed!).id) : undefined}
            current={nextNeed(r)} select={id => {
              setSelectedStops(old => ({...old, [r.id]: id}));
              setFocusRun(r.id);
            }} />
        )}
        {!practice && r.left > 0 && (
          <Suspense fallback={null}>
            {(own || coord || r.team?.partner === who) && (
              <Team
                r={r}
                s={s}
                who={who}
                hi={hi}
                send={(x) => send("/runs/" + r.id + "/team", x)}
              />
            )}
            {carrying?.id === r.id && <Share key={r.id} id={r.id} hi={hi} gpsOn={live.active} />}
          </Suspense>
        )}
      </section>
    );
  }
  function point(p: Place) {
    return (
      <section className="panel card" key={p.id}>
        <h3>{vol && <Warehouse />}{t(p.name)}</h3>
        {p.hours && <p><Clock3 /> {p.hours}</p>}
        {vol && matchingLink({ kind: "point", id: p.id })}
        {!practice && (
          <a
            className="textLink"
            href={directions([p])}
            target="_blank"
            rel="noreferrer"
          >
            {hi ? "संग्रह केंद्र का रास्ता" : "Directions to pickup"} <ArrowUpRight />
          </a>
        )}
        {items.map((item) => {
          let a = s.bundles.filter((b) => b.item === item && b.point === p.id);
          let qty = (st: string) =>
            sum(a.filter((b) => b.state === st).map((b) => b.q));
          return qty("Available") + qty("Reserved") > 0 ? (
            <div key={item} className="line">
              <b>{t(item)}</b>
              <span>
                {qty("Available")} {hi ? "उपलब्ध" : "available"} · {qty("Reserved")} {hi ? "बुक" : "held"}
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
          </div>
        )}
      </section>
    );
  }
  function request(n: Need) {
    const inc = incoming(s, n.id);
    const destination = siteOf(n.id);
    return (
      <section className="panel card request" key={n.id}>
        <div className="flex justify-between">
          <h3>{t(name(n.id))}</h3>
          {n.urgent && <span className="pill pink">{t("Urgent")}</span>}
        </div>
        <p>
          {t(n.item)} · {n.q} {hi ? "की माँग" : "outstanding"}
        </p>
        {destination.hours && <p><Clock3 /> {destination.hours}</p>}
        {destination.kind === "street" && destination.note && <p className="landmark"><MapPin /> {destination.note}</p>}
        <div className="line">
          <b>{n.q - inc} {hi ? "और चाहिए" : "still needed"}</b>
          <span>{inc} {hi ? "रास्ते में" : "incoming"}</span>
        </div>
        <progress
          aria-label={t("Incoming share of request")}
          max={n.q || 1}
          value={inc}
        />
        {vol && matchingLink({ kind: "need", id: n.id })}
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
    pt = points.find((p) => p.id === selected),
    home = sites.find((p) => p.id === selected);
  const title = t(modal === "Place details" ? pt?.name ?? home?.name ?? modal : modal);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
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
  const inventory = page === 1 && (
    <section className="panel inventory mb-5">
      <table aria-label={t("Inventory by item")}>
        <thead>
          <tr>
            {["Item", ...inventoryColumns].map((x) => (
              <th key={x} scope="col">
                {t(x)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...items, "All items"].map((x, i) => (
            <tr key={x}>
              <td>
                <b>{t(x)}</b>
              </td>
              {counts(s, items[i]).map((q, j) => (
                <td key={j} data-label={t(inventoryColumns[j])}>
                  {q}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
  const donation = modal === "Add donation";
  const reportList = selected ? reports.filter((r) => r.id === selected) : reports;
  return (
    <>
      <div className={vol ? "rider" : "regularWorkspace"}>
      {chatEnabled && me && <CallHost key={me.sub} hi={hi} />}
      {vol ? <RiderBar page={page} hi={hi} practice={practice} city={city} active={mine.length} display={display}
        navigate={navigate} profile={() => open(accountModal)} history={() => open("Activity history")}
        controls={<>{inbox}{alertButton}{languageButton}{modeButton}</>} /> : <header>
        <div className="wrap top">
          <button className="brand" onClick={() => go(0)}>
            <Emblem />
            Blanket Run
          </button>
          {!setup && <nav aria-label={t("Workspace")}>
            <small>{t("Workspace")}</small>
            {(manage ? [...pages, "People", "Places"] : pages).map((p, i) => {
              let I = [...icons, Users, MapPinned][i];
              return (
                <button
                  key={p}
                  aria-label={i === 0 ? p : undefined}
                  aria-current={page === i ? "page" : undefined}
                  className={(page === i ? "chosen " : "") + (manage ? "max-[925px]:px-1! max-[376px]:text-[10px]!" : "")}
                  onClick={() => {
                    runSet("All");
                    go(i);
                    F("All");
                  }}
                >
                  <I />
                  {t(vol && i === 0 ? "Pickups" : vol && i === 2 ? "My runs" : p)}
                  {i === 0 && reports.length > 0 && (
                    <span className="count reportCount" data-testid="report-count" title={reports.length + " street reports"}>{reports.length}</span>
                  )}
                  {i === 4 && waiting > 0 && <span className="count" aria-label={waiting + " waiting"}>{waiting}</span>}
                </button>
              );
            })}
            {!manage && <button
              className="history"
              onClick={() => open("Activity history")}
            >
              <Activity />
              {t("Activity")}
            </button>}
          </nav>}
          <div className="city">
            <div>
              <MapPin /> {city}
            </div>
            <small>{t("Winter relief network")}</small>
            <Skyline />
          </div>
          <div className="mobileTools">
            {manage && !setup && <button aria-label="Activity history" onClick={() => open("Activity history")}><History /></button>}
            {alertButton}
            {languageButton}
            {modeButton}
          </div>
          <button className="switch" onClick={() => open(accountModal)}>
            {practice ? <ArrowLeftRight /> : <UserRound />}
            {t(accountModal)}
          </button>
          <button
            title={t(accountModal)}
            className="profile"
            onClick={() => open(accountModal)}
          >
            <span className="avatar">
              {display[0]}
              {coord ? (display.split(" ")[1]?.[0] ?? "") : ""}
            </span>
            <span className="text-left">
              <b>{coord && !me ? "Ananya Singh" : display}</b>
              <small>{t(role)}</small>
            </span>
            <ChevronDown />
          </button>
        </div>
      </header>}
      <div className={vol ? "rideLayout" + (pins.length ? " withMap" : "") + (running ? " running" : "") : "regularWorkspace"} data-lift={running ? lift : undefined}>
      {pins.length > 0 && <RideMap points={pins} hi={hi} pickup={page === 0 || !trip?.drops.length} roads={approved} live={running ? live : undefined} />}
      <main ref={sheet} className={vol ? "rideSheet volunteerApp" : "wrap"}>
        {carrying && !running && live.active && <div className="gpsBanner">
          <button onClick={() => { setFocusRun(carrying.id); navigate(2); }}>
            <MapPinned /> {hi ? "GPS चालू · यात्रा देखें" : "GPS on · View run"}
          </button>
          <button onClick={live.toggle}>{hi ? "GPS बंद करें" : "Stop GPS"}</button>
        </div>}
        {running && <Handle lift={lift} set={setLift} hi={hi} />}
        {!vol && <div className="utility">
          <span>
            <MapPin />
            {city} <span className="sep">/</span> {hi ? "स्वयंसेवक" : role + " workspace"}
          </span>
          <div>
            <span>
              <CalendarDays />
              {new Date(latest).toLocaleDateString(hi ? "hi-IN" : "en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "Asia/Kolkata",
              })}
            </span>
            {languageButton}
            {modeButton}
            {alertButton}
            <button
              title={t("Activity history")}
              aria-label={t("Activity history")}
              onClick={() => open("Activity history")}
            >
              <History />
            </button>
          </div>
        </div>}
        {connectionNotice && (
          <div className="notice" role="status">{connectionNotice}</div>
        )}
        {running && native && live.active && <small className="nativeTracking" role="status">{androidTracking ? (hi ? "स्क्रीन लॉक पर भी GPS चालू" : "GPS stays on with screen locked") : (hi ? "सटीक GPS की प्रतीक्षा" : "Keep open until precise GPS connects")}</small>}
        {groupId && me && <div className="actions mb-4 groupContext">
          <a className="link" href="?groups">{hi ? "मेरे समूह" : "My groups"}</a>
          {!vol && inbox}
          <strong>{me.groupName}{me.area && " · " + city + " · " + me.area.radiusKm + (hi ? " किमी" : " km")}</strong>
          {setup && page !== 4 && <button className="secondary" disabled={busy} onClick={() => go(4)}>People</button>}
        </div>}
        {showApproval && (
          <div className="notice membership mb-4 flex items-center justify-between gap-3" role="status">
            <b>{approval}</b>
            <button aria-label={t("Close")} onClick={() => setShowApproval(false)}><X /></button>
          </div>
        )}
        {!approved && (
          <div className="notice waiting mb-4" role="status">
            <b>
              {me.status === "rejected"
                ? (hi ? "आपका आवेदन अस्वीकार हुआ।" : "Application declined. Contact the coordinator to reapply.")
                : me.status === "pending"
                ? t("Waiting for a coordinator to approve you")
                : t("Your access is turned off. Ask your coordinator.")}
            </b>
            {me.status === "pending" && me.requestedShelter && <p>Requested shelter access · {me.requestedShelter}</p>}
            {me.status === "pending" && !me.requestedShelter && (
              <p>{t("You signed up as a volunteer. You can browse pickups while you wait. If you work at a shelter, ask the coordinator to assign you to it.")}</p>
            )}
          </div>
        )}
        {practice && !vol && <PracticeProgress board={s} steps={steps} hi={hi} />}
        {practice && sh && <button className="secondary mb-4" onClick={() => {
          switchTo(roles[1], "Aarav");
          go(2);
        }}>Back to Aarav’s run <ArrowRight /></button>}
        {vol ? (
          <div className="riderHeading">
            <h1>{t(["Find a pickup", "Inventory", "My runs", streetCount ? "Delivery requests" : "Shelter requests"][page])}</h1>
            {page === 0 && <Availability paused={paused} change={() => setPaused(!paused)} hi={hi} />}
            {page === 2 && <span>{hi ? "जारी" : "Active"} · {mine.length}</span>}
          </div>
        ) : page !== 5 && <div className="title" data-enter="">
          <div>
            <div className="flex gap-3 items-center">
              <h1>
                {
                  t([
                    vol ? "Find a pickup" : "Dispatch board",
                    "Inventory",
                    vol ? "My runs" : "Delivery runs",
                    sh ? shelter?.name ?? "Your shelter" : streetCount ? "Delivery requests" : "Shelter requests",
                    "People",
                  ][page])
                }
              </h1>
              {connection === "online" && !practice && (
                <span className="live">
                  <i />
                  {t("Live")}
                </span>
              )}
            </div>
            <p>
              {
                [
                  sh
                      ? "Manage incoming supplies and outstanding requests"
                      : points.length +
                        (points.length === 1 ? " collection point · " : " collection points · ") +
                        shelters.length +
                        (shelters.length === 1 ? " shelter · " : " shelters · ") +
                        (streetCount ? streetCount + (streetCount === 1 ? " street stop · " : " street stops · ") : "") +
                        active.length +
                        (active.length === 1 ? " active run" : " active runs"),
                  hi ? `${points.length} संग्रह केंद्रों पर ${numbers[4]} वस्तुएँ दान में मिलीं` : numbers[4] +
                    " items donated across " +
                    points.length +
                    (points.length === 1 ? " collection point" : " collection points"),
                  vol
                    ? hi ? `जारी यात्राएँ · ${mine.length}` : mine.length +
                      (mine.length === 1 ? " active run" : " active runs")
                    : active.length +
                      " active runs · " +
                      active.filter((r) => free(r)).length +
                      " awaiting reroute",
                  sh
                    ? shelter?.hours ?? "Manage incoming supplies and outstanding requests"
                    : sum(needs.map((n) => n.q - incoming(s, n.id))) +
                      " items still needed across " +
                      sites.length +
                      (streetCount ? sites.length === 1 ? " stop" : " stops" : sites.length === 1 ? " shelter" : " shelters"),
                  "Approve the people who join and choose who coordinates",
                ][page]
              }
            </p>
          </div>
          {coord && page !== 4 && points.length > 0 && (
            <button className="primary" onClick={() => { P(points[0].id); open("Add donation"); }}>
              <Plus />
              Add donation
            </button>
          )}
          {shelter && (
            <button className="primary" onClick={() => open("New request")}>
              <Plus />
              New request
            </button>
          )}
        </div>}
        {vol && page === 0 && mine.some(r => r.who === who) && !mine.some(r => free(r)) && (
          <button className="resumeRun" onClick={() => navigate(2)}><Truck />
            {hi ? "यात्रा जारी रखें" : "Resume delivery"} <ArrowRight />
          </button>
        )}
        <fieldset disabled={busy || offline}>
          {(page === 0 || (vol && page === 3) || setup) && (
            unavailable ? <button className="notice mb-4" onClick={reload}>{t("Street reports unavailable. Try again.")}</button>
            : reports.length > 0 && (
              <button className="notice mb-4" data-testid="report-open" onClick={() => open("Street reports")}>
                <MapPin />
                {hi ? `सड़क पर मदद की ${reports.length} रिपोर्ट जाँचें`
                  : "Review " + reports.length + (reports.length === 1 ? " street report" : " street reports")}
                <ArrowRight />
              </button>
            )
          )}
          {!practice && coord && (page === 0 || page === 1) && (
            <Suspense fallback={null}>
              <Intake s={s} send={send} />
            </Suspense>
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
            <button className="notice mb-4" onClick={() => { setFocusRun(custody[0]?.id ?? ""); navigate(2); }}>
              {t("Shelter needs changed · Review your route")} <ArrowRight />
            </button>
          )}
          {coord && page === 0 && waiting > 0 && (
            <button className="notice mb-4" onClick={() => go(4)}>
              {applications} · Review in People <ArrowRight />
            </button>
          )}
          {coord && page === 4 && me && (
            <>
              {setup && <button className="secondary mb-4" onClick={() => go(5)}>Back to setup</button>}
              <People list={members} me={me} sites={shelters} review={review} />
            </>
          )}
          {manage && page === 5 && (
            <Suspense fallback={<p role="status" className="p-5">Loading places…</p>}>
              <Places area={me?.area} points={points} sites={shelters} setup={setup} members={members} review={review}
                save={(path, data, fail) => send(path, data, setup ? 0 : 5, fail)} />
            </Suspense>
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
                {priority && (
                  <button
                    className="dispatchPriority"
                    data-kind={priority.kind}
                    onClick={() => {
                      if (priority.kind === "urgent" || priority.kind === "open")
                        open("Place details", priority.id);
                      else open("Run details", priority.id);
                    }}
                  >
                    <span className="priorityFlag" aria-hidden="true">
                      {priority.kind === "reroute" ? <Route /> : priority.kind === "covered" ? <PackageCheck /> : <HandHeart />}
                    </span>
                    <span className="priorityMessage" aria-live="polite">
                      <span className="priorityKicker">{{reroute:"Needs a stop",urgent:"Urgent",covered:"Covered",arrived:"At shelter",open:"Open request"}[priority.kind]}</span>
                      <strong>{priority.title}</strong>
                      <span>{priority.detail}</span>
                    </span>
                    <span className="priorityAction">
                      {priority.kind === "urgent" || priority.kind === "open" ? "View request" : "Review run"} <ArrowRight />
                    </span>
                  </button>
                )}
                {points.length || sites.length ? <Suspense fallback={<section className="panel map" />}><DispatchMap
                  s={s}
                  positions={positions}
                  reports={reports}
                  review={(id) => open("Street reports", id)}
                  open={(p) => open("Place details", p.id)}
                  run={(id) => open("Run details", id)}
                /></Suspense> : <button className="secondary" onClick={() => go(5)}>Add a place to see it on the map</button>}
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
            paused || !choices.length ? <>
              <RiderEmpty paused={paused} hi={hi} setup={!points.length || !sites.length} resume={() => setPaused(false)} />
              {!paused && waitingNeeds.length > 0 && <>
                <h2 className="mb-4">{hi ? "दान का इंतज़ार है" : "Waiting for donations"}</h2>
                <div className="cards">{waitingNeeds.map(request)}</div>
              </>}
            </> :
            <>
              {pickupFilter && <button className="areaFilter" onClick={() => setPickupFilter(null)}>
                {pickupFilter.kind === "point"
                  ? t(place(pickupFilter.id).name)
                  : t(name(pickupFilter.id)) + " · " + t(get(s.needs, pickupFilter.id).item)}
                <X />
              </button>}
              {toolbar(streetCount ? "Search pickup or stop" : "Search pickup or shelter")}
              <div className="cards pickups">
                {!shownChoices.length && noMatches}
                {ranked.map(({ b, stops, alloc }) => (
                  <PickupOffer key={b.id} hub={place(b.point)}
                    drops={stops.map(id => ({place: siteOf(id), q: alloc[id]}))}
                    selected={offer?.b.id === b.id}
                    onPreview={() => {setPreview(b.id); scrollHome()}}
                    hi={hi} urgent={stops.some(id => get(s.needs,id).urgent)}
                    quantity={hi ? b.q + " " + t(b.item) : quantityText(b.q,b.item)}
                    icon={b.item === "Blankets" ? <Drawing i={0} /> : <Jacket />}
                    onClaim={approved ? () => send("/bundles/" + b.id + "/claim",
                      stops.length > 1 ? { alloc } : { need: stops[0] }, 2) : undefined} />
                ))}
              </div>
            </>
          )}
          {page === 1 && (
            <>
              {vol && <div className="stockSummary">
                {["Available","Reserved","In transit","Delivered"].map((key,i) =>
                  <div key={key}><strong>{numbers[i]}</strong><small>{t(key)}</small></div>
                )}
              </div>}
              {vol ? <details className="stockBreakdown">
                <summary>{t("Inventory by item")}</summary>
                {inventory}
              </details> : inventory}
              <div className="sectionTitle">
                <h2>{t("Collection points")}</h2>
                {manage && (
                  <button
                    className="secondary"
                    onClick={() => go(5)}
                  >
                    <MapPinned />
                    Manage places
                  </button>
                )}
              </div>
              <div className="cards">{points.map(point)}</div>
              {!points.length && <p>{hi ? "समन्वयक के केंद्र जोड़ने पर यहाँ स्टॉक दिखेगा।" : "Stock will appear here once a coordinator adds a collection point."}</p>}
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
                    {t(f)}
                  </button>
                ))}
                {filter === "Active" && (
                  <select
                    aria-label={t("Run status")}
                    value={runState}
                    onChange={(e) => runSet(e.target.value)}
                  >
                    <option value="All">{t("All statuses")}</option>
                    <option value="Reserved">{t("Reserved")}</option>
                    <option value="In transit">{t("In transit")}</option>
                  </select>
                )}
              </div>
              <div className="cards">
                {!visibleRuns.length && <p>{t("No matching runs yet.")}</p>}
                {visibleRuns.map(run)}
              </div>
              {vol && !mine.length && (
                <button className="secondary mt-4" onClick={() => go(0)}>
                  {t("Find a pickup")}
                </button>
              )}
            </>
          )}
          {(page === 3 || (sh && page === 0)) && (sh && !shelter ? (
            <section className="panel card" role="status">
              <h2>{who ? "This shelter is no longer active" : "No shelter linked yet"}</h2>
              <p>Ask a coordinator to link {me?.email} to your shelter in Places. Then you can request supplies and confirm deliveries.</p>
              <button className="secondary" onClick={recheck}>Check again</button>
            </section>
          ) : (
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
                {sh ? "Your requests" : t(streetCount ? "Requests by stop" : "Requests by shelter")}
              </h2>
              {needs.length ? <>
                {toolbar(streetCount ? "Search stop or item" : "Search shelter or item")}
                <div className="cards">
                  {shownNeeds.length ? shownNeeds.map(request) : noMatches}
                </div>
              </> : <p>{sh ? "Choose New request to tell volunteers what you need."
                : hi ? "आश्रय के कर्मचारी ज़रूरत दर्ज करेंगे तो वह यहाँ दिखेगी।"
                : "Requests will appear here when shelter staff post what they need."}</p>}
            </>
          ))}
        </fieldset>
        {vol && practice && <PracticeProgress board={s} steps={steps} hi={hi} />}
        <footer>
          {(practice || demoBoard) && t("Demo data · Fictional locations and volunteers")}{" "}
          {coord && (
            <a className="link" href="?compare">
              Compare pickup methods
            </a>
          )}
          <button onClick={() => open(accountModal)}>{t(accountModal)}</button>
        </footer>
      </main>
      </div>
      </div>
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
            aria-label={title}
          >
            <div className="heading">
              <h2>{title}</h2>
              <button aria-label={t("Close")} onClick={() => M("")}>
                <X />
              </button>
            </div>
            <fieldset disabled={busy} className="content">
              {modal === "Account" && me ? (
                <>
                  <p className="mb-5">
                    {hi ? `${me.name} (स्वयंसेवक) के रूप में साइन इन हैं। दूसरे टैब में किसी और खाते से साइन इन करके भी डिलीवरी देख सकते हैं।` : <>
                      Signed in as <b>{me.name}</b> ({me.role.toLowerCase()}) with{" "}
                      {me.email}. This tab keeps its own sign-in, so you can open
                      another tab as someone else to follow a handoff from both
                      sides.
                    </>}
                  </p>
                  <div className="actions mb-5">
                    <button onClick={() => onSignOut()}>
                      <LogOut />
                      {t("Sign out")}
                    </button>
                  </div>
                  <a className="link block mb-4" href="?groups">{hi ? "मेरे समूह" : "My groups"}</a>
                  <SessionLinks href={groupUrl(groupId, "signin")} hi={hi} />
                  {coord && demoBoard && (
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
                      <SessionLinks href="./" />
                    </>
                  )}
                  {roles.map((r, i) => (
                    <div key={r} className="mb-4">
                      <h3>{t(r)}</h3>
                      <div className="actions">
                        {(i === 0
                          ? ["Ananya"]
                          : i === 1
                            ? people
                            : shelters.map((p) => p.id)
                        ).map((w) => (
                          <button
                            key={w}
                            className={who === w ? "primary" : "secondary"}
                            onClick={() => switchTo(r, w)}
                          >
                            {i === 2 ? t(place(w).name) : w}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </>
              ) : modal === "Street reports" ? (
                <Suspense fallback={<p role="status">{t("Loading reports…")}</p>}>
                  {unavailable ? <button className="secondary" onClick={reload}>{t("Street reports unavailable. Try again.")}</button>
                    : !reportList.length && <p role="status">{t("No reports left to verify.")}</p>}
                  {reportList.map((r) => <StreetReport key={r.id} r={r} hi={hi}
                    verify={(at) => send("/reports/" + r.id + "/verify", { at })}
                    dismiss={coord ? () => send("/reports/" + r.id + "/dismiss") : undefined} />)}
                </Suspense>
              ) : modal === "Needs attention" ? (
                <div className="attention">
                  <NotificationCenter notices={notices} onOpen={(target, id) => {
                    M("");
                    if (target === "people" && coord) go(4);
                    else if (target === "place" && sites.some(p => p.id === id)) open("Place details", id);
                    else if ((target === "run" || target === "chat") && s.runs.some(r => r.id === id)) {
                      if (vol) { setFocusRun(id); runSet("All"); go(2); }
                      else open("Run details", id);
                    } else go(sh ? 3 : 0);
                    scrollHome();
                  }} />
                  {waiting > 0 && (
                    <button onClick={() => { M(""); go(4); scrollHome(); }}>
                      <Users />
                      <span><b>{applications}</b><small>Review in People</small></span>
                      <ChevronRight />
                    </button>
                  )}
                  {me && approved && <p className="p-3">{approval}</p>}
                  {!alerts && (
                    <p>{t("No urgent shortages or route changes right now.")}</p>
                  )}
                  {custody.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => open("Run details", r.id)}
                    >
                      <Route />
                      <span>
                        <b>{r.who} {hi ? "के लिए नया पड़ाव चाहिए" : "needs a new stop"}</b>
                        <small>
                          {free(r)} {hi ? t(get(s.bundles, r.b).item) + " अभी आपके पास हैं" : get(s.bundles, r.b).item.toLowerCase() + " still in custody"}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                  {urgent.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        open("Place details", n.site);
                      }}
                    >
                      <HandHeart />
                      <span>
                        <b>{t(name(n.id))}</b>
                        <small>
                          {n.q - incoming(s, n.id)} {hi ? t(n.item) + " और चाहिए · तत्काल" : n.item.toLowerCase() + " still needed · Urgent"}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              ) : modal === "Activity history" ? (
                feed(true)
              ) : modal === "Donation receipt" ? (
                <Suspense fallback={<p>Loading the receipt…</p>}>
                  <DonationReceipt s={s} id={selected} />
                </Suspense>
              ) : modal === "Run details" ? (
                selectedRun && (
                  <>
                    {run(selectedRun)}
                    <div className="runHistory">
                      <h3>{t("Custody history")}</h3>
                      <Journey s={s} bundle={get(s.bundles, selectedRun.b)} hi={hi} />
                      {!practice && (
                        <a
                          className="link"
                          href={groupUrl(groupId, "track=" + trackingCode(selectedRun.b))}
                          target="_blank"
                          rel="noopener"
                        >
                          {t("Track donation")} {trackingCode(selectedRun.b)}{" "}
                          <ArrowUpRight />
                        </a>
                      )}
                    </div>
                  </>
                )
              ) : modal === "Place details" ? (
                pt ? point(pt) : home ? <>
                  {home.hours && <p className="mb-4">{home.hours}</p>}
                  {needs.some((n) => n.site === selected)
                    ? needs.filter((n) => n.site === selected).map(request)
                    : <p>{hi ? "अभी कोई माँग नहीं है।" : "No requests yet."}</p>}
                </> : <p>{hi ? "यह जगह अब सक्रिय नहीं है।" : "This place is no longer active."}</p>
              ) : donation && !points.length ? (
                <p>Add a collection point in Places to record donations.</p>
              ) : sh && !shelter ? (
                <p>Ask a coordinator to link you to an active shelter.</p>
              ) : (
                <form onSubmit={submit}>
                  {donation && (
                    <label>
                      Collection point
                      <select name="point" defaultValue={site} required>
                        {points.map((p) => (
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
          {hi ? hindiEvent(msg) : msg}
        </div>
      )}
    </>
  );
}
function accessKey(me: Member) {
  return [me.sub, me.status, me.role, me.site].join();
}
function Workspace() {
  const [started, begin] = useState(false);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [notice, setNotice] = useState("");
  const [membership, setMembership] = useState<{ me: Member; changed: boolean } | null>(null);
  const me = membership?.me;
  const [unreachable, setUnreachable] = useState(false);
  const [check, recheck] = useReducer((n: number) => n + 1, 0);
  const firstBoard = useRef<Promise<Response> | undefined>(undefined);
  const params = new URLSearchParams(location.search);
  const picker = !groupId && (!import.meta.env.VITE_COGNITO_ENDPOINT ||
    ["groups","invite","join","createGroup"].some(k => params.has(k)));
  const [denied, setDenied] = useState(false);
  const elsewhere =
    comparison || practice || ["give", "follow", "track", "report"].some((k) => params.has(k));
  function signOut(why?: string) {
    firstBoard.current = undefined;
    clearSession();
    setNotice(why ?? "");
    setMembership(null);
    setSession(null);
  }
  // Poll quickly while waiting for access. Recheck settled accounts less often.
  useEffect(() => {
    if (!session || elsewhere || picker || invalidGroup) return;
    warmMap();
    let connecting = !me,
      live = true,
      timer = 0;
    async function load() {
      try {
        const token = await idToken();
        if (!live) return;
        if (!token) return signOut(sessionEnded);
        const boot = (window as { __boot?: { me?: Promise<Response>; board?: Promise<Response> } }).__boot;
        const preMe = connecting ? boot?.me : undefined;
        const preBoard = connecting ? boot?.board : undefined;
        if (boot) {
          delete boot.me;
          delete boot.board;
        }
        if (connecting && !firstBoard.current) {
          const pre =
            preBoard ??
            fetch(api + "/board", {
              headers: { Authorization: "Bearer " + token },
              signal: AbortSignal.timeout(5000),
            });
          pre.catch(() => {});
          firstBoard.current = pre;
        }
        const res = await (preMe ??
          fetch(api + "/me", {
            headers: { Authorization: "Bearer " + token },
            signal: AbortSignal.timeout(5000),
          }));
        if (!live) return;
        if (res.status === 401) return signOut(sessionEnded);
        if (groupId && res.status === 403) { setDenied(true); return; }
        if (!res.ok) throw Error();
        const next: Member = await res.json();
        if (!live) return;
        connecting = false;
        setMembership(previous => {
          if (previous && accessKey(previous.me) === accessKey(next) && previous.me.v === next.v &&
            JSON.stringify(previous.me.area) === JSON.stringify(next.area))
            return previous;
          return {
            me: next,
            changed: previous?.me.sub === next.sub && accessKey(previous.me) !== accessKey(next),
          };
        });
        setUnreachable(false);
        const waiting = next.status === "pending" || (next.role === "Shelter" && !next.site);
        timer = window.setTimeout(load, waiting ? 2000 : 15000);
      } catch {
        firstBoard.current = undefined;
        if (!live) return;
        setUnreachable(true);
        timer = window.setTimeout(load, connecting ? 2000 : 15000);
      }
    }
    function resume() {
      if (!document.hidden) recheck();
    }
    document.addEventListener("visibilitychange", resume);
    load();
    return () => {
      document.removeEventListener("visibilitychange", resume);
      live = false;
      clearTimeout(timer);
    };
  }, [session, check]);
  if (invalidGroup) return <p className="p-5">Invalid group link. <a href="?groups">My groups</a></p>;
  if (comparison) return <Compare />;
  if (practice)
    return started ? (
      <App me={null} onSignOut={() => {}} />
    ) : (
      <PracticeStart start={() => begin(true)} />
    );
  if (!groupId && !import.meta.env.VITE_COGNITO_ENDPOINT && (params.get("give") === "" || params.has("report"))) {
    return <Suspense fallback={null}><GuestStart action={params.has("give") ? "give" : "report"} signedIn={!!session} /></Suspense>;
  }
  if (params.has("give")) return <Suspense fallback={null}><Give id={params.get("give")!} /></Suspense>;
  if (params.has("report")) return <Suspense fallback={<p role="status" className="p-5">Loading the report form…</p>}><ReportForm /></Suspense>;
  if (params.has("follow")) return <Suspense fallback={null}><Follow token={params.get("follow")!} /></Suspense>;
  const tracking = params.get("track");
  if (tracking !== null) return <Suspense fallback={null}><Tracker code={tracking} /></Suspense>;
  if (!session)
    return (
      <Suspense fallback={null}>
        <Landing
          notice={notice}
          onSignedIn={(s) => {
            saveSession(s);
            if (groupId && !new URLSearchParams(location.search).has("group")) {
              location.reload();
              return;
            }
            setNotice("");
            setSession(s);
          }}
        />
      </Suspense>
    );
  if (picker || denied) return <Suspense fallback={<p role="status" className="p-5">Loading groups…</p>}>
    {denied && <p className="notice">You need an invitation to join this group.</p>}
    <GroupPicker signOut={() => { setDenied(false); signOut(); }} />
  </Suspense>;
  if (!me)
    return (
      <div className="p-12" role="status">
        {unreachable ? "Reconnecting" : "Connecting to dispatch…"}
      </div>
    );
  return (
    <App
      key={accessKey(me)}
      accessChanged={membership.changed}
      me={me}
      recheck={recheck}
      onSignOut={signOut}
      boot={() => {
        const p = firstBoard.current;
        firstBoard.current = undefined;
        return p;
      }}
    />
  );
}
const root = createRoot(document.getElementById("root")!);
if (new URLSearchParams(location.search).has("styles")) {
  import("./CoordinatorStyles").then(({ CoordinatorStyles }) =>
    root.render(<CoordinatorStyles />),
  );
} else {
  root.render(<Workspace />);
}

function IncomingMap({r, shelter, hub, reserved, livePos, latest, practice}: {
  r: Run; shelter: import("./model").Place; hub: import("./model").Place; reserved: boolean;
  livePos?: import("./positions").Position; latest: number; practice: boolean;
}) {
  const road = useRoadPreview(practice ? undefined : hub, shelter);
  return (
    <div className="incomingLive" data-run={r.id}>
      <div className="incomingEta" role="status">
        {livePos ? <>
        <strong>
          {livePos.minutes !== undefined
            ? livePos.minutes < 1
              ? "Arriving soon"
              : "Arriving in " + livePos.minutes + " min"
            : "On the way"}
        </strong>
        <span>
          {livePos.km !== undefined ? livePos.km.toFixed(1) + " km away" : "Live GPS"}
          {isStale(livePos.at, latest)
            ? " · Signal fading"
            : " · Updated " + time(livePos.at) + " IST"}
        </span>
        </> : <><strong>{reserved ? "Pickup claimed" : "On the way"}</strong>
          <span>{reserved ? "Awaiting pickup" : "Waiting for volunteer GPS"}</span></>}
      </div>
      <small>{road.caption}</small>
      <div className="streetMap">
        <MapView
          label={"Incoming delivery from " + r.who}
          pins={[
            livePos ? {
              lat: livePos.lat,
              lng: livePos.lng,
              label: r.who + " · Live",
              className: "liveRunDot" + (isStale(livePos.at, latest) ? " stale" : ""),
              body: (
                <>
                  <span className="dotCore" />
                  <b className="dotArrow" />
                </>
              ),
              data: {
                run: r.id,
                lat: livePos.lat.toFixed(5),
                lng: livePos.lng.toFixed(5),
                at: String(livePos.at),
                ...(Number.isFinite(livePos.heading)
                  ? { heading: String(Math.round(livePos.heading!)) }
                  : {}),
              },
              style: Number.isFinite(livePos.heading)
                ? { "--heading": livePos.heading + "deg" }
                : undefined,
            } : {lat: hub.lat, lng: hub.lng, label: hub.name, className: "pin hub", body: <Warehouse size={16} />},
            {
              lat: shelter.lat,
              lng: shelter.lng,
              label: shelter.name,
              className: "pin home",
              body: <Heart size={16} fill="currentColor" />,
            },
          ]}
          lines={road.lines}
          fit={road.path}
          pad={30}
        />
      </div>
    </div>
  );
}
