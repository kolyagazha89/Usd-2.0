import {randomUUID} from 'node:crypto';
import {readCountryCalendarWithdrawalInput} from './country-partner-calendar-withdrawal';
import {normalizedWithdrawalReason,withdrawalReceiptHash,validCalendarWithdrawal,type CalendarWithdrawal} from './country-partner-calendar-withdrawal-proof';
describe('country calendar terminal withdrawal exact command',()=>{
 const input=()=>({operationId:randomUUID(),expectedRevision:'2027-01-02T10:00:00.001Z',publicationReceiptDigest:'a'.repeat(64),reason:'  Отмена   '});
 it('requires exact publication receipt and normalized reason',()=>{const r=input();expect(readCountryCalendarWithdrawalInput(r)).toEqual({...r,reason:'Отмена'});});
 it.each([{reason:''},{reason:' '},{reason:'a'.repeat(241)},{reason:'\u202ehidden'},{reason:'line\nline'},{publicationReceiptDigest:'wrong'},{expectedRevision:'2027-01-02T10:00:00Z'},{status:'DRAFT'},{registrationOpen:true},{refund:true},{countryCode:'RU'},{eventTimeZone:'UTC'}])('rejects unauthorized/malformed field %j',delta=>expect(()=>readCountryCalendarWithdrawalInput({...input(),...delta})).toThrow());
 it('does not execute getters or accept proxies',()=>{const r=input();Object.defineProperty(r,'reason',{enumerable:true,get(){throw new Error('getter executed');}});expect(()=>readCountryCalendarWithdrawalInput(r)).toThrow('Укажите');expect(()=>readCountryCalendarWithdrawalInput(new Proxy(input(),{ownKeys(){throw new Error('proxy executed');}}))).toThrow('Укажите');});
 it('immutable terminal receipt preserves scope and can anonymize actor without changing proof',()=>{
  const r:Omit<CalendarWithdrawal,'receiptDigest'>={operationId:randomUUID(),stageId:randomUUID(),actorId:'actor',grantOperationId:randomUUID(),grantReceiptDigest:'a'.repeat(64),seasonId:'season',countryCode:'BY',seriesCode:'USD_BY',stageNumber:1,publicationOperationId:randomUUID(),publicationReceiptDigest:'b'.repeat(64),previousRevision:'2027-01-02T10:00:00.001Z',revision:'2027-01-02T10:00:00.002Z',reason:'Отмена',releaseSha:'c'.repeat(40),requestDigest:'d'.repeat(64)};
  const saved={...r,receiptDigest:withdrawalReceiptHash(r)};expect(validCalendarWithdrawal(saved)).toBe(true);expect(validCalendarWithdrawal({...saved,actorId:null})).toBe(true);expect(validCalendarWithdrawal({...saved,reason:'Другая причина'})).toBe(false);expect(validCalendarWithdrawal({...saved,revision:r.previousRevision})).toBe(false);expect(validCalendarWithdrawal({...saved,countryCode:'KZ'})).toBe(false);
  expect(normalizedWithdrawalReason('  Причина  ')).toBe('Причина');
 });
});
