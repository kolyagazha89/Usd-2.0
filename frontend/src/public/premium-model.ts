import {stageScheduleView,scheduleLocalCalendarDay,scheduleUtcOffsetLabel,type StageScheduleFields} from './stage-schedule-view.ts';
import {isDbRecordEligible,resultNumericValue} from '../public-result-utils.ts';
/**
 * Stages are scheduled by calendar day, not by their UTC instant.
 * An ISO date stored at midnight UTC must still be shown on that date for
 * visitors west of UTC (otherwise it disappears the previous evening).
 */
function stageCalendarDay(value:unknown):string|null{
 const date=value instanceof Date?value:typeof value==='string'||typeof value==='number'?new Date(value):null;
 if(!date||!Number.isFinite(date.getTime()))return null;
 const iso=typeof value==='string'?value.match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/):null;
 if(iso){
  const [year,month,day]=iso[1].split('-').map(Number);
  const calendar=new Date(Date.UTC(year,month-1,day));
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day)return null;
  return iso[1];
 }
 return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
const moscowDayFormatter=new Intl.DateTimeFormat('en-GB',{
 timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',
});
function moscowCalendarDay(value:Date):string{
 const parts=Object.fromEntries(moscowDayFormatter.formatToParts(value).map(part=>[part.type,part.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}

/** A competition date is a calendar day; its start is a separate Moscow wall-clock time. */
export function stageStartTimestamp(stage:StageScheduleFields):number|null{
 const projected=stageScheduleView(stage);
 if(projected.kind!=='absent')return projected.kind==='unavailable'?null:projected.timestamp;
 const day=stageCalendarDay(stage?.date);
 const time=stage?.startTimeMsk??'10:00';
 if(!day||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
 const target=Date.parse(day+'T'+time+':00+03:00');
 return Number.isFinite(target)?target:null;
}
export function stageCountdownSeconds(stage:StageScheduleFields,now=Date.now()):number|null{
 const target=stageStartTimestamp(stage);
 return target===null?null:Math.max(0,Math.floor((target-now)/1000));
}
export function stageStartLabel(stage:StageScheduleFields):string{
 const projected=stageScheduleView(stage);
 if(projected.kind==='unavailable')return 'Время уточняется';
 if(projected.kind==='legacy')return projected.localTime+' МСК';
 if(projected.kind==='zoned')return projected.localTime+' · местное время ('+(scheduleUtcOffsetLabel(projected.calendarDate,projected.localTime,projected.timestamp)??projected.timeZone)+')';
 return (stage?.startTimeMsk??'10:00')+' МСК';
}
export function nextPublishedStage(stages:any[]=[],now=Date.now()){
 const today=Number.isFinite(now)?moscowCalendarDay(new Date(now)):null;
 if(!today)return undefined;
 const eligible=stages.flatMap(stage=>{
  if(stage?.status!=='PUBLISHED'||stage?.isDeleted===true)return [];
  const projected=stageScheduleView(stage);
  if(projected.kind==='unavailable')return [];
  const day=projected.kind==='absent'?stageCalendarDay(stage?.date):projected.calendarDate;
  const localToday=projected.kind==='zoned'?scheduleLocalCalendarDay(now,projected.timeZone):today;
  return day!==null&&localToday!==null&&day>=localToday?[{stage,day,projected}]:[];
 });
 // Legacy-only API responses retain stable civil-day ordering, including ties.
 if(!eligible.some(row=>row.projected.kind!=='absent'))return eligible.sort((a,b)=>a.day.localeCompare(b.day))[0]?.stage;
 // Mixed or explicit schedules: choose the earliest actual instant among the
 // eligible local calendar days. Unknown legacy starts do not outrank a known
 // event; stable ties retain the old day order.
 return eligible.map(row=>({...row,startsAt:stageStartTimestamp(row.stage)})).sort((a,b)=>{
  if(a.startsAt===null&&b.startsAt!==null)return 1;
  if(a.startsAt!==null&&b.startsAt===null)return -1;
  return (a.startsAt??0)-(b.startsAt??0)||a.day.localeCompare(b.day);
 })[0]?.stage;
}

export function publishedNews(rows:any[]=[],now=Date.now()){
 return rows.filter(row=>{
  if(!row||row.isPublished===false)return false;
  if(!row.publishedAt)return true;
  const publishedAt=new Date(row.publishedAt).getTime();
  return Number.isFinite(publishedAt)&&publishedAt<=now;
 }).slice().sort((a,b)=>{
  const date=(row:any)=>{const value=new Date(row.publishedAt||row.createdAt||0).getTime();return Number.isFinite(value)?value:0};
  return date(b)-date(a);
 });
}
export function teamGroups(people:any[]=[]){
 const groups=new Map<string,{name:string;members:any[]}>();
 for(const person of people){
  if(!person||typeof person!=='object')continue;
  const name=String(person.team??'').trim().replace(/\s+/g,' '),key=name.toLocaleLowerCase('ru');
  if(person.isPublic===false||!key||['без команды','нет','—','-'].includes(key))continue;
  const team=groups.get(key)??{name,members:[]};team.members.push(person);groups.set(key,team);
 }
 return [...groups.values()].sort((a,b)=>b.members.length-a.members.length||a.name.localeCompare(b.name,'ru'));
}
export function safeHref(value:unknown){
 const text=String(value??'').trim();if(!text||/[\u0000-\u001f\u007f]/.test(text)||text.startsWith('//')||text.includes('\\'))return '';
 if(text.startsWith('/'))return text;
 try{const url=new URL(text);return ['https:','http:','mailto:','tel:'].includes(url.protocol)?url.href:''}catch{return ''}
}
export function stageRegistrationPath(id:string){return '/login?next='+encodeURIComponent('/participant/register?stageId='+encodeURIComponent(id))}
export function highestDbRecord(rows:any[]){
 return rows.filter(isDbRecordEligible)
  .sort((a,b)=>resultNumericValue(b)-resultNumericValue(a))[0];
}
export function personName(person:any){return [person?.lastName,person?.firstName,person?.middleName].filter(Boolean).join(' ')||'Участник USD'}
export function carName(car:any){return [car?.brand,car?.model].map(value=>String(value??'').trim()).filter(value=>value&&!/^(не указано|не указан|нет|—|-)$/i.test(value)).join(' ')||'Автомобиль USD'}
export function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]??'').join('').toLocaleUpperCase('ru')}
export function stageDate(value:unknown,includeYear=true){
 const day=stageCalendarDay(value);
 if(!day)return 'Дата уточняется';
 // Stage dates are calendar days, not UTC instants. Formatting an ISO midnight
 // in the viewer's timezone shifts the advertised day for some visitors.
 const date=new Date(day+'T00:00:00.000Z');
 return Number.isNaN(date.getTime())?'Дата уточняется':new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',...(includeYear?{year:'numeric'}:{}),timeZone:'UTC'}).format(date);
}
export function stageEventDate(stage:StageScheduleFields,includeYear=true){
 const projected=stageScheduleView(stage);
 return stageDate(projected.kind==='absent'?stage.date:projected.calendarDate,includeYear);
}
export function stageEventDateTime(stage:StageScheduleFields){
 const projected=stageScheduleView(stage);
 if(projected.kind==='unavailable'&&!projected.calendarDate)return 'Дата и время уточняются';
 return stageEventDate(stage)+' · '+stageStartLabel(stage);
}
export function countLabel(count:number,one:string,few:string,many:string){const form=new Intl.PluralRules('ru').select(count);return count+' '+(form==='one'?one:form==='few'?few:many)}
