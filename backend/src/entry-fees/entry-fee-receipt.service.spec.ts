import {jest} from '@jest/globals';
import {EntryFeeReceiptService} from './entry-fee-receipt.service';
import {entryFeeBalance} from './entry-fee-balance';
import {entryFeeCentralReady} from './entry-fee-readiness';
import {parseReceiptInput} from './entry-fee-receipt-input';
const actor={sub:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222',op3='33333333-3333-4333-8333-333333333333';
const now=new Date('2026-01-03T00:00:00.000Z');
const base=(patch:Record<string,unknown>={})=>({operationId:op1,cycleId:'cycle',assessmentId:'assessment',revision:1,currencyCode:'RUB',currencyExponent:2,amountMinor:'500',evidenceRef:'cash-01',confirmed:true,...patch});
const collect=(patch:Record<string,unknown>={})=>base({tender:'CASH',occurredAt:now.toISOString(),...patch});
const adjust=(patch:Record<string,unknown>={})=>base({operationId:op2,originalCollectionId:op1,reason:'Ошибочно записана оплата',amountMinor:'200',...patch});
function fixture(){
 const state={actor:true,legacyGrantBlocked:false,cycleRegistrationIds:new Map([['cycle','registration']]),stage:{id:'stage',seasonId:'season',seriesCode:'RU',hostCountryCode:'RU',status:'PUBLISHED',seasonStatus:'ACTIVE',isDeleted:false},
  country:{code:'RU',currencyCode:'RUB',currencyExponent:2},registration:{id:'registration',stageId:'stage',carId:'car',status:'ACTIVE'},
  cycle:{id:'cycle',registrationId:'registration',stageId:'stage',seasonId:'season',carId:'car',seriesCode:'RU',countryCode:'RU',currencyCode:'RUB',currencyExponent:2,cycleNumber:1,createdAt:new Date('2026-01-01')},
  cycleState:{cycleId:'cycle',registrationId:'registration',currentAssessmentId:'assessment',currentRevision:1,status:'ACTIVE'},
  assessment:{id:'assessment',cycleId:'cycle',revision:1,totalMinor:500n,createdAt:new Date('2026-01-02')},
  receipts:new Map<string,any>(),audits:[] as any[],order:[] as string[]};
 const tx:any={
  $queryRaw:jest.fn(async(parts:TemplateStringsArray,...values:unknown[])=>{
    const sql=parts.join('?');
    if(sql.includes('"VenueSyncAuthorization"'))return [{blocked:state.legacyGrantBlocked}];
    if(sql.includes('"User"'))return state.actor?[{id:values[0]}]:[];
    if(sql.includes('"EntryFeeReceipt"')){
      const allReceipts=[...state.receipts.values()];
      const valuesForCycle=sql.includes('lower(normalize')?allReceipts:allReceipts.filter(row=>row.cycleId===values[0]);
      if(sql.includes('lower(normalize')){const [registrationId,kind,tender,proof]=values;return valuesForCycle.filter(r=>(sql.includes('JOIN')?state.cycleRegistrationIds.get(r.cycleId)===registrationId:r.cycleId===registrationId)&&r.kind===kind&&r.tender===tender&&r.evidenceRef.normalize('NFKC').toLowerCase()===String(proof).normalize('NFKC').toLowerCase()).map(r=>({id:r.id}));}
      if(sql.includes('GROUP BY'))return [...new Set(valuesForCycle.filter(r=>r.originalCollectionId).map(r=>r.originalCollectionId))].map(id=>({originalId:id,amountMinor:valuesForCycle.filter(r=>r.originalCollectionId===id).reduce((n,r)=>n+r.amountMinor,0n).toString()}));
      if(sql.includes('"originalCollectionId"'))return [{amountMinor:valuesForCycle.filter(r=>r.originalCollectionId===values[1]).reduce((acc,r)=>acc+r.amountMinor,0n).toString()}];
      return [{netMinor:valuesForCycle.reduce((acc,r)=>acc+(r.kind==='COLLECTION'?r.amountMinor:-r.amountMinor),0n).toString()}];
    }
    if(sql.includes('"EntryFeeCycleState"')){state.order.push('state');return [state.cycleState];}
    if(sql.includes('"Registration"')){state.order.push('registration');return [state.registration];}
    if(sql.includes('"Stage"')){state.order.push('stage');return [state.stage];}
    if(sql.includes('"Country"')){state.order.push('country');return [state.country];}
    throw new Error(sql);
  }),
  $executeRaw:jest.fn(async()=>0),
  registration:{findUnique:jest.fn(async()=>({...state.registration,stage:{...state.stage,season:{seriesCode:state.stage.seriesCode,status:state.stage.seasonStatus},hostCountry:state.country}}))},
  entryFeeParticipationCycle:{findUnique:jest.fn(async()=>state.cycle),findMany:jest.fn(async()=>[{...state.cycle,state:state.cycleState}])},
  entryFeeCycleState:{findUnique:jest.fn(async()=>state.cycleState)},
  entryFeeAssessment:{findUnique:jest.fn(async()=>state.assessment)},
  entryFeeReceipt:{findMany:jest.fn(async()=>[...state.receipts.values()].reverse()),findUnique:jest.fn(async({where}:any)=>state.receipts.get(where.operationId??where.id)??null),
    create:jest.fn(async({data}:any)=>{const row={...data,recordedAt:new Date('2026-01-04')};state.receipts.set(data.id,row);return row;})},
  auditLog:{create:jest.fn(async({data}:any)=>{state.audits.push(data);return data;})},
 };
 let queue=Promise.resolve();
 const db={$transaction:jest.fn((fn:(tx:any)=>Promise<any>)=>{const next=queue.then(()=>fn(tx));queue=next.then(()=>undefined,()=>undefined);return next;})};
 return {state,tx,service:new EntryFeeReceiptService(db as never)};
}
describe('central entry fee evidence',()=>{
 const old=process.env.USD_ENTRY_FEES_ENABLED;
 beforeEach(()=>{process.env.USD_ENTRY_FEES_ENABLED='1';});
 afterEach(()=>{if(old===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=old;});
 it('readiness default off and no LAN',()=>{expect(entryFeeCentralReady({})).toBe(false);expect(entryFeeCentralReady({USD_ENTRY_FEES_ENABLED:'true'})).toBe(false);expect(entryFeeCentralReady({USD_ENTRY_FEES_ENABLED:'1',USD_VENUE_LAN_MODE:'true'})).toBe(false);});
 it('exact balance including unknown handled outside helper, zero and credit distinct',()=>{
   expect(entryFeeBalance(0n,0n)).toMatchObject({status:'NO_PAYMENT_REQUIRED',dueMinor:'0'});
   expect(entryFeeBalance(500n,0n).status).toBe('UNPAID');expect(entryFeeBalance(500n,200n).status).toBe('PARTIALLY_PAID');
   expect(entryFeeBalance(500n,500n).status).toBe('PAID');expect(entryFeeBalance(100n,500n)).toMatchObject({status:'CREDIT',creditMinor:'400'});
   expect(()=>entryFeeBalance(500n,-1n)).toThrow('ENTRY_FEE_BALANCE_INCONSISTENT');
 });
 it.each([{actorId:'fake'},{amountMinor:'0'},{amountMinor:500},{amountMinor:'0500'},{amountMinor:'9007199254740992'},{occurredAt:'2026-02-31T12:00:00.000Z'},{evidenceRef:' '},{confirmed:false},{currencyExponent:-1}])('strict validation %j',patch=>{
  expect(()=>parseReceiptInput('COLLECTION',collect(patch))).toThrow('ENTRY_FEE_RECEIPT_INPUT_INVALID');
 });
 it('rejects unauthorized, disabled and fresh revoked actor before receipt',async()=>{
   const {service,state}=fixture();
   await expect(service.collect({...actor,role:'PARTICIPANT'} as never,'registration',collect())).rejects.toMatchObject({status:403});
   await expect(service.collect({...actor,sportAuthorityMode:'SCOPED'} as never,'registration',collect())).rejects.toMatchObject({status:403});
   delete process.env.USD_ENTRY_FEES_ENABLED;
   await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:503});
   process.env.USD_ENTRY_FEES_ENABLED='1';state.actor=false;
   await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:403});
   expect(state.receipts.size).toBe(0);
 });
 it('full exact due only, one of two concurrent operations; replay returns frozen receipt, no audit duplicate',async()=>{
   const {service,state,tx}=fixture();
   await expect(service.collect(actor,'registration',collect({amountMinor:'499'}))).rejects.toMatchObject({status:409});
   const settled=await Promise.allSettled([service.collect(actor,'registration',collect()),service.collect(actor,'registration',collect({operationId:op2}))]);
   expect(settled.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   const first=(settled[0] as PromiseFulfilledResult<any>).value;
   expect(first).toMatchObject({id:op1,kind:'COLLECTION',amountMinor:'500',currencyCode:'RUB'});
   expect(await service.collect(actor,'registration',collect())).toEqual(first);
   expect(state.receipts.size).toBe(1);expect(state.audits).toHaveLength(1);
   expect(state.order.slice(0,4)).toEqual(['stage','country','registration','state']);
   expect((tx.$executeRaw.mock.calls[0][0] as TemplateStringsArray).join('?')).toContain("pg_advisory_xact_lock_shared(hashtext('usd-entry-fee-identity-v1'),1)");
   expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
   await expect(service.collect(actor,'registration',collect({evidenceRef:'changed'}))).rejects.toMatchObject({status:409});
 });
 it('rejects zero, stale assessment, foreign scope, cancelled registration and currency mismatch',async()=>{
   const {service,state}=fixture();
   await expect(service.collect(actor,'registration',collect({assessmentId:'old'}))).rejects.toMatchObject({status:409});
   await expect(service.collect(actor,'registration',collect({currencyCode:'KZT'}))).rejects.toMatchObject({status:409});
   state.assessment.totalMinor=0n;await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:409});
   state.assessment.totalMinor=500n;state.stage.seriesCode='INT';await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:409});
   state.stage.seriesCode='RU';state.registration.status='CANCELLED';await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:409});
   expect(state.receipts.size).toBe(0);
 });
 it('separates correction and actual refund, cumulative bounded; closed recovery permitted, collection blocked',async()=>{
   const {service,state}=fixture();
   await service.collect(actor,'registration',collect());
   state.cycleState.status='CANCELLED';state.registration.status='CANCELLED';state.stage.status='COMPLETED';
   const correction=await service.reverse(actor,'registration',adjust());
   expect(correction).toMatchObject({kind:'CORRECTION_REVERSAL',amountMinor:'200',tender:null,occurredAt:null,originalCollectionId:op1});
   await expect(service.refund(actor,'registration',adjust({operationId:op3,amountMinor:'301',tender:'CASH',occurredAt:now.toISOString()}))).rejects.toMatchObject({status:409});
   const refund=await service.refund(actor,'registration',adjust({operationId:op3,amountMinor:'300',tender:'CASH',occurredAt:now.toISOString()}));
   expect(refund).toMatchObject({kind:'REFUND',amountMinor:'300'});
   await expect(service.collect(actor,'registration',collect({operationId:'44444444-4444-4444-8444-444444444444'}))).rejects.toMatchObject({status:409});
   expect(state.audits).toHaveLength(3);
 });
 it('refuses another operation for the same normalized real tender reference after class increase',async()=>{
   const {service,state}=fixture();
   const first=collect({tender:'CARD',evidenceRef:'PAY-Ｆ００１'});
   await service.collect(actor,'registration',first);
   state.assessment={...state.assessment,id:'assessment2',revision:2,totalMinor:700n};
   state.cycleState={...state.cycleState,currentAssessmentId:'assessment2',currentRevision:2};
   const newDue=collect({operationId:op2,assessmentId:'assessment2',revision:2,amountMinor:'200',tender:'CARD',evidenceRef:'pay-f001'});
   await expect(service.collect(actor,'registration',newDue)).rejects.toMatchObject({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'});
   expect(await service.collect(actor,'registration',first)).toMatchObject({id:op1,assessmentId:'assessment'});
   await service.collect(actor,'registration',{...newDue,evidenceRef:'pay-f002'});
   expect(state.receipts.size).toBe(2);expect(state.audits).toHaveLength(2);
 });
 it('refuses duplicate refund reference even when original has sufficient remaining capacity',async()=>{
   const {service,state}=fixture();
   await service.collect(actor,'registration',collect({tender:'BANK_TRANSFER',evidenceRef:'ORIGINAL-100'}));
   const first=adjust({amountMinor:'100',tender:'BANK_TRANSFER',occurredAt:now.toISOString(),evidenceRef:'REF-100'});
   await service.refund(actor,'registration',first);
   await expect(service.refund(actor,'registration',{...first,operationId:op3,evidenceRef:'ref-100'})).rejects.toMatchObject({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'});
   expect(state.receipts.size).toBe(2);
 });
 it('old unresolved venue grant blocks only new collection, never exact replay or correction',async()=>{
   const {service,state}=fixture();state.legacyGrantBlocked=true;
   await expect(service.collect(actor,'registration',collect())).rejects.toMatchObject({status:409,response:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}});
   expect(state.receipts.size).toBe(0);
   state.legacyGrantBlocked=false;
   const first=await service.collect(actor,'registration',collect());
   state.legacyGrantBlocked=true;
   expect(await service.collect(actor,'registration',collect())).toEqual(first);
   expect(await service.reverse(actor,'registration',adjust())).toMatchObject({kind:'CORRECTION_REVERSAL'});
 });
 it('rejects reused proof across closed/refunded old and new cycles of same registration, not separate registrations',async()=>{
   const {service,state}=fixture();
   const original=collect({tender:'CARD',evidenceRef:'real-transaction'});
   await service.collect(actor,'registration',original);
   await service.refund(actor,'registration',adjust({amountMinor:'500',tender:'CARD',occurredAt:now.toISOString(),evidenceRef:'refund-proof'}));
   state.cycle={...state.cycle,id:'cycle2',cycleNumber:2};state.cycleRegistrationIds.set('cycle2','registration');
   state.cycleState={...state.cycleState,cycleId:'cycle2',currentAssessmentId:'assessment2'};
   state.assessment={...state.assessment,id:'assessment2',cycleId:'cycle2'};
   const newCycle=collect({operationId:op3,cycleId:'cycle2',assessmentId:'assessment2',tender:'CARD',evidenceRef:'REAL-TRANSACTION'});
   await expect(service.collect(actor,'registration',newCycle)).rejects.toMatchObject({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'});
   expect(state.receipts.size).toBe(2);
   state.registration={...state.registration,id:'other-registration',carId:'other-car'};
   state.cycle={...state.cycle,id:'cycle-other',registrationId:'other-registration',carId:'other-car'};
   state.cycleRegistrationIds.set('cycle-other','other-registration');
   state.cycleState={...state.cycleState,cycleId:'cycle-other',registrationId:'other-registration',currentAssessmentId:'assessment-other'};
   state.assessment={...state.assessment,id:'assessment-other',cycleId:'cycle-other'};
   await expect(service.collect(actor,'other-registration',{...newCycle,cycleId:'cycle-other',assessmentId:'assessment-other'})).resolves.toMatchObject({id:op3,cycleId:'cycle-other'});
 });
 it('staff read exposes exact net and no actor/digest; active reused legacy does not inherit closed payment',async()=>{
   const {service,state}=fixture();
   expect(await service.details(actor,'registration')).toMatchObject({collectionAllowed:true,entryFee:{status:'UNPAID',dueMinor:'500'},receipts:[]});
   await service.collect(actor,'registration',collect());
   await service.reverse(actor,'registration',adjust());
   const detail=await service.details(actor,'registration');
   expect(detail).toMatchObject({collectionAllowed:true,entryFee:{status:'PARTIALLY_PAID',collectedMinor:'300',dueMinor:'200'}});
   expect(detail.receipts.find(row=>row.kind==='COLLECTION')).toMatchObject({remainingAdjustableMinor:'300'});
   expect(JSON.stringify(detail)).not.toContain('actorId');expect(JSON.stringify(detail)).not.toContain('requestDigest');
   state.cycleState.status='CANCELLED';
   expect(await service.details(actor,'registration')).toMatchObject({entryFee:{status:'UNKNOWN'},collectionAllowed:false,receipts:[]});
   expect(await service.details(actor,'registration','cycle')).toMatchObject({entryFee:{status:'PARTIALLY_PAID',cycleStatus:'CANCELLED'},collectionAllowed:false});
 });
});
