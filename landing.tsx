// The public front door: what Blanket Run is, who it serves, and sign-in.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { HandHeart, House, Route, Warehouse, X } from "lucide-react";
import { Delivery } from "./Delivery";
import { MapPin, CirclePlay, ArrowRight, Check, Search, Eye, EyeOff, Package, Truck, CircleCheck, ClipboardCheck, Layers } from "lucide-react";
import { Brand, Journey, TrackForm, useThemeButton } from "./parts";
import { apply } from "./engine";
import { quantityText, status, trackingCode } from "./journey";
import {
  accounts,
  counts,
  demoPassword,
  people,
  seed,
  type Account,
  type Board,
} from "./model";
import { signIn, type Session } from "./session";

const api = import.meta.env.VITE_API || "/api";
const localSignIn = Boolean(import.meta.env.VITE_COGNITO_ENDPOINT);
const roles: Account["role"][] = ["Coordinator", "Volunteer", "Shelter"];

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
  apply(s, "/bundles/example-gift/claim", { ...volunteer, need: "n0", op: "example-run" }, at(9), people);
  apply(s, "/runs/example-run/pickup", { ...volunteer, v: 1 }, at(17));
  apply(s, "/requests/n0", { role: "Shelter", who: "s0", q: 4, v: 3 }, at(24));
  apply(s, "/runs/example-run/reroute", { ...volunteer, v: 3, add: { n1: 6 } }, at(25));
  apply(s, "/runs/example-run/deliver", { role: "Shelter", who: "s0", need: "n0", v: 4 }, at(38));
  apply(s, "/runs/example-run/deliver", { role: "Shelter", who: "s1", need: "n1", v: 5 }, at(51));
  const gift = s.bundles.find((b) => b.id === "example-gift")!;
  return {
    s,
    gift,
    code: trackingCode(gift.id),
    what: quantityText(gift.q, gift.item) + " from Karol Bagh Hub",
    status: status(s, gift),
  };
}

