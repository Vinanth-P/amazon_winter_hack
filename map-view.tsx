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

export type Pin = {
  lat: number;
  lng: number;
  label: string;
  className: string;
  body?: ReactNode;
  tip?: "top" | "bottom";
  anchor?: "center" | "bottom";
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
  ref?: Ref<Keys>;
};

const html = document.documentElement;
const watch = (change: () => void) => {
  const o = new MutationObserver(change);
  o.observe(html, { attributeFilter: ["data-theme", "lang"] });
  return () => o.disconnect();
};
export default function MapView({ pins, lines = [], fit, pad = 36, className, label, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map>(null);
  const styled = useRef(false);
  const shown = useRef("");
  const names = useRef<[string, unknown][]>([]);
  const drawn = useRef<string[]>([]);
  const [theme, lang] = useSyncExternalStore(watch, () => html.dataset.theme + " " + html.lang).split(" ");
  const dark = theme !== "day", hi = lang === "hi";
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [spots, setSpots] = useState<HTMLElement[]>([]);
  const now = useRef({ pins, lines, fit, pad, hi });
  now.current = { pins, lines, fit, pad, hi };

  function frame() {
    const m = map.current;
    const { pins, fit, pad } = now.current;
    if (!m || (!pins.length && !fit?.length)) return;
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    if (!w || !h) return;
    const b = new maplibregl.LngLatBounds();
    for (const { lat, lng } of pins) b.extend([lng, lat]);
    for (const [lat, lng] of fit ?? []) b.extend([lng, lat]);
    m.fitBounds(b, { padding: typeof pad === "function" ? pad(w, h) : pad, maxZoom: 15, duration: 0 });
  }

  function draw() {
    const m = map.current;
    if (!m || !styled.current) return;
    const { lines, hi } = now.current;
    for (const [id, field] of names.current)
      m.setLayoutProperty(id, "text-field", hi ? hindiLabel(field) : field);
    const css = getComputedStyle(box.current!);
    const paint = (c: string) => (c.startsWith("--") ? css.getPropertyValue(c).trim() : c);
    for (const id of drawn.current) {
      if (m.getLayer(id)) m.removeLayer(id);
      if (id.startsWith("line") && m.getSource("path" + id.slice(4))) m.removeSource("path" + id.slice(4));
    }
    drawn.current = lines.flatMap((l, i) => (l.casing ? ["case" + i, "line" + i] : ["line" + i]));
    lines.forEach((l, i) => {
      const width = l.width ?? 5;
      m.addSource("path" + i, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: l.path.map(([lat, lng]) => [lng, lat]) },
        },
      });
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
    fit: frame,
  }));

  useEffect(() => {
    let m: maplibregl.Map;
    let alive = true;
    try {
      shown.current = styleUrl(dark);
      m = new maplibregl.Map({
        container: box.current!,
        center: [77.209, 28.614],
        zoom: 11,
        transformRequest: (url) => mapRequest(url),
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        scrollZoom: false,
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
      draw();
    });
    m.on("error", () => {
      if (!styled.current || !navigator.onLine) setState("missing");
    });
    m.on("idle", () => {
      if (styled.current) setState((s) => s === "missing" ? s : "ready");
    });
    m.on("resize", frame);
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
      styled.current = false;
    };
  }, []);

  useEffect(() => {
    const m = map.current, url = styleUrl(dark);
    if (!m) return;
    let alive = true;
    const reload = (fresh = false) => {
      shown.current = url;
      styled.current = false;
      setState("loading");
      loadStyle(url, fresh).then(
        (s) => alive && m.setStyle(s, { diff: false }),
        () => alive && setState("missing"),
      );
    };
    if (url !== shown.current) reload();
    if (state === "missing") {
      const retry = () => reload(true);
      window.addEventListener("online", retry);
      return () => {
        alive = false;
        window.removeEventListener("online", retry);
      };
    }
    return () => {
      alive = false;
    };
  }, [dark, state]);

  const sig = JSON.stringify(pins.map((p) => [p.lat, p.lng, p.label, p.className, p.anchor, !!p.onClick]));
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const made = now.current.pins.map((p, i) => {
      const el = document.createElement("div");
      el.className = "mapPin " + p.className;
      el.setAttribute("aria-label", p.label);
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

  const path = JSON.stringify(lines);
  const bounds = JSON.stringify([pins.map((p) => [p.lat, p.lng]), fit]);
  useEffect(draw, [path, hi]);
  useEffect(frame, [bounds]);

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
