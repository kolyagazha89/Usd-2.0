import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import {Prisma} from '../generated/prisma/client';
import type {CountryPartnerAdminCredential} from '../competition-contexts/country-partner-admin-authority';
import {requireNationalIntakeV2Revision} from '../competition-contexts/national-intake-v2';
import {isoCurrencyExponent} from './iso-currency-exponent';
import {planNationalFeeCorrection,type NationalFeeRequest,type NationalFeeSnapshot} from './national-fee-correction-plan';
import {withNationalFeeCorrectionSnapshot,type FeeCorrectionContext} from './national-fee-correction-snapshot';

type Db=Pick<PrismaService,'$transaction'>;
type Kind=NationalFeeRequest['kind'];
const kinds=['CANCEL','CORRECTION_REVERSAL','REFUND'] as const;
const isKind=(v:unknown):v is Kind=>kinds.some(k=>k===v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const country=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='RU';
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&!['RU','INT'].includes(v);
const tender=(v:unknown):v is 'CASH'|'BANK_TRANSFER'=>v==='CASH'||v==='BANK_TRANSFER';
const amount=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&BigInt(v)<=BigInt(Number.MAX_SAFE_INTEGER);
const evidence=(v:unknown):v is string=>typeof v==='string'&&/^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,127}$/u.test(v);
const reason=(v:unknown):v is string=>typeof v==='string'&&v===v.trim()&&v.length>=1&&v.length<=500&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const bad=()=>new BadRequestException('Укажите подтверждённую операцию, сумму и отдельное доказательство');
const held=()=>new ConflictException('Требуется полная актуальная финансовая сверка');
const disabled=()=>new ServiceUnavailableException('Исправление оплаты отключено');
function exact(v:unknown,keys:readonly string[]){
 if(!v||typeof v!=='object'||isProxy(v)||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return null;
 const descriptors=Object.getOwnPropertyDescriptors(v);
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))return null;
 return Object.fromEntries(keys.map(k=>[k,descriptors[k].value]));
}
type Input=(
 Extract<NationalFeeRequest,{kind:'CANCEL'}>&{reason:string;confirmed:true}|
 Extract<NationalFeeRequest,{kind:'CORRECTION_REVERSAL'}>&{reason:string;evidenceRef:string;confirmed:true}|
 Extract<NationalFeeRequest,{kind:'REFUND'}>&{reason:string;evidenceRef:string;occurredAt:string;confirmed:true}
);
const common=['kind','stageId','seasonId','countryCode','seriesCode','registrationId','currencyCode','currencyExponent','cycleId','assessmentId','assessmentRevision','admissionReceiptDigest','expectedSnapshotDigest','operationId','reason','confirmed'];
export function readNationalFeeMutationInput(v:unknown):Input{
 if(!v||typeof v!=='object'||isProxy(v))throw bad();
 const kind=Object.getOwnPropertyDescriptor(v,'kind')?.value;
 if(!isKind(kind))throw bad();
 const p=exact(v,[...common,...(kind==='CANCEL'?[]:['originalCollectionId','amountMinor','evidenceRef']),...(kind==='REFUND'?['tender','occurredAt']:[])]);
 if(!p||!id(p.stageId)||!id(p.seasonId)||!country(p.countryCode)||!series(p.seriesCode)||!id(p.registrationId)||!id(p.cycleId)||!id(p.assessmentId)||p.assessmentRevision!==1||
 !digest(p.admissionReceiptDigest)||!digest(p.expectedSnapshotDigest)||!uuid(p.operationId)||!reason(p.reason)||p.confirmed!==true||typeof p.currencyCode!=='string'||!/^[A-Z]{3}$/.test(p.currencyCode)||typeof p.currencyExponent!=='number'||Object.is(p.currencyExponent,-0)||isoCurrencyExponent(p.currencyCode)!==p.currencyExponent||
 (kind!=='CANCEL'&&(!id(p.originalCollectionId)||!amount(p.amountMinor)||!evidence(p.evidenceRef)))||(kind==='REFUND'&&(!tender(p.tender)||!instant(p.occurredAt))))throw bad();
 return p as Input;
}
function writeRevision(){
 const sha=requireNationalIntakeV2Revision();
 if(process.env.USD_NATIONAL_FEE_CORRECTION_WRITE!=='national-fee-correction-write-v1'||process.env.USD_NATIONAL_FEE_CORRECTION_WRITE_SHA!==sha)throw disabled();
 return sha;
}
type Policy={countryCode:string;seriesCode:string;legalEvidenceDigest:string;operationPolicyDigest:string;operations:Kind[]};
/** Separate image-owned approval for particular accounting operations. Existing
 * intake approval is not automatically a refund/cancellation approval. */
