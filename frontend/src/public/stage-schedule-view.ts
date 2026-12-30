/** Read-only public schedule projection. Absence means compatibility with the
 * older API; any explicit malformed value is unavailable, never Moscow. */
export type StageScheduleFields={date?:unknown;startTimeMsk?:string|null;schedule?:unknown;hostCountryCode?:string|null;season?:{seriesCode?:string|null}|null};
type ScheduleView={kind:'absent'}|{kind:'unavailable';calendarDate:string|null}|{kind:'legacy'|'zoned';calendarDate:string;localTime:string;timeZone:string;startsAt:string;timestamp:number};
type Row=Record<string,unknown>;
const obj=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00.000Z'))&&new Date(x+'T00:00:00.000Z').toISOString().slice(0,10)===x;
const hm=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function knownStageDay(raw:unknown):string|null{
 if(raw instanceof Date)return Number.isFinite(raw.getTime())&&day(raw.toISOString().slice(0,10))?raw.toISOString().slice(0,10):null;
 if(typeof raw!=='string'||(raw.includes('T')&&!Number.isFinite(Date.parse(raw))))return null;
 const date=raw.match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/)?.[1];return day(date)?date:null;
}
function validTimestamp(value:unknown):number|null{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/.test(value))return null;
 const timestamp=Date.parse(value);return Number.isFinite(timestamp)&&new Date(timestamp).toISOString()===value?timestamp:null;
}
const zoneSyntax=(zone:string)=>zone.length<=64&&(zone==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(zone));
function zonedParts(timestamp:number,timeZone:string){
 if(!zoneSyntax(timeZone))return null;
 try{
  const instant=new Date(timestamp);
  const fields=new Intl.DateTimeFormat('en-GB-u-nu-latn',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant);
  const get=(type:Intl.DateTimeFormatPartTypes)=>fields.find(p=>p.type===type)?.value;
  const date=get('year')+'-'+get('month')+'-'+get('day'),time=get('hour')+':'+get('minute'),sec=get('second'),ms=instant.getUTCMilliseconds();
  if(!day(date)||!hm.test(time)||!sec||!/^\d{2}$/.test(sec))return null;
  return {date,time:time+(sec!=='00'||ms?':'+sec+(ms?'.'+String(ms).padStart(3,'0'):''):'')};
 }catch{return null}
}
export function scheduleLocalCalendarDay(timestamp:number,timeZone:string):string|null{return zonedParts(timestamp,timeZone)?.date??null;}
export function stageScheduleView(stage:StageScheduleFields|null|undefined):ScheduleView{return scheduleView(stage,false);}
/** Regional calendar V1's server validates the named zone and supplies its
 * exact offset at the event instant. Never ask browser tzdb to reinterpret it. */
export function regionalStageScheduleView(stage:StageScheduleFields|null|undefined):ScheduleView{return scheduleView(stage,true);}
function scheduleView(stage:StageScheduleFields|null|undefined,regional:boolean):ScheduleView{
 if(!stage||!Object.hasOwn(stage,'schedule'))return {kind:'absent'};
 const value=stage.schedule;
 // A known civil day is useful even if the time is invalid. If the projection
 // and the independent Stage.date disagree, neither is presented as confirmed.
 const projectedDay=obj(value)&&day(value.calendarDate)?value.calendarDate:null;
 const actualDay=knownStageDay(stage.date);
 const corroboratedDay=projectedDay!==null&&actualDay===projectedDay?projectedDay:null;
 const unavailable:ScheduleView={kind:'unavailable',calendarDate:corroboratedDay};
 // Only a fully validated zoned instant may establish the civil day by itself.
 // An incomplete projection is never evidence of a date without Stage.date.
 const calendarDate=corroboratedDay??(!regional&&stage.date===undefined&&obj(value)&&value.status==='ZONED'?projectedDay:null);
 if(!obj(value)||!calendarDate||(value.status!=='LEGACY_MSK'&&value.status!=='ZONED')||typeof value.localTime!=='string'||typeof value.timeZone!=='string')return unavailable;
 const timestamp=validTimestamp(value.startsAt);if(timestamp===null)return unavailable;
 if(value.status==='LEGACY_MSK'){
  if(regional)return unavailable;
  if(value.timeZone!=='Europe/Moscow'||!hm.test(value.localTime)||(stage.startTimeMsk!=null&&stage.startTimeMsk!==value.localTime)||timestamp!==Date.parse(calendarDate+'T'+value.localTime+':00+03:00')||(stage.hostCountryCode!=null&&stage.hostCountryCode!=='RU')||(stage.season?.seriesCode!=null&&stage.season.seriesCode!=='RU'))return unavailable;
 }else if(regional){
  if(!zoneSyntax(value.timeZone)||!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{3})?)?$/.test(value.localTime)||typeof value.utcOffsetSeconds!=='number'||!Number.isSafeInteger(value.utcOffsetSeconds)||Math.abs(value.utcOffsetSeconds)>14*3600||value.utcOffsetSeconds%60!==0)return unavailable;
  const wall=Date.parse(calendarDate+'T'+value.localTime+(value.localTime.length===5?':00':'')+'Z');
  if(wall-timestamp!==value.utcOffsetSeconds*1000)return unavailable;
 }else{
  const local=zonedParts(timestamp,value.timeZone);if(!local||local.date!==calendarDate||local.time!==value.localTime)return unavailable;
 }
 return {kind:value.status==='LEGACY_MSK'?'legacy':'zoned',calendarDate,localTime:value.localTime,timeZone:value.timeZone,startsAt:value.startsAt as string,timestamp};
}

/** The projection already round-tripped the named zone at this instant.
 * Measure its actual wall-clock offset, preserving fractional and DST offsets. */
export function scheduleUtcOffsetLabel(calendarDate:string,localTime:string,timestamp:number):string|null{
 if(!day(calendarDate)||!/^\d{2}:\d{2}(?::[0-5]\d(?:\.\d{3})?)?$/.test(localTime)||!Number.isFinite(timestamp))return null;
 const wall=Date.parse(calendarDate+'T'+localTime+(localTime.length===5?':00':'')+'Z');
 const offsetSeconds=(wall-timestamp)/1000;
 if(!Number.isSafeInteger(offsetSeconds)||Math.abs(offsetSeconds)>=86400)return null;
 const absolute=Math.abs(offsetSeconds),hours=Math.floor(absolute/3600),minutes=Math.floor(absolute/60)%60,seconds=absolute%60;
 return 'UTC'+(offsetSeconds<0?'-':'+')+hours+(minutes||seconds?':'+String(minutes).padStart(2,'0'):'')+(seconds?':'+String(seconds).padStart(2,'0'):'');
}
