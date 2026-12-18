// The public front door: what Blanket Run is, who it serves, and sign-in.
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  HandHeart,
  House,
  Moon,
  Route,
  Sun,
  Warehouse,
  X,
} from "lucide-react";
import { Emblem, Skyline } from "./art";
import { apply } from "./engine";
import { journey, quantityText, status, trackingCode } from "./journey";
import {
  accounts,
  counts,
  demoPassword,
  seed,
  type Account,
  type Board,
} from "./model";
import { signIn, type Session } from "./session";

const api = import.meta.env.VITE_API || "/api";
const localSignIn = Boolean(import.meta.env.VITE_COGNITO_ENDPOINT);
export const sampleCode = trackingCode("b0");
const roles: Account["role"][] = ["Coordinator", "Volunteer", "Shelter"];
const clock = (t: number) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

// The 10 → 4 + 6 story, worked out by the same engine the server runs.
function exampleReceipt() {
  const s = seed(),
    start = Date.now() - 52 * 60000,
    at = (m: number) => start + m * 60000;
  const volunteer = { role: "Volunteer", who: "Aarav" };
  apply(s, "/donations", {
    role: "Coordinator",
    who: "Ananya",
    item: "Blankets",
    point: "p0",
    q: 10,
    op: "example-gift",
  }, at(0));
  apply(s, "/bundles/example-gift/claim", { ...volunteer, need: "n0", op: "example-run" }, at(9));
  apply(s, "/runs/example-run/pickup", { ...volunteer, v: 1 }, at(17));
  apply(s, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, at(24));
  apply(s, "/runs/example-run/reroute", { ...volunteer, v: 3, add: { n1: 6 } }, at(25));
  apply(s, "/runs/example-run/deliver", { role: "Shelter", who: "s0", need: "n0", v: 4 }, at(38));
  apply(s, "/runs/example-run/deliver", { role: "Shelter", who: "s1", need: "n1", v: 5 }, at(51));
  const gift = s.bundles.find((b) => b.id === "example-gift")!;
  return {
    code: trackingCode(gift.id),
    what: quantityText(gift.q, gift.item) + " from Karol Bagh Hub",
    steps: journey(s, gift),
    status: status(s, gift),
  };
}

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

export function TrackForm({ initial = "" }: { initial?: string }) {
  const [code, setCode] = useState(initial);
  function go(e: FormEvent) {
    e.preventDefault();
    if (code.trim())
      location.href = "?track=" + encodeURIComponent(code.trim());
  }
  return (
    <form className="track" id="track" onSubmit={go}>
      <label>
        Track a donation
        <span className="trackRow">
          <input
            name="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={"Tracking code, like " + sampleCode}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="secondary" type="submit">
            Track
          </button>
        </span>
      </label>
      <a className="link" href={"?track=" + sampleCode}>
        Follow the sample donation {sampleCode}
      </a>
    </form>
  );
}

