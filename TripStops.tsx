import { native } from "./android";
import { useState } from "react";
import { Check, Clock3, MapPin, MapPinCheck, Navigation, Warehouse } from "lucide-react";
import { get, type Board, type Run } from "./model";
import { quantityText } from "./journey";
import { directions, routeStops } from "./roads";
import { hindi, hindiEvent } from "./volunteer";
import type { Live } from "./RideMap";

function StreetHandoff({ hi, quantity, hub, arrived, confirm }: {
  hi: boolean;
  quantity: string;
  hub: string;
  arrived: boolean;
  confirm: (action: "deliver" | "nobody") => void;
}) {
  const [intent, choose] = useState<"deliver" | "nobody">();
  if (!intent) return (
    <div className="fieldStack">
      {arrived && <strong role="status">{hi ? "आप रिपोर्ट की गई जगह के पास हैं" : "You’re near the reported spot"}</strong>}
      <p>{hi ? "जगह अनुमानित है। सामान देने के बाद ही पुष्टि करें।" : "This location is approximate. Confirm only what you actually handed over."}</p>
      <button className="primary" onClick={() => choose("deliver")}>
        {hi ? quantity + " सौंपें" : "Hand over " + quantity}
      </button>
      <button className="secondary" onClick={() => choose("nobody")}>
        {hi ? "यहाँ कोई नहीं है" : "Nobody here"}
      </button>
    </div>
  );
  const back = intent === "nobody";
  return (
    <div className="fieldStack">
      <strong>{back ? (hi ? `${hub} पर ${quantity} वापस करें` : `Return ${quantity} to ${hub}`)
        : (hi ? `क्या आपने ${quantity} सौंप दिए?` : `Did you hand over ${quantity}?`)}</strong>
      <p>{back
        ? (hi ? "केंद्र में सामान लौटाने के बाद ही पुष्टि करें। इससे रिपोर्ट बंद हो जाएगी।" : "Confirm once the items are back at the collection point. This closes the report.")
        : (hi ? "पुष्टि करने पर दानकर्ता को रसीद दिखेगी।" : "The donor will see the delivery receipt.")}</p>
      <button className="primary" onClick={() => confirm(intent)}>
        {back ? (hi ? "वापसी की पुष्टि करें" : "Confirm return to stock") : (hi ? "सौंपने की पुष्टि करें" : "Confirm handoff")}
      </button>
      <button className="link" onClick={() => choose(undefined)}>{hi ? "रद्द करें" : "Cancel"}</button>
    </div>
  );
}

