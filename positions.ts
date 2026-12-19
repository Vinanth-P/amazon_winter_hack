import { meters, type Point } from "./gps";

export const MAX_POS_AGE_MS = 600_000;
export const FADE_POS_AGE_MS = 60_000;

export type Position = {
  runId: string;
  who?: string;
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  at: number;
  minutes?: number;
  km?: number;
  pct?: number;
  stopId?: string;
  stopName?: string;
};

export type DonorTracking = {
  pct: number;
  minutes?: number;
  at: number;
  stop?: string;
};

export const isFresh = (at: number, now = Date.now()) =>
  Number.isFinite(at) && now - at <= MAX_POS_AGE_MS;

export const isStale = (at: number, now = Date.now()) =>
  !Number.isFinite(at) || now - at > FADE_POS_AGE_MS;

export function progressAlong(start: Point, stop: Point, pos: Point) {
  const total = meters(start, stop);
  const rem = meters(pos, stop);
  const km = Math.round((rem / 1000) * 10) / 10;
  const minutes = rem < 60 ? 0 : Math.max(1, Math.ceil(((rem / 1000) / 20) * 60));
  const pct =
    total <= 1
      ? 100
      : Math.max(0, Math.min(100, Math.round((1 - rem / total) * 100)));
  return { pct, km, minutes };
}
