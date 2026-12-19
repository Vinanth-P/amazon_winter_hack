import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Clock3, LocateFixed, MapPin } from "lucide-react";
import { items, type Board, type Place, type Report } from "./model";
import { Brand, useThemeButton } from "./parts";
import { MiniMap } from "./street";
import { directions } from "./roads";
import { Address } from "./places";
import { hindi } from "./volunteer";

import { api, groupId, groupUrl } from "./scope";
const round = (x: number) => Math.round(x * 1000) / 1000;
const clock = (t: number) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
const noLocation = "Location is off on this device. Search an address instead.";
type Spot = Pick<Report, "lat" | "lng"> & { label: string };

export default function ReportForm() {
  const theme = useThemeButton(),
    locationButton = useRef<HTMLButtonElement>(null),
    retry = useRef({ key: "", op: "" });
  const [spot, choose] = useState<Spot>(),
    [area, setArea] = useState<Board["area"]>(),
    [where, say] = useState(""),
    [locating, locate] = useState(false),
    [need, warn] = useState(""),
    [problem, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [until, done] = useState<number>();
  useEffect(() => {
    if (!groupId) return;
    const controller = new AbortController();
    fetch(api + "/board", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) })
      .then(res => res.ok ? res.json() : undefined)
      .then(board => { if (!controller.signal.aborted) setArea(board?.area); })
      .catch(() => {}); // Reporting still works if the optional area label is unavailable.
    return () => controller.abort();
  }, []);
  function pick({ lat, lng }: Pick<Spot, "lat" | "lng">, label: string) {
    choose({ lat: round(lat), lng: round(lng), label });
    say("");
    fail("");
    locate(false);
  }
  function here() {
    if (!navigator.geolocation) return say(noLocation);
    say("");
    locate(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (coords.accuracy > 100) {
          say("GPS is too imprecise. Try outdoors or search for the nearest landmark.");
          locate(false);
          return;
        }
        pick({ lat: coords.latitude, lng: coords.longitude }, "Your approximate position");
      },
      () => {
        say(noLocation);
        locate(false);
      },
      { timeout: 9000, enableHighAccuracy: true },
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || locating) return;
    const form = new FormData(e.currentTarget);
    const chosen = form.getAll("items");
    say(spot ? "" : "Choose where they are first.");
    warn(chosen.length ? "" : "Choose at least one item.");
    if (!spot) return locationButton.current?.focus();
    if (!chosen.length) return;
    const data = {
      lat: spot.lat,
      lng: spot.lng,
      people: Number(form.get("people")),
      items: chosen,
      note: form.get("note"),
    };
    const key = JSON.stringify(data);
    if (key !== retry.current.key) retry.current = { key, op: crypto.randomUUID() };
    setBusy(true);
    fail("");
    try {
      const res = await fetch(api + "/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, op: retry.current.op }),
        signal: AbortSignal.timeout(9000),
      });
      const body = await res.json();
      if (!res.ok) return fail(body.error || "Couldn’t send the report. Try again.");
      retry.current = { key: "", op: "" };
      choose(undefined);
      done(body.until);
    } catch {
      fail("Couldn’t confirm. Send again with the same details to avoid a duplicate.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="land">
      <div className="landBar">
        <Brand />
        {theme}
      </div>
      <main className="give streetForm">
        {until ? (
          <section className="fieldStack" role="status" data-testid="report-sent">
            <div className="eyebrow">{area && area.name + " · "}Street report sent</div>
            <h1>Thank you. Your report is with the coordinators.</h1>
            <p>
              A coordinator or a volunteer at the spot will check the report
              before anyone brings supplies. The report clears at {clock(until)} IST.
            </p>
            <div className="actions">
              <button className="primary" onClick={() => done(undefined)}>Report someone else</button>
              <a className="secondary link" href={groupUrl(groupId)}>Back to Blanket Run</a>
            </div>
          </section>
        ) : (
          <>
            <div>
              <div className="eyebrow">{area && area.name + " · "}Street report</div>
              <h1>Report people in the cold</h1>
              <p>
                No account needed. Only approved members see your report. We round
                the location to about 100 m. Reports clear at 10:00 IST.
              </p>
            </div>
            <form onSubmit={submit} autoComplete="off">
              <fieldset className="panel fieldStack" disabled={busy || locating}>
                <legend>Where are they?</legend>
                {area && <small>This group covers a {area.radiusKm} km radius around {area.name}.</small>}
                {spot ? (
                  <>
                    <div className="chosenAddress">
                      <MapPin /><span>{spot.label}</span>
                      <button className="link" type="button" onClick={() => choose(undefined)}>Change</button>
                    </div>
                    <MiniMap points={[{ id: "", name: spot.label, lat: spot.lat, lng: spot.lng }]} />
                  </>
                ) : (
                  <>
                    <button ref={locationButton} className="secondary" data-testid="report-locate" type="button" onClick={here}>
                      <LocateFixed />{locating ? "Finding your position…" : "Use my position"}
                    </button>
                    {where && <small role="alert">{where}</small>}
                    <Address prefix="report" choose={(p) => pick(p, p.address || p.title)} />
                  </>
                )}
                <label>
                  Nearby landmark (optional)
                  <input name="note" maxLength={140} placeholder="Under the flyover by gate 2"
                    aria-describedby="report-privacy" />
                </label>
                <small id="report-privacy">Leave out names, phone numbers and personal descriptions.</small>
              </fieldset>
              <fieldset className="fieldStack" disabled={busy}>
                <label>
                  How many people? (1 to 50)
                  <input name="people" inputMode="numeric" type="number" required min={1} max={50} defaultValue={1} />
                </label>
                <fieldset onChange={() => warn("")}>
                  <legend>What do they need?</legend>
                  <div className="reportItems">
                    {items.map((i) => (
                      <label key={i} className="consent">
                        <input type="checkbox" name="items" value={i} defaultChecked={i === "Blankets"} />
                        {i}
                      </label>
                    ))}
                  </div>
                  {need && <small role="alert">{need}</small>}
                </fieldset>
                <p>A coordinator or volunteer checks each report before sending supplies.</p>
                <button className="primary" data-testid="report-submit" disabled={locating}>
                  {busy ? "Sending…" : "Send report"}
                </button>
                {problem && <p role="alert">{problem}</p>}
              </fieldset>
            </form>
          </>
        )}
      </main>
    </div>
  );
}

