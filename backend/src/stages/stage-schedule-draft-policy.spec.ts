import {evaluateStageScheduleDraft, type ScheduleDraftEvidence,type StageScheduleDraftInput} from './stage-schedule-draft-policy';

const revision='a'.repeat(64);
function setup(){
 const schedule={date:'2027-01-02T12:00:00.000Z',startTimeMsk:'10:00',eventTimeZone:null,startsAt:null,updatedAt:'2026-12-30T08:00:00.000Z'};
 const evidence:ScheduleDraftEvidence={
  actor:{id:'admin',claimedRole:'ADMIN',claimedMode:'LEGACY_RU',freshId:'admin',freshRole:'ADMIN',freshMode:'LEGACY_RU',active:true,emailVerified:true,lan:false},
  stages:{id:'stage',seasonId:'season',seriesCode:'RU',hostCountryCode:'RU',status:'DRAFT',seasonStatus:'ACTIVE',isDeleted:false,registrationOpen:false,resultsPublishedAt:null,schedule:{...schedule}},
  country:{code:'RU',isEnabled:true},series:{code:'RU',kind:'NATIONAL',countryCode:'RU',isEnabled:true},
  zones:{countryCode:'RU',revision,zones:['Europe/Moscow','Asia/Yekaterinburg']},
  history:{publication:'NEVER_PUBLISHED_PROVEN',registrations:false,competition:false,tariffsOrPayments:false,venueOrOffline:false,market:false,notices:false},
  readiness:{draftWriterReviewed:true,allLegacyWritersGuarded:true,publicScheduleReady:true,noticesReady:true,venueV2Ready:true},
 };
 const input:StageScheduleDraftInput={expected:{stageId:'stage',seasonId:'season',seriesCode:'RU',hostCountryCode:'RU',zonePolicyRevision:revision,schedule:{...schedule}},calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Yekaterinburg',startsAt:'2027-01-02T00:30:00+05:00'};
 return {input,evidence};
}
const denied=(reason:string)=>({status:'REJECTED',reason});
function foreign(country:string,series:string,zones:string[]){
 const {input,evidence}=setup();
 Object.assign(input.expected,{seriesCode:series,hostCountryCode:country});
 Object.assign(evidence.stages,{seriesCode:series,hostCountryCode:country});
 evidence.country={code:country,isEnabled:false};evidence.series={code:series,kind:'NATIONAL',countryCode:country,isEnabled:false};evidence.zones={countryCode:country,revision,zones};
 return {input,evidence};
}
describe('dormant explicit stage schedule draft contract',()=>{
 it('returns a canonical UTC-noon civil date and absolute instant, not a persistence authority',()=>{
  const {input,evidence}=setup();
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual({status:'CHANGE_CANDIDATE',canonical:{date:'2027-01-02T12:00:00.000Z',eventTimeZone:'Asia/Yekaterinburg',startsAt:'2027-01-01T19:30:00.000Z'}});
 });
 it('supports a generic disabled national series with its actual host and explicitly approved zone',()=>{
  const {input,evidence}=foreign('KZ','USD_KZ',['Asia/Almaty']);
  Object.assign(input,{calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Almaty',startsAt:'2027-01-02T00:30:00+05:00'});
  expect(evaluateStageScheduleDraft(input,evidence)).toMatchObject({status:'CHANGE_CANDIDATE',canonical:{eventTimeZone:'Asia/Almaty',startsAt:'2027-01-01T19:30:00.000Z'}});
  expect(evidence.country?.isEnabled).toBe(false);expect(evidence.series?.isEnabled).toBe(false);
 });
 it('fits a DST fold explicit choice and rejects both imaginary gap offsets',()=>{
  const {input,evidence}=foreign('US','USD_US',['America/New_York']);
  Object.assign(input,{calendarDate:'2027-11-07',localTime:'01:30',timeZone:'America/New_York',startsAt:'2027-11-07T01:30:00-04:00'});
  expect(evaluateStageScheduleDraft(input,evidence)).toMatchObject({status:'CHANGE_CANDIDATE',canonical:{startsAt:'2027-11-07T05:30:00.000Z'}});
  input.startsAt='2027-11-07T01:30:00-05:00';
  expect(evaluateStageScheduleDraft(input,evidence)).toMatchObject({status:'CHANGE_CANDIDATE',canonical:{startsAt:'2027-11-07T06:30:00.000Z'}});
  Object.assign(input,{calendarDate:'2027-03-14',localTime:'02:30',startsAt:'2027-03-14T02:30:00-05:00'});
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_LOCAL_TIME'));
  input.startsAt='2027-03-14T02:30:00-04:00';expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_LOCAL_TIME'));
 });
 it.each([null,[],{}, {deadline:'2027-01-01'}, {registrationOpen:true},{isEnabled:true},{zones:['Asia/Yekaterinburg']},{expected:{stageId:'stage'}}])('rejects malformed/unrelated request fields %j',raw=>{
  const {input,evidence}=setup();
  const body=raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).length?{...input,...raw}:raw;
  expect(evaluateStageScheduleDraft(body,evidence)).toEqual(denied('INVALID_INPUT'));
 });
 it.each(['2027-01-02T00:30:00','2027-01-02T00:30:00-00:00','2027-01-01T19:30:00Z','2027-01-02T00:30:00.001+05:00','2027-01-02T00:30:00+0500','2027-01-02T00:30:01+05:00','2027-01-02T00:30:00+25:00'])('rejects malformed or non-wall-time offset %s',startsAt=>{
  const {input,evidence}=setup();expect(evaluateStageScheduleDraft({...input,startsAt},evidence)).toEqual(denied('INVALID_INPUT'));
 });
 it('rejects inconsistent but syntactically valid offset',()=>{
  const {input,evidence}=setup();expect(evaluateStageScheduleDraft({...input,startsAt:'2027-01-02T00:30:00+03:00'},evidence)).toEqual(denied('INVALID_LOCAL_TIME'));
 });
 it('rejects invalid date/zone and non-approved known zone',()=>{
  const {input,evidence}=setup();
  expect(evaluateStageScheduleDraft({...input,calendarDate:'2027-02-29'},evidence)).toEqual(denied('INVALID_INPUT'));
  expect(evaluateStageScheduleDraft({...input,timeZone:'+05:00'},evidence)).toEqual(denied('INVALID_INPUT'));
  expect(evaluateStageScheduleDraft({...input,timeZone:'Asia/Almaty'},evidence)).toEqual(denied('ZONE_NOT_APPROVED'));
  evidence.zones={countryCode:'RU',revision,zones:['Invalid/Zone']};
  expect(evaluateStageScheduleDraft({...input,timeZone:'Invalid/Zone'},evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
 });
 it.each([{id:'other'},{claimedRole:'JUDGE'},{freshRole:'PARTICIPANT'},{freshMode:'SCOPED'},{claimedMode:'SCOPED'},{active:false},{emailVerified:false},{lan:true}])('requires fresh global authority %j',change=>{
  const {input,evidence}=setup();Object.assign(evidence.actor,change);expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('AUTHORITY_DENIED'));
 });
 it.each(['draftWriterReviewed','allLegacyWritersGuarded','publicScheduleReady','noticesReady','venueV2Ready'] as const)('fails closed until readiness %s',key=>{
  const {input,evidence}=setup();evidence.readiness[key]=false;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('WRITER_NOT_READY'));
 });
 it.each([{id:'other'},{seasonId:'other'},{seriesCode:'KZ'},{hostCountryCode:'KZ'},{hostCountryCode:null}])('rejects stale exact stage scope %j',change=>{
  const {input,evidence}=setup();Object.assign(evidence.stages,change);expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('CONTEXT_CHANGED'));
 });
 it.each([{date:'2027-01-03T12:00:00.000Z'},{startTimeMsk:'11:00'},{updatedAt:'2026-12-30T08:00:00.001Z'},{startsAt:'2027-01-02T05:00:00.000Z'},{eventTimeZone:'Europe/Moscow'}])('rejects stale full schedule snapshot %j',change=>{
  const {input,evidence}=setup();Object.assign(evidence.stages.schedule,change);expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('CONTEXT_CHANGED'));
 });
 it('rejects registry mismatch, international unapproved host and mismatched enabled draft',()=>{
  const {input,evidence}=foreign('BY','USD_BY',['Europe/Minsk']);evidence.series!.countryCode='KZ';expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('UNAPPROVED_HOST'));
  evidence.series={code:'USD_BY',kind:'INTERNATIONAL',countryCode:null,isEnabled:false};expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('UNAPPROVED_HOST'));
  evidence.series={code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:true};expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('UNAPPROVED_HOST'));
 });
 it('reserves INT even if malformed registry pretends it is a national draft',()=>{
  const {input,evidence}=foreign('BY','INT',['Europe/Minsk']);expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('UNAPPROVED_HOST'));
 });
 it.each([null,{countryCode:'KZ',revision,zones:['Asia/Yekaterinburg']},{countryCode:'RU',revision,zones:[]},{countryCode:'RU',revision,zones:['Asia/Yekaterinburg','Asia/Yekaterinburg']},{countryCode:'RU',revision:'bad',zones:['Asia/Yekaterinburg']}])('refuses missing/invalid trusted zone policy %j',zones=>{
  const {input,evidence}=setup();evidence.zones=zones;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
 });
 it('rejects changed approved zone revision',()=>{
  const {input,evidence}=setup();evidence.zones={...evidence.zones!,revision:'b'.repeat(64)};expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('CONTEXT_CHANGED'));
 });
 it.each([{status:'PUBLISHED'},{status:'COMPLETED'},{status:'CANCELLED'},{seasonStatus:'ARCHIVED'},{registrationOpen:true},{isDeleted:true},{resultsPublishedAt:'2027-01-02T06:00:00.000Z'}])('refuses immutable historical/current stage %j',change=>{
  const {input,evidence}=setup();Object.assign(evidence.stages,change);expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));
 });
 it.each(['registrations','competition','tariffsOrPayments','venueOrOffline','market','notices'] as const)('refuses protected %s history',key=>{
  const {input,evidence}=setup();evidence.history![key]=true;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));
 });
 it('refuses reverted or unknown publication proof and incomplete history',()=>{
  const {input,evidence}=setup();evidence.history!.publication='PUBLISHED_OR_UNKNOWN';expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));
  evidence.history=null;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));
 });
 it('no-op is exact only and cannot bypass guards; partial old schedule cannot be edited',()=>{
  const {input,evidence}=setup();const schedule={...evidence.stages.schedule,eventTimeZone:input.timeZone,startsAt:'2027-01-01T19:30:00.000Z'};
  evidence.stages.schedule={...schedule};input.expected.schedule={...schedule};
  expect(evaluateStageScheduleDraft(input,evidence)).toMatchObject({status:'UNCHANGED'});
  evidence.history!.registrations=true;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));
  evidence.history!.registrations=false;evidence.stages.schedule.startsAt=null;input.expected.schedule.startsAt=null;
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_CURRENT_SCHEDULE'));
 });
});

