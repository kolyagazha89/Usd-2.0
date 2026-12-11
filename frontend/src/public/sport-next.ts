import {measurement,officialPlace,scoreDirection,scoreKey} from './scoreboard-model.ts';
import type {Point} from './athlete-model.ts';

type LiveValue={id:string;key:string;value:number;place:number|null;row:any};
export type LiveChange={id:string;kind:'new'|'updated';placeDelta:number|null;row:any};
export function liveSnapshot(rows:any[]):Map<string,LiveValue>{
 const map=new Map<string,LiveValue>();
 for(const row of rows){
  if(!row||typeof row.id!=='string'||!row.id||scoreDirection(row)==='BassRace')continue;
  const value=measurement(row);if(value===null)continue;
  const key=scoreKey(row);map.set(row.id,{id:row.id,key,value,place:officialPlace(row),row});
 }
 return map;
}
/** Only compare successive successful public snapshots within the same stage.
 * Class reassignment is not a sports improvement. Never infer a new record. */
export function liveChanges(before:Map<string,LiveValue>|null,after:Map<string,LiveValue>):LiveChange[]{
 if(!before||before.size===0||after.size===0)return [];
 const out:LiveChange[]=[];
 for(const current of after.values()){
  const old=before.get(current.id);
  if(!old){out.push({id:current.id,kind:'new',placeDelta:null,row:current.row});continue}
  if(old.key!==current.key)continue;
  if(old.value!==current.value||old.place!==current.place)out.push({id:current.id,kind:'updated',placeDelta:old.place!==null&&current.place!==null?old.place-current.place:null,row:current.row});
 }
 return out;
}
type Stage={id:string;city?:string|null;status?:string;isDeleted?:boolean;latitude?:unknown;longitude?:unknown;[key:string]:unknown};
const coordinate=(v:unknown)=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number(v):NaN;
export function stageCoordinates(stage:{latitude?:unknown;longitude?:unknown}):{lat:number;lon:number}|null{
 const lat=coordinate(stage.latitude),lon=coordinate(stage.longitude);
 return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?{lat,lon}:null;
}
export function stageGeography<T extends Stage>(stages:T[]){
 const seen=new Set<string>(),groups=new Map<string,{key:string;city:string;stages:T[]}>();
 for(const stage of stages){
  if(!stage?.id||seen.has(stage.id)||stage.isDeleted||!['PUBLISHED','COMPLETED'].includes(stage.status??''))continue;
  seen.add(stage.id);const city=String(stage.city??'').normalize('NFKC').trim().replace(/\s+/g,' ');if(!city)continue;
  const key=city.toLocaleLowerCase('ru').replace(/ё/g,'е');const group=groups.get(key)??{key,city,stages:[]};group.stages.push(stage);groups.set(key,group);
 }
 return [...groups.values()].sort((a,b)=>b.stages.length-a.stages.length||a.city.localeCompare(b.city,'ru'));
}
const eligible=(p:Point)=>Boolean(p.stageId&&p.classId&&p.unit)&&Number.isFinite(p.value)&&!/(bassrace|басс?рейс)/i.test((p.direction+' '+p.className).replace(/[^\p{L}\p{N}]/gu,''));
const matchKey=(p:Point)=>JSON.stringify([p.stageId,p.classId,p.unit,p.rulesVersion??null]);
function bestByStage(points:Point[],year?:number){
 const map=new Map<string,Point>();
 for(const p of points){if(!eligible(p)||(year!==undefined&&p.year!==year))continue;const key=matchKey(p),old=map.get(key);if(!old||p.value>old.value)map.set(key,p)}
 return map;
}
/** Measurement comparisons, not official wins or season points. */
export function headToHead(left:Point[],right:Point[],year?:number){
 const a=bestByStage(left,year),b=bestByStage(right,year);
 return [...a].flatMap(([key,p])=>{const other=b.get(key);return other?[{key,stageId:p.stageId,left:p,right:other,outcome:p.value===other.value?'tie' as const:p.value>other.value?'left' as const:'right' as const}]:[]}).sort((x,y)=>y.left.date.localeCompare(x.left.date)||x.key.localeCompare(y.key));
}
