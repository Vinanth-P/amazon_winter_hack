import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { hindiLabel, loadStyle, mapRequest, Missing, styleUrl, warmGlyphs } from "./street";
import type { Fix } from "./gps";

export type Pin = {
  lat: number;
  lng: number;
  label: string;
  className: string;
  body?: ReactNode;
  tip?: "top" | "bottom";
  anchor?: "center" | "bottom";
  data?: Record<string, string | undefined>;
  style?: Record<string, string>;
  live?: boolean;
  onClick?: () => void;
};
export type Line = {
  path: [number, number][];
  color: string;
  casing?: string;
  width?: number;
  dash?: boolean;
  label?: string;
  onClick?: () => void;
};
export type Pad = { top: number; bottom: number; left: number; right: number };
export type Keys = { zoom: (by: number) => void; fit: () => void };
export type Props = {
  pins: Pin[];
  lines?: Line[];
  fit?: [number, number][];
  pad?: number | Pad | ((w: number, h: number) => Pad);
  className?: string;
  label?: string;
  me?: Fix;
  follow?: boolean;
  onDrag?: () => void;
  ref?: Ref<Keys>;
};

const html = document.documentElement;
const watch = (change: () => void) => {
  const o = new MutationObserver(change);
  o.observe(html, { attributeFilter: ["data-theme", "lang"] });
  return () => o.disconnect();
};
export default function MapView({ pins, lines = [], fit, pad = 36, className, label, me, follow, onDrag, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map>(null);
  const styled = useRef(false);
  const shown = useRef("");
  const names = useRef<[string, unknown][]>([]);
  const drawn = useRef<string[]>([]);
  const look = useRef("");
  const dot = useRef<maplibregl.Marker>(null);
  const following = useRef(false);
  const [theme, lang] = useSyncExternalStore(watch, () => html.dataset.theme + " " + html.lang).split(" ");
  const dark = theme !== "day", hi = lang === "hi";
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [spots, setSpots] = useState<HTMLElement[]>([]);
  const now = useRef({ pins, lines, fit, pad, hi, me, follow, onDrag });
  now.current = { pins, lines, fit, pad, hi, me, follow, onDrag };

  function padding() {
    const { clientWidth: w, clientHeight: h } = map.current!.getContainer();
    const { pad } = now.current;
    return typeof pad === "function" ? pad(w, h) : typeof pad === "number" ? { top: pad, bottom: pad, left: pad, right: pad } : pad;
  }

  function frame(all = false) {
    const m = map.current;
    const { pins, fit, me, follow } = now.current;
    if (!m || !m.getContainer().clientWidth || !m.getContainer().clientHeight) return;
    if (me && !all) {
      if (follow) center(me, 0);
      return;
    }
    if (!pins.length && !fit?.length) return;
    const b = new maplibregl.LngLatBounds();
    if (me) b.extend([me.lng, me.lat]);
    for (const { lat, lng } of pins) b.extend([lng, lat]);
    for (const [lat, lng] of fit ?? []) b.extend([lng, lat]);
    m.fitBounds(b, { padding: padding(), maxZoom: 15, duration: 0 });
  }

  function center(me: Fix, duration: number) {
    const m = map.current!;
    const pad = padding();
    m.easeTo({
      center: [me.lng, me.lat],
      offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
      duration,
      zoom: following.current ? m.getZoom() : Math.max(m.getZoom(), 16),
    });
  }

  function ring() {
    const m = map.current, el = dot.current?.getElement(), me = now.current.me;
    if (!m || !el || !me) return;
    const perPx = (40075016.686 * Math.cos((me.lat * Math.PI) / 180)) / (512 * 2 ** m.getZoom());
    el.style.setProperty("--ring", Math.round((2 * me.accuracy) / perPx) + "px");
    el.style.setProperty("--heading", (me.heading ?? 0) + "deg");
    el.toggleAttribute("data-heading", Number.isFinite(me.heading));
  }

  function labels() {
    const m = map.current;
    if (!m || !styled.current) return;
    for (const [id, field] of names.current)
      m.setLayoutProperty(id, "text-field", now.current.hi ? hindiLabel(field) : field);
  }

  function draw() {
    const m = map.current;
    if (!m || !styled.current) return;
    const { lines } = now.current;
    const shape = (path: [number, number][]) => ({
      type: "Feature" as const,
      properties: {},
      geometry: { type: "LineString" as const, coordinates: path.map(([lat, lng]) => [lng, lat]) },
    });
    const kind = JSON.stringify(lines.map(({ path, ...l }) => l));
    if (kind === look.current && lines.every((_, i) => m.getSource("path" + i))) {
      lines.forEach((l, i) => m.getSource<maplibregl.GeoJSONSource>("path" + i)!.setData(shape(l.path)));
      return;
    }
    look.current = kind;
    const css = getComputedStyle(box.current!);
    const paint = (c: string) => (c.startsWith("--") ? css.getPropertyValue(c).trim() : c);
    for (const id of drawn.current) {
      if (m.getLayer(id)) m.removeLayer(id);
      if (id.startsWith("line") && m.getSource("path" + id.slice(4))) m.removeSource("path" + id.slice(4));
    }
    drawn.current = lines.flatMap((l, i) => (l.casing ? ["case" + i, "line" + i] : ["line" + i]));
    lines.forEach((l, i) => {
      const width = l.width ?? 5;
      m.addSource("path" + i, { type: "geojson", data: shape(l.path) });
      const layout = { "line-cap": "round", "line-join": "round" } as const;
      if (l.casing)
        m.addLayer({
          id: "case" + i,
          type: "line",
          source: "path" + i,
          layout,
          paint: { "line-color": paint(l.casing), "line-width": width + 4, "line-opacity": 0.9 },
        });
      m.addLayer({
        id: "line" + i,
        type: "line",
        source: "path" + i,
        layout,
        paint: {
          "line-color": paint(l.color),
          "line-width": width,
          ...(l.dash ? { "line-dasharray": [1.5, 1.5] } : {}),
        },
      });
    });
  }

  useImperativeHandle(ref, () => ({
    zoom: (by) => map.current?.easeTo({ zoom: map.current.getZoom() + by, duration: 200 }),
    fit: () => frame(true),
  }));

  useEffect(() => {
    let m: maplibregl.Map;
    let alive = true;
    try {
      shown.current = styleUrl(dark);
      m = new maplibregl.Map({
        container: box.current!,
        center: me ? [me.lng, me.lat] : pins.length ? [pins[0].lng, pins[0].lat] : [79, 22],
        zoom: me || pins.length ? 11 : 4,
        transformRequest: (url) => mapRequest(url),
        attributionControl: { compact: false },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        scrollZoom: true,
        fadeDuration: 0,
      });
    } catch {
      setState("missing");
      return;
    }
    m.touchZoomRotate.disableRotation();
    map.current = m;
    frame();
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: "mapLineTip" });
    const hit = (e: maplibregl.MapMouseEvent) => {
      const layers = drawn.current.filter((id) => m.getLayer(id));
      const f = layers.length ? m.queryRenderedFeatures(e.point, { layers })[0] : undefined;
      return f && now.current.lines[Number(f.layer.id.slice(4))];
    };
    m.on("style.load", () => {
      styled.current = true;
      names.current = m
        .getStyle()
        .layers.flatMap((l): [string, unknown][] =>
          l.type === "symbol" && l.layout?.["text-field"] ? [[l.id, l.layout["text-field"]]] : [],
        )
        .filter(([, f]) => JSON.stringify(hindiLabel(f)) !== JSON.stringify(f));
      labels();
      draw();
    });
    m.on("error", () => {
      if (!styled.current || !navigator.onLine) setState("missing");
    });
    m.on("idle", () => {
      if (styled.current) setState((s) => s === "missing" ? s : "ready");
    });
    m.on("resize", () => frame());
    m.on("zoom", ring);
    m.on("dragstart", (e) => e.originalEvent && now.current.onDrag?.());
    m.on("zoomstart", (e) => e.originalEvent && now.current.onDrag?.());
    m.on("click", (e) => hit(e)?.onClick?.());
    m.on("mousemove", (e) => {
      const l = hit(e);
      m.getCanvas().style.cursor = l?.onClick ? "pointer" : "";
      if (l?.label) tip.setLngLat(e.lngLat).setText(l.label).addTo(m);
      else tip.remove();
    });
    const ac = new AbortController();
    const stop = () => ac.abort();
    window.addEventListener("beforeunload", stop);
    loadStyle(shown.current).then(
      (s) => {
        if (!alive) return;
        warmGlyphs(s, ac.signal);
        m.setStyle(s, { diff: false });
      },
      () => alive && setState("missing"),
    );
    return () => {
      alive = false;
      ac.abort();
      window.removeEventListener("beforeunload", stop);
      m.remove();
      map.current = null;
      dot.current = null;
      styled.current = false;
    };
  }, []);

  useEffect(() => {
    const m = map.current, url = styleUrl(dark);
    if (!m) return;
    const reload = (fresh = false) => {
      shown.current = url;
      styled.current = false;
      setState("loading");
      loadStyle(url, fresh).then(
        (s) => map.current === m && shown.current === url && m.setStyle(s, { diff: false }),
        () => map.current === m && shown.current === url && setState("missing"),
      );
    };
    if (url !== shown.current) reload();
    if (state === "missing") {
      const retry = () => reload(true);
      window.addEventListener("online", retry);
      return () => window.removeEventListener("online", retry);
    }
  }, [dark, state]);

  const sig = JSON.stringify(
    pins.map((p) => [p.lat, p.lng, p.label, p.className, p.anchor, p.data, p.style, !!p.onClick]),
  );
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const made = now.current.pins.map((p, i) => {
      const el = document.createElement("div");
      el.className = "mapPin " + p.className;
      el.setAttribute("aria-label", p.label);
      if (p.data)
        for (const [k, v] of Object.entries(p.data))
          if (v !== undefined) el.dataset[k] = v;
      if (p.style)
        for (const [k, v] of Object.entries(p.style))
          el.style.setProperty(k, v);
      el.role = p.onClick ? "button" : "img";
      if (p.onClick) {
        el.tabIndex = 0;
        el.onclick = () => now.current.pins[i]?.onClick?.();
        el.onkeydown = (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          el.click();
        };
      }
      return new maplibregl.Marker({ element: el, anchor: p.anchor ?? "center" }).setLngLat([p.lng, p.lat]).addTo(m);
    });
    setSpots(made.map((x) => x.getElement()));
    return () => made.forEach((x) => x.remove());
  }, [sig]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!me) {
      dot.current?.remove();
      dot.current = null;
      following.current = false;
      return;
    }
    if (!dot.current) {
      const el = document.createElement("div");
      el.className = "meDot";
      el.role = "img";
      el.innerHTML = "<i></i><b></b><span></span>";
      dot.current = new maplibregl.Marker({ element: el }).setLngLat([me.lng, me.lat]).addTo(m);
    }
    dot.current.getElement().setAttribute("aria-label", hi ? "आपकी जगह" : "Your position");
    dot.current.setLngLat([me.lng, me.lat]);
    ring();
    if (follow) center(me, following.current ? 180 : 0);
    following.current = !!follow;
  }, [me?.lat, me?.lng, me?.accuracy, me?.heading, follow, hi]);

  const path = JSON.stringify(lines);
  const framePins = fit?.length ? pins.filter((p) => !p.live) : pins;
  const bounds = JSON.stringify([framePins.map((p) => [p.lat, p.lng]), fit]);
  useEffect(labels, [hi]);
  useEffect(draw, [path]);
  useEffect(() => {
    frame();
  }, [bounds]);

  return (
    <div className={"mapView " + (className ?? "")} data-map={state} aria-label={label} role={label ? "region" : undefined}>
      <div ref={box} className="mapCanvas" />
      {state === "missing" && <Missing pins={pins} />}
      {spots.map((el, i) =>
        pins[i]
          ? createPortal(
              <>
                {pins[i].body}
                <span className="mapTip" data-side={pins[i].tip}>
                  {pins[i].label}
                </span>
              </>,
              el,
              i,
            )
          : null,
      )}
    </div>
  );
}
