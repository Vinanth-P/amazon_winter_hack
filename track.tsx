// Public donation tracking, and the receipt a coordinator hands to a donor.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import {
  Brand,
  Journey,
  sampleCode,
  TrackForm,
  useThemeButton,
  when,
} from "./parts";
import { findByCode, quantityText, status, trackingCode } from "./journey";
import { get, type Board } from "./model";

const api = import.meta.env.VITE_API || "/api";

export const trackingLink = (code: string) =>
  location.origin + location.pathname + "?track=" + code;

/** Shown to the coordinator after a donation is logged. */
export function DonationReceipt({ s, id }: { s: Board; id: string }) {
  const bundle = s.bundles.find((b) => b.id === id);
  const code = trackingCode(id),
    link = trackingLink(code);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    QRCode.toDataURL(link, {
      margin: 1,
      width: 360,
      color: { dark: "#1c2434", light: "#f3e7d3" },
    })
      .then(setQr)
      .catch(() => setQr(""));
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

/** The donor's page: where the items are now and how they got there. */
export function Tracker({ code }: { code: string }) {
  // undefined: loading; null: the board can't be reached.
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [checked, setChecked] = useState(0);
  const theme = useThemeButton();
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(api + "/board", { signal: AbortSignal.timeout(5000) })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((b: Board) => {
          if (!live) return;
          setBoard(b);
          setChecked(Date.now());
        })
        .catch(() => live && setBoard((old) => old ?? null));
    load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  const bundle = board ? findByCode(board, code) : undefined;
  useEffect(() => {
    document.title = bundle
      ? "Donation " + trackingCode(bundle.id) + " · Blanket Run"
      : "Track a donation · Blanket Run";
  }, [bundle?.id]);

  return (
    <div className="land">
      <div className="landBar" role="banner">
        <Brand />
        <nav className="landNav" aria-label="Blanket Run">
          {theme}
          <a className="primary" href="./?signin">
            Sign in
          </a>
        </nav>
      </div>
      <main className="trackPage">
        {board === undefined ? (
          <p className="lede">Looking up {code.toUpperCase()}…</p>
        ) : !bundle ? (
          board === null ? (
            <>
              <h1>Can’t reach the board right now</h1>
              <p className="lede">
                This page tries again every few seconds. Check your connection.
              </p>
            </>
          ) : (
            <>
              <h1>No donation found for that code.</h1>
              <p className="lede">
                Check the code on your receipt. Codes have eight letters and
                numbers, like {sampleCode}.
              </p>
            </>
          )
        ) : (
          <>
            <h1>{status(board!, bundle)}</h1>
            <p className="lede">
              {quantityText(bundle.q, bundle.item)} donated at{" "}
              {get(board!.points, bundle.point).name}
              {bundle.time ? " on " + when(bundle.time, true) : ""}.{" "}
              <span className="checked">
                <i /> Live · checked {when(checked)}
              </span>
            </p>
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
