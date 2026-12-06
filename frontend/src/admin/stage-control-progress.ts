import {dayStatus,type DayRow} from './event-day-model.ts';
type Input=DayRow&{results?:Array<{registrationClassId?:string;registrationClass?:{id?:string}}>};
export function stageControlProgress(rows:readonly Input[]){
 const active=rows.filter(r=>r.status==='ACTIVE');
 let complete=true,missingClasses=0,admitted=0,measured=0,pendingInspection=0,failedInspection=0;
 const groups=new Map<string,{key:string;name:string;admitted:number;measured:number;waiting:number}>();
 const seen=new Set<string>();
 for(const r of active){
  if(!Array.isArray(r.classes)||!Array.isArray(r.results)){complete=false;continue}
  if(!r.classes.length)missingClasses++;
  const status=dayStatus(r);
  if(status==='PENDING')pendingInspection++;
  if(status==='FAILED')failedInspection++;
  if(status!=='PASSED')continue;
  const saved=new Set(r.results.map(m=>m.registrationClassId??m.registrationClass?.id).filter(Boolean));
  for(const c of r.classes){
   if(!c.id||!c.class?.direction?.name||seen.has(c.id)){complete=false;continue}
   seen.add(c.id);
   const name=c.class.direction.name,key=name.trim().toLocaleLowerCase('ru');
   const group=groups.get(key)??{key,name,admitted:0,measured:0,waiting:0};
   group.admitted++;admitted++;
   if(saved.has(c.id)){group.measured++;measured++}else group.waiting++;
   groups.set(key,group);
  }
 }
 return {complete,active:active.length,admitted,measured,waiting:admitted-measured,pendingInspection,failedInspection,missingClasses,groups:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru'))};
}