export function readNationalFeeMutationPolicy(raw:unknown,sha:string):Policy[]|null{
 const p=exact(raw,['releaseRevision','countries']);if(!p||p.releaseRevision!==sha||!/^[a-f0-9]{40}$/.test(sha)||!Array.isArray(p.countries)||p.countries.length<1||p.countries.length>100)return null;
 const policies:Policy[]=[];
 for(const rawRow of p.countries){
  const r=exact(rawRow,['countryCode','seriesCode','legalEvidenceDigest','operationPolicyDigest','operations']);
  if(!r||!country(r.countryCode)||!series(r.seriesCode)||!digest(r.legalEvidenceDigest)||!digest(r.operationPolicyDigest)||r.operationPolicyDigest===r.legalEvidenceDigest||!Array.isArray(r.operations)||r.operations.length<1||r.operations.length>3||r.operations.some(k=>!isKind(k))||new Set(r.operations).size!==r.operations.length||policies.some(x=>x.countryCode===r.countryCode||x.seriesCode===r.seriesCode))return null;
  policies.push(r as Policy);
 }
 return policies;
}
function policyFor(ctx:FeeCorrectionContext,q:Input,sha:string){
 if(writeRevision()!==sha||ctx.releaseSha!==sha||ctx.grant.countryCode!==q.countryCode||ctx.grant.seriesCode!==q.seriesCode)throw held();
 try{
  const raw=readFileSync(resolve(process.cwd(),'usd-national-fee-correction-policy.json'),'utf8');
  if(raw.length>65536)throw held();
  const p=readNationalFeeMutationPolicy(JSON.parse(raw),sha)?.find(x=>x.countryCode===q.countryCode&&x.seriesCode===q.seriesCode);
  if(!p||p.legalEvidenceDigest!==ctx.legalEvidenceDigest||!p.operations.includes(q.kind))throw held();
  return p;
 }catch{throw held();}
}
type MutationRow={operationId:string;registrationId:string;stageId:string;cycleId:string;assessmentId:string;kind:Kind;amountMinor:bigint|null;beforeNetMinor:bigint;afterNetMinor:bigint;currencyCode:string;currencyExponent:number;requestDigest:string;grantOperationId:string;grantReceiptDigest:string;operationPolicyDigest:string;legalEvidenceDigest:string;receiptDigest:string;generation:number;valid:boolean};
async function readOperation(ctx:FeeCorrectionContext,operationId:string){
 const rows=await ctx.tx.$queryRaw<MutationRow[]>`SELECT "operationId"::text,"registrationId","stageId","cycleId","assessmentId",kind,"amountMinor","beforeNetMinor","afterNetMinor","currencyCode","currencyExponent","requestDigest","grantOperationId"::text,"grantReceiptDigest","operationPolicyDigest","legalEvidenceDigest","receiptDigest",generation,("receiptDigest"=usd_country_fee_operation_digest(m)) AS valid FROM "CountryNationalFeeMutation" m WHERE "operationId"=${operationId}::uuid LIMIT 1`;
 if(rows.length>1||rows[0]&&rows[0].valid!==true)throw held();return rows[0]??null;
}
function projection(m:MutationRow,replayed:boolean){
 return {status:'RECORDED' as const,kind:m.kind,operationId:m.operationId,registrationId:m.registrationId,stageId:m.stageId,cycleId:m.cycleId,assessmentId:m.assessmentId,generation:m.generation,receiptDigest:m.receiptDigest,amountMinor:m.amountMinor?.toString()??null,beforeNetMinor:m.beforeNetMinor.toString(),afterNetMinor:m.afterNetMinor.toString(),currencyCode:m.currencyCode,currencyExponent:m.currencyExponent,replayed,moneyMovementAuthorized:false as const};
}
function receiptMatches(m:MutationRow,ctx:FeeCorrectionContext,q:Input,policy:Policy,requestDigest:string){
 return m.registrationId===q.registrationId&&m.stageId===q.stageId&&m.cycleId===q.cycleId&&m.assessmentId===q.assessmentId&&m.kind===q.kind&&m.requestDigest===requestDigest&&m.grantOperationId===ctx.grant.operationId&&m.grantReceiptDigest===ctx.grant.receiptDigest&&m.operationPolicyDigest===policy.operationPolicyDigest&&m.legalEvidenceDigest===policy.legalEvidenceDigest;
}
/** Internal unmounted writer; no external payment calls. REFUND records
 * actual independently confirmed cash/transfer evidence, never initiates a
 * refund. A cancelled registration keeps original numbers and admission hash.
 * Post-inspection, post-publication and paid cancellation remain HOLD. */