export function StreetReport({
  r,
  hi,
  verify,
  dismiss,
}: {
  r: Report;
  hi: boolean;
  verify: (at?: { lat: number; lng: number }) => void;
  dismiss?: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [issue, report] = useState(""), [locating, locate] = useState(false);
  const t = (text: string) => (hi ? hindi(text) : text);
  const spot: Place = { id: r.id, name: "Street report", lat: r.lat, lng: r.lng };
  function here() {
    report("");
    if (!navigator.geolocation) return report("Turn on location to verify from the spot.");
    locate(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!button.current) return;
        locate(false);
        verify({ lat: coords.latitude, lng: coords.longitude });
      },
      () => {
        locate(false);
        report("Turn on location to verify from the spot.");
      },
      { timeout: 9000, enableHighAccuracy: true },
    );
  }
  return (
    <section className="panel card streetReport" data-testid="street-report" data-id={r.id}>
      <h3>
        {hi
          ? r.people + (r.people === 1 ? " व्यक्ति बाहर सो रहा है" : " लोग बाहर सो रहे हैं")
          : r.people + (r.people === 1 ? " person" : " people") + " sleeping out"}
      </h3>
      <p>{r.items.map(t).join(", ")}</p>
      <p className="landmark"><MapPin /> {r.note || [r.lat, r.lng].join(", ")}</p>
      <p>
        <Clock3 />{" "}
        {hi
          ? clock(r.time) + " पर बताया गया · " + clock(r.until) + " बजे हट जाएगा"
          : "Reported " + clock(r.time) + " · clears " + clock(r.until) + " IST"}
      </p>
      <a className="textLink" href={directions([spot])} target="_blank" rel="noreferrer">
        {t("Directions")} <ArrowUpRight />
      </a>
      {!dismiss && <p>{t("Share your position once to verify within 200 m of this spot.")}</p>}
      <div className="actions">
        {dismiss ? (
          <>
            <button className="primary" data-testid="report-verify" onClick={() => verify()}>Verify and add a stop</button>
            <button data-testid="report-dismiss" onClick={dismiss}>Dismiss</button>
          </>
        ) : (
          <button className="primary" data-testid="report-verify" ref={button} disabled={locating} onClick={here}>
            {t(locating ? "Finding your position…" : "I’m here · Verify")}
          </button>
        )}
      </div>
      {issue && <small role="alert">{t(issue)}</small>}
    </section>
  );
}
