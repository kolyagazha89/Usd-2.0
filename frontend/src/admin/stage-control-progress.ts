import {registrationDirectionLabel,isBassRaceStageOption} from '../participant/registration-classes.ts';
import {dayStatus,type DayRow} from './event-day-model.ts';
type Input=DayRow&{results?:Array<{id?:string;registrationClassId?:string;registrationClass?:{id?:string};verificationStatus?:string}>};
type ClassProgress={key:string;name:string;admitted:number;measured:number;waiting:number};
type Group=ClassProgress&{classes:Map<string,ClassProgress>};
export function stageControlProgress(rows:readonly Input[]){
 const active=rows.filter(r=>r.status==='ACTIVE');
 let complete=true,missingClasses=0,admitted=0,measured=0,pendingInspection=0,failedInspection=0,pendingVerification=0,measuredWithoutAdmission=0,orphanResults=0;
 const groups=new Map<string,Group>(),seen=new Set<string>();
 for(const r of active){
  if(!Array.isArray(r.classes)||!Array.isArray(r.results)){complete=false;continue}
  if(!r.classes.length)missingClasses++;
  const status=dayStatus(r);
  if(status==='PENDING')pendingInspection++;
  if(status==='FAILED')failedInspection++;
  const saved=new Set(r.results.map(m=>m.registrationClassId??m.registrationClass?.id).filter(Boolean));
  pendingVerification+=r.results.filter(m=>m.verificationStatus==='PENDING').length;
  const registered=new Set(r.classes.map(c=>c.id));
  orphanResults+=r.results.filter(m=>!registered.has(m.registrationClassId??m.registrationClass?.id)).length;
  for(const c of r.classes){
   if(!c.id||!c.class?.direction?.name||seen.has(c.id)){complete=false;continue}
   seen.add(c.id);
   if(status!=='PASSED'){if(saved.has(c.id))measuredWithoutAdmission++;continue}
   const name=registrationDirectionLabel(c),key=isBassRaceStageOption(c)?'discipline:bassrace':c.class.direction.id??name.trim().toLocaleLowerCase('ru');
   const group=groups.get(key)??{key,name,admitted:0,measured:0,waiting:0,classes:new Map<string,ClassProgress>()};
   const className=c.class?.name??'Класс',classKey=c.class?.id??className;
   const cls=group.classes.get(classKey)??{key:classKey,name:className,admitted:0,measured:0,waiting:0};
   group.admitted++;cls.admitted++;admitted++;
   if(saved.has(c.id)){group.measured++;cls.measured++;measured++}else{group.waiting++;cls.waiting++}
   group.classes.set(classKey,cls);groups.set(key,group);
  }
 }
 return {complete,active:active.length,admitted,measured,waiting:admitted-measured,pendingInspection,failedInspection,missingClasses,pendingVerification,measuredWithoutAdmission,orphanResults,groups:[...groups.values()].map(g=>({...g,classes:[...g.classes.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru'))})).sort((a,b)=>a.name.localeCompare(b.name,'ru'))};
}
