import {stageStartTimestamp} from './premium-model.ts';
import {groupProtocol,measurement,officialPlace,scorePerson} from './scoreboard-model.ts';

export const LIVE_STAGE_WINDOW_MS=24*60*60*1000;
export function eventPhase(stage:any,live:any,now=Date.now()):'upcoming'|'live'|'completed'|'published'|'waiting'{
 if(stage?.status==='COMPLETED')return 'completed';
 const start=stageStartTimestamp(stage??{});
 if(stage?.status==='PUBLISHED'&&start!==null){
  if(now<start)return 'upcoming';
  // A past date alone never implies a live competition.
  if(live?.enabled===true&&live.stageId===stage.id&&now<start+LIVE_STAGE_WINDOW_MS)return 'live';
 }
 return stage?.resultsPublishedAt?'published':'waiting';
}
export function eventSummary(rows:any[]){
 const seen=new Set<string>();
 const valid=rows.filter(r=>{if(measurement(r)===null)return false;if(r.id){if(seen.has(r.id))return false;seen.add(r.id)}return true});
 const groups=groupProtocol(valid);
 return {participants:new Set(valid.map(r=>scorePerson(r)?.id??r.registration?.participantId).filter(Boolean)).size,results:valid.length,classes:new Set(groups.map(g=>JSON.parse(g.key).slice(0,2).join('|'))).size,winners:groups.map(g=>({...g,rows:g.rows.filter(r=>officialPlace(r)===1)})).filter(g=>g.rows.length)};
}
export function publicGarage<T extends {id?:unknown;isPublic?:boolean;isActive?:boolean}>(cars:T[]):T[]{
 return (Array.isArray(cars)?cars:[]).filter(c=>c&&typeof c.id==='string'&&c.id.length>0&&c.isPublic!==false&&c.isActive!==false);
}
export function carEntries<T extends {car?:any}>(entries:T[],id:string):T[]{
 return id?(Array.isArray(entries)?entries:[]).filter(e=>e.car?.id===id&&e.car.isPublic!==false&&e.car.isActive!==false):[];
}
export function memberCars(people:any[],members:{id:string}[]){
 const ids=new Set(members.map(p=>p.id)),seen=new Set<string>();
 return people.filter(p=>p?.isPublic!==false&&ids.has(p.id)).flatMap(p=>publicGarage<any>(p.cars??[]).filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return true}).map(car=>({person:p,car})));
}
export function medalCounts(rows:any[]){
 const counts={gold:0,silver:0,bronze:0};
 for(const r of rows){if(measurement(r)===null)continue;const place=officialPlace(r);if(place===1)counts.gold++;else if(place===2)counts.silver++;else if(place===3)counts.bronze++}
 return counts;
}
