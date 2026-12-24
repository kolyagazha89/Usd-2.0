import type {Point} from './athlete-model.ts';

export const comparisonLimit=4;
const safeId=/^[a-zA-Z0-9_-]{1,128}$/;
const comparable=(point:Point)=>Boolean(point.stageId&&point.classId&&point.direction&&point.unit)&&Number.isFinite(point.value)&&point.value>=0&&
 !/(bassrace|басс?рейс|bassrейс)/i.test((point.direction+' '+point.className).replace(/[^\p{L}\p{N}]/gu,''));

export function comparisonCandidates(raw:unknown[]){
 return [...new Set(raw.filter((value):value is string=>typeof value==='string'&&safeId.test(value)))].slice(0,comparisonLimit);
}

// The public lookup returns the canonical participant for a historical id.
// Only a positive public response can resolve an alias. An explicit failed
// read for that same canonical id wins if visibility changed mid-request.
export function resolveComparisonSlots<T extends {id:string;isPublic?:boolean;sportAwardsVisible?:boolean}>(
 requested:string[],responses:ReadonlyArray<T|null>,
):{id:string;profile:T|null}[]{
 const slots=requested.map((id,index)=>{
  const profile=responses[index];
  if(!profile||typeof profile.id!=='string'||!safeId.test(profile.id)||profile.isPublic===false||
    (profile.id!==id&&profile.isPublic!==true))return {id,profile:null};
  return {id:profile.id,profile};
 });
 const denied=new Set(slots.filter(slot=>!slot.profile).map(slot=>slot.id));
 const unique=new Map<string,{id:string;profile:T|null}>();
 for(const slot of slots){
  if(denied.has(slot.id))unique.set(slot.id,{id:slot.id,profile:null});
  // Sports consent is independent of identity. Never let a permitted duplicate
  // override another response that has already withdrawn sports visibility.
  else if(!unique.has(slot.id)||slot.profile?.sportAwardsVisible===false)unique.set(slot.id,slot);
 }
 return [...unique.values()];
}

const edition=(point:Point)=>point.rulesVersion?.trim()||null;
const groupKey=(point:Point)=>JSON.stringify([point.classId,point.unit,
 edition(point)?['rules',edition(point)]:Number.isInteger(point.year)?['season',point.year]:['stage',point.stageId]]);
type Group={key:string;className:string;direction:string;unit:string;rulesVersion:string|null;values:(Point|null)[]};

export function groupComparisons(members:Point[][],year:number|undefined){
 const groups=new Map<string,Group>();
 members.slice(0,comparisonLimit).forEach((history,index)=>{
  for(const point of history){
   if(!comparable(point)||(year!==undefined&&point.year!==year))continue;
   const key=groupKey(point);
   const item=groups.get(key)??{key,className:point.className,direction:point.direction,unit:point.unit,rulesVersion:edition(point),
    values:Array<Point|null>(Math.min(members.length,comparisonLimit)).fill(null)};
   const prior=item.values[index];
   if(!prior||point.value>prior.value||point.value===prior.value&&point.date>prior.date)item.values[index]=point;
   groups.set(key,item);
  }
 });
 return [...groups.values()].filter(item=>item.values.filter(Boolean).length>1)
  .sort((a,b)=>a.direction.localeCompare(b.direction,'ru')||a.className.localeCompare(b.className,'ru')||a.unit.localeCompare(b.unit)||a.key.localeCompare(b.key));
}

export function comparisonOverview(points:Point[],year:number|undefined){
 const ids=new Set<string>();
 const published=points.filter(point=>{
  if(!comparable(point)||(year!==undefined&&point.year!==year)||ids.has(point.id))return false;
  ids.add(point.id);return true;
 });
 return {stages:new Set(published.map(point=>point.stageId)).size,measurements:published.length,
  firsts:published.filter(point=>point.place===1).length,podiums:published.filter(point=>point.place!==null&&point.place>=1&&point.place<=3).length};
}
