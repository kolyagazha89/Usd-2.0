import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {secondProtocolReceiptHash,validSecondProtocolReceipt,type SecondReceipt} from './country-second-official-protocol-receipt';
const dig='a'.repeat(64),sha='b'.repeat(40);
function receipt():SecondReceipt{
 const body:Omit<SecondReceipt,'receiptDigest'>={operationId:randomUUID(),stageId:'second-stage',seasonId:'season',countryCode:'KZ',seriesCode:'KZ',priorOperationId:randomUUID(),priorReceiptDigest:dig,closeOperationId:randomUUID(),calendarPublicationOperationId:randomUUID(),actorId:'partner',previousRevision:'2027-01-03T00:00:00.000Z',revision:'2027-01-04T00:00:00.000Z',grantOperationId:randomUUID(),grantReceiptDigest:dig,legalEvidenceDigest:dig,policyDigest:dig,releaseSha:sha,planDigest:dig,results:[{resultId:'new-result',registrationClassId:'rc',measurementOperationId:randomUUID(),receiptDigest:dig,admissionReceiptDigest:dig,place:1,recordId:'new-record'}],transitions:[{classId:'cls',kind:'SUPERSEDE',oldRecordId:'old-record',oldResultId:'old-result',newRecordId:'new-record',newResultId:'new-result'}]};
 return {...body,receiptDigest:secondProtocolReceiptHash(body)};
}
describe('immutable second protocol receipt',()=>{
 it('pins historical first, actor and exact record transitions',()=>{
  const r=receipt();expect(validSecondProtocolReceipt(r)).toBe(true);
  for(const x of [{...r,actorId:'another'},{...r,priorReceiptDigest:'f'.repeat(64)},{...r,transitions:[{...r.transitions[0],oldRecordId:'another'}]}])expect(validSecondProtocolReceipt(x)).toBe(false);
 });
 it('rejects coherently rehashed but malformed transition maps',()=>{
  const r=receipt();
  const candidates:SecondReceipt[]=[
   {...r,transitions:[{...r.transitions[0],oldResultId:'new-result'}]},
   {...r,transitions:[{...r.transitions[0],newRecordId:'forged'}]},
   {...r,transitions:[{...r.transitions[0],kind:'RETAIN'}]},
   {...r,results:[{...r.results[0],place:2}]},
   {...r,results:[...r.results,r.results[0]]},
   {...r,transitions:[...r.transitions,r.transitions[0]]},
  ];
  for(const x of candidates)expect(validSecondProtocolReceipt({...x,receiptDigest:secondProtocolReceiptHash(x)})).toBe(false);
 });
 it('allows a legitimate retained class winner with no new record',()=>{
  const r=receipt();
  const x:SecondReceipt={...r,results:[{...r.results[0],recordId:null}],transitions:[{...r.transitions[0],kind:'RETAIN',newRecordId:null,newResultId:null}]};
  expect(validSecondProtocolReceipt({...x,receiptDigest:secondProtocolReceiptHash(x)})).toBe(true);
 });
});
