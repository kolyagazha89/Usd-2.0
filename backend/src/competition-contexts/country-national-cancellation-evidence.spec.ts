import {jest} from '@jest/globals';
import {readCountryNationalCancellationEvidence} from './country-national-cancellation-evidence';

const scope={stageId:'stage',seasonId:'season',countryCode:'KZ',seriesCode:'KZ'};
const row={registrationId:'registration',operationId:'11111111-1111-4111-8111-111111111111',receiptDigest:'a'.repeat(64),admissionReceiptDigest:'b'.repeat(64),safe:true};
const meta={readOnly:'on',isolation:'repeatable read',schemaReady:true};
const tx=(rows:unknown[],m=meta,st=[{id:'stage'}])=>({$queryRaw:jest.fn().mockResolvedValueOnce([m]).mockResolvedValueOnce(st).mockResolvedValueOnce(rows)}) as never;
describe('source-only complete cancellation evidence set',()=>{
 it('returns a stable digest and does not authorize exclusion/publication',async()=>{
  const result=await readCountryNationalCancellationEvidence(tx([row]),scope);
  expect(result).toMatchObject({receipts:[{registrationId:row.registrationId,operationId:row.operationId,receiptDigest:row.receiptDigest,admissionReceiptDigest:row.admissionReceiptDigest}],publicationAuthorized:false,exclusionAuthorized:false,moneyMovementAuthorized:false});
  expect(result.proofDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(await readCountryNationalCancellationEvidence(tx([row]),scope)).toEqual(result);
  expect((await readCountryNationalCancellationEvidence(tx([]),scope)).proofDigest).not.toBe(result.proofDigest);
  const second={...row,registrationId:'a-second',operationId:'22222222-2222-4222-8222-222222222222'};
  expect(await readCountryNationalCancellationEvidence(tx([second,row]),scope)).toEqual(await readCountryNationalCancellationEvidence(tx([row,second]),scope));
 });
 it('fails closed on missing, inconsistent, repeated or oversized proof rows and wrong transaction/scope',async()=>{
  for(const rows of [[{...row,safe:false}],[{...row,operationId:null}],[{...row,receiptDigest:'wrong'}],[row,row],Array.from({length:129},(_,i)=>({...row,registrationId:'reg-'+i}))]){
   await expect(readCountryNationalCancellationEvidence(tx(rows),scope)).rejects.toMatchObject({status:409});
  }
  await expect(readCountryNationalCancellationEvidence(tx([row],{...meta,readOnly:'off'}),scope)).rejects.toMatchObject({status:409});
  await expect(readCountryNationalCancellationEvidence(tx([row],{...meta,schemaReady:false}),scope)).rejects.toMatchObject({status:409});
  await expect(readCountryNationalCancellationEvidence(tx([row],{...meta,isolation:'read committed'}),scope)).rejects.toMatchObject({status:409});
  await expect(readCountryNationalCancellationEvidence(tx([row],meta,[]),scope)).rejects.toMatchObject({status:409});
  await expect(readCountryNationalCancellationEvidence(tx([row]),{...scope,countryCode:'RU'})).rejects.toMatchObject({status:409});
 });
});
