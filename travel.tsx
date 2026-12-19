import { useState, useEffect } from "react";
import { Share2, Users, Phone, Send, Copy, Heart, Warehouse } from "lucide-react";
import { Brand, useThemeButton, when } from "./parts";
import { type Run, type Board } from "./model";
import { companions } from "./roads";
import { MapView } from "./street";
import type { Line, Pin } from "./map-view";
import { isStale } from "./positions";
import { quantityText } from "./journey";
import { hindiEvent } from "./volunteer";
import { idToken } from "./session";

const api = import.meta.env.VITE_API || "/api";

export function Team({
  r,
  s,
  who,
  hi,
  send,
}: {
  r: Run;
  s: Board;
  who: string;
  hi: boolean;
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
  const t = (en: string, hindiText: string) => (hi ? hindiText : en);
  return (
    <details className="tripTools" open={!!team || undefined}>
      <summary>
        <Users />{" "}
        {team
          ? team.joined
            ? r.who + " + " + team.partner
            : t("Invitation · ", "न्योता · ") + team.partner
          : t("Going solo · Invite a partner", "अकेले जा रहे हैं · साथी को बुलाएँ")}
      </summary>
      <div className="fieldStack">
        <p>
          {t(
            r.who + " keeps custody and confirms pickup. A partner can help carry items and coordinate travel.",
            r.who + " सामान अपने पास रखते हैं और पिकअप की पुष्टि करते हैं। साथी सामान उठाने और रास्ते में मदद कर सकता है।",
          )}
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
              {t("Volunteer", "स्वयंसेवक")}
              <select name="partner">
                {others.map((o) => (
                  <option key={o.name} value={o.name}>
                    {o.name}
                    {o.reason ? " · " + (hi ? hindiEvent(o.reason) : o.reason) : ""}
                  </option>
                ))}
              </select>
            </label>
            <button className="secondary">{t("Invite partner", "साथी को बुलाएँ")}</button>
          </form>
        )}
        {team && (
          <>
            {!team.joined && <p>{t("Waiting for " + team.partner + " to accept.", team.partner + " के स्वीकार करने का इंतज़ार है।")}</p>}
            {team.joined && (
              <>
                <small>
                  {t(
                    "Run chat · Both volunteers and the coordinator can read the last 12 messages. Use demo details only.",
                    "यात्रा चैट · दोनों स्वयंसेवक और समन्वयक आखिरी 12 संदेश पढ़ सकते हैं। केवल डेमो जानकारी लिखें।",
                  )}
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
                    aria-label={t("Team message", "टीम संदेश")}
                    maxLength={160}
                    placeholder={t("Where should we meet?", "हम कहाँ मिलें?")}
                    value={draft}
                    onChange={(e) => write(e.target.value)}
                    required
                  />
                  <button className="primary" aria-label={t("Send message", "संदेश भेजें")}>
                    <Send />
                  </button>
                </form>
                <details>
                  <summary>
                    <Phone />
                    {t("Call a teammate", "साथी को कॉल करें")}
                  </summary>
                  <small>
                    {t(
                      "Enter a number you already have. It stays on this device. Calling opens your dialer.",
                      "अपने पास पहले से मौजूद नंबर लिखें। यह इसी फ़ोन पर रहता है। कॉल करने पर डायलर खुलता है।",
                    )}
                  </small>
                  <div className="tripLinks">
                    <input
                      type="tel"
                      aria-label={t("Teammate number", "साथी का नंबर")}
                      placeholder={t("Phone number", "फ़ोन नंबर")}
                      value={number}
                      onChange={(e) => dial(e.target.value)}
                    />
                    {/^\+?\d{7,15}$/.test(phone) && (
                      <a className="textLink" href={"tel:" + phone}>
                        {t("Call", "कॉल करें")}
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
                  {t("Join run", "यात्रा में जुड़ें")}
                </button>
              )}
              {(lead || invited) && (
                <button onClick={() => send({ intent: "leave" })}>
                  {team.joined
                    ? t("End pairing", "साथ खत्म करें")
                    : lead
                      ? t("Cancel invite", "न्योता रद्द करें")
                      : t("Decline", "मना करें")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}

const words = {
  failed: ["Could not update share link. Try again.", "साझा लिंक अपडेट नहीं हुआ। फिर कोशिश करें।"],
  copied: ["Trip link copied", "यात्रा लिंक कॉपी हुआ"],
  copy: ["Select and copy the trip link.", "यात्रा लिंक चुनकर कॉपी करें।"],
  stopped: ["Link stopped working.", "लिंक बंद हो गया है।"],
};

export function Share({ id, hi, gpsOn }: { id: string; hi: boolean; gpsOn?: boolean }) {
  const [token, setToken] = useState(""),
    [busy, setBusy] = useState(false),
    [note, tell] = useState<keyof typeof words | "">("");
  const link = token ? location.origin + location.pathname + "?follow=" + token : "";
  const t = (en: string, hindiText: string) => (hi ? hindiText : en);

  async function start() {
    setBusy(true);
    tell("");
    try {
      const auth = await idToken();
      if (!auth) throw Error();
      const res = await fetch(api + "/runs/" + id + "/share", {
        method: "POST",
        body: "{}",
        signal: AbortSignal.timeout(8000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + auth,
        },
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      setToken(data.token);
      const url = location.origin + location.pathname + "?follow=" + data.token;
      if (typeof navigator.share === "function") {
        navigator
          .share({
            title: t("Blanket Run · Live trip", "Blanket Run · लाइव यात्रा"),
            url,
          })
          .catch(() => {});
      }
    } catch {
      tell("failed");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      const auth = await idToken();
      if (!auth) throw Error();
      const res = await fetch(api + "/runs/" + id + "/share", {
        method: "POST",
        body: JSON.stringify({ revoke: true }),
        signal: AbortSignal.timeout(8000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + auth,
        },
      });
      if (!res.ok) throw Error();
      setToken("");
      tell("stopped");
    } catch {
      tell("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tripTools">
      {token ? (
        <>
          <input
            aria-label={t("Live trip link", "लाइव यात्रा लिंक")}
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <div className="actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  tell("copied");
                } catch {
                  tell("copy");
                }
              }}
            >
              <Copy /> {t("Copy link", "लिंक कॉपी करें")}
            </button>
            <button disabled={busy} onClick={revoke}>
              {t("Stop sharing", "साझा करना बंद करें")}
            </button>
          </div>
          {!gpsOn && (
            <small>
              {t(
                "Turn on Start GPS on the map so the link shows your live dot.",
                "नक्शे पर GPS चालू करें ताकि लिंक में आपकी लाइव जगह दिखे।",
              )}
            </small>
          )}
        </>
      ) : (
        <button className="textLink" disabled={busy} onClick={start}>
          <Share2 />
          {t("Share trip", "यात्रा साझा करें")}
        </button>
      )}
      {note && <p role="status">{words[note][hi ? 1 : 0]}</p>}
      <small>
        {t(
          "Share with family or a partner so they can follow this delivery. The link stops working automatically when the run ends.",
          "परिवार या साथी के साथ साझा करें ताकि वे यह डिलीवरी देख सकें। यात्रा पूरी होते ही लिंक अपने आप बंद हो जाता है।",
        )}
      </small>
    </div>
  );
}

type FollowData = {
  runId: string;
  who: string;
  item: string;
  q: number;
  point: { name: string; lat: number; lng: number };
  destination?: { name: string; lat?: number; lng?: number };
  position: {
    lat: number;
    lng: number;
    accuracy: number;
    heading?: number;
    at: number;
  } | null;
  minutes?: number;
  km?: number;
  pct?: number;
  at: number | null;
};

export function Follow({ token }: { token: string }) {
  const theme = useThemeButton(),
    [data, setData] = useState<FollowData | null>(null),
    [ended, setEnded] = useState(false),
    [msg, tell] = useState("Checking live trip…");

  useEffect(() => {
    let live = true,
      timeout = 0;
    async function tick() {
      try {
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
          if (live) {
            setData(null);
            setEnded(true);
            tell("This share link is no longer active.");
          }
          return;
        }
        const res = await fetch(api + "/follow/" + encodeURIComponent(token), {
          signal: AbortSignal.timeout(6000),
        });
        if (!live) return;
        if (res.status === 404) {
          setData(null);
          setEnded(true);
          tell("This share link is no longer active.");
          return;
        }
        if (!res.ok) throw Error();
        const body: FollowData = await res.json();
        if (!live) return;
        setEnded(false);
        setData(body);
      } catch {
        if (live) tell("Unable to load this trip. Retrying…");
      }
      if (live) timeout = window.setTimeout(tick, 3000);
    }
    tick();
    return () => {
      live = false;
      clearTimeout(timeout);
    };
  }, [token]);

  const pins: Pin[] = [];
  const lines: Line[] = [];
  const fit: [number, number][] = [];
  if (data) {
    if (data.point) {
      pins.push({
        lat: data.point.lat,
        lng: data.point.lng,
        label: data.point.name,
        className: "pin hub",
        body: <Warehouse size={16} />,
      });
      fit.push([data.point.lat, data.point.lng]);
    }
    if (data.destination && data.destination.lat !== undefined && data.destination.lng !== undefined) {
      pins.push({
        lat: data.destination.lat,
        lng: data.destination.lng,
        label: data.destination.name,
        className: "pin home",
        body: <Heart size={16} fill="currentColor" />,
      });
      fit.push([data.destination.lat, data.destination.lng]);
    }
    if (data.position) {
      const stale = isStale(data.position.at);
      pins.push({
        lat: data.position.lat,
        lng: data.position.lng,
        label: data.who + (stale ? " · Signal fading" : " · Live"),
        className: "liveRunDot" + (stale ? " stale" : ""),
        body: (
          <>
            <span className="dotCore" />
            <b className="dotArrow" />
          </>
        ),
        data: {
          run: data.runId,
          lat: data.position.lat.toFixed(5),
          lng: data.position.lng.toFixed(5),
          at: String(data.position.at),
          ...(Number.isFinite(data.position.heading)
            ? { heading: String(Math.round(data.position.heading!)) }
            : {}),
        },
        style: Number.isFinite(data.position.heading)
          ? { "--heading": data.position.heading + "deg" }
          : undefined,
      });
      fit.push([data.position.lat, data.position.lng]);
    }
    if (data.destination && data.destination.lat !== undefined && data.destination.lng !== undefined) {
      const from = data.position ?? data.point;
      lines.push({
        path: [
          [from.lat, from.lng],
          [data.destination.lat, data.destination.lng],
        ],
        color: "--route",
        casing: "--casing",
        width: 5,
      });
    }
  }

  return (
    <div className="land">
      <div className="landBar">
        <Brand />
        {theme}
      </div>
      <main className="follow fieldStack">
        <div className="eyebrow">
          {data ? "Live trip · " + data.who : "Shared trip"}
        </div>
        <h1>
          {ended
            ? "This trip has ended"
            : data
              ? data.destination
                ? "On the way to " + data.destination.name
                : "On the way"
              : "Live trip"}
        </h1>
        {data ? (
          <>
            <p className="followEta" role="status">
              <b>
                {data.position
                  ? data.minutes !== undefined
                    ? data.minutes < 1
                      ? "Arriving soon"
                      : "Arriving in " + data.minutes + " min"
                    : "Live location active"
                  : "Waiting for live location…"}
              </b>
              {data.km !== undefined && " · " + data.km.toFixed(1) + " km left"}
              {" · "}
              {quantityText(data.q, data.item)}
              {data.at ? " · Updated " + when(data.at) + " IST" : ""}
            </p>
            <div className="streetMap">
              <MapView
                pins={pins}
                lines={lines}
                fit={fit}
                pad={36}
                label="Live trip map"
              />
            </div>
          </>
        ) : (
          <p role="status">{msg}</p>
        )}
      </main>
    </div>
  );
}
