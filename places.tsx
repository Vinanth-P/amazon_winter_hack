import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronRight, Clock3, Heart, LocateFixed, MapPin, Plus, UserCheck, Warehouse } from "lucide-react";
import type { Point, Spot, Suggestion } from "./location";
import type { Member, Place, ServiceArea } from "./model";
import { MiniMap } from "./street";
import type { Review } from "./people";
import "./places.css";

import { api, baseApi } from "./scope";
const kinds = {
  point: {
    title: "Collection points",
    add: "Add collection point",
    icon: Warehouse,
    intro: "Donors bring items here. Volunteers pick them up for delivery.",
  },
  shelter: {
    title: "Shelters",
    add: "Add shelter",
    icon: Heart,
    intro: "Staff request supplies here and confirm what volunteers deliver.",
  },
};
type Kind = keyof typeof kinds;
type Editor = { kind: Kind; id?: string };
type Props = {
  area?: Pick<ServiceArea, "name" | "radiusKm">;
  points: Place[];
  sites: Place[];
  setup: boolean;
  members: Member[] | null;
  review: Review;
  save: (path: string, data: Record<string, string | Point>, fail: (message: string) => void) => Promise<boolean | void>;
};

export function Address({ choose, prefix = "place" }: { choose: (place: Suggestion) => void; prefix?: string }) {
  const nationwide = prefix === "area";
  const [query, search] = useState("");
  const [results, show] = useState<Suggestion[]>([]);
  const [status, tell] = useState("");
  useEffect(() => {
    const q = query.trim();
    show([]);
    if (q.length < 3) {
      tell("Enter at least 3 characters. Include the city to narrow your search.");
      return;
    }
    tell("Searching…");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch((nationwide ? baseApi : api) + "/places/suggest?" + new URLSearchParams({ q }), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (!res.ok) throw Error();
        const list: Suggestion[] = await res.json();
        if (controller.signal.aborted) return;
        show(list);
        tell(list.length ? "" : "No matches. Try a nearby street or landmark.");
      } catch {
        if (!controller.signal.aborted) tell("Address search is unavailable. Check your connection and try again.");
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, nationwide]);
  return (
    <div>
      <label>
        {nationwide ? "City or address" : "Search address"}
        <input type="search" data-testid={prefix + "-address"} autoComplete="off" maxLength={80} placeholder="City, landmark or PIN code"
          value={query} onChange={(e) => {
            e.currentTarget.setCustomValidity(nationwide && e.target.value.trim() ? "Choose a search result or clear this field." : "");
            search(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (results.length) choose(results[0]);
            }
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              e.currentTarget.setCustomValidity("");
              search("");
            }
          }} />
      </label>
      <small role="status">{status}</small>
      {results.length > 0 && (
        <div className="placeResults" role="group" aria-label="Address matches">
          {results.map((p) => (
            <button key={p.placeId} type="button" data-testid={prefix + "-suggestion"} onClick={() => choose(p)}>
              <MapPin />
              <span>{p.title}{p.address !== p.title && <small>{p.address}</small>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Selection = Suggestion | (Spot & { accuracy: number });

function PlaceLocation({ choose }: { choose: (place: Selection) => void }) {
  const [finding, setFinding] = useState(false);
  const [error, fail] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function locate() {
    if (!navigator.geolocation) return fail("GPS is unavailable. Search for the address instead.");
    const controller = new AbortController();
    pending.current = controller;
    setFinding(true);
    fail("");
    function unavailable(message: string) {
      if (controller.signal.aborted) return;
      setFinding(false);
      fail(message);
    }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (controller.signal.aborted) return;
      if (coords.accuracy > 75)
        return unavailable("GPS is too imprecise. Try outdoors or search for the address.");
      const lat = coords.latitude, lng = coords.longitude;
      try {
        const res = await fetch(api + "/places/reverse?" + new URLSearchParams({ at: lat.toFixed(6) + "," + lng.toFixed(6) }), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!res.ok) throw Error();
        const spot: Spot | null = await res.json();
        if (!spot) throw Error();
        if (!controller.signal.aborted) choose({ ...spot, lat, lng, accuracy: Math.ceil(coords.accuracy) });
      } catch {
        unavailable("Couldn’t confirm this location in India. Search for the address instead.");
      }
    }, () => unavailable("Allow location access or search for the address below."),
    { enableHighAccuracy: true, timeout: 10000 });
  }
  return <>
    <button type="button" className="secondary" data-testid="place-locate" onClick={locate} disabled={finding}>
      <LocateFixed />{finding ? "Finding your position…" : "Use my current location"}
    </button>
    <small>Use GPS only at the site. Amazon Location checks the address. Saving shares the pin with anyone who has the group link.</small>
    {error && <small role="alert" className="error">{error}</small>}
    <Address choose={choose} />
  </>;
}

function Staff({ place, members, review, sites }: Pick<Props, "members" | "review" | "sites"> & { place: Place }) {
  const [sub, select] = useState("");
  const [problem, fail] = useState("");
  const [busy, wait] = useState(false);
  if (!members) return <p role="status">Loading staff accounts…</p>;
  const staff = members.filter((p) => p.site === place.id && p.status === "approved");
  const eligible = members.filter((p) => p.status !== "suspended" && p.role !== "Coordinator" && p.site !== place.id);
  const person = eligible.find((p) => p.sub === sub);
  const current = sites.find((s) => s.id === person?.site);
  async function link(e: FormEvent) {
    e.preventDefault();
    if (!person) return;
    wait(true);
    const error = await review(person, { status: "approved", role: "Shelter", site: place.id });
    fail(error);
    if (!error) select("");
    wait(false);
  }
  return (
    <form className="fieldStack placeStaff" onSubmit={link}>
      <h3>Shelter staff</h3>
      <div aria-live="polite">
        {staff.map((p) => <p key={p.sub}><UserCheck /> {p.name} · {p.email}</p>)}
        {!staff.length && <p>No staff linked. Ask staff to sign up with their email first.</p>}
      </div>
      {!!eligible.length && <>
        <label>
          Staff account
          <select required value={person?.sub ?? ""} disabled={busy} onChange={(e) => { select(e.target.value); fail(""); }}>
            <option value="">Choose an account</option>
            {eligible.map((p) => <option key={p.sub} value={p.sub}>{p.name} · {p.email}</option>)}
          </select>
        </label>
        {person && <small>
          {current ? "This moves staff access from " + current.name + " to " + place.name + "."
            : person.status === "pending" ? "This approves the account as staff for " + place.name + "."
            : person.role === "Volunteer" ? "This changes the volunteer’s role to shelter staff."
            : "They can request supplies and confirm deliveries for " + place.name + "."}
        </small>}
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="secondary" disabled={busy || !person}><UserCheck /> Link staff</button>
      </>}
    </form>
  );
}

function PlaceEditor({ kind, place, setup, save, members, review, sites, close }: Omit<Props, "points"> & {
  kind: Kind;
  place?: Place;
  close: () => void;
}) {
  const [address, choose] = useState<Selection>();
  const [problem, fail] = useState("");
  const [retiring, confirm] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const { icon: Icon, add, intro } = kinds[kind];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const details = { name: String(fields.get("name")).trim(), hours: String(fields.get("hours")).trim() };
    confirm(false);
    fail("");
    if (place) {
      if (await save("/places/" + place.id + "/edit", details, fail)) close();
    } else if (address) {
      const location: Record<string, string | Point> = "placeId" in address
        ? { placeId: address.placeId }
        : { gps: { lat: address.lat, lng: address.lng } };
      if (await save("/places", { ...details, kind, ...location }, fail)) close();
    } else fail("Choose an address from the search results.");
  }
  return (
    <section className="panel placeEditor" data-enter="" onKeyDown={(e) => {
      if (e.key !== "Escape") return;
      if (retiring) confirm(false);
      else if (!setup) close();
    }}>
      <h2><Icon /> {place?.name ?? (kind === "point" ? "Collection point" : "Shelter")}</h2>
      {!place && <p>{intro}</p>}
      <form onSubmit={submit} className="fieldStack">
        {!place && (address ? (
          <>
            <div className="chosenAddress">
              <MapPin /><span>{address.address || address.title}
                {"accuracy" in address && <small>GPS accuracy ±{address.accuracy} m</small>}
              </span>
              <button type="button" className="link" onClick={() => { choose(undefined); fail(""); }}>Change</button>
            </div>
            <MiniMap points={[{ id: "", name: address.title, lat: address.lat, lng: address.lng }]} />
          </>
        ) : <PlaceLocation choose={(p) => { choose(p); fail(""); name.current?.focus(); }} />)}
        <label>
          Place name
          <input name="name" ref={name} defaultValue={place?.name} required maxLength={60} pattern=".*\S.*"
            placeholder={kind === "point" ? "What donors should look for" : "Name used by shelter staff"} />
        </label>
        <label>
          Opening hours
          <input name="hours" defaultValue={place?.hours} required maxLength={100} pattern=".*\S.*"
            placeholder="For example, daily 6 pm to 10 pm" />
        </label>
        {!retiring && problem && <p className="error" role="alert">{problem}</p>}
        <div className="actions">
          {!setup && <button type="button" onClick={close}>Cancel</button>}
          <button className="primary" disabled={!place && !address}>{place ? "Save changes" : add}</button>
        </div>
      </form>
      {place && kind === "shelter" && <Staff place={place} members={members} review={review} sites={sites} />}
      {place && <div className="placeRetire">
        {retiring ? <>
          <p>Retire {place.name}? It will stop accepting new work. Past runs and receipts will stay available.</p>
          {problem && <p className="error" role="alert">{problem}</p>}
          <div className="actions">
            <button onClick={() => { confirm(false); fail(""); }}>Keep place</button>
            <button onClick={async () => {
              if (await save("/places/" + place.id + "/retire", {}, fail)) close();
            }}>Confirm retirement</button>
          </div>
        </> : <button onClick={() => { confirm(true); fail(""); }}>Retire place</button>}
      </div>}
    </section>
  );
}

export default function Places({ points, sites, setup, members, review, save, area }: Props) {
  const [editor, edit] = useState<Editor>();
  const groups = { point: points, shelter: sites };
  const form: Editor | undefined = setup ? { kind: points.length ? "shelter" : "point" } : editor;
  const place = form && groups[form.kind].find((p) => p.id === form.id);
  useEffect(() => { window.scrollTo(0, 0); }, [form?.kind, form?.id]);
  return (
    <div className={form ? "places editing" : "places"}>
      <div className="title">
        <div>
          <h1>{setup ? "Set up your places" : "Places"}</h1>
          {area && <p>{area.name} · {area.radiusKm} km service radius</p>}
          <p>{setup ? "Add a collection point and a shelter to start taking donations and requests."
            : "Manage opening hours and link staff to their shelters."}</p>
        </div>
      </div>
      {setup && <ol className="placeSteps">
        <li aria-current={!points.length ? "step" : undefined}>
          <span>{points.length ? <Check /> : 1}</span>{points[0]?.name ?? "Collection point"}
        </li>
        <li aria-current={points.length ? "step" : undefined}><span>2</span>Shelter</li>
      </ol>}
      {form ? (form.id && !place ? (
        <div role="status">This place is no longer active. <button className="link" onClick={() => edit(undefined)}>Back to places</button></div>
      ) : <PlaceEditor key={form.id ?? form.kind} kind={form.kind} place={place} setup={setup} sites={sites}
        members={members} review={review} save={save} close={() => edit(undefined)} />) : (
        <div className="placeGroups">
          {(["point", "shelter"] as const).map((kind) => {
            const { icon: Icon, title, add } = kinds[kind];
            return (
              <section className="panel" key={kind}>
                <h2><Icon />{title}<span className="count">{groups[kind].length}</span></h2>
                {!groups[kind].length && <p>No active {title.toLowerCase()}.</p>}
                {groups[kind].map((p) => (
                  <button key={p.id} className="placeRow" aria-label={"Edit " + p.name}
                    onClick={() => edit({ kind, id: p.id })}>
                    <span>
                      <b>{p.name}</b>
                      <small><Clock3 /> {p.hours ?? "Hours not set"}</small>
                      {kind === "shelter" && members && <small><UserCheck />
                        {members.filter((m) => m.site === p.id && m.status === "approved").map((m) => m.name).join(", ") || "No staff linked"}
                      </small>}
                    </span>
                    <span className="link">Edit <ChevronRight /></span>
                  </button>
                ))}
                <button className="secondary" onClick={() => edit({ kind })}><Plus /> {add}</button>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
