import {createHash} from 'node:crypto';
import {entryFeeBalance} from './entry-fee-balance';
import {isoCurrencyExponent} from './iso-currency-exponent';

type Scope={registrationId:string;stageId:string;seasonId:string;countryCode:string;seriesCode:string};
type Currency={currencyCode:string;currencyExponent:number};
type Tender='CASH'|'BANK_TRANSFER';
type Kind='COLLECTION'|'CORRECTION_REVERSAL'|'REFUND';
type Receipt={id:string;operationId:string;requestDigest:string;cycleId:string;assessmentId:string;assessmentRevision:number;
  kind:Kind;amountMinor:string;tender:Tender|null;occurredAt:string|null;originalCollectionId:string|null;originalKind:'COLLECTION'|null;evidenceRef:string};
type Witness=Scope&{safe:boolean;cycleId:string;assessmentId:string;quoteDigest:string;receiptDigest:string;source:'ON_SITE'|'PRE_REGISTRATION'};
export type NationalFeeSnapshot={
  stage:Omit<Scope,'registrationId'>&Currency&{hostCountryCode:string;seriesKind:'NATIONAL';status:'PUBLISHED'|'COMPLETED'|'CANCELLED'|'DRAFT';isDeleted:boolean;resultsPublishedAt:string|null};
  registration:Pick<Scope,'registrationId'|'stageId'>&{status:'ACTIVE'|'CANCELLED'};
  cycle:Scope&Currency&{id:string;status:'ACTIVE'|'CANCELLED'|'ARCHIVED';source:Witness['source']};
  assessment:{id:string;cycleId:string;revision:number;quoteDigest:string;totalMinor:string};
  witness:Witness;
  receipts:readonly Receipt[];
  // Required from future complete, transactional durable search (including other cycles).
  // This is a projection contract, not evidence that the caller actually queried the DB.
  otherOperationIds:readonly string[];
  otherTenderEvidence:readonly {kind:'COLLECTION'|'REFUND';tender:Tender;evidenceRef:string}[];
};
type Common=Scope&Currency&{cycleId:string;assessmentId:string;assessmentRevision:number;admissionReceiptDigest:string;expectedSnapshotDigest:string;operationId:string};
export type NationalFeeRequest=Common&(
  {kind:'CANCEL'}|
  {kind:'CORRECTION_REVERSAL';originalCollectionId:string;amountMinor:string}|
  {kind:'REFUND';originalCollectionId:string;amountMinor:string;tender:Tender}
);
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ref=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const amount=(v:unknown,zero=false):bigint=>{
  if(typeof v!=='string'||! /^(0|[1-9][0-9]{0,15})$/.test(v)||BigInt(v)>BigInt(Number.MAX_SAFE_INTEGER)||(!zero&&v==='0'))throw new Error('AMOUNT_INVALID');
  return BigInt(v);
};
const evidence=(v:unknown):v is string=>typeof v==='string'&&/^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,127}$/u.test(v);
const evidenceKey=(r:{kind:string;tender:Tender|null;evidenceRef:string})=>JSON.stringify([r.kind,r.tender,r.evidenceRef.normalize('NFKC').toLowerCase()]);
const at=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const same=(a:object,b:object,ks:readonly string[])=>ks.every(k=>Reflect.get(a,k)===Reflect.get(b,k));
const scopeKeys=['registrationId','stageId','seasonId','countryCode','seriesCode'];
const currencyKeys=['currencyCode','currencyExponent'];
const deny=(reason:string)=>({status:'DENIED' as const,reason,moneyMovementAuthorized:false as const,mutationAuthorized:false as const});
const hold=(reason:string)=>({status:'HOLD' as const,reason,moneyMovementAuthorized:false as const,mutationAuthorized:false as const});
const ordering=(a:string,b:string)=>a<b?-1:a>b?1:0;

/** Only an unmounted pure planning projection; never use as a write/API authorization.
 * Snapshot digest detects changes to this supplied projection, not database completeness.
 * Existing national admission witness (revision 1) stays immutable.
 */
