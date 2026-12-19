export type Point = { lat: number; lng: number };
export type Fix = Point & { accuracy: number; at: number; heading?: number };
export type Line = [number, number][];
export type Guide = { fix?: Fix; dot?: Fix; off: number; near: number };

export const fresh: Guide = { off: 0, near: 0 };
const rad = Math.PI / 180;

export function meters(a: Point, b: Point) {
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(h, 1)));
}

export function bearing(a: Point, b: Point) {
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

export function along(line: Line, p: Point) {
  const kx = Math.cos(p.lat * rad) * 111320, ky = 110540;
  const xy = ([lat, lng]: [number, number]) => [(lng - p.lng) * kx, (lat - p.lat) * ky];
  let off = line.length ? Math.hypot(...xy(line[0])) : Infinity, at = 0, next = 1, total = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = xy(line[i - 1]), [bx, by] = xy(line[i]);
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len ** 2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < off) [off, at, next] = [d, total + t * len, i];
    total += len;
  }
  return { off, left: total - at, total, rest: [[p.lat, p.lng], ...line.slice(next)] as Line };
}

export function accept(last: Fix | undefined, fix: Fix) {
  if (!Number.isFinite(fix.at) || !(Math.abs(fix.lat) <= 90 && Math.abs(fix.lng) <= 180)) return false;
  if (!(fix.accuracy >= 0 && fix.accuracy <= 75)) return false;
  if (!last) return true;
  const s = (fix.at - last.at) / 1000;
  return s > 0 && meters(last, fix) / s <= 120 / 3.6;
}

export function smooth(dot: Fix | undefined, fix: Fix): Fix {
  if (!dot) return Number.isFinite(fix.heading) ? fix : { ...fix, heading: undefined };
  const d = meters(dot, fix);
  const k = Math.min(1, Math.max(0.25, d / (2 * Math.max(fix.accuracy, 5))));
  const next = { ...fix, lat: dot.lat + k * (fix.lat - dot.lat), lng: dot.lng + k * (fix.lng - dot.lng) };
  const heading = Number.isFinite(fix.heading) ? fix.heading : d >= 5 ? bearing(dot, next) : dot.heading;
  return { ...next, heading };
}

export function track(g: Guide, fix: Fix, line: Line, stop: Point): Guide {
  if (!accept(g.fix, fix)) return g;
  const inside = meters(fix, stop) <= Math.max(60, fix.accuracy);
  return {
    fix,
    dot: smooth(g.dot, fix),
    off: line.length > 1 && along(line, fix).off > 80 ? g.off + 1 : 0,
    near: g.near >= 2 ? g.near : inside ? g.near + 1 : 0,
  };
}

export const arrived = (g: Guide) => g.near >= 2;
export const reroute = (g: Guide, last: number, now: number) => g.off >= 2 && now - last >= 60000;

export function left(line: Line, minutes: number, p: Point) {
  const a = along(line, p);
  return { off: a.off, fraction: a.total ? 1 - a.left / a.total : 0,
    minutes: Math.ceil((minutes * a.left) / (a.total || 1)), km: a.left / 1000, rest: a.rest };
}
