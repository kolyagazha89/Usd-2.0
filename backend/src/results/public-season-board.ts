import {isBassRaceClass,isProtectedBassRaceClass} from '../common/bassrace-class';
import {mayPublish} from '../participants/publication-consent';
type Person=NonNullable<Parameters<typeof mayPublish>[0]>&{id:string;firstName:string;lastName:string;middleName?:string|null;city?:string|null;team?:string|null};
type Measurement={id:string;value:unknown;unit:string;registration:{participant:Person;stage:{id:string;name:string;date:Date;metadata?:{protectedBassRaceClassIdsV2?:unknown}|null}};registrationClass:{class:{id:string;name:string;code?:string|null;direction:{name:string}}}};
type Entry={participantId:string;name:string;value:number;stageId:string;stageName:string;date:string;place:number};
export function createPublicSeasonBoard(version:string|null){
 const athletes=new Set<string>(),cities=new Map<string,{name:string;ids:Set<string>}>(),teams=new Set<string>();
 const groups=new Map<string,{key:string;className:string;direction:string;unit:string;best:Map<string,Entry>}>();
 let measurements=0;
 function add(rows:Measurement[]){
 for(const row of rows){
  const p=row.registration.participant;
  if(!mayPublish(p,'identity',version)||!mayPublish(p,'results',version))continue;
  const value=Number(row.value);if(row.value==null||!Number.isFinite(value)||value<0)continue;
  athletes.add(p.id);measurements++;
  if(p.city?.trim()&&mayPublish(p,'city',version)){
   const name=p.city.normalize('NFKC').trim().replace(/\s+/g,' '),key=name.toLocaleLowerCase('ru').replace(/ё/g,'е');
   const city=cities.get(key)??{name,ids:new Set<string>()};city.ids.add(p.id);cities.set(key,city);
  }
  if(p.team?.trim()&&mayPublish(p,'team',version))teams.add(p.team.trim().toLocaleLowerCase('ru'));
  const cls=row.registrationClass.class,direction=cls.direction.name;
  if(!['DB','MPS'].includes(row.unit)||isBassRaceClass(cls)||isProtectedBassRaceClass(row.registration.stage.metadata,cls.id))continue;
  const key=cls.id+'|'+row.unit;
  if(!groups.has(key))groups.set(key,{key,className:cls.name,direction,unit:row.unit,best:new Map()});
  const group=groups.get(key)!,stage=row.registration.stage,date=stage.date.toISOString(),old=group.best.get(p.id);
  if(!old||value>old.value||(value===old.value&&(date<old.date||(date===old.date&&stage.id<old.stageId))))group.best.set(p.id,{participantId:p.id,name:[p.lastName,p.firstName,p.middleName].filter(Boolean).join(' '),value,stageId:stage.id,stageName:stage.name,date,place:0});
 }
 }
 function finish(group?:string,offset=0){
 return {cityCounts:[...cities.values()].map(c=>({name:c.name,participants:c.ids.size})).sort((a,b)=>b.participants-a.participants||a.name.localeCompare(b.name,'ru')).slice(0,30),statistics:{participants:athletes.size,cities:cities.size,teams:teams.size,measurements},groups:[...groups.values()].map(({best,...g})=>{
  const sorted=[...best.values()].sort((a,b)=>b.value-a.value||a.participantId.localeCompare(b.participantId));
  const start=g.key===group&&Number.isSafeInteger(offset)&&offset>0?Math.min(offset,Math.max(0,sorted.length-1)):0;
  let place=start+1;
  while(place>1&&sorted[place-2]?.value===sorted[start]?.value)place--;
  const ranked=sorted.slice(start,start+30).map((r,i)=>{
   if(i>0&&r.value!==sorted[start+i-1].value)place=start+i+1;
   return {...r,place};
  });
  return {...g,total:sorted.length,rows:ranked,offset:start};
 }).sort((a,b)=>a.direction.localeCompare(b.direction,'ru')||a.className.localeCompare(b.className,'ru')||a.unit.localeCompare(b.unit))};
 }
 return {add,finish};
}

export function buildPublicSeasonBoard(rows:Measurement[],version:string|null){
 const board=createPublicSeasonBoard(version);
 board.add(rows);
 return board.finish();
}
