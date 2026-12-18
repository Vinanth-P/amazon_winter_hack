import { dist, free, get, incoming, pickupPlan, propose, type Board } from "./model";
import { quantityText } from "./journey";

type Action = {
  kind:"reroute"|"arrived"|"urgent"|"covered"|"open";
  id:string;
  title:string;
  detail:string;
};

export function nextAction(s:Board):Action|undefined{
  const active=s.runs.filter(r=>r.left);
  const waiting=active.filter(r=>free(r)>0).sort((a,b)=>free(b)-free(a))[0];
  if(waiting){
    const b=get(s.bundles,waiting.b);
    const alternatives=Object.entries(propose(s,waiting)).map(([id,q])=>q+" to "+get(s.sites,get(s.needs,id).site).name);
    return {kind:"reroute",id:waiting.id,title:waiting.who+" holds "+quantityText(free(waiting),b.item)+" without a stop",
      detail:alternatives.length?"Suggested for the carrier · "+alternatives.join(", "):"No matching capacity. Arrange a return to "+get(s.points,b.point).name+"."};
  }
  const arrived=active.find(r=>r.arrivedAtNeed);
  if(arrived?.arrivedAtNeed){
    const n=get(s.needs,arrived.arrivedAtNeed);
    return {kind:"arrived",id:arrived.id,title:quantityText(arrived.alloc[n.id],n.item)+" at "+get(s.sites,n.site).name,
      detail:arrived.who+" marked arrival. The shelter still needs to confirm receipt."};
  }
  const needs=s.needs.map(n=>({n,gap:n.q-incoming(s,n.id)})).filter(x=>x.n.q>0);
  const open=needs.filter(x=>x.gap>0).sort((a,b)=>Number(b.n.urgent)-Number(a.n.urgent)||a.n.time-b.n.time);
  const urgentCovered=needs.find(x=>x.n.urgent&&!x.gap);
  if(!open[0]?.n.urgent&&urgentCovered){
    const {n}=urgentCovered;
    const run=active.find(r=>r.alloc[n.id]);
    if(run)return {kind:"covered",id:run.id,title:get(s.sites,n.site).name+" · "+quantityText(n.q,n.item)+" assigned",
      detail:run.who+" · "+run.alloc[n.id]+" "+(get(s.bundles,run.b).state==="Reserved"?"reserved":"in transit")+" · No further pickup needed for this request"};
  }
  if(!open.length)return;
  const {n,gap}=open[0],site=get(s.sites,n.site);
  const options=s.bundles.filter(b=>b.state==="Available"&&b.item===n.item).map(b=>{
    const p=get(s.points,b.point),plan=pickupPlan(s,b);
    return {p,qty:plan[n.id],km:dist(p,site),stops:Object.keys(plan).length};
  });
  const match=options.filter(x=>x.qty>0).sort((a,b)=>b.qty-a.qty||a.stops-b.stops||a.km-b.km)[0];
  return {kind:n.urgent?"urgent":"open",id:site.id,title:site.name+" needs "+quantityText(gap,n.item),
    detail:match?match.p.name+" can send "+match.qty+" · "+match.km.toFixed(1)+" km direct · "+(n.q-gap)+" already assigned":
      options.length?"Available bundles need more matching requests before pickup.":"No matching stock. Ask collection points for "+quantityText(gap,n.item)+"."};
}
