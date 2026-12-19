// Public donation tracking, and the receipt a coordinator hands to a donor.
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, Heart, Warehouse } from "lucide-react";
import {
  Brand,
  GuestUpdates,
  Journey,
  sampleCode,
  TrackForm,
  useThemeButton,
  when,
} from "./parts";
import { family, findByCode, quantityText, status, trackingCode } from "./journey";
import { droppedAt, get, type Board, type Place } from "./model";
import { MapView } from "./street";
import type { Line, Pin } from "./map-view";

import { api, groupId, groupUrl } from "./scope";
import { poll } from "./poll";

export const trackingLink = (code: string) =>
  groupUrl(groupId, "track=" + code);

/** Shown to the coordinator after a donation is logged. */
export function DonationReceipt({ s, id }: { s: Board; id: string }) {
  const bundle = s.bundles.find((b) => b.id === id);
  const code = trackingCode(id),
    link = trackingLink(code);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    let live = true;
    import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(link, {
          margin: 1,
          width: 360,
          color: { dark: "#1c2434", light: "#f3e7d3" },
        }),
      )
      .then((url) => live && setQr(url))
      .catch(() => live && setQr(""));
    return () => {
      live = false;
    };
  }, [link]);
  if (!bundle) return <p>Loading the receipt…</p>;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Copied");
    } catch {
      setCopied("Select the link below to copy it");
    }
  }
  return (
    <div className="receipt">
      <p className="mb-4">
        Give this code to the donor. They can follow the donation to the
        shelter that receives it, without signing in.
      </p>
      <div className="ticket flat">
        <div className="ticketHead">
          <span>Donation receipt</span>
          <span>{bundle.time ? when(bundle.time, true) : ""}</span>
        </div>
        <p className="code">{code}</p>
        <p className="what">
          {quantityText(bundle.q, bundle.item)} at{" "}
          {get(s.points, bundle.point).name}
        </p>
        {qr && (
          <img
            className="qr"
            src={qr}
            alt="QR code for the tracking link"
            width={180}
            height={180}
          />
        )}
      </div>
      <div className="actions mt-4">
        <button type="button" onClick={copy}>
          {copied === "Copied" ? <Check /> : <Copy />}
          {copied === "Copied" ? "Copied" : "Copy link"}
        </button>
        <a className="link" href={link} target="_blank" rel="noopener">
          Open tracking page <ArrowUpRight />
        </a>
      </div>
      <p className="linkText">
        {copied && copied !== "Copied" ? copied + ": " : ""}
        {link}
      </p>
    </div>
  );
}

function stagesOf(board: Board, bundleId: string) {
  const b = get(board.bundles, bundleId);
  const fam = family(board, b);
  const logs = fam.runs.flatMap((r) => r.log ?? []);
  const earliest = (what: string) => {
    const times = logs.filter((e) => e.what === what).map((e) => e.time);
    return times.length ? Math.min(...times) : undefined;
  };
  const dropTimes = fam.runs.flatMap((r) => r.drops.map((d) => d.time));
  const allDelivered =
    dropTimes.length > 0 &&
    !fam.runs.some((r) => r.left > 0) &&
    !fam.members.some((m) => m.state === "Reserved" || m.state === "In transit");
  const donatedAt = fam.root.time;
  const claimedAt = earliest("claim");
  const collectedAt = earliest("pickup");
  const deliveredAt = allDelivered ? Math.max(...dropTimes) : undefined;
  const moving = fam.runs.find(
    (r) => r.left > 0 && get(board.bundles, r.b).state === "In transit",
  );
  const origin = board.points.find((p) => p.id === fam.root.point);
  let dest: Place | undefined;
  if (moving) {
    const nid = Object.keys(moving.alloc)[0];
    if (nid) {
      const need = board.needs.find((n) => n.id === nid);
      if (need) dest = board.sites.find((p) => p.id === need.site && p.kind !== "street");
    }
  }
  if (!dest) {
    const latestDrop = fam.runs
      .flatMap((r) => r.drops)
      .sort((a, b) => b.time - a.time)[0];
    if (latestDrop)
      dest = board.sites.find((p) => p.kind !== "street" && droppedAt(latestDrop, p));
  }
  if (!dest && fam.runs.length) {
    const nid = Object.keys(fam.runs[0].alloc)[0];
    const need = nid ? board.needs.find((n) => n.id === nid) : undefined;
    if (need) dest = board.sites.find((p) => p.id === need.site && p.kind !== "street");
  }
  const stages = [
    { label: "Donated", time: donatedAt, done: true },
    {
      label: "Claimed",
      time: claimedAt,
      done: Boolean(claimedAt || collectedAt || deliveredAt),
    },
    {
      label: "Collected",
      time: collectedAt,
      done: Boolean(collectedAt || deliveredAt),
    },
    { label: "Delivered", time: deliveredAt, done: allDelivered },
  ];
  return { stages, origin, dest, inTransit: Boolean(moving) };
}

