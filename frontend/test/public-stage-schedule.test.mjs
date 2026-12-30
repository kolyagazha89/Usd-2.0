import test from 'node:test';
import assert from 'node:assert/strict';
import {stageStartTimestamp,stageCountdownSeconds,stageStartLabel,stageEventDate,nextPublishedStage} from '../src/public/premium-model.ts';
import {eventPhase} from '../src/public/passport-model.ts';
import {stageCalendarFile} from '../src/public/stage-calendar-file.ts';
import {structuredDataForPage,publicSeoMetadata} from '../src/public/seo-model.ts';
const base={id:'s',name:'Этап USD',status:'PUBLISHED',date:'2027-01-02T12:00:00.000Z',startTimeMsk:'10:00'};
const zoned={status:'ZONED',calendarDate:'2027-01-02',timeZone:'Asia/Yekaterinburg',localTime:'00:30',startsAt:'2027-01-01T19:30:00.000Z'};
const origin='https://usd-russia.ru';
const timestamp=Date.parse(zoned.startsAt);
const eventSchema=stage=>structuredDataForPage('/stages/s',stage,origin);
test('additive projection matches old legacy and uses exact zoned instant, calendar date and phase',()=>{
 assert.equal(stageStartTimestamp(base),Date.parse('2027-01-02T07:00:00Z'));assert.equal(stageStartLabel(base),'10:00 МСК');assert.equal(eventSchema(base).startDate,base.date);
 const legacy={...base,schedule:{status:'LEGACY_MSK',calendarDate:'2027-01-02',timeZone:'Europe/Moscow',localTime:'10:00',startsAt:'2027-01-02T07:00:00.000Z'}};
 assert.equal(stageStartTimestamp(legacy),stageStartTimestamp(base));assert.equal(stageStartLabel(legacy),'10:00 МСК');
 const explicit={...base,schedule:zoned};assert.equal(stageStartTimestamp(explicit),timestamp);assert.equal(stageCountdownSeconds(explicit,timestamp-1500),1);assert.equal(stageEventDate(explicit),'2 января 2027 г.');assert.equal(stageStartLabel(explicit),'00:30 · местное время (UTC+5)');assert.equal(eventPhase(explicit,{enabled:true,stageId:'s'},timestamp-1),'upcoming');assert.equal(eventPhase(explicit,{enabled:true,stageId:'s'},timestamp+1),'live');
 assert.match(stageCalendarFile(explicit),/DTSTART:20270101T193000Z/);assert.equal(eventSchema(explicit).startDate,zoned.startsAt);
 const fractional={...explicit,schedule:{...zoned,localTime:'00:30:01.250',startsAt:'2027-01-01T19:30:01.250Z'}};assert.equal(stageStartTimestamp(fractional),Date.parse(fractional.schedule.startsAt));assert.equal(stageCalendarFile(fractional),null);assert.equal(eventSchema(fractional).startDate,fractional.schedule.startsAt);
});
test('DST folds use explicit instants; gap, mismatches and foreign legacy are never guessed',()=>{
 const fold={...base,date:'2027-10-31',schedule:{status:'ZONED',calendarDate:'2027-10-31',timeZone:'Europe/Berlin',localTime:'02:30',startsAt:'2027-10-31T00:30:00.000Z'}};
 assert.equal(stageStartTimestamp(fold),Date.parse(fold.schedule.startsAt));assert.equal(stageStartTimestamp({...fold,schedule:{...fold.schedule,startsAt:'2027-10-31T01:30:00.000Z'}}),Date.parse('2027-10-31T01:30:00Z'));
 const gap={...fold,date:'2027-03-28',schedule:{...fold.schedule,calendarDate:'2027-03-28',startsAt:'2027-03-28T01:30:00.000Z'}};
 assert.equal(stageStartTimestamp(gap),null);
 const kz={...base,hostCountryCode:'KZ',season:{seriesCode:'KZ'},schedule:{...zoned,timeZone:'Asia/Almaty'}};assert.equal(stageStartTimestamp(kz),timestamp);assert.equal(stageStartLabel(kz),'00:30 · местное время (UTC+5)');
 const historic={...base,date:'2012-01-02',schedule:{status:'LEGACY_MSK',calendarDate:'2012-01-02',timeZone:'Europe/Moscow',localTime:'10:00',startsAt:'2012-01-02T07:00:00.000Z'}};
 assert.equal(stageStartTimestamp(historic),Date.parse(historic.schedule.startsAt));
 assert.equal(stageStartTimestamp({...historic,hostCountryCode:'KZ'}),null);
});
test('explicit unavailable and malformed projection fail closed for time, countdown, phase, ICS and SEO',()=>{
 const unavailable={status:'UNAVAILABLE',calendarDate:'2027-01-02',timeZone:null,localTime:null,startsAt:null,reason:'ZONE_REQUIRED'};
 for(const schedule of [undefined,null,{},unavailable,{...zoned,startsAt:'2027-01-01T19:30:00Z'},{...zoned,timeZone:'GMT+5'},{...zoned,localTime:'10:00'},{...zoned,calendarDate:'2027-02-31'},{...zoned,status:'OTHER'},{...zoned,startsAt:null},{...zoned,calendarDate:'2027-01-03'}]){
  const stage={...base,schedule};assert.equal(stageStartTimestamp(stage),null);assert.equal(stageCountdownSeconds(stage),null);assert.doesNotMatch(stageStartLabel(stage),/МСК|10:00/);assert.equal(eventPhase(stage,{enabled:true,stageId:'s'},timestamp+1),'waiting');assert.equal(stageCalendarFile(stage),null);assert.equal(eventSchema(stage),null);assert.equal(nextPublishedStage([stage],timestamp-3600000),undefined);
 }
 assert.equal(stageEventDate({...base,schedule:unavailable}),'2 января 2027 г.');assert.equal(stageEventDate({...base,schedule:{...zoned,localTime:'bogus'}}),'2 января 2027 г.');
 assert.equal(stageEventDate({...base,schedule:{...zoned,calendarDate:'2027-01-03'}}),'Дата уточняется');assert.doesNotMatch(publicSeoMetadata('/stages/s',{...base,schedule:{...zoned,calendarDate:'2027-01-03'}}).description,/января/);
});
test('next stage uses local zoned calendar day instead of Moscow day, but old absent selection unchanged',()=>{
 const event={...base,date:'2027-01-02',schedule:zoned};
 assert.equal(nextPublishedStage([event],Date.parse('2027-01-02T19:30:00Z')),undefined,'already next local calendar day');
 assert.equal(nextPublishedStage([{...base,date:'2027-01-02'}],Date.parse('2027-01-02T19:30:00Z'))?.id,'s','legacy Moscow calendar day preserved');
});

