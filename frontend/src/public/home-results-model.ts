import {isDbRecordEligible,resultNumericValue,sortRecordRows} from '../public-result-utils.ts';

export function resultClass(row:any){
 return row?.registrationClass?.class??row?.class??row?.result?.registrationClass?.class??{};
}
export function resultEntryNumber(row:any):number|null{
 const candidate=row?.registrationClass?.number?.number??row?.registration?.participantNumber??row?.registration?.number??row?.participantNumber;
 if(candidate===null||candidate===undefined||candidate==='')return null;
 const number=Number(candidate);
 return Number.isInteger(number)&&number>0?number:null;
}
export function groupLiveByClass(rows:any[]){
 const groups=new Map<string,{key:string;name:string;direction:string;sortDirection:number;sortClass:number;rows:any[]}>();
 for(const row of rows){
  if(!row||typeof row!=='object')continue;
  const cls=resultClass(row),direction=cls.direction??{};
  const name=String(cls.name??'').trim()||'Класс не указан';
  const directionName=String(direction.name??'').trim();
  const key=String(cls.id??row.registrationClass?.classId??[directionName,name].join(':')).toLocaleLowerCase('ru');
  let group=groups.get(key);
  if(!group){
   group={key,name,direction:directionName,sortDirection:Number(direction.sortOrder??999),sortClass:Number(cls.sortOrder??999),rows:[]};
   groups.set(key,group);
  }
  group.rows.push(row);
 }
 const place=(r:any)=>{const n=Number(r.place??r.position);return Number.isInteger(n)&&n>0?n:Number.MAX_SAFE_INTEGER};
 return [...groups.values()].map(group=>({
  ...group,
  rows:group.rows.slice().sort((a,b)=>place(a)-place(b)||resultNumericValue(b)-resultNumericValue(a)),
 })).sort((a,b)=>a.sortDirection-b.sortDirection||a.sortClass-b.sortClass||a.name.localeCompare(b.name,'ru',{numeric:true}));
}
/** Official record holder comes exclusively from the published result.
 * Optional profile visibility must not erase an athlete from the results history.
 * Do not use unsanitized top-level profile fields.
 */
export function recordHolderName(record:any):string{
 const participant=record?.result?.registration?.participant;
 if(!participant)return 'Участник USD';
 const name=[participant.lastName,participant.firstName,participant.middleName]
  .filter(value=>typeof value==='string'&&value.trim())
  .map(value=>value.trim()).join(' ');
 return name||'Участник USD';
}

export function otherHomepageRecords(rows:any[],bestId:string){
 return sortRecordRows(rows.filter(isDbRecordEligible)).filter(r=>r.id!==bestId);
}

/** Homepage podium: three SPL, two BFSPL and one BDW SPL first places.
 * Never promote a second place to fill a missing direction's slot. */
export function homepageLatestWinners(rows:any[]):any[]{
 const limits=new Map([['SPL',3],['BFSPL',2],['BDWSPL',1]]);
 const chosen=new Map<string,any[]>();
 for(const row of Array.isArray(rows)?rows:[]){
  if(!row||Number(row.place??row.position)!==1)continue;
  const direction=String(resultClass(row).direction?.name??'').toUpperCase().replace(/[^A-Z]/g,'');
  const limit=limits.get(direction);
  if(!limit)continue;
  const list=chosen.get(direction)??[];
  if(list.length>=limit)continue;
  const classId=String(resultClass(row).id??resultClass(row).name??'');
  if(list.some(item=>String(resultClass(item).id??resultClass(item).name??'')===classId))continue;
  list.push(row);
  chosen.set(direction,list);
 }
 return [...limits.keys()].flatMap(direction=>chosen.get(direction)??[]);
}

const liveDirectionOrder=['spl','bfspl','bdwspl','hurrican'];
const liveDirectionLabels:Record<string,string>={spl:'SPL',bfspl:'BFSPL',bdwspl:'BDW SPL',bassrace:'BassRace',hurrican:'Hurrican'};
const directionIdentity=(value:unknown)=>String(value??'').toLowerCase().replace(/[^a-z0-9а-яё]/g,'');
function liveDirection(cls:any){
 const direction=String(cls?.direction?.name??'').trim(),name=directionIdentity(direction);
 const identity=[name,directionIdentity(cls?.name),directionIdentity(cls?.code)].join(' ');
 const key=identity.includes('bassrace')?'bassrace':
  identity.includes('hurrican')||identity.includes('stormwall')?'hurrican':
  identity.includes('bfspl')?'bfspl':
  identity.includes('bdw')||identity.includes('dbwspl')?'bdwspl':
  name==='spl'?'spl':'other:'+(name||'unknown');
 return {key,label:liveDirectionLabels[key]??(direction||'Другие классы')};
}
/** Keep every non-BassRace published result; active stage classes add empty directions before
 * their first measurement, never hypothetical directions from the global catalog. */
export function groupLiveDirections(rows:any[],stageClasses:any[]=[]){
 const groups=new Map<string,{key:string;label:string;classKeys:Set<string>;rows:any[]}>();
 const add=(cls:any,row?:any)=>{
  const direction=liveDirection(cls);
  if(direction.key==='bassrace')return; // BassRace is entered/imported after the event, not broadcast in LIVE.
  let group=groups.get(direction.key);
  if(!group){group={...direction,classKeys:new Set<string>(),rows:[]};groups.set(direction.key,group)}
  const key=String(cls?.id??row?.registrationClass?.classId??[direction.key,cls?.name??''].join(':'));
  group.classKeys.add(key);
  if(row)group.rows.push(row);
 };
 for(const stageClass of Array.isArray(stageClasses)?stageClasses:[]){
  if(stageClass?.isActive!==false&&stageClass?.class&&stageClass.class.isActive!==false&&stageClass.class.direction?.isActive!==false)add(stageClass.class);
 }
 for(const row of Array.isArray(rows)?rows:[]){if(row&&typeof row==='object')add(resultClass(row),row)}
 const rank=(key:string)=>{const n=liveDirectionOrder.indexOf(key);return n<0?liveDirectionOrder.length:n};
 return [...groups.values()].sort((a,b)=>rank(a.key)-rank(b.key)||a.label.localeCompare(b.label,'ru')).map(g=>({
  key:g.key,label:g.label,classCount:g.classKeys.size,rows:groupLiveByClass(g.rows).flatMap(c=>c.rows),
 }));
}