export function nationalFeeSnapshotDigest(s:NationalFeeSnapshot){
  const r=s.receipts.map(x=>[x.id,x.operationId,x.requestDigest,x.cycleId,x.assessmentId,x.assessmentRevision,x.kind,x.amountMinor,x.tender,x.occurredAt,x.originalCollectionId,x.originalKind,x.evidenceRef] as const)
    .sort((a,b)=>ordering(a[0],b[0]));
  const {stage,registration,cycle,assessment,witness}=s;
  return digest([
    [stage.stageId,stage.seasonId,stage.countryCode,stage.hostCountryCode,stage.seriesCode,stage.seriesKind,stage.status,stage.isDeleted,stage.resultsPublishedAt,stage.currencyCode,stage.currencyExponent],
    [registration.registrationId,registration.stageId,registration.status],
    [...scopeKeys.map(k=>Reflect.get(cycle,k)),cycle.id,cycle.status,cycle.source,cycle.currencyCode,cycle.currencyExponent],
    [assessment.id,assessment.cycleId,assessment.revision,assessment.quoteDigest,assessment.totalMinor],
    [...scopeKeys.map(k=>Reflect.get(witness,k)),witness.safe,witness.cycleId,witness.assessmentId,witness.quoteDigest,witness.receiptDigest,witness.source],
    r,[...s.otherOperationIds].sort(ordering),s.otherTenderEvidence.map(evidenceKey).sort(ordering),
  ]);
}

