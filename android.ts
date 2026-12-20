import { useEffect, useState, useRef } from "react";
import { api, groupId } from "./scope";
import { idToken } from "./session";
import type { Live } from "./RideMap";

declare global {
  interface Window {
    BlanketAndroid?: {
      start(payload: string): boolean;
      stop(): void;
      voice(on: boolean): void;
      speak(text: string, hi: boolean): void;
      notify(title: string, body: string): void;
      alerts(api: string, token: string, enabled: boolean): void;
      notificationsAllowed(): boolean;
      requestNotifications(): void;
    };
  }
}
export const native = typeof window !== "undefined" ? window.BlanketAndroid : undefined;
let voice = false;
export function setVoice(enabled: boolean) {
  voice = enabled;
  native?.voice(enabled);
}

export function useAndroid(live: Live, hi: boolean, alerts: boolean) {
  const { leg, active, visible, gps, plan } = live;
  const toggle = useRef(live.toggle);
  toggle.current = live.toggle;
  const run = leg?.run;
  const [background, setBackground] = useState(false);
  useEffect(() => {
    if (!native || !groupId) return;
    if (!run || !active) {
      native.stop();
      setBackground(false);
      return;
    }
    const stop = (e:Event) => {
      if ((e as CustomEvent).detail === run) toggle.current();
    };
    window.addEventListener("blanket-stop", stop);
    let cancelled = false;
    async function sync() {
      if (!native || !leg || document.hidden || gps !== "on") return;
      const token = await idToken().catch(() => null);
      if (cancelled || document.hidden || !token) return;
      setBackground(native.start(JSON.stringify({
        run, stopId: leg.id, api, token, hi, voice,
        plan: plan && { path: plan.path, minutes: plan.minutes, steps: plan.steps },
      })));
    }
    void sync();
    const timer = window.setInterval(sync, 60000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("blanket-stop", stop);
    };
  }, [run, leg?.id, active, gps, visible, plan, hi]);
  useEffect(() => {
    if (!native || !groupId) return;
    let current = true;
    async function update() {
      const token = alerts ? await idToken().catch(() => null) : "";
      if (current) native?.alerts(api, token ?? "", alerts && !!token);
    }
    void update();
    const timer = window.setInterval(update, 120000);
    return () => { current = false; clearInterval(timer); };
  }, [alerts, visible]);
  useEffect(() => () => { native?.stop(); native?.alerts("", "", false); }, []);
  return background;
}
