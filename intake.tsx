import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  ArrowUpRight,
  Copy,
  LocateFixed,
  MapPin,
  PackageCheck,
  Warehouse,
} from "lucide-react";
import { dist, get, items, type Board, type Offer, type Place } from "./model";
import { Brand, demoBoard, useThemeButton } from "./parts";
import { quantityText, trackingCode } from "./journey";
import { directions } from "./roads";
import { MiniMap } from "./street";
import type { Spot } from "./location";

import { api, groupId, groupUrl } from "./scope";
import { GuestUpdates } from "./parts";
const byDay = (o: Offer) =>
  new Date(o.due - 1).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
const code = (o: Offer) => o.id.slice(0, 8).toUpperCase();

export function Intake({
  s,
  send,
}: {
  s: Board;
  send: (path: string) => void;
}) {
  const open =
    s.offers?.filter((o) => o.state === "Pending" || o.state === "Accepted") ??
    [];
  if (!open.length) return null;
  return (
    <section className="panel desk">
      <h2>
        <Warehouse /> Donor drop-offs · {open.length}
      </h2>
      <p>
        One queue for all collection points. Match the donor’s code, check
        condition and count before recording a receipt.
      </p>
      {open
        .sort((a, b) => a.due - b.due)
        .map((o) => {
          const act = (action: string) =>
            send("/offers/" + o.id + "/" + action);
          return (
            <div key={o.id} className="deskRow">
              <div>
                <b>
                  {quantityText(o.q, o.item)} · {get(s.points, o.point).name}
                </b>
                <p>
                  {o.state} · By {byDay(o)} · <code>{code(o)}</code>
                </p>
              </div>
              <div className="actions">
                {o.state === "Pending" ? (
                  <>
                    <button onClick={() => act("decline")}>Decline</button>
                    <button className="primary" onClick={() => act("accept")}>
                      Accept offer
                    </button>
                  </>
                ) : (
                  <button
                    className="primary"
                    onClick={() => {
                      if (
                        confirm(
                          "Have you checked the code and physically received " +
                            quantityText(o.q, o.item) +
                            " in usable condition?",
                        )
                      )
                        act("receive");
                    }}
                  >
                    <PackageCheck /> Confirm drop-off
                  </button>
                )}
              </div>
            </div>
          );
        })}
    </section>
  );
}

const guidance = {
  Pending:
    "Wait for the coordinator to accept your offer before travelling. Keep this page open or save its link.",
  Accepted:
    "Show this code at the collection point. The coordinator will check the items and record the handoff.",
  Received:
    "The collection point has verified your items. Follow the delivery using your receipt.",
  Cancelled: "You withdrew this offer. No items were added to stock.",
  Declined:
    "The collection point couldn’t accept this offer. You can choose another point.",
  Expired: "The drop-off day has passed. Make a new offer when you’re ready.",
};