describe('strict own-data draft parser and approved zone evidence',()=>{
 it('accepts only plain or null-prototype own records',()=>{
  const {input,evidence}=setup();
  const nullPrototype=Object.assign(Object.create(null),input,{expected:Object.assign(Object.create(null),input.expected,{schedule:Object.assign(Object.create(null),input.expected.schedule)})});
  expect(evaluateStageScheduleDraft(nullPrototype,evidence)).toMatchObject({status:'CHANGE_CANDIDATE'});
  class Custom {constructor(){Object.assign(this,input);}}
  expect(evaluateStageScheduleDraft(new Custom(),evidence)).toEqual(denied('INVALID_INPUT'));
  expect(evaluateStageScheduleDraft(Object.assign(Object.create({inherited:true}),input),evidence)).toEqual(denied('INVALID_INPUT'));
  expect(evaluateStageScheduleDraft({...input,expected:Object.assign(Object.create(input.expected),input.expected)},evidence)).toEqual(denied('INVALID_INPUT'));
 });
 it.each(['top','expected','schedule'] as const)('rejects hidden or symbol extra keys at %s',path=>{
  const {input,evidence}=setup();const obj=path==='top'?input:path==='expected'?input.expected:input.expected.schedule;
  Object.defineProperty(obj,'hidden',{value:true,enumerable:false});
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_INPUT'));
  const two=setup();const next=path==='top'?two.input:path==='expected'?two.input.expected:two.input.expected.schedule;Object.defineProperty(next,Symbol('extra'),{value:1,enumerable:true});
  expect(evaluateStageScheduleDraft(two.input,two.evidence)).toEqual(denied('INVALID_INPUT'));
 });
 it.each(['top','expected','schedule'] as const)('rejects expected accessors without invoking at %s',path=>{
  const {input,evidence}=setup();let calls=0;
  const obj=path==='top'?input:path==='expected'?input.expected:input.expected.schedule;
  Object.defineProperty(obj,path==='top'?'calendarDate':path==='expected'?'stageId':'date',{enumerable:true,get(){calls++;throw Error('must not execute');}});
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_INPUT'));expect(calls).toBe(0);
 });
 it('rejects proxies without invoking ownKeys/getPrototypeOf traps',()=>{
  const {input,evidence}=setup();let calls=0;
  const proxy=new Proxy(input,{ownKeys(){calls++;throw Error('trap');},getPrototypeOf(){calls++;throw Error('trap');}});
  expect(evaluateStageScheduleDraft(proxy,evidence)).toEqual(denied('INVALID_INPUT'));expect(calls).toBe(0);
 });
 it.each(['bad/id','bad.id','bad: id','идентификатор','bad🙂','a'.repeat(129),''])('rejects malformed stage and season IDs %s',id=>{
  const {input,evidence}=setup();input.expected.stageId=id;evidence.stages.id=id;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('INVALID_INPUT'));
  const two=setup();two.input.expected.seasonId=id;two.evidence.stages.seasonId=id;expect(evaluateStageScheduleDraft(two.input,two.evidence)).toEqual(denied('INVALID_INPUT'));
 });
 it('rejects sparse, accessors, custom, hidden and symbol zone arrays without invoking accessors',()=>{
  const {input,evidence}=setup();
  const sparse=new Array<string>(2);sparse[1]='Asia/Yekaterinburg';
  evidence.zones={...evidence.zones!,zones:sparse};
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
  let calls=0;const accessor=['Asia/Yekaterinburg'];Object.defineProperty(accessor,'0',{enumerable:true,get(){calls++;throw Error('must not execute');}});
  evidence.zones.zones=accessor;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));expect(calls).toBe(0);
  class CustomArray extends Array<string>{} evidence.zones.zones=new CustomArray('Asia/Yekaterinburg');expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
  const hidden=['Asia/Yekaterinburg'];Object.defineProperty(hidden,'extra',{value:'x',enumerable:false});evidence.zones.zones=hidden;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
  const symbol=['Asia/Yekaterinburg'];Object.defineProperty(symbol,Symbol('extra'),{value:'x'});evidence.zones.zones=symbol;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
  const nonEnumerable=['Asia/Yekaterinburg'];Object.defineProperty(nonEnumerable,'0',{value:'Asia/Yekaterinburg',enumerable:false});evidence.zones.zones=nonEnumerable;expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('ZONE_POLICY_UNAVAILABLE'));
 });
 it('rejects trusted evidence accessors without execution',()=>{
  const {input,evidence}=setup();let calls=0;
  Object.defineProperty(evidence.history!,'registrations',{enumerable:true,get(){calls++;throw Error('must not execute');}});
  expect(evaluateStageScheduleDraft(input,evidence)).toEqual(denied('DRAFT_HISTORY_PROTECTED'));expect(calls).toBe(0);
 });
});
