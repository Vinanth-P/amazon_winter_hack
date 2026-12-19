import { useEffect, useRef, useState } from "react";
import { ArrowRight, CirclePlus, HandHeart, House, MapPin, QrCode, Users } from "lucide-react";
import type { Member } from "./model";
import { Brand } from "./parts";
import { AreaPicker, readArea } from "./AreaPicker";
import { idToken } from "./session";
import { api, baseApi, groupId, groupUrl } from "./scope";
import "./groups.css";

type Membership = Pick<Member, "role" | "status" | "owner" | "area"> & { id: string; name: string };
type Invitation = { code: string; expiresAt: number };
const choices = [
  ["createGroup", "Start a relief group", CirclePlus],
  ["join=volunteer", "Join as a volunteer", Users],
  ["join=shelter", "Register a shelter", House],
] as const;
type Choice = (typeof choices)[number][0] | "";

export function groupChoice(): Choice {
  const query = new URLSearchParams(location.search);
  if (query.has("createGroup")) return "createGroup";
  if (query.get("join") === "shelter") return "join=shelter";
  if (query.has("invite") || query.has("join")) return "join=volunteer";
  return "";
}

export function GroupChoices({ value, onChange }: { value: Choice; onChange: (next: Choice) => void }) {
  return (
    <div className="groupChoices">
      {choices.map(([key, label, Icon]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
          <Icon />
          {label}
        </button>
      ))}
    </div>
  );
}