export function planNationalFeeCorrection(s:NationalFeeSnapshot,q:NationalFeeRequest){
  try{
    const {stage,cycle,registration,assessment,witness}=s;
    if(!['CANCEL','CORRECTION_REVERSAL','REFUND'].includes(q.kind)||!uuid(q.operationId))return deny('REQUEST_INVALID');
    if(scopeKeys.some(k=>!ref(Reflect.get(cycle,k)))||!/^[A-Z]{2}$/.test(cycle.countryCode)||cycle.countryCode==='RU'||
      !/^[A-Z][A-Z0-9_-]{1,31}$/.test(cycle.seriesCode)||['RU','INT'].includes(cycle.seriesCode)||stage.seriesKind!=='NATIONAL'||stage.hostCountryCode!==cycle.countryCode||
      !same(cycle,stage,scopeKeys.slice(1))||!same(cycle,registration,scopeKeys.slice(0,2))||
      !same(cycle,witness,scopeKeys)||!same(cycle,q,scopeKeys))return deny('SCOPE_MISMATCH');
    if(!/^[A-Z]{3}$/.test(cycle.currencyCode)||!Number.isInteger(cycle.currencyExponent)||Object.is(cycle.currencyExponent,-0)||isoCurrencyExponent(cycle.currencyCode)!==cycle.currencyExponent||
      !same(cycle,stage,currencyKeys)||!same(cycle,q,currencyKeys))return deny('CURRENCY_MISMATCH');
    if(!ref(cycle.id)||!ref(assessment.id)||cycle.id!==assessment.cycleId||cycle.id!==witness.cycleId||
      !['ON_SITE','PRE_REGISTRATION'].includes(cycle.source)||cycle.source!==witness.source||
      witness.safe!==true||assessment.revision!==1||assessment.id!==witness.assessmentId||
      !hex(assessment.quoteDigest)||assessment.quoteDigest!==witness.quoteDigest||!hex(witness.receiptDigest))return hold('ADMISSION_EVIDENCE_REQUIRED');
    if(cycle.id!==q.cycleId||assessment.id!==q.assessmentId||assessment.revision!==q.assessmentRevision||
      witness.receiptDigest!==q.admissionReceiptDigest)return deny('STALE_ASSESSMENT');
    if(!hex(q.expectedSnapshotDigest)||q.expectedSnapshotDigest!==nationalFeeSnapshotDigest(s))return deny('STALE_SNAPSHOT');
    const operations=new Set<string>(),ids=new Set<string>(),evidences=new Set<string>();
    for(const id of s.otherOperationIds){if(!uuid(id)||operations.has(id))return deny('LEDGER_INCONSISTENT');operations.add(id);}
    for(const r of s.otherTenderEvidence){
      if(!['COLLECTION','REFUND'].includes(r.kind)||!['CASH','BANK_TRANSFER'].includes(r.tender)||!evidence(r.evidenceRef)||
        evidences.has(evidenceKey(r)))return deny('LEDGER_INCONSISTENT');
      evidences.add(evidenceKey(r));
    }
    const collections=new Map<string,{receipt:Receipt;remaining:bigint}>();
    for(const r of s.receipts){
      if(!ref(r.id)||!uuid(r.operationId)||!hex(r.requestDigest)||ids.has(r.id)||operations.has(r.operationId)||
        r.cycleId!==cycle.id||r.assessmentId!==assessment.id||r.assessmentRevision!==assessment.revision||
        !evidence(r.evidenceRef))return deny('LEDGER_INCONSISTENT');
      ids.add(r.id);operations.add(r.operationId);const n=amount(r.amountMinor);
      if(r.kind==='COLLECTION'||r.kind==='REFUND'){
        if(!r.tender||!['CASH','BANK_TRANSFER'].includes(r.tender)||!at(r.occurredAt)||evidences.has(evidenceKey(r)))return deny('LEDGER_INCONSISTENT');
        evidences.add(evidenceKey(r));
      }else if(r.kind!=='CORRECTION_REVERSAL'||r.tender!==null||r.occurredAt!==null)return deny('LEDGER_INCONSISTENT');
      if(r.kind==='COLLECTION'){
        if(r.originalCollectionId!==null||r.originalKind!==null)return deny('LEDGER_INCONSISTENT');
        collections.set(r.id,{receipt:r,remaining:n});
      }else if(!ref(r.originalCollectionId)||r.originalKind!=='COLLECTION')return deny('LEDGER_INCONSISTENT');
    }
    if(operations.has(q.operationId))return deny('DUPLICATE_OPERATION');
    for(const r of s.receipts){
      if(r.kind==='COLLECTION')continue;
      const original=collections.get(r.originalCollectionId!);
      if(!original||r.kind==='REFUND'&&(r.tender!==original.receipt.tender||r.occurredAt!<original.receipt.occurredAt!))return deny('LEDGER_INCONSISTENT');
      original.remaining-=amount(r.amountMinor);
      if(original.remaining<0n)return deny('LEDGER_INCONSISTENT');
    }
    const net=[...collections.values()].reduce((acc,r)=>acc+r.remaining,0n);
    const assessed=amount(assessment.totalMinor,true);
    const balance=entryFeeBalance(assessed,net);
    // Published calendar status is not the same as a published official result.
    // After results or lifecycle termination require separate history-preserving design.
    if(stage.status!=='PUBLISHED'||stage.isDeleted!==false||stage.resultsPublishedAt!==null||
      registration.status!=='ACTIVE'||cycle.status!=='ACTIVE')return hold('TERMINAL_HISTORY_HOLD');
    if(q.kind==='CANCEL'){
      if(net!==0n)return hold('PAID_CANCELLATION_HOLD');
      return {...hold('VERSIONED_CANCELLATION_REQUIRED'),balance};
    }
    const original=collections.get(q.originalCollectionId);
    if(!original)return deny('ORIGINAL_COLLECTION_NOT_FOUND');
    const n=amount(q.amountMinor);
    if(n>original.remaining||n>net)return deny('ADJUSTMENT_EXCEEDS_BALANCE');
    if(q.kind==='REFUND'&&q.tender!==original.receipt.tender)return deny('TENDER_MISMATCH');
    return {...hold('VERSIONED_OPERATION_RECEIPT_REQUIRED'),kind:q.kind,originalCollectionId:original.receipt.id,
      originalTender:original.receipt.tender,maxAdjustableMinor:original.remaining.toString(),requestedMinor:n.toString(),
      balance,balanceIfRecorded:entryFeeBalance(assessed,net-n)};
  }catch{return deny('PROJECTION_INVALID');}
}
