import { useEffect, useState } from "react";
import type { Place } from "./model";
import { roadPlan } from "./roads";
import { api } from "./scope";

type Stop = {lat?: number; lng?: number};
type Road = { key: string; path?: [number, number][] };

// Polling refreshes the board and live marker. Fetch geometry only when the stops change.
export function useRoadPreview(from?: Stop, to?: Stop, receipt?: string) {
  const key = from?.lat != null && from.lng != null && to?.lat != null && to.lng != null
    ? [from.lat, from.lng, to.lat, to.lng].join(",") : "";
  const [road, setRoad] = useState<Road>();
  useEffect(() => {
    setRoad(undefined);
    if (!key) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
    async function load(): Promise<Road> {
      if (receipt) {
        const response = await fetch(api + receipt + "?road=1", { signal });
        if (!response.ok) throw Error("Route unavailable");
        return response.json();
      }
      const { path } = await roadPlan(from as Place, [to as Place], true, "car", signal);
      return { key, path };
    }
    load().then(result => {
      if (!controller.signal.aborted) setRoad(result.key === key ? result : { key });
    }, () => {
      if (!controller.signal.aborted) setRoad({ key });
    });
    return () => controller.abort();
  }, [key, receipt]);
  const path = road?.key === key ? road.path : undefined;
  return {
    path,
    lines: path ? [{path, color: "--route", casing: "--casing", width: 5}] : [],
    caption: !key ? "" : path ? "Suggested road route between stops"
      : road?.key === key ? "Road route unavailable · Showing stops only" : "Finding road route…",
  };
}
