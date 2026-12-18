import { useState } from "react";
import { Check, Clock3, MapPin, Navigation, Warehouse } from "lucide-react";
import { get, type Board, type Run } from "./model";
import { directions, routeStops } from "./roads";
import { hindi } from "./volunteer";

export function TripStops({ board, run, hi, practice, deadline, act, current, select, visitShelter }: {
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
      {target && !run.arrivedAtNeed && (
        <div className="tripMaps">
        <a className="tripNavigate" href={practice && !reserved ? directions([target], routeStops(board, run).start) : directions([target])} target="_blank" rel="noreferrer">
          <Navigation /> Google Maps · {reserved ? (hi ? "संग्रह केंद्र" : "Pickup") : (hi ? "आश्रय" : "Drop-off")}
        </a>
        </div>
      )}
      {reserved ? (
        <button className="primary" onClick={() => act("pickup")}>{label("Confirm pickup")}</button>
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
      ) : current && (
        <button className="primary" onClick={() => act("arrive", {need: current})}>
          {hi ? "मैं आश्रय पहुँच गया हूँ" : "I’ve arrived at the shelter"}
        </button>
      )}
    </div>
  );
}
