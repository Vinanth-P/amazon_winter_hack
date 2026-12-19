// Small pieces shared by the landing page, the tracker and the app.
import { useEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Moon, Sun } from "lucide-react";
import { Emblem } from "./art";
import { journey, trackingCode } from "./journey";
import type { Board, Bundle, Report } from "./model";
import type { Position } from "./positions";
import { idToken } from "./session";
import { poll } from "./poll";

import { api, groupId, groupUrl } from "./scope";
export const demoBoard = !groupId && !!import.meta.env.VITE_COGNITO_ENDPOINT && import.meta.env.VITE_EMPTY_BOARD !== "1";
export const sampleCode = trackingCode("b0");

export function GuestUpdates({ state }: { state: string }) {
  const [enabled, setEnabled] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const previous = useRef(state);
  const [message, show] = useState("");
  useEffect(() => {
    const changed = previous.current && previous.current !== state;
    previous.current = state;
    if (!changed || !state) return;
    show("Donation update · " + state);
    if (!enabled || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const notification = new Notification("Blanket Run", { body: "Your donation status has changed." });
      notification.onclick = () => { window.focus(); notification.close(); };
    } catch { setBlocked(true); setEnabled(false); }
  }, [state, enabled]);
  return <div className="guestUpdates">
    <div role="status">{message}</div>
    {"Notification" in window && !blocked && <button className="link" aria-pressed={enabled} onClick={async () => {
      if (enabled) return setEnabled(false);
      try {
        if (await Notification.requestPermission() === "granted") return setEnabled(true);
      } catch {}
      setBlocked(true);
    }}>{enabled ? "Stop desktop alerts" : "Get desktop alerts while this tab is open"}</button>}
    {blocked && <small>Desktop alerts unavailable. Keep this page open for updates.</small>}
  </div>;
}

export function useReports(enabled: boolean, recheck: () => void) {
  const [list, setList] = useState<Report[]>([]);
  const [unavailable, fail] = useState(false);
  const [revision, reload] = useReducer((v: number) => v + 1, 0);
  useEffect(() => {
    if (!enabled) return;
    let version: number | undefined;
    const controller = new AbortController();
    async function load(): Promise<void | false> {
      try {
        const token = await idToken();
        if (!token || controller.signal.aborted) return;
        const q = version === undefined ? "" : "?v=" + version;
        const res = await fetch(api + "/reports" + q, {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) {
          version = undefined;
          setList([]);
          recheck();
          return;
        }
        if (!res.ok) throw Error();
        const data: { v: number; reports: Report[] } | { v: number; same: true } = await res.json();
        if (controller.signal.aborted) return;
        version = data.v;
        if (!("same" in data)) setList(data.reports);
        fail(false);
      } catch {
        if (!controller.signal.aborted) fail(true);
        return false;
      }
    }
    const timer = poll(load, 10000, 1000);
    return () => {
      controller.abort();
      timer.stop();
    };
  }, [enabled, revision, recheck]);
  const now = Date.now();
  return { reports: enabled && !unavailable ? list.filter((r) => r.until > now) : [], reload, unavailable };
}

export function usePositions(enabled: boolean) {
  const [list, setList] = useState<Position[]>([]);
  useEffect(() => {
    if (!enabled) {
      setList([]);
      return;
    }
    const controller = new AbortController();
    async function load(): Promise<void | false> {
      try {
        const token = await idToken();
        if (!token || controller.signal.aborted) return;
        const res = await fetch(api + "/positions", {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) {
          setList([]);
          return;
        }
        if (!res.ok) return false;
        const data: { positions?: Position[] } = await res.json();
        if (!controller.signal.aborted && Array.isArray(data.positions))
          setList(data.positions);
      } catch { return false; }
    }
    const timer = poll(load, 2000, 400);
    return () => {
      controller.abort();
      timer.stop();
    };
  }, [enabled]);
  return enabled ? list : [];
}

export const when = (t: number, withDate = false) =>
  new Date(t).toLocaleString("en-IN", {
    ...(withDate ? { day: "numeric", month: "short" } : {}),
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

export function useThemeButton() {
  const [night, setNight] = useState(
    document.documentElement.dataset.theme !== "day",
  );
  function flip() {
    const mode = night ? "day" : "night";
    document.documentElement.dataset.theme = mode;
    try {
      localStorage.setItem("blanket-theme", mode);
    } catch {}
    setNight(!night);
  }
  return (
    <button
      type="button"
      className="theme"
      title={night ? "Use light mode" : "Use dark mode"}
      aria-label={night ? "Use light mode" : "Use dark mode"}
      onClick={flip}
    >
      {night ? <Sun /> : <Moon />}
    </button>
  );
}

export function Brand() {
  return (
    <a className="landBrand" href={groupUrl(groupId)}>
      <Emblem />
      Blanket Run
    </a>
  );
}

export function TrackForm({
  initial = "",
  label = "Track a donation",
}: {
  initial?: string;
  label?: string;
}) {
  const [code, setCode] = useState(initial);
  function go(e: FormEvent) {
    e.preventDefault();
    if (code.trim())
      location.href = groupUrl(groupId, "track=" + encodeURIComponent(code.trim()));
  }
  return (
    <form className="track" id="track" onSubmit={go}>
      <label>
        {label}
        <span className="trackRow">
          <input
            name="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={demoBoard ? "Tracking code, like " + sampleCode : "Tracking code"}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="secondary" type="submit">
            Track
          </button>
        </span>
      </label>
      {demoBoard && <a className="link" href={"?track=" + sampleCode}>
        Follow the sample donation {sampleCode}
      </a>}
    </form>
  );
}

/** A donation's custody steps, oldest first, without volunteer names. */
export function Journey({ s, bundle, hi = false }: { s: Board; bundle: Bundle; hi?: boolean }) {
  return (
    <ol className="steps">
      {journey(s, bundle, hi).map((step, i) => (
        <li
          key={i}
          className={step.kind}
          style={{ "--i": i } as CSSProperties}
        >
          <span>{step.text}</span>
          {step.time > 0 && <time>{when(step.time)}</time>}
        </li>
      ))}
    </ol>
  );
}

