import {describe,expect,it,jest} from '@jest/globals';
import type {Prisma} from '../generated/prisma/client';
import {readStageCancellationReconciliation} from './stage-cancellation-reconciliation';

const scope={stageId:'target-stage',seasonId:'target-season',seriesCode:'USD_BY',year:2027,countryCode:'BY',hostCountryCode:'BY'};
const mode=[{readOnly:'on',isolation:'repeatable read',schemaReady:true}];
const stage={id:scope.stageId,seasonId:scope.seasonId,hostCountryCode:scope.hostCountryCode,isDeleted:false,status:'PUBLISHED',updatedAt:new Date(0),hostCountry:{code:'BY',nationalSeries:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'}},season:{id:scope.seasonId,year:scope.year,seriesCode:scope.seriesCode,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'}}};
const operationId='10000000-0000-4000-8000-000000000001';
const target={registrationId:'local-private-id',registrationStageId:scope.stageId,status:'CANCELLED',participantNumber:10,witnessStageId:scope.stageId,witnessSeasonId:scope.seasonId,witnessCountryCode:'BY',witnessSeriesCode:'USD_BY',admissionReceiptDigest:'a'.repeat(64),mutationStageId:scope.stageId,mutationSeasonId:scope.seasonId,mutationCountryCode:'BY',mutationSeriesCode:'USD_BY',operationId,mutationReceiptDigest:'b'.repeat(64)};
function fixture(rows:unknown[],nativeRows?:unknown[]){
 const query=jest.fn<()=>Promise<unknown>>().mockResolvedValueOnce(mode).mockResolvedValueOnce(rows);
 if(nativeRows)query.mockResolvedValueOnce(mode).mockResolvedValueOnce([{id:scope.stageId}]).mockResolvedValueOnce(nativeRows);
 const findUnique=jest.fn<()=>Promise<unknown>>().mockResolvedValue(stage);
 const tx={$queryRaw:query,stage:{findUnique}} as unknown as Prisma.TransactionClient;
 return {tx,query,findUnique};
}
const safeReceipt={registrationId:target.registrationId,operationId,receiptDigest:target.mutationReceiptDigest,admissionReceiptDigest:target.admissionReceiptDigest,safe:true};
describe('stage cancellation reconciliation, unmounted',()=>{
 it('fails before DB access for caller authority/exotic getters/proxies and scope mismatch',async()=>{
  const {tx,query,findUnique}=fixture([]);let invoked=0;
  const exotic={...scope,get year(){invoked++;return scope.year;}};
  for(const input of [{...scope,approved:true},exotic,new Proxy(scope,{}),{...scope,countryCode:'RU'},{...scope,seriesCode:'INT'},Object.assign(Object.create({untrusted:true}),scope)])await expect(readStageCancellationReconciliation(tx,input)).rejects.toMatchObject({status:400});
  expect(invoked).toBe(0);expect(query).not.toHaveBeenCalled();expect(findUnique).not.toHaveBeenCalled();
  await expect(readStageCancellationReconciliation(tx,{...scope,year:2028})).rejects.toMatchObject({status:409});
 });
 it('a reverse-only target cannot become a verified empty local cancellation set',async()=>{
  const {tx,query}=fixture([{...target,registrationStageId:'other-stage',status:'ACTIVE'}]);
  const result=await readStageCancellationReconciliation(tx,scope);
  expect(result).toMatchObject({status:'HOLD_UNPROVEN_CANCELLATIONS',localCancelledCount:0,provenanceTargetCount:1,unexpectedProvenanceTargets:1,verifiedCancelledCount:0,nativeProofDigest:null});
  expect(query).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(result)).not.toContain(target.registrationId);
 });
 it('reports exact empty without granting permission and verifies complete native proof only',async()=>{
  const empty=await readStageCancellationReconciliation(fixture([]).tx,scope);
  expect(empty).toMatchObject({status:'NO_CANCELLED_EVIDENCE_IN_SNAPSHOT',nativeProofDigest:null,localCancelledCount:0,verifiedCancelledCount:0,exclusionPolicyApproved:false,publicationAuthorized:false,exclusionAuthorized:false,moneyMovementAuthorized:false});
  const good=await readStageCancellationReconciliation(fixture([target],[safeReceipt]).tx,scope);
  expect(good).toMatchObject({status:'VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS',localCancelledCount:1,verifiedCancelledCount:1,exclusionAuthorized:false,moneyMovementAuthorized:false});
  expect(good.nativeProofDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(good)).not.toContain(operationId);
  expect(good.contextDigest).not.toBe(empty.contextDigest);
 });
 it('mixed safe/unsafe cancellations hold the whole set instead of certifying a safe subset',async()=>{
  const old={...target,registrationId:'old-private-id',participantNumber:-6,operationId:null,witnessStageId:null};
  const result=await readStageCancellationReconciliation(fixture([target,old],[safeReceipt,{...safeReceipt,registrationId:old.registrationId,operationId:null,safe:false}]).tx,scope);
  expect(result).toMatchObject({status:'HOLD_UNPROVEN_CANCELLATIONS',localCancelledCount:2,verifiedCancelledCount:0,nativeProofDigest:null});
 });
 it('duplicate, overflow, and divergent complete-set evidence are rejected, not truncated',async()=>{
  for(const rows of [[target,target],Array.from({length:129},(_,i)=>({...target,registrationId:'id-'+i}))])await expect(readStageCancellationReconciliation(fixture(rows).tx,scope)).rejects.toMatchObject({status:409});
  await expect(readStageCancellationReconciliation(fixture([target],[{...safeReceipt,registrationId:'other-private-id'}]).tx,scope)).rejects.toMatchObject({status:409});
 });
 it('unexpected database errors propagate and are not flattened into a normal HOLD',async()=>{
  const {tx,query}=fixture([target]);query.mockRejectedValueOnce(new Error('database connection unavailable'));
  await expect(readStageCancellationReconciliation(tx,scope)).rejects.toThrow('database connection unavailable');
 });
});
