import { native } from "./android";
import { useEffect, useState } from "react";
import { incoming, type Board, type Member } from "./model";
import { isStale, type Position } from "./positions";
import { groupId } from "./scope";

const events = {
  approved: ["home", "Membership approved", "सदस्यता स्वीकृत हुई"],
  rejected: ["home", "Membership request declined", "सदस्यता का अनुरोध अस्वीकार हुआ"],
  application: ["people", "New membership application", "सदस्यता का नया अनुरोध"],
  donation: ["offers", "New donation submitted", "दान का नया प्रस्ताव"],
  urgent: ["place", "Urgent request", "तत्काल ज़रूरत"],
  route: ["run", "Shelter demand changed", "आश्रय की माँग बदली"],
  deadline: ["run", "Five minutes or less to collect", "सामान लेने में पाँच मिनट या कम बचे हैं"],
  chat: ["chat", "New team message", "टीम का नया संदेश"],
  approaching: ["run", "Volunteer within about five minutes", "स्वयंसेवक करीब पाँच मिनट की दूरी पर हैं"],
  arrived: ["run", "Volunteer arrived", "स्वयंसेवक पहुँच गए"],
} as const;
type Kind = keyof typeof events;
type Target = typeof events[Kind][0];
type Notice = { key: string; kind: Kind; id: string; time: number; read: boolean };
type Snapshot = {
  me: Member | null;
  board: Board | null;
  members: Member[] | null;
  positions: Position[];
  now: number;
  hi: boolean;
};
type Preferences = { desktop: boolean; language: "auto" | "en" | "hi"; muted: Kind[] };
type Inbox = { scope: string; history: Notice[]; seen: string[]; prefs: Preferences };

function collect({ me, board, members, positions, now }: Snapshot) {
  const found: Notice[] = [];
  function add(kind: Kind, id = "", revision: string | number = "", time = now) {
    const key = JSON.stringify([kind, id, revision]);
    found.push({ key, kind, id, time, read: false });
  }
  if (!me) return found;
  if (me.status === "approved" || me.status === "rejected") add(me.status, "", me.v);
  if (!board || me.status !== "approved") return found;
  if (me.role === "Coordinator") {
    for (const m of members ?? []) {
      if (m.status === "pending") add("application", m.sub, m.v);
    }
    for (const offer of board.offers ?? []) {
      if (offer.state === "Pending") add("donation", offer.id);
    }
    return found;
  }
  if (me.role === "Volunteer") {
    for (const n of board.needs) {
      if (n.urgent && n.q > incoming(board, n.id)) add("urgent", n.site, n.id + "/" + n.v, n.time);
    }
  }
  for (const run of board.runs) {
    if (!run.left) continue;
    const state = board.bundles.find(b => b.id === run.b)?.state;
    if (me.role === "Shelter") {
      if (state !== "In transit" || !me.site) continue;
      const here = (nid?: string) => nid && run.alloc[nid] &&
        board.needs.some(n => n.id === nid && n.site === me.site);
      const pos = positions.find(p => p.runId === run.id);
      if (here(run.arrivedAtNeed)) add("arrived", run.id, run.arrivedAtNeed);
      else if (!run.arrivedAtNeed && pos && here(pos.stopId) && !isStale(pos.at, now)
        && pos.minutes !== undefined && pos.minutes <= 5) add("approaching", run.id, pos.stopId);
      continue;
    }
    const lead = run.who === me.name;
    if (!lead && run.team?.partner !== me.name) continue;
    if (run.team?.joined) {
      for (const msg of run.team.chat) {
        if (msg.who !== me.name) add("chat", run.id, msg.time, msg.time);
      }
    }
    if (!lead) continue;
    if (state === "Reserved" && now < run.expires && run.expires - now <= 300000)
      add("deadline", run.id, run.expires);
    for (const entry of run.log ?? []) {
      if (entry.what === "reduce") add("route", run.id, entry.time, entry.time);
    }
  }
  return found;
}

export function emptyInbox(scope: string): Inbox {
  return { scope, history: [], seen: [], prefs: { desktop: false, language: "auto", muted: [] } };
}

