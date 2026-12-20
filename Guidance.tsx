import { native, setVoice } from "./android";
import { useEffect, useMemo, useRef, useState } from "react";
import { Repeat2, Volume2, VolumeX } from "lucide-react";
import type { Live } from "./RideMap";
import type { Step } from "./location";
import { meters } from "./gps";

function instruction(s: Step, hi: boolean) {
  const left = s.dir === "Left", right = s.dir === "Right";
  const side = left ? (hi ? "बाएँ" : "left") : right ? (hi ? "दाएँ" : "right") : "";
  const road = (hi ? s.hi : s.en) || s.en;
  const turns: Record<string, string> = {
    Turn: side && (hi ? side + " मुड़ें" : "Turn " + side),
    Keep: side && (hi ? side + " रहें" : "Keep " + side),
    UTurn: hi ? "यू-टर्न लें" : "Make a U-turn",
    RoundaboutEnter: hi ? "गोल चक्कर में प्रवेश करें" : "Enter the roundabout",
    RoundaboutExit: hi ? "गोल चक्कर से बाहर निकलें" : "Leave the roundabout",
    Exit: hi ? "निकास लें" : "Take the exit",
    Ramp: hi ? "रैंप लें" : "Take the ramp",
    EnterHighway: hi ? "राजमार्ग पर जाएँ" : "Join the highway",
    Continue: hi ? "आगे बढ़ें" : "Continue",
    Arrive: hi ? "गंतव्य पास है" : "Destination ahead",
  };
  const action = turns[s.type];
  if (!action) return hi ? "अगला मोड़ नक्शे पर देखें" : "Check the next maneuver on the map";
  const exit = s.exit && (s.type === "RoundaboutExit" || s.type === "Exit") ? " " + s.exit : "";
  return action + exit + (road && s.type !== "Arrive" ? " · " + road : "");
}

export function Guidance({ live, hi }: { live: Live; hi: boolean }) {
  const { plan, togo, arrived, gps, visible, routing } = live;
  const [voice, enable] = useState(false);
  const [error, fail] = useState(false);
  useEffect(() => { setVoice(voice); return () => setVoice(false); }, [voice]);
  const supported = !!native || !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;
  const last = useRef("");
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const turns = useMemo(() => {
    if (!plan) return [];
    const line = plan.path, offsets = [0];
    for (let i = 1; i < line.length; i++) {
      const [lat, lng] = line[i-1], [y, x] = line[i];
      offsets.push(offsets[i-1] + meters({lat,lng}, {lat:y,lng:x}));
    }
    const length = offsets.at(-1)!;
    if (!length) return [];
    return plan.steps[0]?.flatMap((s,i) => {
      if (s.type === "Depart" || s.offset == null || offsets[s.offset] == null) return [];
      return [{ i, s, at: offsets[s.offset], length }];
    }) ?? [];
  }, [plan]);
  const next = togo && turns.find(t => t.at >= t.length * togo.fraction - 4);
  const distance = next && togo ? Math.max(0, next.at - next.length * togo.fraction) : 0;
  const stage = distance <= 35 ? "near" : distance <= 180 ? "soon" : "far";
  const when = distance < 12 ? (hi ? "अब" : "Now") : hi
    ? Math.round(distance / 10) * 10 + " मीटर बाद"
    : "In " + Math.round(distance / 10) * 10 + " metres";
  const away = !!togo && togo.off > 80;
  const ready = visible && gps === "on" && !routing && !away;
  const message = arrived ? (hi ? "आप पहुँच गए" : "You’ve arrived")
    : !ready ? "" : next ? instruction(next.s, hi) : "";
  const cue = ready && message ? (arrived ? message : when + ", " + message) : "";
  const id = [live.leg?.id,hi,arrived ? "end" : next?.i,stage].join("|");
  function stop() {
    if (native) { native.speak("", hi); return; }
    if (!current.current) return;
    current.current = null;
    window.speechSynthesis.cancel();
  }
  function speak(text: string) {
    if (!text || document.hidden || !supported) return;
    stop();
    if (native) { native.speak(text, hi); return; }
    const u = new SpeechSynthesisUtterance(text.replace(" · ", ", "));
    u.lang = hi ? "hi-IN" : "en-IN";
    current.current = u;
    u.onend = () => { if (current.current === u) current.current = null; };
    u.onerror = () => {
      if (current.current !== u) return;
      current.current = null;
      fail(true);
      enable(false);
    };
    window.speechSynthesis.speak(u);
  }
  useEffect(() => {
    last.current = "";
    stop();
    return stop;
  }, [plan, visible, live.leg?.id]);
  useEffect(() => {
    if (!voice || !cue) { stop(); return; }
    if (last.current === id) return;
    last.current = id;
    speak(cue);
  }, [voice, cue, id, plan]);
  const status = !supported || error ? (hi ? "आवाज़ उपलब्ध नहीं" : "Voice unavailable")
    : routing ? (hi ? "रास्ता अपडेट हो रहा है" : "Updating route…")
    : away ? (hi ? "आप रास्ते से बाहर हैं" : "Off route · Check map")
    : !arrived && (!turns.length || live.failed) ? (hi ? "मोड़ की जानकारी उपलब्ध नहीं" : "No turn data for this route") : "";
  return <>
    {(message || status) && <div className="turnGuide">
      {cue && !arrived && <strong>{when}</strong>}
      {message}
      {status && <small className="block">{status}</small>}
    </div>}
    {supported && turns.length > 0 && <div className="voiceControls">
      <button aria-label={hi ? "निर्देश दोहराएँ" : "Repeat instruction"} disabled={!cue} onClick={() => speak(cue)}><Repeat2 /></button>
      <button aria-pressed={voice} onClick={() => {
        fail(false);
        if (voice) stop();
        else {
          last.current = cue ? id : "";
          speak(cue || (hi ? "आवाज़ चालू है" : "Voice guidance on"));
        }
        enable(!voice);
      }}>
        {voice ? <Volume2 /> : <VolumeX />}
        {voice ? (hi ? "आवाज़ बंद करें" : "Mute") : (hi ? "आवाज़" : "Voice on")}
      </button>
    </div>}
  </>;
}
