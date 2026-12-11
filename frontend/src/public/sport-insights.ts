import type {Point} from './athlete-model.ts';
const comparable=(p:Point)=>!/(bassrace|басс?рейс)/i.test((p.direction+' '+p.className).replace(/[^\p{L}\p{N}]/gu,''))&&Boolean(p.classId&&p.unit)&&Number.isFinite(p.value);
const keyOf=(p:Point)=>p.classId+'|'+p.unit+(p.rulesVersion?'|'+p.rulesVersion:'');
const best=(points:Point[],year?:number)=>{
 const map=new Map<string,Point>();
 for(const p of points){if(!comparable(p)||(year!==undefined&&p.year!==year))continue;const key=keyOf(p),old=map.get(key);if(!old||p.value>old.value)map.set(key,p)}
 return map;
};
export function compareAthleteMeasurements(left:Point[],right:Point[],year?:number){
 const a=best(left,year),b=best(right,year);
 return [...a].flatMap(([key,p])=>{const other=b.get(key);return other?[{key,className:p.className,direction:p.direction,unit:p.unit,left:p,right:other,delta:p.value-other.value}]:[]});
}
export function seasonPerformance(points:Point[]){
 const groups=new Map<number,Point[]>();
 for(const p of points){if(typeof p.year!=='number'||!Number.isInteger(p.year))continue;const list=groups.get(p.year)??[];list.push(p);groups.set(p.year,list)}
 return [...groups].sort(([a],[b])=>b-a).map(([year,rows])=>({year,stages:new Set(rows.map(p=>p.stageId)).size,performances:rows.length,wins:rows.filter(p=>p.place===1).length,podiums:rows.filter(p=>p.place!=null&&p.place<=3).length}));
}
function version(entry:any){
 const s=entry?.configurationSnapshot??entry?.configurationVersion;
 if(!s||s.configurationPending===true||typeof s.configurationId!=='string'||!Number.isInteger(s.version)||s.version<1)return null;
 return {key:s.configurationId+':'+s.version,version:s.version,name:String(s.configurationName??'Конфигурация')};
}
export function configurationTimeline(entries:any[],points:Point[]){
 const byId=new Map(entries.map(e=>[e.id,e])),previous=new Map<string,{point:Point;config:NonNullable<ReturnType<typeof version>>}>();
 const out:Array<{key:string;before:Point;after:Point;from:NonNullable<ReturnType<typeof version>>;to:NonNullable<ReturnType<typeof version>>;delta:number}>=[];
 for(const point of [...points].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))){
  if(!comparable(point)||!point.carId||!point.registrationId)continue;
  const config=version(byId.get(point.registrationId)),key=point.carId+'|'+keyOf(point);
  if(!config){previous.delete(key);continue}
  const prior=previous.get(key);
  if(prior&&prior.config.key!==config.key&&prior.point.registrationId!==point.registrationId)out.push({key:prior.point.id+'|'+point.id,before:prior.point,after:point,from:prior.config,to:config,delta:point.value-prior.point.value});
  previous.set(key,{point,config});
 }
 return out.reverse();
}