function load(key: string, scope: string): Inbox {
  const empty = emptyInbox(scope);
  try {
    const saved: Inbox = JSON.parse(localStorage.getItem(key) || "null");
    if (!saved || !Array.isArray(saved.prefs?.muted)) return empty;
    if (saved.scope !== scope) return { ...empty, prefs: saved.prefs };
    if (Array.isArray(saved.seen) && Array.isArray(saved.history) &&
      saved.history.every(n => n && Object.hasOwn(events, n.kind) &&
        typeof n.id === "string" && typeof n.key === "string" && Number.isFinite(new Date(n.time).getTime()))) return saved;
  } catch {}
  return empty;
}

export function updateInbox(inbox: Inbox, input: Snapshot) {
  const current = collect(input);
  const { seen, history, prefs } = inbox;
  const known = new Set([...seen, ...history.map(n => n.key)]);
  const fresh = current.filter(n => {
    if (known.has(n.key) || prefs.muted.includes(n.kind)) return false;
    known.add(n.key);
    return true;
  });
  const next = current.map(n => n.key);
  if (!fresh.length && next.length === seen.length && next.every((k, i) => k === seen[i])) return inbox;
  return { ...inbox, seen: next, history: fresh.length
    ? [...fresh.sort((a, b) => b.time - a.time), ...history].slice(0, 80) : history };
}

export function useNotifications(input: Snapshot) {
  const { me, board, members, positions, now, hi } = input;
  const key = "blanket-notifications-v1:" + JSON.stringify([groupId, me?.sub]);
  const scope = JSON.stringify([key, me?.role, me?.site, me?.status]);
  // App remounts on account and access changes. Keep only preferences across role changes.
  const [inbox, setInbox] = useState(() => load(key, scope));
  const [desktopError, setDesktopError] = useState(false);
  const { history, prefs } = inbox;
  const hindi = prefs.language === "auto" ? hi : prefs.language === "hi";
  useEffect(() => {
    if (!me || scope !== inbox.scope) return;
    try { localStorage.setItem(key, JSON.stringify(inbox)); } catch {}
  }, [inbox, key, scope]);
  useEffect(() => {
    if (!me || scope !== inbox.scope || !board) return;
    const next = updateInbox(inbox, input);
    if (next === inbox) return;
    setInbox(next);
    if (native && next.history !== history && prefs.desktop) native.notify("Blanket Run", hindi ? "नई सूचना" : "New group update");
    else if (next.history !== history && prefs.desktop && document.hidden && "Notification" in window &&
      Notification.permission === "granted") {
      try {
        const alert = new Notification("Blanket Run", {
          body: hindi ? "नई सूचनाएँ देखने के लिए ऐप खोलें" : "Open the app to see new notifications",
          tag: "blanket-run",
        });
        alert.onclick = () => { window.focus(); alert.close(); };
      } catch { setDesktopError(true); }
    }
  }, [me, board, members, positions, now, hi, inbox, scope, hindi]);
  function updatePrefs(change: Partial<Preferences>) {
    setInbox(prev => ({ ...prev, prefs: { ...prev.prefs, ...change } }));
  }
  async function desktop(enabled: boolean) {
    setDesktopError(false);
    if (native && enabled) { native.requestNotifications(); return updatePrefs({ desktop: true }); }
    if (!enabled) return updatePrefs({ desktop: false });
    try {
      if (await Notification.requestPermission() === "granted") return updatePrefs({ desktop: true });
    } catch {}
    setDesktopError(true);
  }
  function mark(read: boolean, key?: string) {
    setInbox(prev => ({ ...prev, history: prev.history.map(n =>
      !key || key === n.key ? { ...n, read } : n) }));
  }
  const visible = !!me && scope === inbox.scope;
  return { visible, history, prefs, hindi, desktop, desktopError, updatePrefs, mark, board, members,
    role: me?.role, unread: visible ? history.filter(n => !n.read).length : 0 };
}

