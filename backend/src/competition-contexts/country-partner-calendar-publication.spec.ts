import {randomUUID} from 'node:crypto';
import {knownCountryCalendarZone,readCountryCalendarZoneInput} from './country-partner-calendar-zone-policy';
import {intlCountryCalendarTimeOptions,readCountryCalendarOptionsInput,readCountryCalendarPublicationInput,resolveCountryCalendarPublicationSchedule} from './country-partner-calendar-publication';

describe('country calendar publication exact timezone policy',()=>{
 const policy=(zones:unknown=['Europe/Minsk','Asia/Almaty'])=>({operationId:randomUUID(),expectedRevision:null,expectedReceiptDigest:null,zones});
 const request=()=>({operationId:randomUUID(),expectedRevision:'2027-01-02T10:00:00.001Z',zonePolicyRevision:randomUUID(),timeZone:'Asia/Almaty',localTime:'10:00',startsAt:'2027-01-02T10:00:00+05:00'});
 it('central zone policy normalizes a bounded explicit set and can disable future publication',()=>{
  const r=policy();expect(readCountryCalendarZoneInput(r)).toEqual({...r,zones:['Asia/Almaty','Europe/Minsk']});
  expect(readCountryCalendarZoneInput(policy([])).zones).toEqual([]);
  expect(knownCountryCalendarZone('Asia/Almaty')).toBe(true);
 });
 it.each([['Europe/Minsk','Europe/Minsk'],['Europe/NotAZone'],['+05:00'],['MSK'],[null],{},Array.from({length:65},()=> 'UTC')].map(zones=>[zones]))('rejects invalid timezone set %j',zones=>expect(()=>readCountryCalendarZoneInput(policy(zones))).toThrow());
 it('rejects accessor, proxy, sparse array and trailing scope fields',()=>{
  const list=['UTC'];Object.defineProperty(list,0,{enumerable:true,get(){throw new Error('getter executed');}});
  expect(()=>readCountryCalendarZoneInput(policy(list))).toThrow('Укажите');
  expect(()=>readCountryCalendarZoneInput(policy(new Proxy(['UTC'],{ownKeys(){throw new Error('proxy executed');}})))).toThrow('Укажите');
  const sparse:string[]=[];sparse.length=2;expect(()=>readCountryCalendarZoneInput(policy(sparse))).toThrow('Укажите');
  expect(()=>readCountryCalendarZoneInput({...policy(),countryCode:'RU'})).toThrow('Укажите');
 });
 it('requires exact policy and stage revision, no mutable stage status or registration fields',()=>{
  const r=request();expect(readCountryCalendarPublicationInput(r)).toEqual(r);
  for(const delta of [{status:'PUBLISHED'},{registrationOpen:true},{rulesSnapshot:{}},{countryCode:'KZ'},{stageId:'other'},{expectedRevision:'2027-01-02T10:00:00Z'},{timeZone:'MSK'},{localTime:'25:00'},{zonePolicyRevision:'KZ'}])expect(()=>readCountryCalendarPublicationInput({...r,...delta})).toThrow();
 });
 it('Almaty uses explicit +05, not browser/legacy Moscow offset',()=>{
  const r=request();expect(resolveCountryCalendarPublicationSchedule('2027-01-02',r)).toMatchObject({status:'ZONED',timeZone:'Asia/Almaty',localTime:'10:00',startsAt:'2027-01-02T05:00:00.000Z',utcOffsetSeconds:18000});
  expect(()=>resolveCountryCalendarPublicationSchedule('2027-01-02',{...r,startsAt:'2027-01-02T10:00:00+03:00'})).toThrow();
  expect(()=>resolveCountryCalendarPublicationSchedule('2027-01-02',{...r,startsAt:'2027-01-02T05:00:00Z'})).toThrow();
 });
 it('rejects DST gaps and accepts only explicitly selected fold offsets',()=>{
  const base={timeZone:'Europe/Berlin',localTime:'02:30'};
  expect(()=>resolveCountryCalendarPublicationSchedule('2027-03-28',{...base,startsAt:'2027-03-28T02:30:00+01:00'})).toThrow();
  expect(()=>resolveCountryCalendarPublicationSchedule('2027-03-28',{...base,startsAt:'2027-03-28T02:30:00+02:00'})).toThrow();
  expect(resolveCountryCalendarPublicationSchedule('2027-10-31',{...base,startsAt:'2027-10-31T02:30:00+02:00'}).startsAt).toBe('2027-10-31T00:30:00.000Z');
  expect(resolveCountryCalendarPublicationSchedule('2027-10-31',{...base,startsAt:'2027-10-31T02:30:00+01:00'}).startsAt).toBe('2027-10-31T01:30:00.000Z');
 });
 it('enumerates authoritative complete minute options without browser timezone guesses',()=>{
  expect(intlCountryCalendarTimeOptions('2027-01-02','Asia/Almaty','10:00')).toEqual([{startsAt:'2027-01-02T10:00:00+05:00',utcInstant:'2027-01-02T05:00:00.000Z',utcOffsetSeconds:18000}]);
  expect(intlCountryCalendarTimeOptions('2027-03-28','Europe/Berlin','02:30')).toEqual([]);
  expect(intlCountryCalendarTimeOptions('2027-10-31','Europe/Berlin','02:30')).toEqual([{startsAt:'2027-10-31T02:30:00+02:00',utcInstant:'2027-10-31T00:30:00.000Z',utcOffsetSeconds:7200},{startsAt:'2027-10-31T02:30:00+01:00',utcInstant:'2027-10-31T01:30:00.000Z',utcOffsetSeconds:3600}]);
  expect(readCountryCalendarOptionsInput({expectedRevision:'2027-01-01T10:00:00.001Z',zonePolicyRevision:randomUUID(),timeZone:'Europe/Berlin',localTime:'02:30'})).toMatchObject({timeZone:'Europe/Berlin'});
 });
 it.each(['2027-01-02T10:00:00-00:00','2027-01-02T10:00:01+05:00','2027-01-02T10:00:00.000+05:00','2027-01-02T10:00:00','2027-01-03T10:00:00+05:00'])('rejects ambiguous/incorrect offset spelling %s',startsAt=>expect(()=>resolveCountryCalendarPublicationSchedule('2027-01-02',{...request(),startsAt})).toThrow());
});
