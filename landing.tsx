// The public front door: what Blanket Run is, who it serves, and sign-in.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { HandHeart, House, Route, Warehouse, X } from "lucide-react";
import { Delivery } from "./Delivery";
import { MapPin, CirclePlay, ArrowRight, Check, Search, Eye, EyeOff, Package, Truck, CircleCheck, ClipboardCheck, Layers } from "lucide-react";
import { Brand, demoBoard, Journey, TrackForm, useThemeButton } from "./parts";
import { apply } from "./engine";
import { quantityText, status, trackingCode } from "./journey";
import {
  accounts,
  counts,
  demoPassword,
  people,
  seed,
  type Board,
  type Role,
} from "./model";
import {
  confirmSignUp,
  forgotPassword,
  localSignIn,
  newPassword,
  resendCode,
  resetPassword,
  signIn,
  signUp,
  SignInError,
  type CodeDelivery,
  type Field,
  type NewPassword,
  type Session,
} from "./session";

import { api, groupId, groupUrl } from "./scope";
import { groupChoice, GroupChoices } from "./groups";
const roles: Role[] = ["Coordinator", "Volunteer", "Shelter"];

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
    () => !!notice || !!groupChoice() || ["signin", "groups"].some(key => new URLSearchParams(location.search).has(key)),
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
          <a href="#track">Track a donation</a>
          <a href="#how">How it works</a>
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
            <span className="city"><MapPin /> {board?.area?.name || (demoBoard ? "Delhi" : "India")} winter relief</span>
            <h1>Every donated blanket, accounted for.</h1>
            <p className="lede">
              Offer one blanket, choose a collection point and follow it to a
              shelter or a street stop. Volunteers can travel together. If a shelter’s needs
              change along the way, the carrier can find another stop without
              losing track of a single item.
            </p>
            <div className="heroActions">
              <a className="primary link" href={groupUrl(groupId, "give")}><HandHeart/>Donate blankets or jackets</a>
              <a className="secondary" href={groupUrl(groupId, "report")}><MapPin /> Report people in the cold</a>
              <button className="secondary" type="button" onClick={() => setOpen(true)}>
                Sign in to the live board <ArrowRight />
              </button>
              <a className="secondary" href="?practice"><CirclePlay /> Try a practice run</a>
            </div>
            <a className="groupEntry" href="?groups">Start or join a relief group <ArrowRight /></a>
            <a className="donorLink" href="#track"><Search /> Track a donation</a>
          </div>
          <Delivery />
        </section>
        <section className="stockStrip" aria-label="Group inventory">
          <div className="stockTitle" data-live={!!board}><strong>{demoBoard ? "Delhi inventory" : "Group inventory"}</strong><span>{throttled ? "Busy, retrying" : board ? demoBoard ? "Live demo" : "Live" : "Data unavailable"}</span></div>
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
              <h3>{demoBoard ? "Live from the Delhi board" : "Live inventory balance"}</h3>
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
            {localSignIn &&
              " This demo runs the handler on this computer, with DynamoDB Local."}
          </p>
        </section>
      </main>

      <footer className="landFoot" inert={open}>
        <span>
          {demoBoard ? "Demo data. Collection points, shelters and volunteers are fictional." : "Blanket Run · Winter relief across India"}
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

type Step =
  | { kind: "signIn" }
  | { kind: "create" }
  | { kind: "code"; email: string; password: string; delivery?: CodeDelivery }
  | { kind: "forgot" }
  | { kind: "reset"; email: string; delivery: CodeDelivery }
  | { kind: "newPassword"; challenge: NewPassword };
const titles: Record<Step["kind"], [string, string]> = {
  signIn: ["Sign in", "Sign in to Blanket Run"],
  create: ["Create account", "Create your account"],
  code: ["Confirm email", localSignIn ? "Confirm your demo account" : "Check your email"],
  forgot: ["Reset password", "Reset your password"],
  reset: ["Reset password", "Choose a new password"],
  newPassword: ["Choose password", "Choose your password"],
};