export function NotificationCenter({ notices, onOpen }: {
  notices: ReturnType<typeof useNotifications>;
  onOpen: (target: Target, id: string) => void;
}) {
  if (!notices.visible) return null;
  const { history, prefs, hindi, desktop, desktopError, updatePrefs, mark, board, members, role, unread } = notices;
  const t = (en: string, hi: string) => hindi ? hi : en;
  const title = (kind: Kind) => events[kind][hindi ? 2 : 1];
  const options: Kind[] = role === "Coordinator" ? ["application", "donation"]
    : role === "Shelter" ? ["approaching", "arrived"] : ["urgent", "route", "deadline", "chat"];
  const supported = !!native || "Notification" in window && typeof Notification.requestPermission === "function";
  const blocked = !native && supported && Notification.permission === "denied";
  const date = new Intl.DateTimeFormat(hindi ? "hi-IN" : "en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  return <section className="inbox" lang={hindi ? "hi" : "en"}>
    <div className="inbox-head">
      <h3>{t("Notifications", "सूचनाएँ")} · {unread} {t("unread", "अपठित")}</h3>
      {unread > 0 && <button onClick={() => mark(true)}>{t("Mark all as read", "सभी को पढ़ा हुआ मानें")}</button>}
    </div>
    <details>
      <summary>{t("Notification preferences", "सूचना सेटिंग")}</summary>
      <label>{t("Language", "भाषा")}
        <select value={prefs.language} onChange={e => updatePrefs({ language: e.target.value as Preferences["language"] })}>
          <option value="auto">{t("Match app", "ऐप की भाषा")}</option>
          <option value="hi">हिन्दी</option>
          <option value="en">English</option>
        </select>
      </label>
      <fieldset>
        <legend>{t("Include future notifications for", "आगे इनकी सूचनाएँ दिखाएँ")}</legend>
        {options.map(kind => <label key={kind}>
          <input type="checkbox" checked={!prefs.muted.includes(kind)}
            onChange={e => updatePrefs({ muted: e.target.checked
              ? prefs.muted.filter(k => k !== kind) : [...prefs.muted, kind] })} />
          {title(kind)}
        </label>)}
      </fieldset>
      <label>
        <input type="checkbox" disabled={!supported || blocked}
          checked={supported && prefs.desktop && (!!native || Notification.permission === "granted")}
          onChange={e => void desktop(e.target.checked)} />
        {native ? t("Android alerts during use and active deliveries", "ऐप और डिलीवरी की सूचनाएँ") : t("Desktop alerts while this tab is open in the background", "यह टैब पीछे खुला हो तो डेस्कटॉप पर सूचनाएँ दें")}
      </label>
      {(!supported || blocked || desktopError) && <small role="status">
        {t("Desktop alerts unavailable. Check browser permissions.", "डेस्कटॉप सूचनाएँ उपलब्ध नहीं हैं। ब्राउज़र की अनुमति जाँचें।")}
      </small>}
      <small>{t("This browser saves up to 80 notifications for your account in this group.",
        "यह ब्राउज़र इस समूह में आपके खाते के लिए 80 तक सूचनाएँ रखता है।")}</small>
    </details>
    {!history.length && <p>{t("No notifications yet", "अभी कोई सूचना नहीं है")}</p>}
    <div className="inbox-list">
      {history.map(n => {
        const target = events[n.kind][0];
        const run = board?.runs.find(r => r.id === n.id);
        const offer = board?.offers?.find(o => o.id === n.id);
        const detail = target === "people" ? members?.find(m => m.sub === n.id)?.name
          : target === "offers" && offer ? offer.q + " × " + offer.item
          : target === "place" ? board?.sites.find(s => s.id === n.id)?.name
          : run && (target === "run" || target === "chat")
            ? [run.who, board?.bundles.find(b => b.id === run.b)?.item].filter(Boolean).join(" · ") : "";
        const toggle = n.read ? t("Mark unread", "अपठित करें") : t("Mark read", "पढ़ा हुआ मानें");
        return <div key={n.key} data-notice={n.kind} data-read={n.read}>
          <button className="inbox-open" onClick={() => { mark(true, n.key); onOpen(target, n.id); }}>
            <span>{title(n.kind)}{detail && " · " + detail}
              <small>{date.format(n.time)} · {n.read ? t("Read", "पढ़ा हुआ") : t("Unread", "अपठित")}</small>
            </span>
          </button>
          <button onClick={() => mark(!n.read, n.key)} aria-label={toggle + " · " + title(n.kind)}>{toggle}</button>
        </div>;
      })}
    </div>
  </section>;
}
