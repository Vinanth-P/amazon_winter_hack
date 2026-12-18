import { useState } from "react";
import {
  ArrowRight,
  Check,
  Clock3,
  Users,
  ShieldCheck,
  MessagesSquare,
  Download,
} from "lucide-react";
import { Emblem } from "./art";
import { comparePickups } from "./comparison";
import { apply, expire } from "./engine";
import { get, type Board } from "./model";

export const mode = new URLSearchParams(location.search);
export const practice =
  mode.has("practice") ||
  location.protocol === "file:" ||
  location.pathname.endsWith("/practice.html");
export const comparison = mode.has("compare");
const methods = [
  {
    key: "chat",
    title: "Group chat",
    info: "Leave after posting if nobody else has claimed the bundle in the messages you can see.",
    Icon: MessagesSquare,
  },
  {
    key: "approval",
    title: "Coordinator approval",
    info: "Wait for one coordinator to approve the first request and decline the next.",
    Icon: Users,
  },
  {
    key: "dispatch",
    title: "Blanket Run",
    info: "Leave only after the reservation succeeds. Both attempts use the app’s claim rules.",
    Icon: ShieldCheck,
  },
] as const;
export function Compare() {
  const [delay, setDelay] = useState(3);
  const rows = comparePickups(delay);
  return (
    <main className="sandbox">
      <div className="trialBrand">
        <Emblem /> Blanket Run <span className="pill gold">Simulation</span>
      </div>
      <h1>Two people want the same pickup</h1>
      <p>
        One bundle of ten blankets. Eleven scenarios. The second volunteer acts
        0 to 10 seconds after the first.
      </p>
      <div className="lag panel">
        <label htmlFor="delay">
          <Clock3 /> Message delay <strong>{delay} s</strong>
        </label>
        <input
          id="delay"
          type="range"
          min="0"
          max="10"
          step="1"
          value={delay}
          onChange={(e) => setDelay(Number(e.target.value))}
        />
      </div>
      <h2>Cases where both volunteers commit</h2>
      <div className="bench" aria-live="polite">
        {methods.map(({ key, title, info, Icon }) => {
          const n = rows.filter((row) => row[key] > 1).length;
          return (
            <section className="panel" key={key}>
              <h3>
                <Icon />
                {title}
              </h3>
              <strong className={"trialCount " + (n ? "risk" : "clear")}>
                {n} / {rows.length}
              </strong>
              <div className="strip" aria-hidden="true">
                {rows.map((row) => (
                  <span
                    key={row.gap}
                    className={row[key] > 1 ? "dupe" : ""}
                    title={row.gap + "s gap · " + row[key] + " commitments"}
                  >
                    {row[key] > 1 ? "2" : <Check />}
                  </span>
                ))}
              </div>
              <p>{info}</p>
            </section>
          );
        })}
      </div>
      <p className="method">
        Each square is one gap, from 0 to 10 seconds. A check means one
        commitment. A message arriving exactly on time is visible. These are
        modelled cases, not observed trips or estimates of time saved.
      </p>
      <div className="actions">
        <a className="link" href="?practice">
          Try the pickup <ArrowRight />
        </a>
        {location.protocol !== "file:" && (
          <a className="link" href="./">
            Back to dispatch
          </a>
        )}
      </div>
    </main>
  );
}

export function PracticeStart({ start }: { start: () => void }) {
  return (
    <main className="sandbox start">
      <div className="trialBrand">
        <Emblem /> Blanket Run <span className="pill gold">Practice</span>
      </div>
      <h1>Can you account for ten blankets?</h1>
      <p>
        You’re Aarav. Collect the urgent bundle at Karol Bagh Hub. One shelter’s
        needs will change on the way. Find a destination for every blanket, then
        switch roles to confirm each handoff.
      </p>
      <p>
        This exercise runs only in this tab with fictional data. It measures
        elapsed time for each step. Nothing is uploaded. Refresh to erase the
        session.
      </p>
      <div className="actions">
        <button className="primary" onClick={start}>
          Start practice <ArrowRight />
        </button>
        <a className="link" href="?compare">
          Compare pickup methods
        </a>
      </div>
    </main>
  );
}

export type Step = { action: string; ms: number };
export function tryAction(
  board: Board,
  path: string,
  input: Record<string, unknown>,
) {
  const next = structuredClone(board);
  expire(next, Date.now());
  apply(next, path, input);
  const event = next.events[0];
  const run = next.runs.find(
    (r) => r.b === "b0" && r.who === "Aarav" && (r.left || r.drops.length),
  );
  const action = path.split("/").pop()!;
  const tracked =
    run && (path.startsWith("/runs/" + run.id + "/") || run.id === input.op);
  // Only the in-tab exercise plays the role of the first shelter after pickup.
  if (tracked && action === "pickup" && run.alloc.n0 === 10) {
    const n = get(next.needs, "n0");
    apply(next, "/requests/n0", {
      who: n.site,
      role: "Shelter",
      q: 4,
      urgent: true,
      v: n.v,
    });
  }
  next.rev++;
  return { next, event, action: tracked ? action : undefined };
}

export function PracticeProgress({
  board,
  steps,
}: {
  board: Board;
  steps: Step[];
}) {
  const run = board.runs.find(
    (r) => r.b === "b0" && r.who === "Aarav" && (r.left || r.drops.length),
  );
  const received = run?.drops.map((d) => d.q) || [];
  const done =
    received.length === 2 &&
    received.includes(4) &&
    received.includes(6) &&
    run?.left === 0;
  function save() {
    const report = { mode: "Single-tab practice", steps, received };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    );
    a.download = "blanket-practice.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <aside className="rehearsal panel" aria-live="polite">
      <div>
        <b>{done ? "Both shelters confirmed" : "Practice · This tab only"}</b>
        <p>
          {done
            ? "Ten blankets delivered. Your timings stay on this device."
            : !run
              ? "As Aarav, collect ten blankets from Karol Bagh."
              : get(board.bundles, run.b).state === "Reserved"
                ? "Confirm collection when you have the bundle."
                : run.alloc.n1 || received.includes(6)
                  ? "Use the profile menu to confirm each receipt as its shelter."
                  : "Paharganj now needs four. Account for the rest."}
        </p>
      </div>
      <div className="actions">
        {done && (
          <button className="secondary" onClick={save}>
            <Download />
            Save timings
          </button>
        )}
        <a href="?practice" className="link">
          Restart
        </a>
      </div>
    </aside>
  );
}
