import {isPublicBassRaceClass} from '../public-result-utils.ts';
import {resultEntryNumber} from './home-results-model.ts';
const norm=(v:unknown)=>String(v??'').trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
const compact=(v:unknown)=>norm(v).replace(/[^\p{L}\p{N}]/gu,'');
export const scoreClass=(r:any)=>r.registrationClass?.class??r.class??r.result?.registrationClass?.class??{};
export const scorePerson=(r:any)=>r.participant??r.registration?.participant??r.result?.registration?.participant;
export const scoreCar=(r:any)=>r.registration?.car??r.car??r.result?.registration?.car;
export function scoreDirection(r:any):string{
 const c=scoreClass(r),name=String(c.direction?.name??c.direction?.code??r.direction?.name??r.direction??'').trim(),id=compact(name+' '+String(c.name??'')+' '+String(c.code??''));
 if(isPublicBassRaceClass(c,name))return 'BassRace';
 if(/stormwall|hurrican|ураган/.test(id))return 'Hurrican';
 const d=compact(name);
 if(/bfspl/.test(d))return 'BFSPL';
 if(/bdw|dbw/.test(d))return 'BDW SPL';
 if(d==='spl')return 'SPL';
 return name||'Другие';
}
export function scoreUnit(r:any):string{
 const c=scoreClass(r),u=compact(r.unit??c.unit);
 if(['mps','ms','мс'].includes(u)||scoreDirection(r)==='Hurrican')return 'м/с';
 if(['db','dbs','дб'].includes(u)||!u)return 'дБ';
 return String(r.unit??c.unit);
}
export function officialPlace(r:any):number|null{
 const raw=r.place??r.position??r.result?.place;
 if(raw==null||raw===''||typeof raw==='boolean')return null;
 const n=Number(raw);return Number.isSafeInteger(n)&&n>0?n:null;
}
export function measurement(r:any):number|null{
 const raw=r.value??r.score??r.result?.value??(typeof r.result==='number'||typeof r.result==='string'?r.result:null);
 if((typeof raw!=='number'&&typeof raw!=='string')||String(raw).trim()==='')return null;
 const n=Number(raw);return Number.isFinite(n)&&n>=0?n:null;
}
export function scoreKey(r:any):string{
 const c=scoreClass(r);
 return JSON.stringify([scoreDirection(r),c.id??r.classId??r.registrationClass?.classId??c.code??c.name??'',scoreUnit(r)]);
}
export type ProtocolGroup={key:string;direction:string;name:string;unit:string;order:number;rows:any[]};
const order=['SPL','BFSPL','BDW SPL','Hurrican','BassRace'];
const directionOrder=(d:string)=>{const i=order.indexOf(d);return i<0?order.length:i};
export function groupProtocol(rows:any[]):ProtocolGroup[]{
 const groups=new Map<string,ProtocolGroup>();
 for(const r of rows){
  const c=scoreClass(r),key=scoreKey(r);
  if(!groups.has(key))groups.set(key,{key,direction:scoreDirection(r),name:c.name??'Класс не указан',unit:scoreUnit(r),order:Number(c.sortOrder)||0,rows:[]});
  groups.get(key)!.rows.push(r);
 }
 return [...groups.values()].map(g=>({...g,rows:g.rows.slice().sort((a,b)=>(officialPlace(a)??Infinity)-(officialPlace(b)??Infinity))})).sort((a,b)=>directionOrder(a.direction)-directionOrder(b.direction)||a.direction.localeCompare(b.direction,'ru')||a.order-b.order||a.name.localeCompare(b.name,'ru',{numeric:true}));
}
export function leaderGap(g:ProtocolGroup,r:any):number|null{
 if(!['SPL','BFSPL','BDW SPL','Hurrican'].includes(g.direction)||scoreKey(r)!==g.key||officialPlace(r)===null)return null;
 const winners=g.rows.filter(x=>officialPlace(x)===1).map(measurement),v=measurement(r);
 if(!winners.length||winners[0]===null||winners.some(x=>x!==winners[0])||v===null||v>winners[0])return null;
 return Number((winners[0]-v).toFixed(3));
}
export function protocolNumber(r:any):number|null{
 const value=r.registrationClass?.number;
 const number=typeof value==='number'||typeof value==='string'?Number(value):resultEntryNumber(r);
 return number!==null && Number.isSafeInteger(number) && number>0 ? number : null;
}
export function protocolMatches(r:any,query:string):boolean{
 const p=scorePerson(r),car=scoreCar(r),c=scoreClass(r),number=protocolNumber(r);
 const hay=norm([p?.lastName,p?.firstName,p?.middleName,p?.isPublic===false?'':p?.team,car?.brand,car?.model,c.name,scoreDirection(r)].filter(v=>v!=null).join(' '));
 // Explicit competition numbers match exactly. Plain digits can still be a car model.
 return norm(query).replace(/№\s*(?=\d)/g,'№').split(/\s+/).every(word=>{
  const match=word.match(/^№?(\d+)$/);
  const sameNumber=match && Number(match[1])===number;
  return Boolean(sameNumber)||(!word.startsWith('№')&&hay.includes(word));
 });
}