/** The donor's page: where the items are now and how they got there. */
export function Tracker({ code }: { code: string }) {
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [notFound, setNotFound] = useState(false);
  const [throttled, setThrottled] = useState(false);
  const [checked, setChecked] = useState(0);
  const lastRev = useRef<number | undefined>(undefined);
  const lastPos = useRef<string | undefined>(undefined);
  const theme = useThemeButton();
  useEffect(() => {
    let live = true;
    lastRev.current = undefined;
    lastPos.current = undefined;
    setBoard(undefined);
    setNotFound(false);
    setThrottled(false);
    const load = async (): Promise<void | false> => {
      try {
        const qs = new URLSearchParams();
        if (lastRev.current !== undefined) qs.set("rev", String(lastRev.current));
        if (lastPos.current !== undefined) qs.set("pos", lastPos.current);
        const q = qs.toString() ? "?" + qs.toString() : "";
        const r = await fetch(
          api + "/track/" + encodeURIComponent(code) + q,
          { signal: AbortSignal.timeout(5000) },
        );
        if (!live) return;
        if (r.status === 404) {
          lastRev.current = undefined;
          lastPos.current = undefined;
          setNotFound(true);
          setThrottled(false);
          setBoard(null);
          return;
        }
        if (r.status === 429 || r.status === 503) {
          setThrottled(true);
          setBoard((old) => old ?? null);
          return false;
        }
        if (!r.ok) throw Error();
        const b: Board | { rev: number; same: true } = await r.json();
        if (!live) return;
        lastRev.current = b.rev;
        setNotFound(false);
        setThrottled(false);
        if (!("same" in b)) {
          lastPos.current = b.tracking?.at ? String(b.tracking.at) : "";
          setBoard(b);
        }
        setChecked(Date.now());
      } catch {
        if (!live) return;
        setThrottled(false);
        setBoard((old) => old ?? null);
        return false;
      }
    };
    const timer = poll(load, 3000);
    return () => {
      live = false;
      timer.stop();
    };
  }, [code]);
  const bundle = board ? findByCode(board, code) : undefined;
  useEffect(() => {
    document.title = bundle
      ? "Donation " + trackingCode(bundle.id) + " · Blanket Run"
      : "Track a donation · Blanket Run";
  }, [bundle?.id]);

  const info = board && bundle ? stagesOf(board, bundle.id) : undefined;
  const tracking = board?.tracking;
  const mapPins: Pin[] = [];
  const mapLines: Line[] = [];
  if (info?.origin && info.dest) {
    const { origin, dest, inTransit } = info;
    mapPins.push(
      {
        lat: origin.lat,
        lng: origin.lng,
        label: origin.name,
        className: "pin hub",
        body: <Warehouse size={16} />,
      },
      {
        lat: dest.lat,
        lng: dest.lng,
        label: dest.name,
        className: "pin home",
        body: <Heart size={16} fill="currentColor" />,
      },
    );
    if (inTransit && tracking) {
      const f = Math.max(0, Math.min(1, tracking.pct / 100));
      const mid: [number, number] = [
        origin.lat + (dest.lat - origin.lat) * f,
        origin.lng + (dest.lng - origin.lng) * f,
      ];
      mapLines.push(
        {
          path: [[origin.lat, origin.lng], [dest.lat, dest.lng]],
          color: "--link",
          width: 4,
          dash: true,
        },
        {
          path: [[origin.lat, origin.lng], mid],
          color: "--route",
          casing: "--casing",
          width: 5,
        },
      );
      mapPins.push({
        lat: mid[0],
        lng: mid[1],
        label: tracking.pct + "% along route",
        className: "progressPin",
        body: <span>{tracking.pct}%</span>,
      });
    } else {
      mapLines.push({
        path: [[origin.lat, origin.lng], [dest.lat, dest.lng]],
        color: "--route",
        casing: "--casing",
        width: 5,
        dash: !inTransit,
      });
    }
  }

  return (
    <div className="land">
      <div className="landBar" role="banner">
        <Brand />
        <nav className="landNav" aria-label="Blanket Run">
          {theme}
          <a className="primary" href={groupUrl(groupId,"signin")}>
            Sign in
          </a>
        </nav>
      </div>
      <main className="trackPage">
        {board === undefined ? (
          <p className="lede">Looking up {code.toUpperCase()}…</p>
        ) : notFound || (board && !bundle) ? (
          <>
            <h1>No donation found for that code.</h1>
            <p className="lede">
              Check the code on your receipt. Codes have eight letters and
              numbers, like {sampleCode}.
            </p>
          </>
        ) : !bundle ? (
          throttled ? (
            <>
              <h1>Busy, retrying</h1>
              <p className="lede">
                This page tries again every few seconds.
              </p>
            </>
          ) : (
            <>
              <h1>Can’t reach the board right now</h1>
              <p className="lede">
                This page tries again every few seconds. Check your connection.
              </p>
            </>
          )
        ) : (
          <>
            <h1>{status(board!, bundle)}</h1>
            <GuestUpdates state={info?.stages.filter(stage => stage.done).at(-1)?.label ?? "Donated"} />
            <p className="lede">
              {quantityText(bundle.q, bundle.item)} donated at{" "}
              {get(board!.points, bundle.point).name}
              {bundle.time ? " on " + when(bundle.time, true) : ""}.{" "}
              <span className="checked">
                <i />{" "}
                {throttled
                  ? "Busy, retrying"
                  : "Live · checked " + when(checked)}
              </span>
            </p>
            {info && (
              <ol className="trackStages" aria-label="Delivery stages">
                {info.stages.map((st) => (
                  <li key={st.label} className={st.done ? "done" : ""}>
                    <b>{st.label}</b>
                    {st.time ? <time>{when(st.time)}</time> : <time>—</time>}
                  </li>
                ))}
              </ol>
            )}
            {info?.origin && info.dest && (
              <section className="panel trackMapCard">
                {info.inTransit && tracking && (
                  <div className="trackEta" role="status">
                    <strong>
                      {tracking.minutes !== undefined
                        ? tracking.minutes < 1
                          ? "Arriving soon"
                          : "ETA ~" + tracking.minutes + " min"
                        : "On the way"}
                    </strong>
                    <span>
                      {tracking.pct}% along route
                      {tracking.stop ? " · " + tracking.stop : ""}
                    </span>
                    <progress
                      max={100}
                      value={tracking.pct}
                      aria-label="Delivery progress"
                    />
                  </div>
                )}
                <div className="streetMap">
                  <MapView
                    label="Donation route map"
                    pins={mapPins}
                    lines={mapLines}
                    fit={[
                      [info.origin.lat, info.origin.lng],
                      [info.dest.lat, info.dest.lng],
                    ]}
                    pad={34}
                  />
                </div>
              </section>
            )}
            <div className="ticket">
              <div className="ticketHead">
                <span>Donation receipt</span>
              </div>
              <p className="code">{trackingCode(bundle.id)}</p>
              <p className="what">
                {quantityText(bundle.q, bundle.item)} from{" "}
                {get(board!.points, bundle.point).name}
              </p>
              <div className="perf" aria-hidden="true" />
              <Journey s={board!} bundle={bundle} />
            </div>
            <p className="privacy">
              Volunteers are shown as “a volunteer” to protect their privacy.
            </p>
          </>
        )}
        <TrackForm label="Track another donation" />
      </main>
    </div>
  );
}