export async function recordNationalFeeMutation(db:Db,req:CountryPartnerAdminCredential,raw:unknown){
 const sha=writeRevision(),q=readNationalFeeMutationInput(raw);
 const requestDigest=hash(['usd-national-fee-mutation-request',1,req.user.sub,q]);
 return withNationalFeeCorrectionSnapshot(db,req,q,async(s:NationalFeeSnapshot,ctx)=>{
  const p=policyFor(ctx,q,sha);
  const plan=planNationalFeeCorrection(s,q);
  if(plan.status!=='HOLD'||(q.kind==='CANCEL'?plan.reason!=='VERSIONED_CANCELLATION_REQUIRED':plan.reason!=='VERSIONED_OPERATION_RECEIPT_REQUIRED')||!('balance' in plan)||!plan.balance)throw held();
  const {tx,grant}=ctx;
  if(q.kind!=='CANCEL'&&s.receipts.length+s.otherOperationIds.length>=256)throw held();
  const [sport]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT usd_country_fee_has_sport_history(${q.registrationId}) AS blocked`;
  if(sport?.blocked!==false)throw held();
  // Only fully versioned prior corrective history; don't bless raw historic
  // adjustments even if the arithmetic currently happens to be consistent.
  const prior=s.receipts.filter(r=>r.kind!=='COLLECTION');
  if(prior.length){
   // One bounded indexed query, never N+1 or foreign-scope replay.
   const rows=await tx.$queryRaw<MutationRow[]>`SELECT "operationId"::text,"registrationId","stageId","cycleId","assessmentId",kind,"amountMinor","requestDigest",("receiptDigest"=usd_country_fee_operation_digest(m)) AS valid FROM "CountryNationalFeeMutation" m WHERE "operationId" IN (${Prisma.join(prior.map(r=>Prisma.sql`${r.operationId}::uuid`))}) LIMIT 257`;
   const byOperation=new Map(rows.map(r=>[r.operationId,r]));
   if(rows.length!==prior.length||prior.some(old=>{const r=byOperation.get(old.operationId);return !r||!r.valid||r.registrationId!==q.registrationId||r.cycleId!==q.cycleId||r.assessmentId!==q.assessmentId||r.kind!==old.kind||r.requestDigest!==old.requestDigest||r.amountMinor?.toString()!==old.amountMinor;}))throw held();
  }
  const before=BigInt(plan.balance.collectedMinor),n=q.kind==='CANCEL'?null:BigInt(q.amountMinor),after=before-(n??0n);
  const original=q.kind==='CANCEL'?null:s.receipts.find(r=>r.id===q.originalCollectionId&&r.kind==='COLLECTION');
  if(q.kind==='REFUND'&&(!original||!original.occurredAt||q.occurredAt<original.occurredAt||Date.parse(q.occurredAt)>Date.now()+60_000))throw bad();
  if(q.kind==='REFUND'&&[...s.receipts,...s.otherTenderEvidence].some(r=>r.kind==='REFUND'&&r.tender===q.tender&&r.evidenceRef.normalize('NFKC').toLowerCase()===q.evidenceRef.normalize('NFKC').toLowerCase()))throw held();
  const note=q.reason,ref=q.kind==='CANCEL'?null:q.evidenceRef;
  const [evidenceRow]=await tx.$queryRaw<{digest:string}[]>`SELECT usd_country_fee_evidence_digest(${ref}::text,${note}) AS digest`;
  if(!evidenceRow||!digest(evidenceRow.digest))throw held();
  const at=q.kind==='REFUND'?new Date(q.occurredAt):null;
  const [effect]=await tx.$queryRaw<{createdAt:Date}[]>`INSERT INTO "CountryNationalFeeMutation" ("operationId","registrationId","stageId","seasonId","countryCode","seriesCode","cycleId","assessmentId","admissionReceiptDigest",generation,kind,"originalCollectionId","amountMinor",tender,"occurredAt","beforeNetMinor","afterNetMinor","currencyCode","currencyExponent","grantOperationId","grantReceiptDigest","legalEvidenceDigest","operationPolicyDigest","releaseSha","requestDigest","snapshotDigest","evidenceDigest","receiptDigest")
   VALUES (${q.operationId}::uuid,${q.registrationId},${q.stageId},${q.seasonId},${q.countryCode},${q.seriesCode},${q.cycleId},${q.assessmentId},${q.admissionReceiptDigest},1,${q.kind},${q.kind==='CANCEL'?null:q.originalCollectionId},${n},${q.kind==='REFUND'?q.tender:null}::"EntryFeeTender",${at},${before},${after},${q.currencyCode},${q.currencyExponent},${grant.operationId}::uuid,${grant.receiptDigest},${p.legalEvidenceDigest},${p.operationPolicyDigest},${sha},${requestDigest},${q.expectedSnapshotDigest},${evidenceRow.digest},${'0'.repeat(64)}) RETURNING "createdAt"`;
  if(!effect)throw held();
  if(q.kind==='CANCEL'){
   const r=await tx.registration.updateMany({where:{id:q.registrationId,stageId:q.stageId,status:'ACTIVE'},data:{status:'CANCELLED'}});
   const state=await tx.entryFeeCycleState.updateMany({where:{cycleId:q.cycleId,registrationId:q.registrationId,status:'ACTIVE',currentRevision:1,currentAssessmentId:q.assessmentId},data:{status:'CANCELLED',closedAt:effect.createdAt,closedByActorId:grant.actorId,closeReason:note}});
   if(r.count!==1||state.count!==1)throw held();
  }else{
   await tx.entryFeeReceipt.create({data:{id:q.operationId,operationId:q.operationId,requestDigest,cycleId:q.cycleId,assessmentId:q.assessmentId,assessmentRevision:1,kind:q.kind,amountMinor:BigInt(q.amountMinor),actorId:grant.actorId,tender:q.kind==='REFUND'?q.tender:null,occurredAt:at,evidenceRef:ref,reason:note,originalCollectionId:q.originalCollectionId,originalKind:'COLLECTION'}});
  }
  await tx.auditLog.create({data:{userId:grant.actorId,action:'NATIONAL_FEE_'+q.kind,entity:'CountryNationalFeeMutation',entityId:q.operationId,metadata:{stageId:q.stageId,registrationId:q.registrationId,cycleId:q.cycleId,kind:q.kind,amountMinor:n?.toString()??null,beforeNetMinor:before.toString(),afterNetMinor:after.toString(),currencyCode:q.currencyCode,currencyExponent:q.currencyExponent}}});
  const m=await readOperation(ctx,q.operationId);
  if(!m||!receiptMatches(m,ctx,q,p,requestDigest)||policyFor(ctx,q,sha).operationPolicyDigest!==p.operationPolicyDigest)throw held();
  return projection(m,false);
 },async ctx=>{
  const p=policyFor(ctx,q,sha),m=await readOperation(ctx,q.operationId);
  if(!m)return null;
  if(!receiptMatches(m,ctx,q,p,requestDigest))throw held();
  return projection(m,true);
 });
}
