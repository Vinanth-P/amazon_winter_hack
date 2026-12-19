import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  Clock3,
  Columns3,
  Crosshair,
  HandHeart,
  Heart,
  House,
  LayoutGrid,
  MapPin,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Radio,
  Route,
  Truck,
  Warehouse,
  X,
} from "lucide-react";
import { counts, get, incoming, items, seed, sum, type Board } from "./model";
import { MapView } from "./street";
import type { Keys } from "./map-view";
import { Drawing, Skyline } from "./art";
import "@fontsource-variable/manrope";
import "./coordinatorStyles.css";

const designs = [
  {
    id: "field",
    name: "Fieldwork",
    description: "Editorial layout · warm paper and forest green",
  },
  {
    id: "night",
    name: "Night Shift",
    description: "Map-first dispatch · charcoal and amber",
  },
  {
    id: "kind",
    name: "Kindred",
    description: "Illustrated dashboard · coral and soft pastels",
  },
] as const;
type Design = (typeof designs)[number]["id"];
type View = Design | "compare";
const viewFromURL = (): View => {
  const id = new URLSearchParams(location.search).get("styles");
  return id === "compare"
    ? id
    : (designs.find((d) => d.id === id)?.id ?? "field");
};
const statuses = ["Available", "Reserved", "In transit", "Delivered"];
const icons = [Package, Clock3, Truck, CircleCheck];
const tabs = ["Overview", "Inventory", "Runs", "Shelters"] as const;
const tabIcons = [LayoutGrid, Package, Route, HandHeart];
const eventIcons: Record<string, typeof Truck> = {
  claim: Clock3,
  donation: PackagePlus,
  pickup: Truck,
  request: House,
  deliver: CheckCheck,
};
const time = Date.now();
const date = new Date(time).toLocaleDateString("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Asia/Kolkata",
});
function quantity(q: number, item: string) {
  const [name, size] = item.split(" · ");
  return [q + " " + (q === 1 ? name.slice(0, -1) : name).toLowerCase(), size]
    .filter(Boolean)
    .join(" · ");
}

