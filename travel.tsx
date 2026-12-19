import { useState, useEffect, useRef } from "react";
import { LocateFixed, Users, Phone, Send, Copy } from "lucide-react";
import { Brand, useThemeButton, when } from "./parts";
import { type Run, type Board } from "./model";
import { companions } from "./roads";
import { MiniMap } from "./street";
import { seal, unseal, makeSecret, type Fix } from "./positions";
import { idToken } from "./session";

const api = import.meta.env.VITE_API || "/api";

export function Team({
  r,
  s,
  who,
  send,
}: {
  r: Run;
  s: Board;
  who: string;
  send: (x: object) => Promise<boolean | undefined | void>;
}) {
  const [draft, write] = useState(""),
    [number, dial] = useState("");
  const team = r.team,
    lead = r.who === who,
    invited = team?.partner === who;
  if (!lead && !team) return null;
  const others = companions(s, r, s.crew ?? []);
  const phone = number.replace(/[ ()-]/g, "");
  return (
    <details className="tripTools" open={!!team || undefined}>
      <summary>
        <Users />{" "}
        {team
          ? team.joined
            ? r.who + " + " + team.partner
            : "Invitation · " + team.partner
          : "Going solo · Invite a partner"}
      </summary>
      <div className="fieldStack">
        <p>
          {r.who} keeps custody and confirms pickup. A partner can help carry
          items and coordinate travel.
        </p>
        {!team && lead && (
          <form
            className="fieldStack"
            onSubmit={(e) => {
              e.preventDefault();
              send({
                intent: "invite",
                partner: new FormData(e.currentTarget).get("partner"),
              });
            }}
          >
            <label>
              Volunteer
              <select name="partner">
                {others.map((o) => (
                  <option key={o.name} value={o.name}>
                    {o.name}
                    {o.reason ? " · " + o.reason : ""}
                  </option>
                ))}
              </select>
            </label>
            <button className="secondary">Invite partner</button>
          </form>
        )}
        {team && (
          <>
            {!team.joined && <p>Waiting for {team.partner} to accept.</p>}
            {team.joined && (
              <>
                <small>
                  Run chat · Both volunteers and the coordinator can read the
                  last 12 messages. Use demo details only.
                </small>
                <div className="runChat" aria-live="polite">
                  {team.chat.map((m, i) => (
                    <div key={i}>
                      <b>
                        {m.who} · {when(m.time)}
                      </b>
                      <div>{m.text}</div>
                    </div>
                  ))}
                </div>
                <form
                  className="tripLinks"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (
                      draft.trim() &&
                      (await send({ intent: "message", text: draft }))
                    )
                      write("");
                  }}
                >
                  <input
                    aria-label="Team message"
                    maxLength={160}
                    placeholder="Where should we meet?"
                    value={draft}
                    onChange={(e) => write(e.target.value)}
                    required
                  />
                  <button className="primary" aria-label="Send message">
                    <Send />
                  </button>
                </form>
                <details>
                  <summary>
                    <Phone />
                    Call a teammate
                  </summary>
                  <small>
                    Enter a number you already have. It stays on this device.
                    Calling opens your dialer.
                  </small>
                  <div className="tripLinks">
                    <input
                      type="tel"
                      aria-label="Teammate number"
                      placeholder="Phone number"
                      value={number}
                      onChange={(e) => dial(e.target.value)}
                    />
                    {/^\+?\d{7,15}$/.test(phone) && (
                      <a className="textLink" href={"tel:" + phone}>
                        Call
                      </a>
                    )}
                  </div>
                </details>
              </>
            )}
            <div className="actions">
              {invited && !team.joined && (
                <button
                  className="primary"
                  onClick={() => send({ intent: "join" })}
                >
                  Join run
                </button>
              )}
              {(lead || invited) && (
                <button onClick={() => send({ intent: "leave" })}>
                  {team.joined
                    ? "End pairing"
                    : lead
                      ? "Cancel invite"
                      : "Decline"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}

async function upload(id: string, data: string | null) {
  const token = await idToken();
  if (!token) throw Error("Sign in again");
  const response = await fetch(api + "/beacons/" + id, {
    method: "POST",
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(8000),
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
  });
  if (!response.ok) throw Error("Unable to update");
}

export function Share({ id }: { id: string }) {
  const [secret, enable] = useState(""),
    [msg, tell] = useState(""),
    [ready, set] = useState(false);
  const seq = useRef(Promise.resolve());
  const link =
    location.origin + location.pathname + "?follow=" + id + "#" + secret;
  useEffect(() => {
    if (!secret) return;
    let live = true,
      timer = 0;
    const began = Date.now();
    const end = () => {
      enable("");
      set(false);
    };
    const report = async () => {
      if (!live) return;
      if (Date.now() - began > 30 * 60000) {
        end();
        return;
      }
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            const { latitude: lat, longitude: lng, accuracy } = pos.coords;
            const data = await seal(secret, id, {
              lat,
              lng,
              accuracy,
              at: pos.timestamp,
            });
            if (!live) return;
            seq.current = seq.current
              .catch(() => {})
              .then(() => upload(id, data));
            await seq.current;
            if (live) {
              set(true);
              tell("Sharing · Updated " + when(pos.timestamp) + " IST");
            }
          } catch {
            if (live) tell("Update failed. Retrying while this page is open.");
          }
          if (live) timer = window.setTimeout(report, 10000);
        },
        (e) => {
          if (!live) return;
          if (e.code === 1) {
            tell("Location permission denied.");
            end();
            return;
          }
          tell("Waiting for a location fix…");
          timer = window.setTimeout(report, 10000);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
      );
    };
    const hide = () => {
      if (document.hidden) end();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", end);
    report();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", end);
      seq.current = seq.current
        .catch(() => {})
        .then(() => upload(id, null))
        .catch(() => {});
    };
  }, [secret, id]);
  return (
    <div className="tripTools">
      {secret ? (
        <>
          <button
            className="secondary"
            onClick={() => {
              enable("");
              set(false);
            }}
          >
            Stop sharing
          </button>
          {ready && (
            <>
              <input
                aria-label="Private location link"
                readOnly
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="textLink"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    tell("Location link copied");
                  } catch {
                    tell("Select and copy the private link.");
                  }
                }}
              >
                <Copy /> Copy location link
              </button>
            </>
          )}
          <p role="status">{msg}</p>
        </>
      ) : (
        <button
          className="textLink"
          onClick={() => {
            if (!navigator.geolocation || !crypto.subtle)
              return tell("Location sharing needs HTTPS or localhost.");
            tell("Waiting for a location fix…");
            enable(makeSecret());
          }}
        >
          <LocateFixed />
          Share live location
        </button>
      )}
      {!secret && msg.startsWith("Location") && <small>{msg}</small>}
      <small>
        Anyone with the private link can see your position. Share only with
        trusted people. Sharing stops when this view closes, the tab is hidden
        or after 30 minutes. Updates expire in 75 seconds.
      </small>
    </div>
  );
}

