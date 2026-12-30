/**
 * Stage.date is a civil calendar date (legacy UTC date/noon convention), not
 * an event instant. Explicit future schedules use an IANA zone + startsAt
 * timestamptz. Never infer an event zone from a city, country or server TZ.
 */
export type StageScheduleInput={
 date?:unknown;
 startTimeMsk?:string|null;
 hostCountryCode?:string|null;
 eventTimeZone?:string|null;
 startsAt?:Date|string|null;
 season?:{seriesCode?:string|null}|null;
};
type FailedReason='INVALID_CALENDAR_DATE'|'INVALID_LEGACY_TIME'|'ZONE_REQUIRED'|'INVALID_EXPLICIT_SCHEDULE';
export type StageSchedule=
 | {status:'LEGACY_MSK'|'ZONED';calendarDate:string;timeZone:string;localTime:string;startsAt:string}
 | {status:'UNAVAILABLE';calendarDate:string|null;timeZone:null;localTime:null;startsAt:null;reason:FailedReason};

const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function validCalendarDate(day:string):boolean{
 if(!dayPattern.test(day))return false;
 const d=new Date(day+'T00:00:00.000Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day;
}
export function stageCalendarDate(value:unknown):string|null{
 if(value instanceof Date){
  if(!Number.isFinite(value.getTime()))return null;
  const day=value.toISOString().slice(0,10);
  return validCalendarDate(day)?day:null;
 }
 if(typeof value==='string'){
  if(value.includes('T')&&!Number.isFinite(Date.parse(value)))return null;
  const day=value.match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/)?.[1];
  return day&&validCalendarDate(day)?day:null;
 }
 return null;
}

/** Restrict to named IANA identifiers (plus UTC), not numeric offsets or
 * abbreviations. Intl validates that tzdb actually knows the identifier. */
function localParts(instant:Date,zone:string){
 if(zone.length>64||!(zone==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(zone)))return null;
 try{
  const parts=new Intl.DateTimeFormat('en-GB-u-nu-latn',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant);
  const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value;
  const day=get('year')+'-'+get('month')+'-'+get('day');
  const hm=get('hour')+':'+get('minute');
  const sec=get('second');
  if(!validCalendarDate(day)||!timePattern.test(hm)||!sec||!/^\d{2}$/.test(sec))return null;
  const ms=instant.getUTCMilliseconds();
  return {day,time:hm+(sec!=='00'||ms?':'+sec+(ms?'.'+String(ms).padStart(3,'0'):''):'')};
 }catch{return null}
}
function validInstant(value:Date|string|null|undefined):Date|null{
 if(value instanceof Date)return Number.isFinite(value.getTime())?value:null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)||!validCalendarDate(value.slice(0,10)))return null;
 const d=new Date(value);
 return Number.isFinite(d.getTime())?d:null;
}

/** Future edit contract: explicit offset-bearing instant selects a specific
 * DST fold; local date+time must round-trip in the given IANA timezone.
 * Non-existent local times (DST gaps) cannot round-trip; no implicit shift. */
export function validateZonedStageStart(input:{calendarDate:string;localTime:string;timeZone:string;startsAt:string}):boolean{
 if(!input||typeof input.calendarDate!=='string'||typeof input.localTime!=='string'||typeof input.timeZone!=='string'||typeof input.startsAt!=='string'||!validCalendarDate(input.calendarDate)||!timePattern.test(input.localTime))return false;
 const instant=validInstant(input.startsAt);
 if(!instant)return false;
 const local=localParts(instant,input.timeZone);
 return local?.day===input.calendarDate&&local.time===input.localTime;
}

export function resolveStageSchedule(stage:StageScheduleInput):StageSchedule{
 const calendarDate=stageCalendarDate(stage.date);
 const unavailable=(reason:FailedReason):StageSchedule=>({status:'UNAVAILABLE',calendarDate,timeZone:null,localTime:null,startsAt:null,reason});
 if(!calendarDate)return unavailable('INVALID_CALENDAR_DATE');
 // Any explicitly populated field opts out of the legacy Moscow fallback;
 // stale partial configuration is visible as unavailable, never guessed.
 const explicit=stage.eventTimeZone!=null||stage.startsAt!=null;
 if(explicit){
  const instant=validInstant(stage.startsAt);
  const zone=stage.eventTimeZone;
  const local=instant&&typeof zone==='string'?localParts(instant,zone):null;
  if(!instant||!zone||!local||local.day!==calendarDate)return unavailable('INVALID_EXPLICIT_SCHEDULE');
  return {status:'ZONED',calendarDate,timeZone:zone,localTime:local.time,startsAt:instant.toISOString()};
 }
 if((stage.hostCountryCode!=null&&stage.hostCountryCode!=='RU')||(stage.season?.seriesCode!=null&&stage.season.seriesCode!=='RU'))return unavailable('ZONE_REQUIRED');
 const time=stage.startTimeMsk??'10:00';
 if(!timePattern.test(time))return unavailable('INVALID_LEGACY_TIME');
 // Match the existing signed/online RU +03:00 contract exactly, including
 // the default time. Do not silently reinterpret historical start times.
 const instant=new Date(calendarDate+'T'+time+':00+03:00');
 if(!Number.isFinite(instant.getTime()))return unavailable('INVALID_LEGACY_TIME');
 return {status:'LEGACY_MSK',calendarDate,timeZone:'Europe/Moscow',localTime:time,startsAt:instant.toISOString()};
}

/** Scoped read-only schedules additionally carry the authoritative offset
 * resolved by this server's tzdb. Legacy/public RU transports stay on the
 * unchanged StageSchedule contract. Old clients may ignore this additive proof. */
export type ScopedStageSchedule=Extract<StageSchedule,{status:'UNAVAILABLE'}>|{status:'LEGACY_MSK';calendarDate:string;timeZone:string;localTime:string;startsAt:string}|{status:'ZONED';calendarDate:string;timeZone:string;localTime:string;startsAt:string;utcOffsetSeconds:number};
export function resolveScopedStageSchedule(stage:StageScheduleInput):ScopedStageSchedule{
 const value=resolveStageSchedule(stage);
 if(value.status==='UNAVAILABLE')return value;
 if(value.status==='LEGACY_MSK')return {...value,status:'LEGACY_MSK'};
 const utcOffsetSeconds=(Date.parse(value.calendarDate+'T'+value.localTime+(value.localTime.length===5?':00':'')+'Z')-Date.parse(value.startsAt))/1000;
 if(!Number.isSafeInteger(utcOffsetSeconds)||Math.abs(utcOffsetSeconds)>14*3600||utcOffsetSeconds%60!==0)return {status:'UNAVAILABLE',calendarDate:value.calendarDate,timeZone:null,localTime:null,startsAt:null,reason:'INVALID_EXPLICIT_SCHEDULE'};
 return {...value,status:'ZONED',utcOffsetSeconds};
}
