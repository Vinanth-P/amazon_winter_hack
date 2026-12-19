import { useState, useEffect, useRef } from "react";
import { LocateFixed, Users, Phone, Send, Copy } from "lucide-react";
import { Brand, useThemeButton, when } from "./parts";
import { type Run, type Board } from "./model";
import { companions } from "./roads";
import { MiniMap } from "./street";
import { seal, unseal, makeSecret, type Fix } from "./positions";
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

async function upload(id: string, data: string | null, allowed?: () => boolean) {
  const token = await idToken();
  if (data !== null && !allowed?.()) return;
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

const words = {
  waiting: ["Waiting for a location fix…", "लोकेशन का इंतज़ार है…"],
  failed: ["Update failed. Retrying while this page is open.", "अपडेट नहीं हुआ। पेज खुला रहने पर फिर कोशिश करेंगे।"],
  copied: ["Location link copied", "लोकेशन लिंक कॉपी हुआ"],
  copy: ["Select and copy the private link.", "निजी लिंक चुनकर कॉपी करें।"],
  secure: ["Location sharing needs HTTPS or localhost.", "लोकेशन साझा करने के लिए HTTPS या localhost चाहिए।"],
};

export function Share({ id, fix, hi }: { id: string; fix?: Fix; hi: boolean }) {
  const [secret, enable] = useState(""),
    [note, tell] = useState<keyof typeof words | number>(),
    [ready, set] = useState(false);
  const seq = useRef(Promise.resolve());
  const latest = useRef(fix);
  latest.current = fix;
  const link =
    location.origin + location.pathname + "?follow=" + id + "#" + secret;
  useEffect(() => {
    if (!secret) return;
    let live = true,
      session = 0,
      sent = 0,
      posted = 0;
    const began = Date.now();
    const end = () => {
      live = false;
      enable("");
      set(false);
    };
    const post = async () => {
      if (!live || document.hidden) return;
      if (Date.now() - began >= 30 * 60000) return end();
      const f = latest.current;
      if (f && f.at !== sent && Date.now() - posted >= 4000) {
        const current = session;
        const allowed = () => live && !document.hidden && session === current && Date.now() - began < 30 * 60000;
        posted = Date.now();
        try {
          const data = await seal(secret, id, { lat: f.lat, lng: f.lng, accuracy: f.accuracy, at: f.at });
          if (!allowed()) return;
          seq.current = seq.current
            .catch(() => {})
            .then(() => upload(id, data, allowed));
          await seq.current;
          if (allowed()) {
            sent = f.at;
            set(true);
            tell(f.at);
          }
        } catch {
          if (allowed()) tell("failed");
        }
      }
    };
    const visibility = () => {
      session++;
      if (document.hidden) sent = latest.current?.at ?? 0;
      else {
        posted = 0;
        tell("waiting");
        post();
      }
    };
    const timer = window.setInterval(post, 1000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", end);
    post();
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", end);
      seq.current = seq.current
        .catch(() => {})
        .then(() => upload(id, null))
        .catch(() => {});
    };
  }, [secret, id]);
  const t = (en: string, hindiText: string) => (hi ? hindiText : en);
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
            {t("Stop sharing", "साझा करना बंद करें")}
          </button>
          {ready && (
            <>
              <input
                aria-label={t("Private location link", "निजी लोकेशन लिंक")}
                readOnly
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="textLink"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    tell("copied");
                  } catch {
                    tell("copy");
                  }
                }}
              >
                <Copy /> {t("Copy location link", "लोकेशन लिंक कॉपी करें")}
              </button>
            </>
          )}
          <p role="status">
            {typeof note === "number"
              ? t("Sharing · Updated " + when(note) + " IST", "साझा हो रही है · " + when(note) + " IST पर अपडेट")
              : note && words[note][hi ? 1 : 0]}
          </p>
        </>
      ) : (
        <button
          className="textLink"
          onClick={() => {
            if (!navigator.geolocation || !crypto.subtle) return tell("secure");
            tell("waiting");
            enable(makeSecret());
          }}
        >
          <LocateFixed />
          {t("Share live location", "लाइव लोकेशन साझा करें")}
        </button>
      )}
      {!secret && note === "secure" && <small>{words.secure[hi ? 1 : 0]}</small>}
      <small>
        {t(
          "Anyone with the private link can see your position. Share only with trusted people. Sharing pauses while Blanket Run is hidden. It stops when you leave this run or after 30 minutes. Updates expire in 75 seconds.",
          "निजी लिंक वाला कोई भी व्यक्ति आपकी जगह देख सकता है। केवल भरोसेमंद लोगों से साझा करें। Blanket Run छिपा होने पर साझा करना रुकता है। यह यात्रा छोड़ने पर या 30 मिनट बाद बंद हो जाता है। अपडेट 75 सेकंड में हट जाते हैं।",
        )}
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