export function Landing({
  notice = "",
  onSignedIn,
}: {
  notice?: string;
  onSignedIn: (s: Session) => void;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [throttled, setThrottled] = useState(false);
  const lastRev = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(
    () => !!notice || new URLSearchParams(location.search).has("signin"),
  );
  useEffect(() => {
    if (location.hash === "#track" && !open) {
      document.getElementById("track")?.scrollIntoView();
    }
  }, []);
  const receipt = useMemo(exampleReceipt, []);
  const theme = useThemeButton();
  useEffect(() => {
    if (notice) setOpen(true);
  }, [notice]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const q =
          lastRev.current !== undefined ? "?rev=" + lastRev.current : "";
        const r = await fetch(api + "/board" + q, {
          signal: AbortSignal.timeout(5000),
        });
        if (!live) return;
        if (r.status === 429 || r.status === 503) {
          setThrottled(true);
          return;
        }
        if (!r.ok) {
          lastRev.current = undefined;
          setThrottled(false);
          setBoard(null);
          return;
        }
        const b: Board | { rev: number; same: true } = await r.json();
        if (!live) return;
        lastRev.current = b.rev;
        setThrottled(false);
        if (!("same" in b)) setBoard(b);
      } catch {
        if (!live) return;
        lastRev.current = undefined;
        setThrottled(false);
        setBoard(null);
      }
    };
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
    <div className="land front">
      <div className="landBar" role="banner" inert={open}>
        <Brand />
        <nav className="landNav" aria-label="Blanket Run">
          <a href="#how">How it works</a>
          <a href="#track">Track a donation</a>
          <a href="?practice">Practice</a>
          {theme}
          <button className="primary" type="button" onClick={() => setOpen(true)}>
            Sign in
          </button>
        </nav>
      </div>

      <main inert={open}>
        <section className="hero">
          <div className="heroText">
            <span className="city"><MapPin /> Delhi winter relief</span>
            <h1>Every donated blanket, accounted for.</h1>
            <p className="lede">
              Offer one blanket, choose a collection point and follow it to a
              shelter. Volunteers can travel together. If a shelter’s needs
              change along the way, the carrier can find another stop without
              losing track of a single item.
            </p>
            <div className="heroActions">
              <a className="primary link" href="?give"><HandHeart/>Offer a donation</a>
              <button className="secondary" type="button" onClick={() => setOpen(true)}>
                Sign in to the live board <ArrowRight />
              </button>
              <a className="secondary" href="?practice"><CirclePlay /> Try a practice run</a>
            </div>
            <a className="donorLink" href="#track"><Search /> Track a donation</a>
          </div>
          <Delivery />
        </section>
        <section className="stockStrip" aria-label="Delhi inventory">
          <div className="stockTitle" data-live={!!board}><strong>Delhi inventory</strong><span>{throttled ? "Busy, retrying" : board ? "Live demo" : "Data unavailable"}</span></div>
          {[
            {icon: Layers, label: "Donated", value: donated},
            {icon: Package, label: "Available", value: available},
            {icon: ClipboardCheck, label: "Claimed", value: claimed},
            {icon: Truck, label: "In transit", value: moving},
            {icon: CircleCheck, label: "Delivered", value: delivered},
          ].map(({icon: Icon, label, value}) => (
            <div key={label}><Icon /><strong>{value ?? "—"}</strong><span>{label}</span></div>
          ))}
        </section>
        <section className="receiptDemo" id="track">
          <div>
            <h2>Where did your donation go?</h2>
            <p>Enter the code on your receipt to see who received your items. No sign-in needed.</p>
            <TrackForm />
          </div>
          <figure className="ticketWrap">

            <div className="ticket">
              <div className="ticketHead">
                <span>Donation receipt</span>
                <span className="sample">Example</span>
              </div>
              <p className="code">{receipt.code}</p>
              <p className="what">{receipt.what}</p>
              <div className="perf" aria-hidden="true" />
              <Journey s={receipt.s} bundle={receipt.gift} />
              <p className="status">{receipt.status}</p>
            </div>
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
                Review offers across the network, verify drop-offs and follow
                each bundle through to delivery.
              </p>
            </div>
            <div>
              <h3>
                <Route /> Volunteers
              </h3>
              <p>
                Go solo or invite a partner. Plan your stops and reroute
                extra items when a shelter’s request changes.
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
                Offer one item or a bundle. Save your drop-off link and follow
                the donation to the shelter that receives it.
              </p>
            </div>
          </div>
        </section>

        <section className="flow" id="how" aria-labelledby="flow-title">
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
                <p>{throttled ? "Busy, retrying" : "The live board isn’t reachable right now."}</p>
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
                  We sent 20 simultaneous claim requests for one bundle.
                  One succeeded and the other 19 were rejected.
                </li>
                <li>
                  A shelter cut its request from 10 to 4 mid-route. It received
                  four and a second shelter confirmed the other six.
                </li>
                <li>
                  A volunteer who can’t place the extra items returns them, and
                  they’re back in stock at the collection point.
                </li>
              </ul>
            </div>
          </div>
          <p className="aws">
            The AWS Lambda handler saves each inventory change and its receipt
            in one DynamoDB transaction.{" "}
            {localSignIn ? "This demo uses a local stand-in for Amazon Cognito." : "Staff sign in with Amazon Cognito."}
            {api === "/api" &&
              " This demo runs the handler on this computer, with DynamoDB Local."}
          </p>
        </section>
      </main>

      <footer className="landFoot" inert={open}>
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
  const [visible, setVisible] = useState(false);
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
          <h2>Sign in to Blanket Run</h2>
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
          <p className="roleIntro">Choose a demo role. You can use a different account in each tab.</p>
          <div className="segmented mb-4" role="group" aria-label="Role">
            {roles.map((r) => (
              <button
                type="button"
                key={r}
                aria-pressed={group === r}
                onClick={() => choose(r)}
              >
                {r === "Coordinator" ? <Warehouse /> : r === "Volunteer" ? <HandHeart /> : <House />}
                {r}
              </button>
            ))}
          </div>
          <strong className="accountLabel">Account</strong>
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
                  {a.name}{pick.username === a.username && <Check />}
                </button>
              ))}
          </div>
          <label htmlFor="accessPassword">Password</label>
          <div className="secretField">
            <input
              id="accessPassword"
              type={visible ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <p className="hint demoHint">
            Demo password <code>{demoPassword}</code>{" "}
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
              This server uses a local stand-in for Amazon Cognito.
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