async function request<T>(url: string, payload?: object): Promise<T> {
  const token = await idToken();
  if (!token) throw new Error("Please sign in again.");
  const response = await fetch(url, {
    method: payload ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Please try again.");
  return data;
}

function message(error: unknown) {
  return error instanceof Error && error.constructor === Error
    ? error.message
    : "No answer. Check your connection and try again.";
}

export function GuestStart({ action, signedIn, groups }: {
  action: "give" | "report"; signedIn: boolean; groups?: Membership[];
}) {
  const [error, setError] = useState("");
  const giving = action === "give";
  const Icon = giving ? HandHeart : MapPin;
  return <main className="groupPicker guestStart">
    <div className="heading"><Brand /><a href="./">Back home</a></div>
    <section className="panel groupBox">
      <Icon size={32} aria-hidden />
      <h1>{giving ? "Donate blankets or jackets" : "Report people in the cold"}</h1>
      <p>{giving ? "Offer clean, dry items and choose a drop-off point. Blanket Run doesn’t accept money."
        : "Share a location and how many people need warm clothing. A coordinator will verify the report before sending volunteers."}</p>
      {groups ? <>
        <h2>Choose a relief group</h2>
        {groups.length === 0 && <p>You have no groups yet. Ask a local relief team for its link below.</p>}
        {groups.map(g => <a key={g.id} className="panel groupRow" href={groupUrl(g.id, action)}>
          <span><strong>{g.name}</strong>{g.area && <small>{g.area.name} · {g.area.radiusKm} km</small>}</span>
          <ArrowRight />
        </a>)}
        <a className="link" href="?groups">Start or join a group</a>
      </> : <a className="primary" href={"?groups&for=" + action}>
        {signedIn ? "Choose my group" : "Sign in to choose a group"} <ArrowRight />
      </a>}
    </section>
    <form className="panel groupBox" onSubmit={event => {
      event.preventDefault();
      try {
        const link = new URL(String(new FormData(event.currentTarget).get("link")).trim());
        const id = link.searchParams.get("group") ?? "";
        if (link.origin === location.origin && /^[a-f0-9]{32}$/.test(id)) {
          location.assign(groupUrl(id, action));
          return;
        }
      } catch { /* Show the same guidance for malformed or unrelated links. */ }
      setError("Use a Blanket Run group link from this site. A membership invitation is a different link.");
    }}>
      <h2>Have a group link?</h2>
      <p>Paste the link shared by the relief team to continue without an account.</p>
      <label>Group link<input name="link" type="text" inputMode="url" required placeholder="Paste link here" /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="secondary">Continue as guest <ArrowRight /></button>
    </form>
  </main>;
}

export function GroupPicker({ signOut }: { signOut: () => void }) {
  const [choice, choose] = useState(groupChoice);
  const retry = useRef<{ signature: string; op: string } | null>(null);
  const [groups, setGroups] = useState<Membership[]>();
  const action = new URLSearchParams(location.search).get("for");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(new URLSearchParams(location.search).get("invite") ?? "");
  const create = choice === "createGroup";
  const shelter = choice === "join=shelter";
  useEffect(() => {
    request<{ groups: Membership[] }>(baseApi + "/groups")
      .then((data) => setGroups(data.groups))
      .catch((e) => setLoadError(message(e)));
  }, []);
  async function submit(data: FormData) {
    setBusy(true);
    setError("");
    try {
      const name = String(data.get("name") ?? "").trim();
      const area = create ? readArea(data) : undefined;
      const signature = JSON.stringify({ name, area });
      if (create && retry.current?.signature !== signature) retry.current = { signature, op: crypto.randomUUID() };
      const result = await request<{ id: string }>(
        baseApi + (create ? "/groups" : "/groups/join"),
        create
          ? { name, area, op: retry.current!.op }
          : {
              code: code.trim(),
              role: shelter ? "Shelter" : "Volunteer",
              shelter: shelter ? data.get("shelter") : undefined,
            },
      );
      location.assign(groupUrl(result.id));
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  if (!loadError && (action === "give" || action === "report"))
    return groups ? <GuestStart action={action} signedIn groups={groups} /> : <p role="status">Loading groups…</p>;
  return (
    <main className="groupPicker">
      <div className="heading">
        <Brand />
        <button onClick={signOut}>Sign out</button>
      </div>
      <h1>Relief groups</h1>
      {loadError && (
        <p role="alert" className="error">
          Could not load your groups. {loadError} <a href={location.href}>Reload</a>
        </p>
      )}
      {groups?.map((g) => (
        <a className="panel groupRow" key={g.id} href={groupUrl(g.id)}>
          <span>
            <strong>{g.name}</strong>
            <small>
              {g.owner ? "Owner" : g.role} · {g.status}
            </small>
            {g.area && <small>{g.area.name} · {g.area.radiusKm} km</small>}
          </span>
          <ArrowRight />
        </a>
      ))}
      <section className="panel groupBox">
        <h2>How would you like to help?</h2>
        <fieldset disabled={busy}>
          <GroupChoices
            value={choice}
            onChange={(next) => {
              choose(next);
              setError("");
            }}
          />
          {choice && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(new FormData(e.currentTarget));
              }}
            >
              {create ? (
                <>
                  <p>You’ll own this unlisted group and coordinate its members, supplies and deliveries.</p>
                  <label>
                    Group name
                    <input name="name" maxLength={80} required placeholder="NSS Winter Relief Drive" />
                  </label>
                  <div>
                    <h3>Operating area <small>Optional</small></h3>
                    <AreaPicker />
                  </div>
                </>
              ) : (
                <>
                  <p>A coordinator must approve your request before you can open the board.</p>
                  <label>
                    Invitation code
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      required
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                  </label>
                  {shelter && (
                    <label>
                      Shelter name
                      <input required name="shelter" maxLength={100} />
                    </label>
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <button className="primary">
                {busy ? "Please wait…" : create ? "Create group" : "Request access"}
              </button>
            </form>
          )}
        </fieldset>
      </section>
      <p className="guestChoices">
        <a href={groupUrl(groupId, "give")}>Donate</a> or <a href={groupUrl(groupId, "report")}>report a need</a>{" "}
        without joining.
      </p>
    </main>
  );
}

export function GroupAdmin({ me, members }: { me: Member; members: Member[] }) {
  const [editingArea, editArea] = useState(false);
  const [hours, setHours] = useState(24);
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const url = invite ? groupUrl("", "invite=" + encodeURIComponent(invite.code)) : "";
  async function copyGuest(kind: "give" | "report") {
    try {
      await navigator.clipboard.writeText(groupUrl(groupId, kind));
      setNotice(kind === "give" ? "Donation link copied." : "Report link copied.");
    } catch {
      setNotice("Select the guest link and copy its address manually.");
    }
  }
  const leads = members.filter((p) => p.status === "approved" && p.role === "Coordinator" && p.sub !== me.sub);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!url) return;
    let live = true;
    import("qrcode")
      .then((q) => q.default.toDataURL(url, { width: 220 }))
      .then((src) => {
        if (live) setQr(src);
      })
      .catch(() => {
        if (live) setError("QR unavailable. Share the invitation link instead.");
      });
    return () => {
      live = false;
    };
  }, [url]);

  return (
    <section className="panel groupBox">
      <h2>{me.groupName} · Unlisted</h2>
      <fieldset className="areaSettings" disabled={busy}>
        {me.area && <strong>{me.area.name} · {me.area.radiusKm} km radius</strong>}
        {editingArea ? <form onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(async () => {
            const area = readArea(data);
            if (!area) throw Error("Choose a location before saving.");
            await request(api + "/area", { area });
            location.reload();
          });
        }}>
          <AreaPicker current={me.area} />
          <div className="groupActions">
            <button className="primary">Save area</button>
            <button type="button" onClick={() => { editArea(false); setError(""); }}>Cancel</button>
          </div>
          {error && <p role="alert" className="error">{error}</p>}
        </form> :
        <button type="button" className="secondary" onClick={() => { editArea(true); setError(""); }}>
          <MapPin /> {me.area ? "Change operating area" : "Set operating area"}
        </button>}
      </fieldset>
      <p>Share a private invitation with volunteers or shelter staff. You’ll review each request here.</p>
      <fieldset disabled={busy}>
        <div className="groupActions">
          <label>
            Invitation expires in
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              <option value={1}>1 hour</option>
              <option value={24}>1 day</option>
              <option value={168}>7 days</option>
            </select>
          </label>
          <button
            className="primary"
            onClick={() =>
              run(async () => {
                const next = await request<Invitation>(api + "/invites", { hours });
                setQr("");
                setInvite(next);
              })
            }
          >
            <QrCode /> Create invitation
          </button>
          <button
            onClick={() => {
              if (confirm("Revoke all invitation links and QR codes for this group?"))
                run(async () => {
                  await request(api + "/invites/revoke", {});
                  setInvite(null);
                  setNotice("All invitations revoked.");
                });
            }}
          >
            Revoke all invitations
          </button>
        </div>
        {invite && (
          <div className="groupInvite">
            {qr && <img src={qr} alt="Invitation QR code" />}
            <div>
              <label>
                Invitation code
                <input readOnly value={invite.code} onFocus={(e) => e.target.select()} />
              </label>
              <label>
                Invitation link
                <input readOnly value={url} onFocus={(e) => e.target.select()} />
              </label>
              <small>Expires {new Date(invite.expiresAt).toLocaleString()}</small>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setNotice("Invitation link copied.");
                  } catch {
                    setNotice("Select the invitation link and copy it manually.");
                  }
                }}
              >
                Copy link
              </button>
            </div>
          </div>
        )}
        {me.owner &&
          (leads.length ? (
            <form
              className="groupActions"
              onSubmit={(e) => {
                e.preventDefault();
                const sub = new FormData(e.currentTarget).get("sub");
                const next = leads.find((p) => p.sub === sub);
                if (
                  next &&
                  confirm(
                    "Transfer ownership to " +
                      next.name +
                      " (" +
                      next.email +
                      ")? You will lose owner permissions.",
                  )
                ) {
                  run(async () => {
                    await request(api + "/transfer", { sub });
                    location.reload();
                  });
                }
              }}
            >
              <label>
                New owner
                <select name="sub" required defaultValue="">
                  <option value="">Choose a coordinator</option>
                  {leads.map((p) => (
                    <option key={p.sub} value={p.sub}>
                      {p.name} · {p.email}
                    </option>
                  ))}
                </select>
              </label>
              <button>Transfer ownership</button>
            </form>
          ) : (
            <p>To transfer ownership, first make another member a coordinator.</p>
          ))}
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {error && !editingArea && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p className="guestChoices">
        Guest links · <a href={groupUrl(groupId, "give")}>Donate</a> ·{" "}
        <a href={groupUrl(groupId, "report")}>Report a need</a>
      </p>
      <div className="actions">
        <button type="button" onClick={() => copyGuest("give")}>Copy donation link</button>
        <button type="button" onClick={() => copyGuest("report")}>Copy report link</button>
      </div>
      {["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) &&
        <small>Local preview. Links and QR codes open only on this computer. For invitations, you can also share the code.</small>}
    </section>
  );
}
