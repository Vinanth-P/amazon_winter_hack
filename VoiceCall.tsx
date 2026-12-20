import {useEffect,useRef,useState} from "react";
import {Phone,PhoneOff} from "lucide-react";
import {api} from "./scope";
import {idToken} from "./session";

type Line={id:string;peer:string;name:string;inbound:boolean;offer?:string;answer?:string;connected:boolean};
async function signal(action?:object):Promise<Line> {
  const token=await idToken();
  if(!token) throw Error();
  const r=await fetch(api+"/calls",{method:action?"POST":"GET",headers:{Authorization:"Bearer "+token},
    body:action?JSON.stringify(action):undefined,signal:AbortSignal.timeout(9000)});
  if(!r.ok) throw Error();
  return r.json();
}

export function VoiceCall({peer,hi}:{peer:string;hi:boolean}) {
  return <button type="button" aria-label={hi?"कॉल करें":"Audio call"} onClick={()=>window.dispatchEvent(new CustomEvent("br-dial",{detail:peer}))}><Phone size={17}/></button>;
}

async function describe(pc:RTCPeerConnection,offer?:string) {
  if(offer) await pc.setRemoteDescription({type:"offer",sdp:offer});
  await pc.setLocalDescription(offer?await pc.createAnswer():await pc.createOffer());
  if(pc.iceGatheringState!=="complete") await new Promise<void>(resolve=>{
    const timer=setTimeout(resolve,4000);
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete"){clearTimeout(timer);resolve();}};
  });
  return pc.localDescription!.sdp;
}

export function CallHost({hi}:{hi:boolean}) {
  const [line,show]=useState<Line>(), [status,set]=useState(""), [busy,lock]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null), audio=useRef<HTMLAudioElement>(null);
  const state=useRef<{line?:Line;pc?:RTCPeerConnection;stream?:MediaStream;attempt:number;beat:number}>({attempt:0,beat:0});
  const t=(en:string,h:string)=>hi?h:en;
  useEffect(()=>{if(status && !dialog.current?.open)dialog.current?.showModal(); else if(!status)dialog.current?.close()},[status]);
  function end(reason="",tell=true) {
    const s=state.current;
    if(tell && s.line) void signal({action:"end",id:s.line.id}).catch(()=>{});
    s.attempt++;s.stream?.getTracks().forEach(track=>track.stop());
    const pc=s.pc;s.pc=undefined;pc?.close();s.stream=undefined;s.line=undefined;
    if(audio.current) audio.current.srcObject=null;
    show(undefined);set(reason);lock(false);
  }
  async function join(peer:string,incoming?:Line) {
    const s=state.current;
    if(s.pc || (s.line && !incoming))return;
    const n=++s.attempt;
    lock(true);set(t("Connecting…","कनेक्ट हो रहा है…"));
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(s.attempt!==n){stream.getTracks().forEach(a=>a.stop());return;}
      s.stream=stream;
      const iceServers=import.meta.env.VITE_ICE_SERVERS?JSON.parse(import.meta.env.VITE_ICE_SERVERS):[];
      const pc=s.pc=new RTCPeerConnection({iceServers});
      stream.getAudioTracks().forEach(a=>pc.addTrack(a,stream));
      pc.ontrack=e=>{if(audio.current){audio.current.srcObject=new MediaStream([e.track]); void audio.current.play().catch(()=>{});}};
      pc.onconnectionstatechange=()=>{
        if(s.pc!==pc)return;
        if(pc.connectionState==="connected")set(t("Connected","कॉल जारी है"));
        if(pc.connectionState==="failed")end(t("Voice connection failed. Try the same Wi-Fi or send a message.","कनेक्शन विफल। संदेश भेजें।"));
      };
      const sdp=await describe(pc,incoming?.offer);
      if(s.attempt!==n)return;
      const r=await signal(incoming?{action:"answer",id:incoming.id,sdp}:{action:"dial",peer,sdp});
      if(s.attempt!==n){void signal({action:"end",id:r.id}).catch(()=>{});return;}
      s.line=incoming??{peer,id:r.id,inbound:false,connected:false,name:""};
      show(s.line);if(!incoming)set(t("Calling…","कॉल कर रहे हैं…"));
    } catch {if(n===s.attempt)end(t("Call unavailable. Check microphone access and try again.","कॉल उपलब्ध नहीं। माइक्रोफ़ोन की अनुमति जाँचें।"));}
  }
  useEffect(()=>{
    let alive=true, timer=0;
    const dial=(e:Event)=>void join((e as CustomEvent).detail);
    const leave=()=>end();
    async function tick(){
      const s=state.current, n=s.attempt;
      try {
        if(!document.hidden || s.line){
          const next=await signal();
          if(!alive||s.attempt!==n)return;
          if(s.line && s.line.id!==next.id)end("",false);
          else if(next.id && (next.inbound || s.line)){
            s.line=next; show(next);
            if(!s.pc && next.inbound && !next.connected)set(t("Incoming audio call","ऑडियो कॉल आ रही है"));
            if(s.pc && next.answer && !s.pc.remoteDescription)await s.pc.setRemoteDescription({type:"answer",sdp:next.answer});
            if(s.pc && next.connected && Date.now()-s.beat>15000){await signal({action:"pulse",id:next.id});s.beat=Date.now();}
          }
        }
      } catch { if(alive&&s.line&&s.beat&&Date.now()-s.beat>60000)end(); }
      finally { if(alive)timer=window.setTimeout(tick,s.line?1800:8000); }
    }
    window.addEventListener("br-dial",dial);window.addEventListener("pagehide",leave);void tick();
    return ()=>{alive=false;clearTimeout(timer);window.removeEventListener("br-dial",dial);window.removeEventListener("pagehide",leave);end();};
  },[hi]);
  return <dialog ref={dialog} className="voiceDialog" onCancel={e=>{e.preventDefault();end()}}>
    <audio ref={audio} autoPlay/>
    <strong>{line?.name || t("Audio call","ऑडियो कॉल")}</strong>
    <p role="status">{status}</p>
    <div className="actions">
      {line?.inbound && !busy && <button className="primary" onClick={()=>join(line.peer,line)}><Phone/>{t("Answer","स्वीकारें")}</button>}
      <button className="secondary" onClick={()=>end()}><PhoneOff/>{line||busy?t("Hang up","कॉल काटें"):t("Close","बंद करें")}</button>
    </div>
  </dialog>
}