test('status accepts exact enum without coercion; malformed projection alone cannot establish civil day',()=>{
 for(const status of [['ZONED'],{toString:null,valueOf:null},null,1]){
  const stage={...base,schedule:{...zoned,status}};
  assert.equal(stageStartTimestamp(stage),null);assert.equal(stageEventDate(stage),'2 января 2027 г.');assert.equal(eventSchema(stage),null);
 }
 for(const schedule of [{calendarDate:'2027-01-02'},{...zoned,status:['ZONED']},{status:'UNAVAILABLE',calendarDate:'2027-01-02',timeZone:null,localTime:null,startsAt:null,reason:'ZONE_REQUIRED'}]){
  const stage={...base,date:undefined,schedule};assert.equal(stageStartTimestamp(stage),null);assert.equal(stageEventDate(stage),'Дата уточняется');assert.doesNotMatch(publicSeoMetadata('/stages/s',stage).description,/января/);assert.equal(eventSchema(stage),null);
 }
 const validWithoutRawDate={...base,date:undefined,schedule:zoned};assert.equal(stageStartTimestamp(validWithoutRawDate),timestamp);assert.equal(stageEventDate(validWithoutRawDate),'2 января 2027 г.');assert.equal(eventSchema(validWithoutRawDate).startDate,zoned.startsAt);
});

test('mixed explicit zones order by actual instant, mixed old API remains comparable and all-old stable day order remains intact',()=>{
 const near={...base,id:'kaliningrad',date:'2027-01-02',schedule:{...zoned,timeZone:'Europe/Kaliningrad',calendarDate:'2027-01-02',localTime:'23:00',startsAt:'2027-01-02T21:00:00.000Z'}};
 const east={...base,id:'vladivostok',date:'2027-01-03',schedule:{...zoned,timeZone:'Asia/Vladivostok',calendarDate:'2027-01-03',localTime:'00:01',startsAt:'2027-01-02T14:01:00.000Z'}};
 const now=Date.parse('2027-01-02T08:00:00Z');assert.equal(nextPublishedStage([near,east],now)?.id,'vladivostok');
 const oldLate={...base,id:'legacy-late',date:'2027-01-02',startTimeMsk:'20:00'},oldEarly={...oldLate,id:'legacy-early',startTimeMsk:'12:00'};
 assert.equal(nextPublishedStage([oldLate,east],now)?.id,'vladivostok');assert.equal(nextPublishedStage([near,oldEarly,east],now)?.id,'legacy-early');
 assert.equal(nextPublishedStage([oldLate,oldEarly],now)?.id,'legacy-late','same-day old API insertion order unchanged');
 assert.equal(nextPublishedStage([{...oldLate,startTimeMsk:'bad'},east],now)?.id,'vladivostok','unknown legacy start cannot precede explicit known time');
});


test('zoned public labels show exact human UTC offset including fractional offsets and each DST fold',()=>{
 const nepal={...base,schedule:{...zoned,timeZone:'Asia/Kathmandu',localTime:'01:15'}};
 assert.equal(stageStartLabel(nepal),'01:15 · местное время (UTC+5:45)');
 const west={...base,schedule:{...zoned,timeZone:'America/St_Johns',localTime:'00:30',startsAt:'2027-01-02T04:00:00.000Z'}};
 assert.equal(stageStartLabel(west),'00:30 · местное время (UTC-3:30)');
 const first={...base,date:'2027-10-31',schedule:{...zoned,calendarDate:'2027-10-31',timeZone:'Europe/Berlin',localTime:'02:30',startsAt:'2027-10-31T00:30:00.000Z'}};
 const second={...first,schedule:{...first.schedule,startsAt:'2027-10-31T01:30:00.000Z'}};
 assert.equal(stageStartLabel(first),'02:30 · местное время (UTC+2)');assert.equal(stageStartLabel(second),'02:30 · местное время (UTC+1)');
 const utc={...base,schedule:{...zoned,timeZone:'UTC',localTime:'00:30',startsAt:'2027-01-02T00:30:00.000Z'}};assert.equal(stageStartLabel(utc),'00:30 · местное время (UTC+0)');
});