function SignIn({
  notice,
  onClose,
  onSignedIn,
}: {
  notice: string;
  onClose: () => void;
  onSignedIn: (s: Session) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "signIn" });
  const [choice, setChoice] = useState(groupChoice);
  const [group, setGroup] = useState<Role>("Coordinator");
  const [pick, setPick] = useState(accounts[0]);
  const [email, setEmail] = useState(localSignIn ? accounts[0].email : "");
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
      before?.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    document
      .querySelector<HTMLElement>(".signIn [aria-pressed=true], .signIn form input")
      ?.focus();
  }, [step.kind]);
  function go(next: Step, message = "") {
    setStep(next);
    setInfo(message);
    setError(null);
    setPassword("");
    setVisible(false);
  }
  function choose(role: Role) {
    setGroup(role);
    const a = accounts.find((a) => a.role === role)!;
    setPick(a);
    setEmail(a.email);
    setError(null);
  }
  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo("");
    try {
      await task();
    } catch (e) {
      if (e instanceof SignInError) {
        const field = e.field && formRef.current?.elements.namedItem(e.field) ? e.field : undefined;
        setError({ text: e.message, field });
      } else setError({ text: e instanceof Error ? e.message : "Something went wrong. Try again." });
    }
    setBusy(false);
  }
  async function finish(user: string, secret: string) {
    const r = await signIn(user, secret);
    if ("session" in r) go({ kind: "newPassword", challenge: r });
    else onSignedIn(r);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      text = (key: string) => String(form.get(key) ?? "");
    run(async () => {
      if (step.kind === "signIn")
        try {
          await finish(email, password);
        } catch (err) {
          if (!(err instanceof SignInError && err.code === "UserNotConfirmedException"))
            throw err;
          go({ kind: "code", email, password });
        }
      else if (step.kind === "create") {
        const delivery = await signUp(text("name"), email, password);
        go({ kind: "code", email, password, delivery });
      } else if (step.kind === "code") {
        await confirmSignUp(step.email, text("code"));
        await finish(step.email, step.password);
      } else if (step.kind === "forgot") {
        const delivery = await forgotPassword(email);
        go({ kind: "reset", email, delivery });
      } else if (step.kind === "reset") {
        await resetPassword(step.email, text("code"), password);
        await finish(step.email, password);
      } else onSignedIn(await newPassword(step.challenge, password, text("name")));
    });
  }
  const invalid = (field: Field) =>
    error?.field === field
      ? { "aria-invalid": true, "aria-describedby": "problem-" + field }
      : {};
  const problem = (field?: Field) =>
    error && error.field === field && (
      <p className="error fieldError" id={"problem-" + field} role="alert">
        {error.text}
      </p>
    );
  const emailField = (
    <>
      <label>
        Email
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          {...invalid("email")}
        />
      </label>
      {problem("email")}
    </>
  );
  const secret = (label: string, autoComplete: string) => (
    <>
      <label htmlFor="accessPassword">{label}</label>
      <div className="secretField">
        <input
          id="accessPassword"
          type={visible ? "text" : "password"}
          name="password"
          autoComplete={autoComplete}
          minLength={step.kind === "signIn" ? undefined : 8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          {...invalid("password")}
        />
        <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {problem("password")}
      {step.kind !== "signIn" && <p className="hint fieldHint">At least 8 characters.</p>}
    </>
  );
  const codeField = (
    <>
      <label>
        6-digit code
        <input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          {...invalid("code")}
        />
      </label>
      {problem("code")}
    </>
  );
  const nameField = (value = "") => (
    <>
      <label>
        Name
        <input name="name" autoComplete="name" maxLength={40} required defaultValue={value} {...invalid("name")} />
      </label>
      {problem("name")}
    </>
  );
  const back = (
    <button type="button" className="link" disabled={busy} onClick={() => go({ kind: "signIn" })}>
      Back to sign in
    </button>
  );
  const [label, heading] = titles[step.kind];
  return (
    <div
      className="shade"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className="panel dialog signIn"
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <div className="heading">
          <h2>{heading}</h2>
          <button type="button" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        <form ref={formRef} className="content" onSubmit={submit}>
          {notice && step.kind === "signIn" && (
            <p className="notice mb-5" role="alert">
              {notice}
            </p>
          )}
          {info && (
            <p className="notice mb-5" role="status">
              {info}
            </p>
          )}
          {step.kind === "signIn" && (
            <>
              {(choice || new URLSearchParams(location.search).has("groups")) && (
                <p className="roleIntro">{choice === "createGroup" ? "Sign in or create an account to start your relief group."
                  : choice ? "Sign in or create an account to request volunteer or shelter access."
                  : new URLSearchParams(location.search).has("for") ? "Sign in to choose the relief group that should receive your offer or report."
                  : "Sign in or create an account to start or join a relief group."}</p>
              )}
              {localSignIn && (
                <>
                  <p className="roleIntro">Local demo. Choose a sample role or sign in with a test email. Use test data only.</p>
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
                  <strong className="accountLabel">Demo account</strong>
                  <div className="accounts mb-5" role="group" aria-label="Demo account">
                    {accounts
                      .filter((a) => a.role === group)
                      .map((a) => (
                        <button
                          type="button"
                          key={a.email}
                          aria-pressed={pick.email === a.email && email === a.email}
                          onClick={() => {
                            setPick(a);
                            setEmail(a.email);
                            setError(null);
                          }}
                        >
                          {a.name}{pick.email === a.email && email === a.email && <Check />}
                        </button>
                      ))}
                  </div>
                </>
              )}
              {emailField}
              {secret("Password", "current-password")}
              {localSignIn && (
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
              )}
              {localSignIn && (
                <p className="hint">
                  This server uses a local stand-in for Amazon Cognito.
                </p>
              )}
            </>
          )}
          {step.kind === "create" && (
            <>
              <div className="signupRoles">
                <GroupChoices value={choice} onChange={next => {
                  const query = new URLSearchParams(next);
                  const invite = new URLSearchParams(location.search).get("invite");
                  if (invite) query.set("invite", invite);
                  history.replaceState(null, "", groupUrl("", query.toString()));
                  setChoice(next);
                }} />
                {choice === "createGroup" ? <p>You’ll own your new group after you verify your account and name the group.</p>
                  : choice ? <p>After verification, use your invitation code to request coordinator approval.</p>
                  : localSignIn && !new URLSearchParams(location.search).has("groups") ? <p><strong>Apply as a volunteer.</strong> Leave the options above blank to join the demo board.</p>
                  : <p>You can also choose a group after verifying your email.</p>}
                <p className="guestChoices"><a href={groupUrl(groupId, "give")}>Donate</a> or <a href={groupUrl(groupId, "report")}>report a need</a> without an account.</p>
              </div>
              {localSignIn && <p className="notice mb-5">Local demo. Use test data only. No email is sent. Your code appears here after signup.</p>}
              {nameField()}
              {emailField}
              {secret("Password", "new-password")}
            </>
          )}
          {step.kind === "forgot" && (
            <>
              <p className="roleIntro">{localSignIn
                ? "Local demo. Use a test account. No email is sent. Your reset code appears here."
                : "We'll email you a code to reset your password."}</p>
              {emailField}
            </>
          )}
          {(step.kind === "code" || step.kind === "reset") && (
            <>
              {localSignIn ? (
                <div className="demoCode" role="status">
                  <strong>Local demo. No email is sent.</strong>
                  <p>Test account {step.email}</p>
                  {step.delivery?.kind === "demo"
                    ? <p>Enter this demo code <code>{step.delivery.code}</code></p>
                    : <p>Select Resend code to show a new demo code here.</p>}
                </div>
              ) : (
                <p className="roleIntro">Enter the latest code for {step.email}. Check your spam folder or select Resend code if it hasn't arrived.</p>
              )}
              {codeField}
              {step.kind === "reset" && secret("New password", "new-password")}
            </>
          )}
          {step.kind === "newPassword" && (
            <>
              <p className="roleIntro">Welcome. Check your name and replace the temporary password with your own.</p>
              {nameField(step.challenge.name)}
              {secret("New password", "new-password")}
            </>
          )}
          {problem()}
          <button className="primary wide" type="submit" disabled={busy}>
            {busy
              ? "Please wait…"
              : {
                  signIn: localSignIn && email === pick.email ? "Sign in as " + pick.name : "Sign in",
                  create: "Create account",
                  code: "Confirm email",
                  forgot: localSignIn ? "Show demo code" : "Email me a code",
                  reset: "Save password and sign in",
                  newPassword: "Save and sign in",
                }[step.kind]}
          </button>
          <div className="signLinks">
            {step.kind === "signIn" && (
              <>
                <button type="button" className="link" disabled={busy} onClick={() => go({ kind: "forgot" })}>
                  Forgot password?
                </button>
                <button type="button" className="link" disabled={busy} onClick={() => {
                  if (localSignIn && email === pick.email) setEmail("");
                  go({ kind: "create" });
                }}>
                  New here? Create account
                </button>
              </>
            )}
            {step.kind === "create" && back}
            {step.kind === "forgot" && back}
            {(step.kind === "code" || step.kind === "reset") && (
              <>
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => {
                    const to = step.email;
                    run(async () => {
                      const delivery = await (step.kind === "code" ? resendCode(to) : forgotPassword(to));
                      setStep({ ...step, delivery });
                      const input = formRef.current?.querySelector<HTMLInputElement>('input[name="code"]');
                      if (input) {
                        input.value = "";
                        input.focus();
                      }
                      if (delivery.kind === "email") setInfo("We sent a new code to " + to + ".");
                    });
                  }}
                >
                  Resend code
                </button>
                {back}
              </>
            )}
            {step.kind === "newPassword" && back}
          </div>
        </form>
      </section>
    </div>
  );
}