export function Follow({ id }: { id: string }) {
  const theme = useThemeButton(),
    [fix, show] = useState<Fix>(),
    [msg, tell] = useState("Checking for a recent position…");
  const [street, open] = useState(false);
  useEffect(() => {
    let live = true,
      timeout = 0,
      expire = 0;
    const secret = location.hash.slice(1);
    async function tick() {
      try {
        if (!secret || !/^[-\w]+$/.test(id)) throw Error();
        const res = await fetch(api + "/beacons/" + id, {
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) throw Error();
        const { data } = await res.json();
        const position = data ? await unseal(secret, id, data) : undefined;
        if (!live) return;
        clearTimeout(expire);
        const remaining = position ? position.at + 75000 - Date.now() : 0;
        if (position && remaining > 0) {
          show(position);
          expire = window.setTimeout(
            () => {
              show(undefined);
              tell("The last update expired.");
            },
            Math.min(remaining, 75000),
          );
        } else {
          show(undefined);
          tell("No recent position. Sharing may have ended.");
        }
      } catch {
        if (live) {
          show(undefined);
          tell("Unable to read this location. Check the link and connection.");
        }
      }
      if (live) timeout = window.setTimeout(tick, 5000);
    }
    tick();
    return () => {
      live = false;
      clearTimeout(timeout);
      clearTimeout(expire);
    };
  }, [id]);
  return (
    <div className="land">
      <div className="landBar">
        <Brand />
        {theme}
      </div>
      <main className="follow fieldStack">
        <div className="eyebrow">Private link · Carrier</div>
        <h1>Live location</h1>
        {fix ? (
          <>
            <p>
              Updated {when(fix.at)} IST · Accuracy ±{Math.ceil(fix.accuracy)} m
            </p>
            <b>
              {fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}
            </b>
            {street ? (
              <MiniMap points={[{ ...fix, id, name: "Carrier" }]} />
            ) : (
              <>
                <p>
                  Loading map tiles shares the approximate area with the map
                  provider.
                </p>
                <button className="primary" onClick={() => open(true)}>
                  Show on street map
                </button>
              </>
            )}
          </>
        ) : (
          <p role="status">{msg}</p>
        )}
      </main>
    </div>
  );
}