export function TripStops({ board, run, hi, practice, deadline, act, current, select, visitShelter, arrived, gps }: {
  gps?: Pick<Live, "active" | "toggle" | "dot" | "gps">;
  arrived?: boolean;
  visitShelter?: () => void;
  current?: string;
  select: (id: string) => void;
  board: Board;
  run: Run;
  hi: boolean;
  practice: boolean;
  deadline: string;
  act: (action: string, extra?: { need: string }) => void;
}) {
  const bundle = get(board.bundles, run.b);
  const hub = get(board.points, bundle.point);
  const reserved = bundle.state === "Reserved";
  const [releasing, setReleasing] = useState(false);
  const stops = Object.keys(run.alloc).sort((a,b) => Number(b === current) - Number(a === current));
  const site = (id: string) => get(board.sites, get(board.needs, id).site);
  const target = reserved ? hub : current ? site(current) : undefined;
  const label = (name: string) => hi ? hindi(name) : name;

  return (
    <div className="tripSteps">
      {reserved && (
        <div className="tripReservation">
          <span className="tripDeadline"><Clock3 />{hi ? `${deadline} IST तक` : `Collect by ${deadline} IST`}</span>
          <button className="link" aria-expanded={releasing} onClick={() => setReleasing(!releasing)}>
            {label(releasing ? "Keep claim" : "Release claim")}
          </button>
          {releasing && (
            <div className="releaseConfirm">
              <p>{hi ? "इस पिकअप को दूसरे स्वयंसेवकों के लिए उपलब्ध करें?" : "Make this pickup available to other volunteers?"}</p>
              <button className="secondary" onClick={() => {
                setReleasing(false);
                act("release");
              }}>{label("Confirm release")}</button>
            </div>
          )}
        </div>
      )}
      <ol>
        <li className={reserved ? "current" : "complete"}>
          <i>{reserved ? <Warehouse /> : <Check />}</i>
          <div>
            <small>{reserved ? (hi ? "यहाँ से सामान लें" : "Pick up at") : (hi ? "सामान ले लिया" : "Collected")}</small>
            <strong>{label(hub.name)}</strong>
          </div>
        </li>
        {run.drops.map((drop, i) => (
          <li key={i} className="complete">
            <i><Check /></i>
            <div><small>{hi ? drop.q + " प्राप्त" : drop.q + " received"}</small><strong>{label(drop.name)}</strong></div>
            <b>{drop.q}</b>
          </li>
        ))}
        {stops.map(id => {
          const active = !reserved && id === current;
          return (
            <li key={id} className={active ? "current" : ""}>
              <i><MapPin /></i>
              <div>
                <small>{active ? (hi ? "यहाँ पहुँचाएँ" : "Drop off at") : (hi ? "डिलीवरी" : "Drop-off")}</small>
                <strong>{label(site(id).name)}</strong>
                {active && site(id).kind === "street" && site(id).note && <p className="break-words">{site(id).note}</p>}
              </div>
              <b>{run.alloc[id]}</b>
              {!reserved && !active && !run.arrivedAtNeed && (
                <button className="link chooseStop" onClick={() => select(id)}>
                  {hi ? "पहले यहाँ जाएँ" : "Go here first"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {target && !run.arrivedAtNeed && !(arrived && current) && (
        <div className="tripMaps">
          {gps && !gps.active && <>
            <button className="tripNavigate" onClick={gps.toggle}>
              <Navigation /> {hi ? "यहीं GPS चालू करें" : "Start GPS in Blanket Run"}
            </button>
            <small>{hi ? "समन्वयक और गंतव्य आश्रय आपकी लोकेशन देख सकते हैं।" : "Your coordinator and destination shelter can see your location."}</small>
          </>}
          {gps?.active && <small role="status">{gps.gps === "on" && gps.dot
            ? (hi ? "GPS चालू है · यह स्क्रीन खुली रखें" : "GPS active · Keep this screen open")
            : (hi ? "नक्शे पर GPS की स्थिति देखें" : "Check GPS status on the map")}</small>}
          <details>
          <summary>{hi ? "बाहरी नेविगेशन" : "External navigation"}</summary>
          <a className="tripNavigate" href={practice && !reserved ? directions([target], routeStops(board, run).start) : directions([target])} target="_blank" rel="noreferrer">
            <Navigation /> {hi ? "Google Maps में रास्ता देखें" : "Navigate in Google Maps"}
          </a>
          {!practice && <small>{hi ? "Google Maps में लोकेशन साझा करना रुक जाता है और लौटने पर फिर शुरू होता है।" : "Sharing pauses in Google Maps and resumes when you come back."}</small>}
          </details>
        </div>
      )}
      {reserved ? (
        <>
          {!practice && <small>{hi
            ? native ? "पुष्टि के बाद स्क्रीन लॉक होने पर भी आपकी जगह समन्वयक और संबंधित आश्रय को दिखेगी। GPS कभी भी रोकें।" : "पुष्टि के बाद ऐप खुला रहने पर GPS आपकी जगह समन्वयक और संबंधित आश्रय को दिखाएगा। आप इसे रोक सकते हैं।"
            : native ? "Confirming starts GPS, even with the screen locked. Your coordinator and assigned shelters see your location until you stop GPS or finish delivery." : "Confirming starts GPS while the app is visible. Your coordinator and assigned shelters can see your location. You can stop GPS anytime."}</small>}
          <button className="primary" onClick={() => act("pickup")}>{label("Confirm pickup")}</button>
        </>
      ) : current && site(current).kind === "street" ? (
        <StreetHandoff key={run.id + current + ":" + run.alloc[current]} hi={hi}
          quantity={hi ? hindiEvent(quantityText(run.alloc[current], bundle.item)) : quantityText(run.alloc[current], bundle.item)}
          hub={label(hub.name)} arrived={!!arrived} confirm={action => act(action, { need: current })} />
      ) : run.arrivedAtNeed && current ? (
        <div className="waitingReceipt" role="status">
          <Clock3 />
          <div>
            <strong>{hi ? "आश्रय की पुष्टि बाकी है" : "Waiting for shelter confirmation"}</strong>
            <p>{hi ? `${label(site(current).name)} से ${run.alloc[current]} वस्तुओं की पुष्टि करवाएँ।` : `Ask ${site(current).name} to confirm receipt of ${run.alloc[current]} items.`}</p>
            {visitShelter && <button className="primary mt-3" onClick={visitShelter}>
              {hi ? "अभ्यास · आश्रय खोलें" : "Practice · Open shelter"}
            </button>}
            <button className="link" onClick={() => act("leave")}>{hi ? "आगमन रद्द करें" : "Undo arrival"}</button>
          </div>
        </div>
      ) : current && arrived ? (
        <div className="arrivedHere" role="status">
          <MapPinCheck />
          <strong>{hi ? `आप ${label(site(current).name)} पहुँच गए` : `You’ve arrived at ${site(current).name}`}</strong>
          <button className="primary" onClick={() => act("arrive", {need: current})}>
            {hi ? hindiEvent(quantityText(run.alloc[current], bundle.item)) + " सौंपें" : "Hand over " + quantityText(run.alloc[current], bundle.item)}
          </button>
        </div>
      ) : current && (
        <button className="primary" onClick={() => act("arrive", {need: current})}>
          {hi ? "मैं आश्रय पहुँच गया हूँ" : "I’ve arrived at the shelter"}
        </button>
      )}
    </div>
  );
}