export function Give({ id }: { id: string }) {
  const theme = useThemeButton(),
    retry = useRef({ key: "", op: "" }),
    lastRev = useRef<number | undefined>(undefined);
  const [all, setPoints] = useState<Place[] | null>(null),
    [region, setRegion] = useState<Board["area"]>(),
    [offer, setOffer] = useState<Offer>(),
    [point, choose] = useState(""),
    [msg, tell] = useState(""),
    [failure, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [near, locate] = useState(""),
    [area, search] = useState(""),
    [spots, list] = useState<Spot[]>([]);
  const points = all?.filter((p) => !p.retired) ?? [];
  useEffect(() => {
    let live = true;
    lastRev.current = undefined;
    const load = async () => {
      try {
        const read = async (path: string) => {
          const res = await fetch(api + path, {
            signal: AbortSignal.timeout(6000),
          });
          if (!res.ok)
            throw Error(
              res.status === 429 || res.status === 503
                ? "Busy, retrying"
                : res.status === 409
                  ? "Offer unavailable. Check the saved link or start again."
                  : "Connection interrupted. Retrying…",
            );
          return res.json();
        };
        const q =
          lastRev.current !== undefined ? "?rev=" + lastRev.current : "";
        const [board, entry] = await Promise.all([
          read("/board" + q),
          id ? read("/offers/" + encodeURIComponent(id)) : undefined,
        ]);
        if (!live) return;
        lastRev.current = board.rev;
        if (!("same" in board)) {
          setRegion(board.area);
          setPoints(board.points);
          const active = (board as Board).points.filter((p) => !p.retired);
          choose((old) => entry?.point ?? (active.some((p) => p.id === old) ? old : active[0]?.id ?? ""));
        } else if (entry?.point) {
          choose(entry.point);
        }
        setOffer(entry);
        fail("");
      } catch (e) {
        if (live)
          fail(
            e instanceof Error && e.name === "Error"
              ? e.message
              : "Connection interrupted. Retrying…",
          );
      }
    };
    load();
    const t = setInterval(load, 4500);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [id]);
  useEffect(() => {
    const q = area.trim();
    list([]);
    if (q.length < 3 || !points.length) return;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          api + "/places/suggest?" + new URLSearchParams({ q }),
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]) },
        );
        if (!res.ok) throw Error();
        const matches = await res.json();
        if (!controller.signal.aborted) {
          list(matches);
          if (!matches.length) locate("No matches. Try a landmark and city or a PIN code.");
        }
      } catch {
        if (!controller.signal.aborted) locate("Address search unavailable. Choose a collection point.");
      }
    }, 350);
    return () => {
      controller.abort();
      clearTimeout(t);
    };
  }, [area, points.length]);
  const locationRequest = useRef(0);
  function pick(spot: Spot) {
    locationRequest.current++;
    const here = { ...spot, id: "", name: "" };
    const p = [...points].sort((a, b) => dist(here, a) - dist(here, b))[0];
    if (!p) return;
    choose(p.id);
    search("");
    locate(
      p.name +
        " is closest to " +
        spot.title +
        " · " +
        dist(here, p).toFixed(1) +
        " km straight line",
    );
  }
  const hub = (id ? all : points)?.find((p) => p.id === point);
  function nearest() {
    if (!navigator.geolocation)
      return locate("Location unavailable. Pick a point below.");
    const request = ++locationRequest.current;
    search("");
    locate("Finding the nearest point…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== locationRequest.current) return;
        const here = {
          lat: coords.latitude,
          lng: coords.longitude,
          id: "",
          name: "",
        };
        const p = [...points].sort((a, b) => dist(here, a) - dist(here, b))[0];
        choose(p.id);
        locate(
          p.name +
            " is closest · " +
            dist(here, p).toFixed(1) +
            " km straight line",
        );
      },
      () => {
        if (request === locationRequest.current) locate("Location unavailable. Search for your area or select a point.");
      },
      { timeout: 9000 },
    );
  }
  async function submit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const form = e ? new FormData(e.currentTarget) : null;
    const data = form
      ? {
          point,
          item: form.get("item"),
          q: Number(form.get("q")),
          window: form.get("day"),
          confirmed: form.has("confirmed"),
        }
      : {};
    const key = JSON.stringify(data);
    if (key !== retry.current.key)
      retry.current = { key, op: crypto.randomUUID() };
    setBusy(true);
    tell("");
    try {
      const res = await fetch(
        api + "/offers" + (id ? "/" + encodeURIComponent(id) + "/cancel" : ""),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...data, op: retry.current.op }),
          signal: AbortSignal.timeout(9000),
        },
      );
      const result = await res.json();
      if (!res.ok) {
        tell(result.error);
        return;
      }
      location.replace(groupUrl(groupId, "give=" + (id || result.op)));
    } catch {
      tell(
        "Couldn’t confirm. Retry with the same details to avoid a duplicate.",
      );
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
      <main className="give">
        <div>
          <div className="eyebrow">{region && region.name + " · "}Donor drop-off</div>
          <h1>
            {id ? offer?.state || "Your offer" : "Give a blanket or jacket"}
          </h1>
          {failure && <p role="alert">{failure}</p>}
          {offer && (
            <div className="fieldStack" aria-live="polite">
              <b>
                {quantityText(offer.q, offer.item)} · By {byDay(offer)} IST
              </b>
              <div className="offerCode">{code(offer)}</div>
              <p>{guidance[offer.state]}</p>
              <GuestUpdates state={offer.state} />
              {offer.bundle ? (
                <a
                  className="primary link"
                  href={groupUrl(groupId, "track=" + trackingCode(offer.bundle))}
                >
                  Track my donation <ArrowUpRight />
                </a>
              ) : ["Pending", "Accepted"].includes(offer.state) ? (
                <>
                  <small>
                    Keep this link private. Anyone with it can cancel before
                    receipt. The visible code alone won’t reopen this page.
                  </small>
                  <div className="actions">
                    <button
                      className="primary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(location.href);
                          tell("Private link copied");
                        } catch {
                          tell("Copy the link in your address bar.");
                        }
                      }}
                    >
                      <Copy />
                      Copy private link
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Cancel this offer?")) submit();
                      }}
                    >
                      Cancel offer
                    </button>
                  </div>
                </>
              ) : null}
              <a className="textLink" href={groupUrl(groupId,"give")}>
                Make another offer
              </a>
            </div>
          )}
          {!id && !all && !failure && <p role="status">Looking for collection points…</p>}
          {!id && all && !points.length && (
            <section className="fieldStack" role="status">
              <h2><Warehouse /> No collection points yet</h2>
              <p>Once a coordinator adds a collection point, you can offer your items here and choose a drop-off day. This page updates automatically.</p>
              <a className="textLink" href={groupUrl(groupId) + "#track"}>Track an earlier donation <ArrowUpRight /></a>
            </section>
          )}
          {!id && points.length > 0 && (
            <form className="fieldStack" onSubmit={submit}>
              <p>
                One item is enough. Choose a collection point and wait for
                confirmation. No sign-in or home address needed.
              </p>
              <div className="giftFields">
                <label>
                  Item
                  <select name="item">
                    {items.map((i) => (
                      <option key={i}>{i}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Quantity
                  <input
                    name="q"
                    required
                    type="number"
                    min="1"
                    max="999"
                    defaultValue="1"
                  />
                </label>
              </div>
              <label>
                Collection point
                <select
                  required
                  value={point}
                  onChange={(e) => {
                    locationRequest.current++;
                    locate("");
                    search("");
                    choose(e.target.value);
                  }}
                >
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {hub?.hours && <small>Opening hours · {hub.hours}</small>}
              <button
                className="textLink"
                type="button"
                onClick={nearest}
              >
                <LocateFixed />
                Find nearest point on this device
              </button>
              <label>
                Or search your area
                <input
                  type="search"
                  value={area}
                  maxLength={80}
                  autoComplete="off"
                  placeholder="Locality, city or PIN code"
                  onChange={(e) => {
                    locationRequest.current++;
                    locate("");
                    search(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (spots[0]) pick(spots[0]);
                  }}
                />
              </label>
              {spots.map((x, i) => (
                <button
                  key={i}
                  type="button"
                  className="textLink"
                  onClick={() => pick(x)}
                >
                  <MapPin />
                  {x.address || x.title}
                </button>
              ))}
              {near && <small role="status">{near}</small>}
              <label>
                Drop-off by end of day · IST
                <select name="day">
                  <option>Today</option>
                  <option>Tomorrow</option>
                </select>
              </label>
              <label className="consent">
                <input name="confirmed" type="checkbox" required />
                The items are clean, dry and usable. I own them or have
                permission to donate them.
              </label>
              <small>
                Found a blanket? Check with the owner or lost property service
                first.
              </small>
              <button className="primary" disabled={busy || !hub}>
                Send offer
              </button>
            </form>
          )}
          {msg && <p role="status">{msg}</p>}
        </div>
        {hub && (
          <aside className="panel fieldStack">
            <h2>
              <Warehouse />
              {hub.name}
            </h2>
            <MiniMap points={[hub]} />
            {hub.retired ? <p>This collection point has retired.</p> : hub.hours && <b>{hub.hours}</b>}
            {demoBoard && (
              <p>These example locations use real streets. Please don’t bring supplies to the demo addresses.</p>
            )}
            <a
              className="link secondary"
              target="_blank"
              rel="noreferrer"
              href={directions([hub])}
            >
              View in Google Maps <ArrowUpRight />
            </a>
          </aside>
        )}
      </main>
    </div>
  );
}