export function CoordinatorStyles() {
  const [view, setView] = useState<View>(viewFromURL);
  const [data, setData] = useState(seed);
  useEffect(() => {
    document.title = "Coordinator previews · Blanket Run";
    const back = () => setView(viewFromURL());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  function show(v: View) {
    if (v !== view) history.pushState(null, "", "?styles=" + v);
    setView(v);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  return (
    <div className="cs-lab">
      <div
        className="cs-tools"
        role="navigation"
        aria-label="Coordinator previews"
      >
        <span>Coordinator preview</span>
        <div>
          {designs.map((d) => (
            <button
              key={d.id}
              onClick={() => show(d.id)}
              aria-pressed={view === d.id}
            >
              <i className={"cs-dot cs-" + d.id} />
              {d.name}
            </button>
          ))}
          <button
            onClick={() => show("compare")}
            aria-pressed={view === "compare"}
          >
            <Columns3 />
            Compare
          </button>
        </div>
        <a href="/" aria-label="Exit preview" title="Exit preview">
          <X />
        </a>
      </div>
      {view === "compare" ? (
        <div className="cs-gallery">
          <h1>Coordinator dashboard</h1>
          <p>
            Same Delhi dispatch data in all three designs. Select a preview to
            try it at full size.
          </p>
          <div>
            {designs.map((d) => (
              <div className="cs-choice" key={d.id}>
                <button onClick={() => show(d.id)}>
                  <i className={"cs-dot cs-" + d.id} />
                  {d.name}
                  <ArrowUpRight />
                </button>
                <p>{d.description}</p>
                <Miniature>
                  <Dashboard design={d.id} data={data} setData={setData} />
                </Miniature>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Dashboard key={view} design={view} data={data} setData={setData} />
      )}
    </div>
  );
}

function Miniature({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const child = el.firstElementChild as HTMLElement;
    const resize = new ResizeObserver(() => {
      const scale = el.clientWidth / 1280;
      child.style.transform = "scale(" + scale + ")";
      el.style.height = child.offsetHeight * scale + "px";
    });
    resize.observe(el);
    resize.observe(child);
    return () => resize.disconnect();
  }, []);
  return (
    <div className="cs-mini" ref={box}>
      <div inert>{children}</div>
    </div>
  );
}

function Network({
  data,
  open,
}: {
  data: Board;
  open: (name: string) => void;
}) {
  const map = useRef<Keys>(null);
  const pins = [...data.points, ...data.sites].map(p => {
    const hub = data.points.includes(p);
    const urgent = data.needs.some(n => n.urgent && n.site === p.id);
    return { lat: p.lat, lng: p.lng, label: p.name,
      className: "cs-pin " + (hub ? "cs-hub" : urgent ? "cs-urgent" : "cs-home"),
      body: hub ? <Warehouse /> : <House />, onClick: () => open(p.name) };
  });
  return (
    <div className="cs-network">
      <MapView ref={map} pins={pins} className="cs-map" label="Collection points and shelters in Delhi" />
      <div className="cs-zoom">
        <button aria-label="Zoom in" onClick={() => map.current?.zoom(1)}><Plus /></button>
        <button aria-label="Zoom out" onClick={() => map.current?.zoom(-1)}><Minus /></button>
        <button aria-label="Fit all locations" onClick={() => map.current?.fit()}><Crosshair /></button>
      </div>
      <div className="cs-key">
        <span>
          <i />
          {data.points.length} hubs
        </span>
        <span>
          <i />
          {data.sites.length} shelters
        </span>
        <span>
          <i />
          Urgent
        </span>
      </div>
    </div>
  );
}

function Dashboard({
  design,
  data: s,
  setData,
}: {
  design: Design;
  data: Board;
  setData: (board: Board) => void;
}) {
  const night = design === "night",
    field = design === "field",
    kind = design === "kind";
  const [detail, open] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (detail) dialog.current?.showModal();
  }, [detail]);
  const numbers = counts(s),
    blankets = counts(s, "Blankets");
  const active = s.runs.filter((r) => r.left);
  const urgent = s.needs.find((n) => n.urgent)!;
  const shelter = get(s.sites, urgent.site);
  const place = [...s.points, ...s.sites].find((p) => p.name === detail);
  const selected = active.find((r) => r.who === detail);
  const isHub = !!place && s.points.includes(place);
  const stat = statuses.indexOf(detail);
  const action = (
    <button className="cs-cta" onClick={() => open("Add donation")}>
      <Plus />
      Add donation
    </button>
  );
  const profile = (
    <div className="cs-person">
      <span>AS</span>
      <div>
        Ananya Singh<small>Coordinator</small>
      </div>
    </div>
  );
  const alert = (
    <button className="cs-alert" onClick={() => open(shelter.name)}>
      <span>
        <Heart />
      </span>
      <div>
        <b>{shelter.name}</b>
        <small>{quantity(urgent.q, urgent.item)} needed urgently</small>
      </div>
      <ChevronRight />
    </button>
  );
  const feed = (limit: number) => (
    <div className="cs-events">
      {s.events.slice(0, limit).map((e, i) => {
        const Icon = eventIcons[e.type];
        const minutes = Math.round((time - e.time) / 60000);
        return (
          <div className={"cs-event cs-" + e.type} key={i}>
            <span>
              <Icon />
            </span>
            <div>
              <b>{e.title}</b>
              <small>{e.detail}</small>
            </div>
            <time>{minutes < 1 ? "Now" : minutes + "m"}</time>
          </div>
        );
      })}
    </div>
  );
  const runs = (list = active) => (
    <div className="cs-list">
      <div className="cs-labels">
        <span>Volunteer</span>
        <span>Pickup & delivery</span>
        <span>Bundle</span>
        <span>Status</span>
      </div>
      {list.map((r) => {
        const b = get(s.bundles, r.b);
        const destination = get(
          s.sites,
          get(s.needs, Object.keys(r.alloc)[0]).site,
        ).name;
        return (
          <button
            key={r.id}
            className="cs-run"
            onClick={() => open(r.who)}
            disabled={detail === r.who}
          >
            <span className="cs-driver">
              <i>{r.who[0]}</i>
              {r.who}
            </span>
            <span className="cs-path">
              {get(s.points, b.point).name}
              <ArrowRight />
              {destination}
            </span>
            <span className="cs-item">{quantity(r.left, b.item)}</span>
            <span
              className={
                "cs-status" + (b.state === "Reserved" ? " cs-held" : "")
              }
            >
              {b.state}
            </span>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      q = Number(form.get("q")),
      item = String(form.get("item")),
      point = String(form.get("point"));
    setData({
      ...s,
      bundles: [
        ...s.bundles,
        {
          id: "demo" + s.bundles.length,
          point,
          q,
          item,
          state: "Available",
          time,
        },
      ],
      events: [
        {
          type: "donation",
          title: "Donation added",
          detail: quantity(q, item) + " · " + get(s.points, point).name,
          time,
        },
        ...s.events,
      ],
    });
    dialog.current?.close();
  }
  return (
    <div className="cs-frame">
      <div className={"cs-board cs-" + design}>
        <div className="cs-menu">
          <div className="cs-logo">
            <svg
              viewBox="0 0 36 36"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinejoin="round"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M5 9 18 3l13 6-13 6z" fill="currentColor" />
              <path d="M5 9q-5 4 0 8l13 6 13-6q4-4 0-8M5 17q-5 4 0 8l13 6 13-6q4-4 0-8" />
            </svg>
            Blanket Run
          </div>
          <div
            className="cs-tabs"
            role="navigation"
            aria-label="Sample workspace"
          >
            {tabs.map((t, i) => {
              const Icon = tabIcons[i];
              return (
                <button
                  key={t}
                  aria-current={!i ? "page" : undefined}
                  onClick={() =>
                    i
                      ? open(t)
                      : window.scrollTo({ top: 0, behavior: "smooth" })
                  }
                >
                  <Icon />
                  {t}
                  {i === 2 && <span>{active.length}</span>}
                </button>
              );
            })}
          </div>
          {field && <Skyline />}
          {!field && (
            <button
              className="cs-bell"
              aria-label="Recent activity"
              onClick={() => open("Activity")}
            >
              <Bell />
            </button>
          )}
          {profile}
        </div>
        <div className="cs-main">
          <div className="cs-intro">
            <div>
              <div className="cs-location">
                <MapPin />
                Delhi <i /> {date}
              </div>
              <h1>
                {kind
                  ? "Hello, Ananya!"
                  : night
                    ? "Dispatch console"
                    : "Dispatch overview"}
              </h1>
            </div>
            {field && (
              <button
                className="cs-bell"
                aria-label="Recent activity"
                onClick={() => open("Activity")}
              >
                <Bell />
              </button>
            )}
            {night && (
              <span className="cs-signal">
                <Radio /> {active.length} active runs
              </span>
            )}
            {action}
          </div>
          <div className="cs-stats">
            {statuses.map((label, i) => {
              const Icon = icons[i];
              return (
                <button key={label} onClick={() => open(label)}>
                  <span>
                    <Icon />
                    {label}
                  </span>
                  <strong>{numbers[i]}</strong>
                  {night ? (
                    <div
                      className="cs-meter"
                      title="Amber shows blankets, gray shows jackets"
                    >
                      <div
                        style={{
                          width: (100 * blankets[i]) / numbers[i] + "%",
                        }}
                      />
                    </div>
                  ) : (
                    <Drawing i={i} />
                  )}
                  <small>
                    {blankets[i]} blankets <i /> {numbers[i] - blankets[i]}{" "}
                    jackets
                  </small>
                </button>
              );
            })}
          </div>
          <div className="cs-content">
            <div className="cs-card cs-geo">
              <div className="cs-head">
                <h2>{night ? "Delhi network" : "Dispatch map"}</h2>
                <button onClick={() => open("Locations")}>
                  Locations <ArrowUpRight />
                </button>
              </div>
              <Network data={s} open={open} />
            </div>
            <div className="cs-card cs-feed">
              <div className="cs-head">
                <h2>Recent activity</h2>
                <button onClick={() => open("Activity")}>
                  View all <ArrowUpRight />
                </button>
              </div>
              {feed(night ? 4 : 5)}
            </div>
            <div className="cs-card cs-runs">
              <div className="cs-head">
                <h2>
                  Active runs <span>{active.length}</span>
                </h2>
                <button onClick={() => open("Runs")}>
                  View runs <ArrowUpRight />
                </button>
              </div>
              {runs()}
            </div>
            {alert}
          </div>
        </div>
        <dialog
          ref={dialog}
          onClose={() => open("")}
          className="cs-dialog"
          aria-labelledby="cs-detail"
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close();
          }}
        >
          <div>
            <div className="cs-head">
              <h2 id="cs-detail">{selected ? detail + "’s run" : detail}</h2>
              <button
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            <div className="cs-body">
              {detail === "Activity" && feed(s.events.length)}
              {detail === "Runs" && runs()}
              {selected && runs([selected])}
              {detail === "Add donation" && (
                <form onSubmit={add}>
                  <p>
                    Try adding stock across all three previews. Refresh to reset
                    the sample data.
                  </p>
                  <label>
                    Collection point
                    <select name="point">
                      {s.points.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Item
                    <select name="item">
                      {items.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Quantity
                    <input
                      type="number"
                      name="q"
                      required
                      min="1"
                      max="999"
                      defaultValue="10"
                    />
                  </label>
                  <button className="cs-cta" type="submit">
                    Add to preview
                  </button>
                </form>
              )}
              {["Inventory", "Locations", "Shelters"].includes(detail) && (
                <>
                  {detail !== "Shelters" && (
                    <>
                      <h3>Available at collection points</h3>
                      {s.points.map((p) => (
                        <button
                          className="cs-row"
                          key={p.id}
                          onClick={() => open(p.name)}
                        >
                          {p.name}
                          <span>
                            {sum(
                              s.bundles
                                .filter(
                                  (b) =>
                                    b.point === p.id && b.state === "Available",
                                )
                                .map((b) => b.q),
                            )}{" "}
                            items
                          </span>
                          <ChevronRight />
                        </button>
                      ))}
                    </>
                  )}
                  {detail !== "Inventory" && (
                    <>
                      <h3>Shelter requests</h3>
                      {s.sites.map((p) => (
                        <button
                          className="cs-row"
                          key={p.id}
                          onClick={() => open(p.name)}
                        >
                          {p.name}
                          <span>
                            {sum(
                              s.needs
                                .filter((n) => n.site === p.id)
                                .map((n) => n.q - incoming(s, n.id)),
                            )}{" "}
                            unassigned
                          </span>
                          <ChevronRight />
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
              {place &&
                (isHub
                  ? s.bundles
                      .filter((b) => b.point === place.id)
                      .map((b) => (
                        <div key={b.id} className="cs-row">
                          {quantity(b.q, b.item)}
                          <span>{b.state}</span>
                        </div>
                      ))
                  : s.needs
                      .filter((n) => n.site === place.id && n.q)
                      .map((n) => (
                        <div key={n.id} className="cs-row">
                          {quantity(n.q, n.item)} {n.urgent && "· Urgent"}
                          <span>{incoming(s, n.id)} assigned</span>
                        </div>
                      )))}
              {stat !== -1 &&
                items.map((item) => (
                  <div className="cs-row" key={item}>
                    {item}
                    <span>{counts(s, item)[stat]}</span>
                  </div>
                ))}
            </div>
          </div>
        </dialog>
      </div>
    </div>
  );
}