export function Landing({
  notice = "",
  onSignedIn,
}: {
  notice?: string;
  onSignedIn: (s: Session) => void;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [open, setOpen] = useState(
    () => !!notice || new URLSearchParams(location.search).has("signin"),
  );
  const receipt = useMemo(exampleReceipt, []);
  const theme = useThemeButton();
  useEffect(() => {
    if (notice) setOpen(true);
  }, [notice]);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(api + "/board", { signal: AbortSignal.timeout(5000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => live && setBoard(b))
        .catch(() => live && setBoard(null));
    load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  const [available, claimed, moving, delivered, donated] = board
    ? counts(board)
    : [];

  return (
    <div className="land">
      <div className="landBar" role="banner">
        <Brand />
        <nav className="landNav" aria-label="Blanket Run">
          <a href="#track">Track a donation</a>
          <a href="?practice">Practice</a>
          <a href="?compare">Compare pickup methods</a>
          {theme}
          <button className="primary" type="button" onClick={() => setOpen(true)}>
            Sign in
          </button>
        </nav>
      </div>

      <main>
        <section className="hero">
          <div className="heroText">
            <h1>
              Every donated blanket,{" "}
              <br />
              accounted for.
            </h1>
            <p className="lede">
              One live record for Delhi’s winter relief: what each collection
              point holds, what night shelters need tonight, and which pickups
              volunteers have claimed. No bundle is claimed twice, carriers
              hear the moment a shelter’s need changes, and every handoff ends
              in a receipt.
            </p>
            <div className="heroActions">
              <button className="primary" type="button" onClick={() => setOpen(true)}>
                Sign in to the live board
              </button>
              <a className="secondary" href="?practice">
                Try a 2-minute practice
              </a>
            </div>
            <TrackForm />
          </div>
          <figure className="ticketWrap">
            <Skyline />
            <div className="ticket">
              <div className="ticketHead">
                <span>Donation receipt</span>
                <span className="sample">Example</span>
              </div>
              <p className="code">{receipt.code}</p>
              <p className="what">{receipt.what}</p>
              <div className="perf" aria-hidden="true" />
              <ol className="steps">
                {receipt.steps.map((step, i) => (
                  <li
                    key={i}
                    className={step.kind}
                    style={{ "--i": i } as CSSProperties}
                  >
                    <span>{step.text}</span>
                    <time>{clock(step.time)}</time>
                  </li>
                ))}
              </ol>
              <p className="status">{receipt.status}</p>
            </div>
            <figcaption>
              An example worked out by the same engine the app runs. Every
              donation gets a code like this, and donors can follow it to the
              shelter that received it.
            </figcaption>
          </figure>
        </section>

        <section className="roles" aria-labelledby="roles-title">
          <h2 id="roles-title">Who it’s for</h2>
          <div className="roleList">
            <div>
              <h3>
                <Warehouse /> Coordinators
              </h3>
              <p>
                Log what arrives at each collection point and see every bundle
                from donated to delivered.
              </p>
            </div>
            <div>
              <h3>
                <Route /> Volunteers
              </h3>
              <p>
                Claim a pickup near you. If a shelter’s need drops while you’re
                on the road, you’re told where the rest should go.
              </p>
            </div>
            <div>
              <h3>
                <House /> Night shelters
              </h3>
              <p>
                Post what you need tonight, change it as people arrive, and
                confirm what you receive.
              </p>
            </div>
            <div>
              <h3>
                <HandHeart /> Donors
              </h3>
              <p>
                Get a tracking code with your donation and see which shelter it
                reached.
              </p>
            </div>
          </div>
        </section>

        <section className="flow" aria-labelledby="flow-title">
          <h2 id="flow-title">How a bundle moves</h2>
          <ol>
            <li>
              <h3>Claim</h3>
              <p>
                A volunteer reserves a bundle for 15 minutes. If two people
                claim it at the same moment, one gets it and the other is shown
                the next pickup.
              </p>
            </li>
            <li>
              <h3>Collect</h3>
              <p>Confirming pickup puts the bundle in that volunteer’s care.</p>
            </li>
            <li>
              <h3>Needs change</h3>
              <p>
                If the shelter lowers its request on the way, the volunteer is
                alerted and offered another shelter for the extra items, or a
                return.
              </p>
            </li>
            <li>
              <h3>Receipt</h3>
              <p>
                Each shelter confirms what arrived, and the donor’s tracking
                page updates.
              </p>
            </li>
          </ol>
        </section>

        <section className="proof" aria-labelledby="proof-title">
          <h2 id="proof-title">What we’ve checked</h2>
          <div className="proofGrid">
            <div>
              <h3>Live from the Delhi board</h3>
              {board ? (
                <p className="equation">
                  <b>{donated}</b> donated = <b>{available}</b> available +{" "}
                  <b>{claimed}</b> claimed + <b>{moving}</b> on the way +{" "}
                  <b>{delivered}</b> delivered
                </p>
              ) : (
                <p>The live board isn’t reachable right now.</p>
              )}
              <p>
                Every change is checked against this sum before it’s saved. A
                change that would lose an item is refused.
              </p>
            </div>
            <div>
              <h3>From our automated tests</h3>
              <ul className="checks">
                <li>
                  20 volunteers claim one bundle at once: 1 gets it, 19 are told
                  it’s taken.
                </li>
                <li>
                  A shelter cuts its request from 10 to 4 mid-route: 4 delivered
                  there, 6 rerouted to another shelter, none lost.
                </li>
                <li>
                  A volunteer who can’t place the extra items returns them, and
                  they’re back in stock at the collection point.
                </li>
              </ul>
            </div>
          </div>
          <p className="aws">
            Built on AWS: Amazon Cognito signs everyone in, and the API is an
            AWS Lambda handler that saves each change to Amazon DynamoDB in one
            transaction.
          </p>
        </section>
      </main>

      <footer className="landFoot">
        <span>
          Demo data. Collection points, shelters and volunteers are fictional.
        </span>
        <span className="footLinks">
          <a className="link" href="?compare">
            Compare pickup methods
          </a>
          <a className="link" href="?practice">
            Practice run
          </a>
        </span>
      </footer>

      {open && (
        <SignIn
          notice={notice}
          onClose={() => setOpen(false)}
          onSignedIn={onSignedIn}
        />
      )}
    </div>
  );
}

function SignIn({
  notice,
  onClose,
  onSignedIn,
}: {
  notice: string;
  onClose: () => void;
  onSignedIn: (s: Session) => void;
}) {
  const [group, setGroup] = useState<Account["role"]>("Coordinator");
  const [pick, setPick] = useState<Account>(accounts[0]);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    document.querySelector<HTMLElement>(".signIn [aria-pressed=true]")?.focus();
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
      before?.focus({ preventScroll: true });
    };
  }, []);
  function choose(role: Account["role"]) {
    setGroup(role);
    setPick(accounts.find((a) => a.role === role)!);
    setError("");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onSignedIn(await signIn(pick.username, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
      setBusy(false);
    }
  }
  return (
    <div
      className="shade"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className="panel dialog signIn"
        role="dialog"
        aria-modal="true"
        aria-label="Sign in"
      >
        <div className="heading">
          <h2>Sign in</h2>
          <button type="button" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        <form className="content" onSubmit={submit}>
          {notice && (
            <p className="notice mb-5" role="alert">
              {notice}
            </p>
          )}
          <p className="mb-5">
            Choose who you’re signing in as. Each browser tab keeps its own
            sign-in, so two tabs can follow a handoff from both sides.
          </p>
          <div className="segmented mb-4" role="group" aria-label="Role">
            {roles.map((r) => (
              <button
                type="button"
                key={r}
                aria-pressed={group === r}
                onClick={() => choose(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="accounts mb-5" role="group" aria-label="Account">
            {accounts
              .filter((a) => a.role === group)
              .map((a) => (
                <button
                  type="button"
                  key={a.username}
                  aria-pressed={pick.username === a.username}
                  onClick={() => {
                    setPick(a);
                    setError("");
                  }}
                >
                  {a.name}
                </button>
              ))}
          </div>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <p className="hint">
            Demo password for every account: <code>{demoPassword}</code>{" "}
            <button
              type="button"
              className="link"
              onClick={() => setPassword(demoPassword)}
            >
              Use demo password
            </button>
          </p>
          {localSignIn && (
            <p className="hint">
              Test sign-in: this server uses a local stand-in, not Amazon
              Cognito.
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in as " + pick.name}
          </button>
        </form>
      </section>
    </div>
  );
}
