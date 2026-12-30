import {isProxy} from 'node:util/types';
import {resolveStageSchedule,validateZonedStageStart} from './stage-schedule';

/** Dormant pure policy candidate. Not a route, persistence API or feature
 * switch. All policy/history/authority evidence must be read by the server
 * under the documented transaction protocol, never supplied by the request. */
type ScheduleSnapshot={
 date:string;
 startTimeMsk:string|null;
 eventTimeZone:string|null;
 startsAt:string|null;
 updatedAt:string;
};
export type StageScheduleDraftInput={
 expected:{stageId:string;seasonId:string;seriesCode:string;hostCountryCode:string;zonePolicyRevision:string;schedule:ScheduleSnapshot};
 calendarDate:string;localTime:string;timeZone:string;startsAt:string;
};
export type ScheduleDraftHistory={
 publication:'NEVER_PUBLISHED_PROVEN'|'PUBLISHED_OR_UNKNOWN';
 registrations:boolean;competition:boolean;tariffsOrPayments:boolean;venueOrOffline:boolean;market:boolean;notices:boolean;
};
/** Future trusted location policy. Approved zones are not Country.locales,
 * and the current registry has no zone policy storage. Missing row = blocked. */
export type ApprovedHostZonePolicy={countryCode:string;revision:string;zones:readonly string[]};
export type ScheduleDraftEvidence={
 actor:{id:string;claimedRole:string;claimedMode:string;freshId:string;freshRole:string;freshMode:string;active:boolean;emailVerified:boolean;lan:boolean};
 stages:{id:string;seasonId:string;seriesCode:string;hostCountryCode:string|null;status:string;seasonStatus:string;isDeleted:boolean;registrationOpen:boolean;resultsPublishedAt:string|null;schedule:ScheduleSnapshot};
 country:{code:string;isEnabled:boolean}|null;
 series:{code:string;kind:string;countryCode:string|null;isEnabled:boolean}|null;
 zones:ApprovedHostZonePolicy|null;
 history:ScheduleDraftHistory|null;
 readiness:{draftWriterReviewed:boolean;allLegacyWritersGuarded:boolean;publicScheduleReady:boolean;noticesReady:boolean;venueV2Ready:boolean};
};
type Rejection='INVALID_INPUT'|'AUTHORITY_DENIED'|'WRITER_NOT_READY'|'CONTEXT_CHANGED'|'UNAPPROVED_HOST'|'ZONE_POLICY_UNAVAILABLE'|'ZONE_NOT_APPROVED'|'DRAFT_HISTORY_PROTECTED'|'INVALID_CURRENT_SCHEDULE'|'INVALID_LOCAL_TIME';
export type StageScheduleDraftDecision=
 |{status:'REJECTED';reason:Rejection}
 |{status:'UNCHANGED';canonical:{date:string;eventTimeZone:string;startsAt:string}}
 |{status:'CHANGE_CANDIDATE';canonical:{date:string;eventTimeZone:string;startsAt:string}};

