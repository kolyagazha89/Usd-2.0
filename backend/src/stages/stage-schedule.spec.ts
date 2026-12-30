import {resolveStageSchedule,stageCalendarDate,validateZonedStageStart} from './stage-schedule';

describe('stage scheduling without server/browser time zone assumptions',()=>{
 it('preserves RU legacy calendar date, UTC noon, fixed Moscow time and defaults',()=>{
  const base={date:new Date('2027-01-02T12:00:00Z')};
  expect(resolveStageSchedule(base)).toEqual({status:'LEGACY_MSK',calendarDate:'2027-01-02',timeZone:'Europe/Moscow',localTime:'10:00',startsAt:'2027-01-02T07:00:00.000Z'});
  expect(resolveStageSchedule({...base,startTimeMsk:'00:30',hostCountryCode:'RU',season:{seriesCode:'RU'}})).toMatchObject({calendarDate:'2027-01-02',startsAt:'2027-01-01T21:30:00.000Z'});
 });
 it('honors explicit host local midnight despite UTC date being the previous day, not the old MSK time',()=>{
  const base={date:new Date('2027-01-02T12:00:00Z'),startTimeMsk:'10:00',hostCountryCode:'RU',eventTimeZone:'Asia/Yekaterinburg',startsAt:new Date('2027-01-01T19:30:00Z')};
  expect(resolveStageSchedule(base)).toEqual({status:'ZONED',calendarDate:'2027-01-02',timeZone:'Asia/Yekaterinburg',localTime:'00:30',startsAt:'2027-01-01T19:30:00.000Z'});
 });
 it.each([
  {eventTimeZone:'Asia/Yekaterinburg'},
  {startsAt:new Date('2027-01-02T05:00:00Z')},
  {eventTimeZone:'GMT+5',startsAt:new Date('2027-01-02T05:00:00Z')},
  {eventTimeZone:'Invalid/Zone',startsAt:new Date('2027-01-02T05:00:00Z')},
  {eventTimeZone:'Asia/Yekaterinburg',startsAt:'2027-01-02T05:00:00'},
  {eventTimeZone:'Asia/Yekaterinburg',startsAt:'2027-01-01T05:00:00Z'},
  {eventTimeZone:'',startsAt:null},
 ])('does not silently fall back for explicitly incomplete or contradictory schedule %j',explicit=>{
  expect(resolveStageSchedule({date:'2027-01-02',...explicit})).toMatchObject({status:'UNAVAILABLE',reason:'INVALID_EXPLICIT_SCHEDULE',startsAt:null});
 });
 it('requires explicit event zone for a non-RU host or series rather than inferring country offset',()=>{
  expect(resolveStageSchedule({date:'2027-01-02',hostCountryCode:'KZ'})).toMatchObject({status:'UNAVAILABLE',reason:'ZONE_REQUIRED'});
  expect(resolveStageSchedule({date:'2027-01-02',hostCountryCode:'RU',season:{seriesCode:'INT'}})).toMatchObject({status:'UNAVAILABLE',reason:'ZONE_REQUIRED'});
  expect(resolveStageSchedule({date:'2027-01-02',hostCountryCode:'KZ',season:{seriesCode:'INT'},eventTimeZone:'Asia/Almaty',startsAt:'2027-01-02T05:00:00Z'})).toMatchObject({status:'ZONED',localTime:'10:00'});
 });
 it('follows IANA historical timezone offsets, not a hardcoded country code',()=>{
  expect(validateZonedStageStart({calendarDate:'2024-02-28',localTime:'10:00',timeZone:'Asia/Almaty',startsAt:'2024-02-28T10:00:00+06:00'})).toBe(true);
  expect(validateZonedStageStart({calendarDate:'2024-03-02',localTime:'10:00',timeZone:'Asia/Almaty',startsAt:'2024-03-02T10:00:00+05:00'})).toBe(true);
  expect(validateZonedStageStart({calendarDate:'2024-03-02',localTime:'10:00',timeZone:'Asia/Almaty',startsAt:'2024-03-02T10:00:00+06:00'})).toBe(false);
 });
 it('rejects nonexistent DST time and accepts either explicitly selected valid fold instant',()=>{
  const gap={calendarDate:'2027-03-14',localTime:'02:30',timeZone:'America/New_York'};
  expect(validateZonedStageStart({...gap,startsAt:'2027-03-14T02:30:00-05:00'})).toBe(false);
  expect(validateZonedStageStart({...gap,startsAt:'2027-03-14T02:30:00-04:00'})).toBe(false);
  const fold={calendarDate:'2027-11-07',localTime:'01:30',timeZone:'America/New_York'};
  expect(validateZonedStageStart({...fold,startsAt:'2027-11-07T01:30:00-04:00'})).toBe(true);
  expect(validateZonedStageStart({...fold,startsAt:'2027-11-07T01:30:00-05:00'})).toBe(true);
 });
 it('rejects invalid calendar dates, malformed times and offsetless future instant',()=>{
  expect(stageCalendarDate('2027-02-29')).toBeNull();
  expect(stageCalendarDate('2027-01-02Tgarbage')).toBeNull();
  expect(stageCalendarDate(new Date(NaN))).toBeNull();
  expect(resolveStageSchedule({date:'2027-01-02',startTimeMsk:'24:00'})).toMatchObject({status:'UNAVAILABLE',reason:'INVALID_LEGACY_TIME'});
  expect(validateZonedStageStart({calendarDate:'2027-01-02',localTime:'10:00',timeZone:'Asia/Yekaterinburg',startsAt:'2027-01-02T05:00:00'})).toBe(false);
 });
});
