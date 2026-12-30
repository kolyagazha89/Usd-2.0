import test from 'node:test';
import assert from 'node:assert/strict';
import {stageScheduleAdminView as view,tariffStageScheduleAdminView as tariffView} from '../src/admin/stage-schedule-admin-view.ts';
const base={date:'2027-01-02T12:00:00.000Z',hostCountryCode:'KZ',season:{seriesCode:'INT'}};
const zoned={status:'ZONED',calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Almaty',startsAt:'2027-01-01T19:30:00.000Z'};
test('selected international stage displays its own local civil day and offset, not browser time',()=>{const v=view({...base,schedule:zoned});assert.equal(v.date,'02.01.2027');assert.equal(v.time,'00:30 · UTC+5');assert.equal(v.zone,'Asia/Almaty');assert.equal(v.instant,zoned.startsAt)});
test('legacy Russian MSK is labelled differently from local time',()=>{const v=view({...base,hostCountryCode:'RU',season:{seriesCode:'RU'},schedule:{status:'LEGACY_MSK',calendarDate:'2027-01-02',localTime:'11:15',timeZone:'Europe/Moscow',startsAt:'2027-01-02T08:15:00.000Z'}});assert.match(v.title,/МСК/);assert.equal(v.time,'11:15 · UTC+3')});
test('absence, incomplete explicit or mismatched date never presents a guessed instant',()=>{for(const stage of [base,{...base,schedule:null},{...base,schedule:{status:'UNAVAILABLE',calendarDate:'2027-01-02'}},{...base,schedule:{...zoned,calendarDate:'2027-01-03'}},{...base,schedule:{...zoned,localTime:'09:45'}},{...base,schedule:{...zoned,status:'LEGACY_MSK',timeZone:'Europe/Moscow'}}]){const v=view(stage);assert.equal(v.instant,null);assert.equal(v.time,null);assert.equal(v.zone,null);assert.match(v.title,/не подтверждено/)}});

test('scoped admin catalog keeps authoritative Almaty offset with old client tzdb, rejects missing/forged proof',()=>{
 const original=Intl.DateTimeFormat;
 Intl.DateTimeFormat=function(locales,options){return new original(locales,options?.timeZone==='Asia/Almaty'?{...options,timeZone:'Etc/GMT-6'}:options);};
 try{
  assert.equal(view({...base,schedule:zoned}).time,null);
  assert.equal(view({...base,schedule:{...zoned,utcOffsetSeconds:18000}},true).time,'00:30 · UTC+5');
  for(const proof of [undefined,21600,'18000',18000.1])assert.equal(view({...base,schedule:{...zoned,utcOffsetSeconds:proof}},true).time,null);
 }finally{Intl.DateTimeFormat=original;}
});

test('tariff detail selects proof by actual non-RU series or physical host, never offset presence',()=>{
 const Native=Intl.DateTimeFormat;
 Intl.DateTimeFormat=function(locales,options){return new Native(locales,options?.timeZone==='Asia/Almaty'?{...options,timeZone:'Etc/GMT-6'}:options);};
 try{
  const proof={...zoned,utcOffsetSeconds:18000};
  for(const scope of [{season:{seriesCode:'INT'},hostCountryCode:'RU'},{season:{seriesCode:'RU'},hostCountryCode:'KZ'},{season:{seriesCode:null},hostCountryCode:'KZ'}]){
   assert.equal(tariffView({...base,...scope,schedule:proof}).time,'00:30 · UTC+5');
   for(const malformed of [undefined,21600,'18000',18000.1])assert.equal(tariffView({...base,...scope,schedule:{...proof,utcOffsetSeconds:malformed}}).time,null);
  }
  const ru={...base,hostCountryCode:'RU',season:{seriesCode:'RU'},schedule:{status:'LEGACY_MSK',calendarDate:'2027-01-02',localTime:'11:15',timeZone:'Europe/Moscow',startsAt:'2027-01-02T08:15:00.000Z'}};
  assert.equal(tariffView(ru).time,'11:15 · UTC+3');
  assert.equal(tariffView({...base,date:undefined,schedule:proof}).time,null);
 }finally{Intl.DateTimeFormat=Native;}
});
