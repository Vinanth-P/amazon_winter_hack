// Small pieces shared by the landing page, the tracker and the app.
import { useState, type CSSProperties, type FormEvent } from "react";
import { Moon, Sun } from "lucide-react";
import { Emblem } from "./art";
import { journey, trackingCode } from "./journey";
import type { Board, Bundle } from "./model";

export const demoBoard = !!import.meta.env.VITE_COGNITO_ENDPOINT && import.meta.env.VITE_EMPTY_BOARD !== "1";
export const sampleCode = trackingCode("b0");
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
    <a className="landBrand" href="./">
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
      location.href = "?track=" + encodeURIComponent(code.trim());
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

