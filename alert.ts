// Telling a volunteer, on the road, that their route just changed.
import { hindi } from "./volunteer";
import { quantityText } from "./journey";
import { free, type Board, type Run } from "./model";

/** The volunteer's runs in transit that just gained items with no stop. */
export function routeChanges(
  prev: Board | null,
  next: Board,
  who: string,
): Run[] {
  if (!prev) return [];
  const before = new Map(prev.runs.map((r) => [r.id, free(r)]));
  return next.runs.filter(
    (r) =>
      r.who === who &&
      free(r) > 0 &&
      !before.get(r.id) &&
      next.bundles.find((b) => b.id === r.b)?.state === "In transit",
  );
}

/** "Route changed · Paharganj Shelter now needs 4 · 6 blankets need a new stop" */
export function routeMessage(prev: Board, next: Board, r: Run, hi = false) {
  const old = prev.runs.find((x) => x.id === r.id);
  const cut = Object.keys(old?.alloc ?? {}).find(
    (n) => (r.alloc[n] ?? 0) < old!.alloc[n],
  );
  const need = next.needs.find((n) => n.id === cut);
  const site = need && next.sites.find((x) => x.id === need.site);
  const item = next.bundles.find((b) => b.id === r.b)?.item ?? "Items";
  const loose = free(r);
  if (hi) {
    const change = site ? `${hindi(site.name)} को अब ${need!.q} चाहिए` : "आश्रय की माँग बदल गई";
    return `रास्ता बदला · ${change} · ${loose} ${hindi(item)} के लिए नया आश्रय चुनें`;
  }
  return [
    "Route changed",
    site ? site.name + " now needs " + need!.q : "A shelter’s need changed",
    quantityText(loose, item) + (loose === 1 ? " needs" : " need") + " a new stop",
  ].join(" · ");
}

let audio: AudioContext | null = null;
/** Browsers only allow sound after a tap, so call this from one. */
export function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {}
}

/** Two short rising tones. Silent until unlockAudio has run. */
export function chime() {
  if (!audio || audio.state !== "running") return;
  const start = audio.currentTime;
  [880, 1318.5].forEach((frequency, i) => {
    const tone = audio!.createOscillator(),
      level = audio!.createGain(),
      at = start + i * 0.18;
    tone.frequency.value = frequency;
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
    tone.connect(level).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.36);
  });
}

export function buzz() {
  try {
    navigator.vibrate?.([180, 90, 180]);
  } catch {}
}