const ids=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const seriesCode=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x);
const countryCode=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z]{2}$/.test(x);
const revision=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const zone=(x:unknown):x is string=>typeof x==='string'&&x.length<=64&&(x==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(x));
function knownIanaZone(x:unknown):x is string{
 if(!zone(x))return false;
 try{new Intl.DateTimeFormat('en-GB',{timeZone:x});return true;}catch{return false;}
}
const minute=(x:unknown):x is string=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const iso=(x:unknown):x is string=>{
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x))return false;
 const d=new Date(x);return Number.isFinite(d.getTime())&&d.toISOString()===x;
};
function exact(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
 if(x===null||typeof x!=='object'||isProxy(x)||Array.isArray(x))return false;
 const proto=Object.getPrototypeOf(x);
 if(proto!==Object.prototype&&proto!==null)return false;
 const actual=Reflect.ownKeys(x);
 if(actual.length!==keys.length)return false;
 // Own enumerable data descriptors only. No getters are invoked, including
 // when the expected field itself is an accessor. Hidden/symbol extras fail.
 return keys.every(key=>{
  const d=Object.getOwnPropertyDescriptor(x,key);
  return !!d&&d.enumerable===true&&Object.hasOwn(d,'value');
 });
}
function readApprovedZones(raw:unknown):string[]|null{
 if(raw===null||typeof raw!=='object'||isProxy(raw)||!Array.isArray(raw)||Object.getPrototypeOf(raw)!==Array.prototype)return null;
 const len=Object.getOwnPropertyDescriptor(raw,'length');
 if(!len||!Object.hasOwn(len,'value')||typeof len.value!=='number'||!Number.isInteger(len.value)||len.value<1||len.value>128)return null;
 if(Reflect.ownKeys(raw).length!==len.value+1)return null;
 const out:string[]=[];
 for(let i=0;i<len.value;i++){
  const d=Object.getOwnPropertyDescriptor(raw,String(i));
  if(!d||d.enumerable!==true||!Object.hasOwn(d,'value')||!knownIanaZone(d.value))return null;
  out.push(d.value);
 }
 return new Set(out).size===out.length?out:null;
}
const nullable=(x:unknown,valid:(y:unknown)=>boolean)=>x===null||valid(x);
const snapshotKeys=['date','startTimeMsk','eventTimeZone','startsAt','updatedAt'] as const;
function validSnapshot(x:unknown):x is ScheduleSnapshot{
 return exact(x,snapshotKeys)&&iso(x.date)&&iso(x.updatedAt)&&nullable(x.startTimeMsk,minute)&&nullable(x.eventTimeZone,zone)&&nullable(x.startsAt,iso);
}
function dateKey(x:unknown):x is string{
 return typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&iso(x+'T12:00:00.000Z');
}
function readInput(x:unknown):StageScheduleDraftInput|null{
 if(!exact(x,['expected','calendarDate','localTime','timeZone','startsAt'])||!exact(x.expected,['stageId','seasonId','seriesCode','hostCountryCode','zonePolicyRevision','schedule']))return null;
 const e=x.expected;
 if(!ids(e.stageId)||!ids(e.seasonId)||!seriesCode(e.seriesCode)||!countryCode(e.hostCountryCode)||!revision(e.zonePolicyRevision)||!validSnapshot(e.schedule)||!dateKey(x.calendarDate)||!minute(x.localTime)||!zone(x.timeZone)||typeof x.startsAt!=='string')return null;
 // An explicit numeric offset, or Z for zero offset, must describe the
 // entered wall minute itself; not merely an equivalent instant expressed
 // in another timezone. Reject RFC3339 unknown offset "-00:00", seconds,
 // milliseconds, date overflow and offset-less spellings.
 const prefix=x.calendarDate+'T'+x.localTime+':00';
 if(!x.startsAt.startsWith(prefix)||!/^(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(x.startsAt.slice(prefix.length))||x.startsAt.endsWith('-00:00'))return null;
 // Copy only validated own primitive values. Do not retain potentially
 // mutable caller objects or their prototypes in the normalized DTO.
 const old=e.schedule;
 return {
  expected:{stageId:e.stageId,seasonId:e.seasonId,seriesCode:e.seriesCode,hostCountryCode:e.hostCountryCode,zonePolicyRevision:e.zonePolicyRevision,
   schedule:{date:old.date,startTimeMsk:old.startTimeMsk,eventTimeZone:old.eventTimeZone,startsAt:old.startsAt,updatedAt:old.updatedAt}},
  calendarDate:x.calendarDate,localTime:x.localTime,timeZone:x.timeZone,startsAt:x.startsAt,
 };
}
const matchesSnapshot=(a:ScheduleSnapshot,b:ScheduleSnapshot)=>snapshotKeys.every(k=>a[k]===b[k]);
const historyKeys=['registrations','competition','tariffsOrPayments','venueOrOffline','market','notices'] as const;
const readinessKeys=['draftWriterReviewed','allLegacyWritersGuarded','publicScheduleReady','noticesReady','venueV2Ready'] as const;
const reject=(reason:Rejection):StageScheduleDraftDecision=>({status:'REJECTED',reason});
/** Pure planning decision; CHANGE_CANDIDATE is not persistence authority.
 * The future writer needs a single reviewed transactional implementation. */
export function evaluateStageScheduleDraft(raw:unknown,e:ScheduleDraftEvidence):StageScheduleDraftDecision{
 const input=readInput(raw);
 if(!input)return reject('INVALID_INPUT');
 if(!exact(e,['actor','stages','country','series','zones','history','readiness']))return reject('AUTHORITY_DENIED');
 const a=e.actor;
 if(!exact(a,['id','claimedRole','claimedMode','freshId','freshRole','freshMode','active','emailVerified','lan'])||!ids(a.id)||a.id!==a.freshId||a.claimedRole!=='ADMIN'||a.freshRole!=='ADMIN'||a.claimedMode!=='LEGACY_RU'||a.freshMode!=='LEGACY_RU'||a.active!==true||a.emailVerified!==true||a.lan!==false)return reject('AUTHORITY_DENIED');
 if(!exact(e.readiness,readinessKeys)||!readinessKeys.every(k=>e.readiness[k]===true))return reject('WRITER_NOT_READY');
 const s=e.stages,expected=input.expected;
 if(!exact(s,['id','seasonId','seriesCode','hostCountryCode','status','seasonStatus','isDeleted','registrationOpen','resultsPublishedAt','schedule'])||s.id!==expected.stageId||s.seasonId!==expected.seasonId||s.seriesCode!==expected.seriesCode||s.hostCountryCode!==expected.hostCountryCode||!validSnapshot(s.schedule)||!matchesSnapshot(s.schedule,expected.schedule))return reject('CONTEXT_CHANGED');
 const country=e.country,series=e.series;
 // Draft national configuration only at present. International eligibility
 // is NOT host authorization. Do not infer zone/host from country or series.
 if(!exact(country,['code','isEnabled'])||!exact(series,['code','kind','countryCode','isEnabled'])||country.code!==s.hostCountryCode||series.code!==s.seriesCode||series.code==='INT'||series.kind!=='NATIONAL'||series.countryCode!==country.code||typeof country.isEnabled!=='boolean'||typeof series.isEnabled!=='boolean'||(s.seriesCode==='RU'?(country.code!=='RU'||!country.isEnabled||!series.isEnabled):(country.code==='RU'||country.isEnabled||series.isEnabled)))return reject('UNAPPROVED_HOST');
 const z=e.zones;
 if(!exact(z,['countryCode','revision','zones'])||z.countryCode!==country.code||!revision(z.revision))return reject('ZONE_POLICY_UNAVAILABLE');
 const approvedZones=readApprovedZones(z.zones);
 if(!approvedZones)return reject('ZONE_POLICY_UNAVAILABLE');
 if(z.revision!==expected.zonePolicyRevision)return reject('CONTEXT_CHANGED');
 if(!approvedZones.includes(input.timeZone))return reject('ZONE_NOT_APPROVED');
 const history=e.history;
 // A reverted DRAFT is not a never-published draft. All independent
 // historical/financial/export evidence must be checked, absent proof fails.
 if(s.status!=='DRAFT'||!['DRAFT','ACTIVE'].includes(s.seasonStatus)||s.isDeleted!==false||s.registrationOpen!==false||s.resultsPublishedAt!==null||!exact(history,['publication',...historyKeys])||history.publication!=='NEVER_PUBLISHED_PROVEN'||!historyKeys.every(k=>history[k]===false))return reject('DRAFT_HISTORY_PROTECTED');
 const old=s.schedule;
 if(old.eventTimeZone!==null||old.startsAt!==null){
  if(resolveStageSchedule({...old,hostCountryCode:country.code,season:{seriesCode:series.code}}).status!=='ZONED')return reject('INVALID_CURRENT_SCHEDULE');
 }
 if(!validateZonedStageStart(input))return reject('INVALID_LOCAL_TIME');
 const canonical={date:input.calendarDate+'T12:00:00.000Z',eventTimeZone:input.timeZone,startsAt:new Date(input.startsAt).toISOString()};
 return {status:old.date===canonical.date&&old.eventTimeZone===canonical.eventTimeZone&&old.startsAt===canonical.startsAt?'UNCHANGED':'CHANGE_CANDIDATE',canonical};
}
