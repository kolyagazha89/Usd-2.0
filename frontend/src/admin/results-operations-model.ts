import {isBassRaceStageOption} from '../participant/registration-classes.ts';
/** Pure helpers for the stage-scoped judging desk; service validation is authoritative. */
type R=Record<string,any>;
const clean=(value:unknown)=>String(value??'').normalize('NFKC').toLocaleLowerCase('ru')
 .replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact=(value:unknown)=>clean(value).replace(/\s+/g,'');
const normPlate=(value:unknown)=>compact(value).replace(/[abcekмhopctyx]/gi,(x:string)=>({
  a:'а',b:'в',c:'с',e:'е',k:'к',m:'м',h:'н',o:'о',p:'р',t:'т',x:'х',y:'у'
 } as Record<string,string>)[x.toLowerCase()]??x);
// Read the shared participant-stage decision first, matching the backend.
// Legacy per-registration inspection is a fallback, never an override.
export function judgingInspectionStatus(registration:R):'PASSED'|'FAILED'|'PENDING'{
 const status=(registration?.stageInspection??registration?.inspection)?.status;
 return status==='PASSED'||status==='FAILED'?status:'PENDING';
}
export function judgingNumbers(registration:R):number[]{
 const values=[registration?.participantNumber,
  ...(Array.isArray(registration?.numbers)?registration.numbers:[]).map((n:R)=>n.number),
  ...(Array.isArray(registration?.classes)?registration.classes:[]).map((c:R)=>c.number?.number)];
 return [...new Set(values.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))].sort((a,b)=>a-b);
}
export function canJudgeRegistration(registration:R):boolean{
 return registration?.status==='ACTIVE'&&judgingInspectionStatus(registration)==='PASSED';
}
const stringsForRegistration=(registration:R)=>{
 const participant=registration?.participant??{},car=registration?.car??{};
 const team=typeof participant.team==='string'?participant.team:participant.team?.name??'';
 return [participant.lastName,participant.firstName,participant.middleName,team,participant.city,
  car.brand,car.model,car.registrationNumber,car.registrationCountry,
  ...(registration?.classes??[]).flatMap((c:R)=>[c.class?.name,c.class?.code,c.class?.direction?.name])];
};
export function matchesJudgeSearch(registration:R,search:string):boolean{
 const nums=judgingNumbers(registration);
 const numbered=String(search??'').trim().match(/^[№#]\s*(\d+)$/);
 if(numbered)return nums.includes(Number(numbered[1]));
 const q=clean(search);
 if(!q)return true;
 if(/^\d+$/.test(q))return nums.includes(Number(q));
 const original=stringsForRegistration(registration);
 const haystack=clean([...original,...nums.map(String)].join(' '));
 const qWords=q.split(/\s+/);
 const plate=normPlate(registration.car?.registrationNumber);
 const joined=compact(q);
 return qWords.every(word=>haystack.includes(word))||
  (joined.length>=3&&plate.includes(normPlate(joined)));
}
export function filterJudgeRegistrations(registrations:R[],search:string,{passedOnly=false}={}):R[]{
 const sorted=registrations.filter(r=>r?.status==='ACTIVE'&&(!passedOnly||canJudgeRegistration(r)));
 const primaryNumber=(r:R)=>Number(r.participantNumber)>0?Number(r.participantNumber):(judgingNumbers(r)[0]??Infinity);
 return sorted.filter(r=>matchesJudgeSearch(r,search)).sort((a,b)=>
  primaryNumber(a)-primaryNumber(b)||
   String(a.participant?.lastName??'').localeCompare(String(b.participant?.lastName??''),'ru'));
}
export function remainingJudgingClasses(registration:R|undefined,results:R[]):R[]{
 if(!registration)return [];
 const used=new Set(results.filter(r=>r?.registration?.id===registration.id||r?.registrationId===registration.id)
  .map(r=>String(r?.registrationClassId??r?.registrationClass?.id??'')));
 return (registration.classes??[]).filter((c:R)=>c?.id&&!used.has(String(c.id))&&c.class);
}
export function judgingOverview(registrations:R[],results:R[]){
 const active=registrations.filter(r=>r?.status==='ACTIVE');
 const passed=active.filter(canJudgeRegistration);
 const failed=active.filter(r=>judgingInspectionStatus(r)==='FAILED');
 const awaiting=active.filter(r=>judgingInspectionStatus(r)==='PENDING');
 const remaining=passed.reduce((n,r)=>n+remainingJudgingClasses(r,results).length,0);
 return {registrations:active.length,admitted:passed.length,failed:failed.length,awaiting:awaiting.length,
  entered:results.length,remaining};
}
export function matchesJudgingResult(result:R,search:string):boolean{
 const reg=result.registration??{};
 return matchesJudgeSearch({...reg,classes:[result.registrationClass],participantNumber:reg.participantNumber},search);
}
export function judgingResultLink(stageId:string,registrationId?:string){
 const params=new URLSearchParams({stageId});
 if(registrationId){params.set('registrationId',registrationId);params.set('entry','1');}
 return '/admin/results?'+params.toString();
}

/** A judging write requires a deliberate final confirmation, never an implicit form submit. */
export function canConfirmJudgingResult({explicit,step,editing,valid,hasRegistration,hasClass}:{
 explicit:boolean;step:number;editing:boolean;valid:boolean;hasRegistration:boolean;hasClass:boolean
}):boolean{
 return explicit&&step===2&&valid&&(editing||(hasRegistration&&hasClass));
}

/** Only offer admitted registrations that still have at least one available class.
 * Previously completed participants remain in the protocol and can be corrected by ADMIN. */
export function pendingJudgeRegistrations(registrations:R[],results:R[],search:string):R[]{
 return filterJudgeRegistrations(registrations,search,{passedOnly:true})
  .filter(r=>remainingJudgingClasses(r,results).length>0);
}

/** Present saved places; never calculate or overwrite competition rankings here. */
export function groupJudgingResults(rows:R[]):{id:string;name:string;sort:number;rows:R[]}[]{
 const groups=new Map<string,{id:string;name:string;sort:number;rows:R[]}>();
 for(const row of rows){
  const direction=row?.registrationClass?.class?.direction??{},bass=isBassRaceStageOption(row?.registrationClass);
  const name=bass?'BassRace':String(direction.name??'Без направления');
  const id=bass?'bassrace':direction.id!=null?'id:'+String(direction.id):'name:'+name;
  if(!groups.has(id))groups.set(id,{id,name,sort:direction.sortOrder!=null&&Number.isFinite(Number(direction.sortOrder))?Number(direction.sortOrder):999,rows:[]});
  groups.get(id)!.rows.push(row);
 }
 const collator=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
 const classSort=(row:R)=>{
  const klass=row?.registrationClass?.class??{};
  const order=Number(klass.sortOrder);
  return klass.sortOrder!=null&&Number.isFinite(order)?order:999;
 };
 const placeSort=(row:R)=>{
  const value=row?.place;
  if(value===null||value===undefined||value==='')return Infinity;
  const n=Number(value);
  return Number.isFinite(n)&&n>0?n:Infinity;
 };
 const regNumber=(row:R)=>{
  const n=Number(row?.registrationClass?.number?.number??row?.registration?.participantNumber);
  return Number.isFinite(n)&&n>0?n:Infinity;
 };
 return [...groups.values()].sort((a,b)=>a.sort-b.sort||collator.compare(a.name,b.name)).map(group=>({
  ...group,
  rows:group.rows.map((row,index)=>({row,index})).sort((a,b)=>
    classSort(a.row)-classSort(b.row)||
    collator.compare(String(a.row?.registrationClass?.class?.name??''),String(b.row?.registrationClass?.class?.name??''))||
    (placeSort(a.row)===placeSort(b.row)?0:placeSort(a.row)-placeSort(b.row))||
    (regNumber(a.row)===regNumber(b.row)?0:regNumber(a.row)-regNumber(b.row))||
    a.index-b.index
  ).map(entry=>entry.row),
 }));
}

/** Operational call-up list, one row per admitted class entry without a saved
 * result. Use its own number (including BassRace), not the registration's
 * primary number; never infer attendance from a missing measurement. */
export function groupPendingMeasurements(registrations:R[],results:R[]){
 const rows=registrations.filter(canJudgeRegistration).flatMap(registration=>
  remainingJudgingClasses(registration,results).map(registrationClass=>({
   id:registrationClass.id,registration,registrationClass,
  })));
 return groupJudgingResults(rows);
}

export type JudgingEntryMode='spl'|'single';
export type SplEntry={registrationId:string;registrationClassId:string;value:string};
export function judgingEntryClasses(registration:R|undefined,results:R[],mode:JudgingEntryMode):R[]{
 if(!registration||!canJudgeRegistration(registration))return [];
 return remainingJudgingClasses(registration,results).filter(c=>{
  if(isBassRaceStageOption(c))return false;
  const direction=compact(c.class?.direction?.name);
  if(mode==='spl')return direction==='spl';
  return direction!=='spl';
 });
}
export const splParticipantKey=(registration:R|undefined)=>String(registration?.participantId??registration?.participant?.id??registration?.id??'');
export function canSubmitSplPair(slots:SplEntry[],registrations:R[],results:R[]):boolean{
 if(slots.length!==2)return false;
 const active=slots.filter(s=>s.registrationId||s.registrationClassId||s.value.trim());
 if(!active.length)return false;
 const selected=active.map(s=>registrations.find(r=>r.id===s.registrationId));
 if(new Set(selected.map(splParticipantKey)).size!==active.length)return false;
 return active.every((s,i)=>/^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(s.value.trim())&&Number.isFinite(Number(s.value.replace(',','.')))&&Number(s.value.replace(',','.'))>=0&&
  judgingEntryClasses(selected[i],results,'spl').some(c=>c.id===s.registrationClassId));
}
export type SplOutcome={index:number;ok:true}|{index:number;ok:false;error:string};
/** Existing single-result API: preserve per-lane outcomes, never imply atomicity. */
export async function submitSplPair(slots:SplEntry[],send:(slot:SplEntry)=>Promise<unknown>):Promise<SplOutcome[]>{
 const outcomes:SplOutcome[]=[];
 for(const [index,slot] of slots.entries()){
  if(!slot.registrationId)continue;
  try{await send(slot);outcomes.push({index,ok:true})}
  catch(e){outcomes.push({index,ok:false,error:e instanceof Error?e.message:'Не удалось сохранить результат'})}
 }
 return outcomes;
}

/** Search only eligible SPL entries. Sticker searches must not match BassRace
 * numbers assigned to a different class. Keep the current opposite lane excluded. */
export function searchSplParticipants(registrations:R[],results:R[],term:string,other?:R):R[]{
 return searchDirectionParticipants(registrations,results,term,'spl',other);
}

export const judgingDirectionKey=(classEntry:R)=>isBassRaceStageOption(classEntry)?'bassrace':compact(classEntry?.class?.direction?.name);
export function directionJudgingClasses(registration:R|undefined,results:R[],direction:string):R[]{
 if(!direction||direction==='bassrace')return [];
 return judgingEntryClasses(registration,results,direction==='spl'?'spl':'single').filter(c=>judgingDirectionKey(c)===direction);
}
export function automaticJudgingClass(classes:R[]):string{
 return classes.length===1?String(classes[0].id):'';
}
export function judgingDirections(registrations:R[],results:R[]){
 const directions=new Map<string,{key:string;name:string;sort:number;count:number}>();
 for(const registration of registrations){
  const entries=[...judgingEntryClasses(registration,results,'spl'),...judgingEntryClasses(registration,results,'single')];
  for(const key of new Set(entries.map(judgingDirectionKey).filter(Boolean))){
   const direction=entries.find(c=>judgingDirectionKey(c)===key)!.class.direction;
   const existing=directions.get(key);
   if(existing)existing.count++;
   else directions.set(key,{key,name:String(direction.name),sort:direction.sortOrder??999,count:1});
  }
 }
 return [...directions.values()].sort((a,b)=>(a.key==='spl'?-1:0)-(b.key==='spl'?-1:0)||a.sort-b.sort||a.name.localeCompare(b.name,'ru'));
}
export function searchDirectionParticipants(registrations:R[],results:R[],term:string,direction:string,other?:R):R[]{
 const raw=term.trim();
 const digits=raw.match(/^[№#]?\s*(\d+)$/);
 return filterJudgeRegistrations(registrations,'',{passedOnly:true}).filter(r=>{
  const classes=directionJudgingClasses(r,results,direction);
  if(!classes.length||(other&&splParticipantKey(r)===splParticipantKey(other)))return false;
  if(digits)return classes.some(c=>Number(c.number?.number??r.participantNumber)===Number(digits[1]))||Number(r.participantNumber)===Number(digits[1]);
  return matchesJudgeSearch(r,raw);
 });
}
