import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "node:crypto";
import { key, groupStore } from "./group-store";
import { Refused } from "./auth";
import type { Member, People } from "./model";

// Each member can occupy one line. Offers expire unanswered, answered calls
// expire on loss of either heartbeat. No audio is sent to or stored on AWS.
type Signal = {id:string; caller:string; peer:string; offer:string; answer?:string; expiresAt:number; a:number; b:number};
export async function calls(method:string,x:any,me:Member,people:People,blocks:string[][],db:DynamoDBDocumentClient,TableName:string,_query?:unknown) {
  const now = Math.floor(Date.now()/1000), self = me.sub;
  const line = (p:string) => key("call#"+p);
  const read = async () => (await db.send(new GetCommand({TableName,Key:line(self),ConsistentRead:true}))).Item as Signal|undefined;
  const old = await read();
  const active = old && old.expiresAt > now ? old : undefined;
  if(!active && method==="GET") return {};
  const dial = method==="POST" && x.action==="dial";
  const target = dial ? x.peer : active?.caller===self ? active.peer : active?.caller;
  if(me.status!=="approved" || typeof target !== "string" || !target || target===self || people[target]?.status!=="approved" ||
    blocks.some(b=>b.includes(self)&&b.includes(target))) {
    if(method==="GET") return {};
    throw new Refused("Call unavailable");
  }
  if(method==="GET") return {id:active!.id,peer:target,name:people[target].name,
    inbound:active!.caller!==self,offer:active!.caller!==self?active!.offer:undefined,
    answer:active!.caller===self?active!.answer:undefined,connected:!!active!.answer};
  if(!dial && (!active || x.id!==active.id)) throw new Refused("Call ended");
  const sdp = () => {
    if(typeof x.sdp!=="string" || x.sdp.length>16000 || !/^v=0/.test(x.sdp) || !/^m=audio /m.test(x.sdp) || /^m=(?!audio )/m.test(x.sdp))
      throw new Refused("Audio calls only");
    return x.sdp;
  };
  const signal:Signal = dial ? {id:randomUUID(),caller:self,peer:target,offer:sdp(),expiresAt:now+45,a:now,b:now} : {...active!};
  const end=x.action==="end";
  if(!dial && !end){
    if(x.action==="answer" && signal.peer===self && !signal.answer) signal.answer=sdp();
    else if(x.action!=="pulse" || !signal.answer) throw new Refused("Call unavailable");
    if(signal.caller===self)signal.a=now;else signal.b=now;
    signal.expiresAt=Math.min(signal.a,signal.b)+60;
  }
  const guard=dial?{ConditionExpression:"attribute_not_exists(pk) OR expiresAt <= :now",ExpressionAttributeValues:{":now":now}}:
    {ConditionExpression:"id = :id AND a = :a AND b = :b",ExpressionAttributeValues:{":id":signal.id,":a":active!.a,":b":active!.b}};
  try {
    await db.send(new TransactWriteCommand({TransactItems:[...groupStore(db,TableName).membershipCheck(),...[self,target].map(sub=>end?
      {Delete:{TableName,Key:line(sub),ConditionExpression:"id = :id",ExpressionAttributeValues:{":id":signal.id}}}:
      {Put:{TableName,Item:{...signal,...line(sub)},...guard}})]}));
  } catch(e:any) {
    if(e.name==="TransactionCanceledException")throw new Refused("Line busy or changed");
    throw e;
  }
  return {id:signal.id};
}
