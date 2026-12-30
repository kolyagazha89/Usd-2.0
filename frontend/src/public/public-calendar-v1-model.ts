import {regionalStageScheduleView} from './stage-schedule-view.ts';

const scopePattern=/^[A-Z][A-Z0-9_-]{1,31}$/;
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const countryPattern=/^[A-Z]{2}$/;
const cursorPattern=/^[A-Za-z0-9_-]{1,1024}$/;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const scope=(v:unknown):v is string=>typeof v==='string'&&scopePattern.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&idPattern.test(v);
const country=(v:unknown):v is string=>typeof v==='string'&&countryPattern.test(v);
const label=(v:unknown,max=250):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const year=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const publicCalendarEnabled=(gate:unknown,venue:boolean)=>gate==='ISOLATED_PUBLIC_CALENDAR_READ_V1'&&!venue;
export type CalendarRoute={state:'ready';seriesCode:string|null;seasonId:string|null}|{state:'invalid'|'unsupported'};
/** Distinct calendar-only route: never a full sporting capability, never an
 * implicit RU scope. Legacy routes are not intercepted unless explicitly asked. */
export function readPublicCalendarRoute(path:string,enabled:boolean):CalendarRoute|null{
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;
 let url:URL;try{url=new URL(path,'https://calendar.invalid');}catch{return null;}
 if(url.origin!=='https://calendar.invalid'||!['/stages','/stages/'].includes(url.pathname))return null;
 const p=url.searchParams,ss=p.getAll('scope'),marker=p.getAll('calendar');
 const markerAlias=[...p.keys()].some(k=>k!=='calendar'&&/^calendar(?:$|\[|\.)/i.test(k));
 const explicit=marker.length>0||markerAlias||ss.some(v=>v!=='RU'&&scope(v));
 if(!explicit)return null;
 if(markerAlias||url.hash||[...p.keys()].some(k=>!['scope','calendar','seasonId'].includes(k))||marker.length>1||(marker.length===1&&marker[0]!=='regional')||ss.length>1||(ss.length===1&&!scope(ss[0])))return {state:'invalid'};
 const seasons=p.getAll('seasonId');if(seasons.length>1||(seasons.length===1&&(!id(seasons[0])||ss.length!==1)))return {state:'invalid'};
 if(!enabled||ss[0]==='RU')return {state:'unsupported'};
 return {state:'ready',seriesCode:ss[0]??null,seasonId:seasons[0]??null};
}
export function publicCalendarHref(seriesCode:string|null,seasonId:string|null=null){
 if(seriesCode!==null&&(!scope(seriesCode)||seriesCode==='RU')||seasonId!==null&&(!id(seasonId)||seriesCode===null))throw Error('Invalid calendar route');
 const p=new URLSearchParams({calendar:'regional'});if(seriesCode!==null)p.set('scope',seriesCode);if(seasonId!==null)p.set('seasonId',seasonId);return '/stages?'+p;
}
export type CalendarSeries={code:string;kind:'NATIONAL'|'INTERNATIONAL';countryCode:string|null};
export type CalendarChoice=CalendarSeries&{label:string};
export type CalendarSeason={id:string;year:number;name:string;seriesCode:string;status:'ACTIVE'|'ARCHIVED'};
export type CalendarStage={id:string;seasonId:string;seriesCode:string;stageNumber:number;name:string;city:string|null;date:string;hostCountryCode:string|null;status:'PUBLISHED'|'COMPLETED';kind:'OPENING'|'REGULAR'|'FINAL'|'WINTER_CUP'|null;schedule:unknown};
export type CalendarPage<T>={items:T[];nextCursor:string|null};
const flags=(v:unknown):v is Record<string,unknown>=>object(v)&&v.version===1&&v.capability==='PUBLIC_CALENDAR_ONLY_V1'&&v.readOnly===true&&v.calendarAuthorized===true&&v.publicActivationAuthorized===false&&v.registrationAuthorized===false;
function series(v:unknown):CalendarSeries|null{
 if(!object(v)||!scope(v.code)||v.code==='RU')return null;
 if(v.kind==='NATIONAL'&&country(v.countryCode)&&v.code!=='INT'&&(v.code==='RU')===(v.countryCode==='RU'))return {code:v.code,kind:'NATIONAL',countryCode:v.countryCode};
 if(v.kind==='INTERNATIONAL'&&v.code==='INT'&&v.countryCode===null)return {code:v.code,kind:'INTERNATIONAL',countryCode:null};
 return null;
}
export const sameCalendarSeries=(a:CalendarSeries,b:CalendarSeries)=>a.code===b.code&&a.kind===b.kind&&a.countryCode===b.countryCode;
export function parseCalendarCatalog(raw:unknown):CalendarChoice[]|null{
 if(!flags(raw)||!Array.isArray(raw.items)||raw.items.length>32)return null;
 const codes=new Set<string>(),countries=new Set<string>(),result:CalendarChoice[]=[];
 for(const row of raw.items){const s=series(row);if(!s||!object(row)||!label(row.label,160)||codes.has(s.code)||(s.countryCode!==null&&countries.has(s.countryCode)))return null;codes.add(s.code);if(s.countryCode!==null)countries.add(s.countryCode);result.push({...s,label:row.label});}
 return result;
}
function season(v:unknown,code:string):CalendarSeason|null{
 if(!object(v)||!id(v.id)||!year(v.year)||!label(v.name)||v.seriesCode!==code||(v.status!=='ACTIVE'&&v.status!=='ARCHIVED'))return null;
 return {id:v.id,year:v.year,name:v.name,seriesCode:code,status:v.status};
}
function envelope(raw:unknown,expected:CalendarSeries,limit:number):raw is Record<string,unknown>&{items:unknown[];nextCursor:string|null}{
 if(!flags(raw)||raw.limit!==limit||!Array.isArray(raw.items)||raw.items.length>limit)return false;
 const actual=series(raw.series);return !!actual&&sameCalendarSeries(actual,expected)&&(raw.nextCursor===null||typeof raw.nextCursor==='string'&&cursorPattern.test(raw.nextCursor)&&raw.items.length===limit);
}
function unique<T extends {id:string}>(items:T[]){return new Set(items.map(x=>x.id)).size===items.length;}
export function parseCalendarSeasons(raw:unknown,expected:CalendarSeries):CalendarPage<CalendarSeason>|null{
 if(!envelope(raw,expected,30))return null;const rows:CalendarSeason[]=[];
 for(const item of raw.items){const row=season(item,expected.code);if(!row)return null;rows.push(row);}
 if(!unique(rows))return null;return {items:rows,nextCursor:raw.nextCursor};
}
export function parseCalendarStages(raw:unknown,expected:CalendarSeries,seasonId:string):(CalendarPage<CalendarStage>&{season:CalendarSeason})|null{
 if(!envelope(raw,expected,12))return null;
 const s=season(raw.season,expected.code);if(!s||s.id!==seasonId)return null;
 const rows:CalendarStage[]=[];
 for(const item of raw.items){
  if(!object(item)||!id(item.id)||item.seriesCode!==expected.code||item.seasonId!==seasonId||!Number.isSafeInteger(item.stageNumber)||Number(item.stageNumber)<1||!label(item.name)||(item.city!==null&&!label(item.city))||!date(item.date)||(item.hostCountryCode===null?expected.code!=='RU':!country(item.hostCountryCode))||(item.status!=='PUBLISHED'&&item.status!=='COMPLETED')||!(item.kind===null||item.kind==='OPENING'||item.kind==='REGULAR'||item.kind==='FINAL'||item.kind==='WINTER_CUP')||!object(item.schedule))return null;
  const row:CalendarStage={id:item.id,seasonId,seriesCode:expected.code,stageNumber:item.stageNumber as number,name:item.name,city:item.city as string|null,date:item.date,hostCountryCode:item.hostCountryCode as string|null,status:item.status,kind:item.kind,schedule:item.schedule};
  const schedule=regionalStageScheduleView({...row,season:{seriesCode:expected.code}});
  // Preserve a corroborated civil day even if explicit time is unavailable;
  // never infer Moscow or manufacture schedule values from malformed payloads.
  if(schedule.kind==='absent'||!schedule.calendarDate)return null;
  // Rebuild the transport allowlist rather than retaining unexpected nested
  // fields. A malformed but corroborated time is explicitly unavailable.
  row.schedule=schedule.kind==='unavailable'?{status:'UNAVAILABLE',calendarDate:schedule.calendarDate,timeZone:null,localTime:null,startsAt:null}:
   {status:schedule.kind==='legacy'?'LEGACY_MSK':'ZONED',calendarDate:schedule.calendarDate,timeZone:schedule.timeZone,localTime:schedule.localTime,startsAt:schedule.startsAt,utcOffsetSeconds:item.schedule.utcOffsetSeconds};
  rows.push(row);
 }
 if(!unique(rows))return null;return {items:rows,nextCursor:raw.nextCursor,season:s};
}
export const calendarApiRoot='/competition-contexts/public/calendar-v1';
export function calendarPagePath(kind:'seasons'|'stages',seriesCode:string,seasonId:string|null,cursor:string|null){
 if(!scope(seriesCode)||seriesCode==='RU'||(kind==='stages'?!id(seasonId):seasonId!==null)||cursor!==null&&!cursorPattern.test(cursor))throw Error('Invalid calendar page');
 const q=new URLSearchParams({seriesCode});if(seasonId!==null)q.set('seasonId',seasonId);if(cursor!==null)q.set('cursor',cursor);return `${calendarApiRoot}/${kind}?${q}`;
}
/** An overlapping page or cycling cursor isn't safe to append. */
export function appendCalendarPage<T extends {id:string}>(previous:CalendarPage<T>,next:CalendarPage<T>,seenCursors:ReadonlySet<string>):CalendarPage<T>|null{
 if(previous.nextCursor===null||next.nextCursor!==null&&(next.nextCursor===previous.nextCursor||seenCursors.has(next.nextCursor))||!unique([...previous.items,...next.items]))return null;
 return {items:[...previous.items,...next.items],nextCursor:next.nextCursor};
}
