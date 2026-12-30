import test from 'node:test';
import assert from 'node:assert/strict';
import {stageScheduleAdminView as view} from '../src/admin/stage-schedule-admin-view.ts';
const base={date:'2027-01-02T12:00:00.000Z',hostCountryCode:'KZ',season:{seriesCode:'INT'}};
const zoned={status:'ZONED',calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Almaty',startsAt:'2027-01-01T19:30:00.000Z'};
test('selected international stage displays its own local civil day and offset, not browser time',()=>{const v=view({...base,schedule:zoned});assert.equal(v.date,'02.01.2027');assert.equal(v.time,'00:30 · UTC+5');assert.equal(v.zone,'Asia/Almaty');assert.equal(v.instant,zoned.startsAt)});
test('legacy Russian MSK is labelled differently from local time',()=>{const v=view({...base,hostCountryCode:'RU',season:{seriesCode:'RU'},schedule:{status:'LEGACY_MSK',calendarDate:'2027-01-02',localTime:'11:15',timeZone:'Europe/Moscow',startsAt:'2027-01-02T08:15:00.000Z'}});assert.match(v.title,/МСК/);assert.equal(v.time,'11:15 · UTC+3')});
test('absence, incomplete explicit or mismatched date never presents a guessed instant',()=>{for(const stage of [base,{...base,schedule:null},{...base,schedule:{status:'UNAVAILABLE',calendarDate:'2027-01-02'}},{...base,schedule:{...zoned,calendarDate:'2027-01-03'}},{...base,schedule:{...zoned,localTime:'09:45'}},{...base,schedule:{...zoned,status:'LEGACY_MSK',timeZone:'Europe/Moscow'}}]){const v=view(stage);assert.equal(v.instant,null);assert.equal(v.time,null);assert.equal(v.zone,null);assert.match(v.title,/не подтверждено/)}});
