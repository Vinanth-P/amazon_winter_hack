import { type ReactNode } from "react";
import { ArrowUpRight, Bike, Check, CirclePause, CirclePlay, HandHeart, MapPin, MapPinned, PackageOpen, History, Warehouse, Route, Navigation } from "lucide-react";
import { Emblem } from "./art";
import { directions } from "./roads";
import { type Place } from "./model";
import { hindi } from "./volunteer";

export function RiderBar({page, hi, practice, display, active, controls, navigate, profile, history}: {
  page: number; hi: boolean; practice: boolean; display: string; active: number;
  controls: ReactNode; navigate: (page: number) => void; profile: () => void; history: () => void;
}) {
  const label = (x: string) => hi ? hindi(x) : x;
  const tabs = [
    {name:"Pickups", icon:MapPinned, id:0},
    {name:"My runs", icon:Route, id:2},
    {name:"Inventory", icon:Warehouse, id:1},
    {name:"Shelters", icon:HandHeart, id:3}
  ];
  return <div className="riderBar">
    <button className="riderBrand" onClick={() => navigate(0)}><Emblem />
      <span>Blanket Run<small>{practice ? hi ? "दिल्ली · अभ्यास" : "Delhi · Practice" : hi ? "दिल्ली · स्वयंसेवक" : "Delhi · Volunteer"}</small></span>
    </button>
    <div className="riderTabs" role="navigation" aria-label={label("Workspace")}>
      {tabs.map(({name, icon: Icon, id}) => (
        <button key={name} aria-current={page===id ? "page" : undefined} onClick={() => navigate(id)}>
          <Icon />{label(name)}{id===2 && active>0 && <i aria-hidden="true">{active}</i>}
        </button>
      ))}
      <button onClick={history}><History />{label("Activity")}</button>
    </div>
    <div className="riderControls">
      {controls}
      <button className="profile" onClick={profile} aria-label={label(practice ? "Switch role" : "Account")}>
        <span className="avatar">{display[0]}</span><strong>{display}</strong>
      </button>
    </div>
  </div>;
}

export function OfferStops({hub, drops, hi = false}: {
  hub: Place; drops: {place: Place; q: number}[]; hi?: boolean;
}) {
  return <ol className="offerStops">
    <li><i><Warehouse /></i>
      <div><small>{hi ? "यहाँ से सामान लें" : "Pick up"}</small><strong>{hi ? hindi(hub.name) : hub.name}</strong>
        {hub.hours && <small>{hub.hours}</small>}</div>
    </li>
    {drops.map(({place, q}, i) => <li key={place.id}>
      <i><MapPin /></i>
      <div><small>{hi ? "यहाँ पहुँचाएँ" : "Drop off"}{drops.length > 1 && " " + (i+1)}</small>
        <strong>{hi ? hindi(place.name) : place.name}</strong>
        {place.hours && <small>{place.hours}</small>}</div>
      {drops.length > 1 && <b>× {q}</b>}
    </li>)}
  </ol>;
}

export function PickupOffer({hub, drops, onClaim, onPreview, selected, hi, urgent, quantity, icon}: {
  hub: Place; drops: {place: Place; q: number}[]; onClaim?: () => void; onPreview: () => void;
  selected: boolean; hi: boolean; urgent: boolean; quantity: string; icon: ReactNode;
}) {
  return <section className="card rideOffer" data-selected={selected}>
    <div className="offerTop">
      <h3>{icon}{quantity}</h3>
      {urgent && <span className="hot">{hi ? "तत्काल" : "Urgent"}</span>}
    </div>
    <OfferStops hub={hub} drops={drops} hi={hi} />
    <div className="offerLinks">
      <button aria-pressed={selected} onClick={onPreview}><MapPinned />
        {selected ? (hi ? "नक्शे पर है" : "On map") : (hi ? "नक्शा देखें" : "Show on map")}
      </button>
      <a href={directions(drops.map(d => d.place),hub)} target="_blank" rel="noreferrer">
        <Navigation /> Google Maps <ArrowUpRight />
      </a>
    </div>
    {onClaim && <button className="primary" onClick={onClaim}>
      <Bike />{drops.length > 1 ? (hi ? drops.length + " पड़ाव बुक करें" : "Claim " + drops.length + " stops") : (hi ? hindi("Claim pickup") : "Claim pickup")}
    </button>}
  </section>;
}

export function Availability({paused, change, hi}: {paused:boolean; change:()=>void; hi:boolean}) {
  return <button className="availability" aria-pressed={paused} onClick={change}>
    {paused ? <CirclePlay/> : <CirclePause/>}
    {paused ? (hi ? "पिकअप देखें" : "Resume") : (hi ? "रोकें" : "Pause")}
  </button>;
}

export function RiderEmpty({paused, hi, setup, resume}: {paused:boolean; hi:boolean; setup:boolean; resume:()=>void}) {
  return <section className="riderEmpty">
    {paused ? <CirclePause /> : <PackageOpen />}
    <h2>{paused ? (hi ? "नए पिकअप रुके हैं" : "Pickups paused") : (hi ? "अभी कोई पिकअप नहीं" : "No pickups right now")}</h2>
    <p>{paused ? hi ? "आपकी जारी यात्राएँ जारी रहेंगी।" : "You can still finish your active deliveries."
      : setup ? hi ? "समन्वयक संग्रह केंद्र और आश्रय जोड़ रहे हैं। दान और माँग मिलते ही पिकअप यहाँ दिखेंगे।" : "Your coordinator is setting up collection points and shelters. Pickups will appear here when donations match requests."
      : hi ? "दान और माँग मिलते ही पिकअप यहाँ दिखेंगे।" : "Pickups will appear here when donations match shelter requests."}</p>
    {paused && <button className="primary" onClick={resume}><Check />{hi ? "पिकअप फिर शुरू करें" : "Resume pickups"}</button>}
  </section>;
}
