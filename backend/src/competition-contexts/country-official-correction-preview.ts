import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import type {Prisma} from '../generated/prisma/client';
import {readReleaseInfo} from '../release-info';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {readLockedNationalOfficialChainEvidence} from './country-official-protocol-chain-evidence';
import {verifyNationalOfficialChain,type NationalProtocolHistoryEvidence,type HistoricalProtocolResult} from './country-official-protocol-chain';
import {planExactNonTiedProtocolRanks} from './country-official-protocol-readiness';
import {currentPolicy,documentsReady,loadNationalStage,type IntakePolicy} from './national-intake-readiness';
import {subsequentProtocolSchemaPresent} from './country-subsequent-official-protocol-receipt';

export const CORRECTION_PREVIEW_GATE='USD_COUNTRY_OFFICIAL_CORRECTION_PREVIEW';
export const CORRECTION_PREVIEW_GATE_VALUE='country-official-correction-hypothesis-v1';
export const CORRECTION_PREVIEW_RELEASE_SHA='USD_COUNTRY_OFFICIAL_CORRECTION_PREVIEW_RELEASE_SHA';
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const value=(v:unknown):v is string=>typeof v==='string'&&/^(?:0|[1-9]\d{0,6})\.\d{3}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const amount=(v:string)=>BigInt(v.replace('.',''));
const invalid=()=>new BadRequestException('Укажите точные данные гипотезы и доказательства исходного протокола');
const hold=()=>new ConflictException({code:'COUNTRY_OFFICIAL_CORRECTION_REVIEW_HOLD',message:'Гипотеза корректировки требует сверки истории'});
const unavailable=()=>new ServiceUnavailableException({code:'COUNTRY_OFFICIAL_CORRECTION_PREVIEW_DISABLED',message:'Предварительная сверка корректировки отключена'});
const flags={status:'HYPOTHETICAL_ONLY' as const,writeAuthorized:false as const,publicationAuthorized:false as const,proposalEvidenceVerified:false as const,correctionPolicyApproved:false as const,readOnly:true as const};
export type NationalCorrectionInput={resultId:string;expectedPublicationDigest:string;expectedHeadDigest:string;expectedHistoryDigest:string;expectedMeasurementDigest:string;proposedValue:string;proposalEvidenceDigest:string};
const keys=['resultId','expectedPublicationDigest','expectedHeadDigest','expectedHistoryDigest','expectedMeasurementDigest','proposedValue','proposalEvidenceDigest'] as const;
/** Strict one-result hypothesis. No actor, class, rank, new receipt, country, or approval can be submitted. */
export function readNationalCorrectionInput(raw:unknown):NationalCorrectionInput{
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();
 const props=Object.getOwnPropertyDescriptors(raw);
 if(Reflect.ownKeys(props).length!==keys.length||keys.some(k=>!Object.hasOwn(props,k)||!props[k].enumerable||!Object.hasOwn(props[k],'value')))throw invalid();
 const x=Object.fromEntries(keys.map(k=>[k,props[k].value]));
 if(!id(x.resultId)||!value(x.proposedValue)||![x.expectedPublicationDigest,x.expectedHeadDigest,x.expectedHistoryDigest,x.expectedMeasurementDigest,x.proposalEvidenceDigest].every(digest))throw invalid();
 return x as NationalCorrectionInput;
}
type RecordTrajectory={ordinal:number;stageId:string;kind:'CREATE'|'RETAIN'|'SUPERSEDE';winnerResultId:string;winnerValue:string};
/** Pure, deterministic what-if model, never a receipt. The source evidence must
 * come from the verified locked repository reader, not a request DTO. No
 * proposed measurement is labelled verified; it exists only in temporary
 * ranking projections. Existing protocol/rank/record objects remain untouched. */
export function planNationalCorrectionHypothesis(e:NationalProtocolHistoryEvidence,stageId:string,raw:unknown){
 const input=readNationalCorrectionInput(raw);if(!id(stageId))throw invalid();
 const history=verifyNationalOfficialChain(e);
 const selected=e.publications.find(p=>p.stage.stageId===stageId),old=selected?.results.find(r=>r.resultId===input.resultId);
 if(!selected||!old||selected.receipt.receiptDigest!==input.expectedPublicationDigest||history.head.receipt.receiptDigest!==input.expectedHeadDigest||history.historyDigest!==input.expectedHistoryDigest||old.receiptDigest!==input.expectedMeasurementDigest||old.value===input.proposedValue)throw hold();
 const classId=old.classId,unit=old.unit;
 const hypothetical=(r:HistoricalProtocolResult)=>r.resultId===old.resultId?input.proposedValue:r.value;
 const rankChanges:{resultId:string;previousValue:string;proposedValue:string;previousPlace:number;projectedPlace:number}[]=[];
 const recordTrajectories:RecordTrajectory[]=[];let current:{resultId:string;value:string}|undefined;
 for(const p of e.publications){
  const affected=p.results.filter(r=>r.classId===classId);
  if(!affected.length){
   if(current)recordTrajectories.push({ordinal:p.ordinal,stageId:p.stage.stageId,kind:'RETAIN',winnerResultId:current.resultId,winnerValue:current.value});
   continue;
  }
  if(affected.some(r=>r.unit!==unit))throw hold();
  // Only rank projection uses proposed amount. Original hash authenticates the
  // source row, not the hypothetical replacement; no new receipt is created.
  const projected=planExactNonTiedProtocolRanks(affected.map(r=>({registrationClassId:r.registrationClassId,classId:r.classId,value:hypothetical(r),unit:r.unit,receiptDigest:r.receiptDigest})));
  const byClass=new Map(affected.map(r=>[r.registrationClassId,r]));
  if(p===selected)for(const rank of projected){
   const r=byClass.get(rank.registrationClassId)!;
   if(r.place!==rank.place||hypothetical(r)!==r.value)rankChanges.push({resultId:r.resultId,previousValue:r.value,proposedValue:hypothetical(r),previousPlace:r.place,projectedPlace:rank.place});
  }
  const winner=byClass.get(projected[0].registrationClassId)!;
  const next={resultId:winner.resultId,value:hypothetical(winner)};
  if(current&&amount(current.value)===amount(next.value))throw hold(); // no undocumented tie policy
  const kind=!current?'CREATE':amount(next.value)>amount(current.value)?'SUPERSEDE':'RETAIN';
  if(kind!=='RETAIN')current=next;
  recordTrajectories.push({ordinal:p.ordinal,stageId:p.stage.stageId,kind,winnerResultId:current!.resultId,winnerValue:current!.value});
 }
 if(!current||!rankChanges.length)throw hold();
 const previous=history.current.get(classId);if(!previous?.recordId)throw hold();
 const catalog=[...e.classes].sort((a,b)=>compare(a.classId,b.classId)).map(c=>[c.classId,c.name,c.code,c.directionName,c.unit,c.approved]);
 const planDigest=hash(['usd-national-official-correction-hypothesis',1,e.scope.countryCode,e.scope.seriesCode,stageId,selected.ordinal,classId,unit,old.resultId,old.receiptDigest,old.value,input.proposedValue,input.proposalEvidenceDigest,input.expectedPublicationDigest,input.expectedHeadDigest,input.expectedHistoryDigest,catalog,rankChanges,recordTrajectories,[previous.resultId,previous.recordId,previous.value],[current.resultId,current.value]]);
 return {...flags,stageId,ordinal:selected.ordinal,classId,unit,planDigest,rankChanges,recordTrajectories,previousCurrentRecord:{resultId:previous.resultId,recordId:previous.recordId,value:previous.value},projectedCurrentRecord:current,recordProjectionAuthorized:false as const};
}
function release(){
 const rev=readReleaseInfo().revision;
 if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[CORRECTION_PREVIEW_GATE]!==CORRECTION_PREVIEW_GATE_VALUE||!/^[a-f0-9]{40}$/.test(rev)||process.env[CORRECTION_PREVIEW_RELEASE_SHA]!==rev)throw unavailable();
 return rev;
}
const policyTuple=(p:IntakePolicy)=>[p.countryCode,p.seriesCode,p.legalVersion,p.protocolVersion,p.rulesRevision,p.legalEvidenceDigest];
/** Reusable internal proof inside the caller's current locked partner tx.
 * No domain write and no route; writer must hold its separate dossier policy. */
export async function prepareLockedNationalCorrection(tx:Prisma.TransactionClient,scope:CountryPartnerAdminScope,stageId:string,input:NationalCorrectionInput,rev:string){
 if(release()!==rev||!id(stageId))throw hold();
  await tx.$executeRaw`LOCK TABLE "Disqualification","VenueSyncAuthorization","VenueReturnReview","SiteSettings","ParticipantMergeRedirect" IN SHARE MODE NOWAIT`;
  if(!await subsequentProtocolSchemaPresent(tx))throw hold();
  const [aliasGuard]=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regprocedure('public.usd_country_correction_sanction_graph_safe(text,text)') IS NOT NULL AS present`;
  if(aliasGuard?.present!==true)throw hold();
  const e=await readLockedNationalOfficialChainEvidence(tx,scope);
  const selected=e.publications.find(p=>p.stage.stageId===stageId);
  if(!selected)throw hold();
  const plan=planNationalCorrectionHypothesis(e,stageId,input);
  const policy=currentPolicy(rev,scope.countryCode,scope.seriesCode);
  if(!policy||policy.legalEvidenceDigest!==selected.receipt.legalEvidenceDigest||!await documentsReady(tx,await loadNationalStage(tx,stageId),policy))throw hold();
  // No unapproved correction/revision of a LAN-returned protocol or a
  // sanction-affected chain. The bounded alias-aware guard checks the actual
  // chain; an unverified alias graph cannot authorize even a hypothetical dossier.
  const stages=e.publications.map(p=>p.stage.stageId);
  const [blocking]=await tx.$queryRaw<{found:boolean}[]>
   `SELECT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" WHERE "stageId"=ANY(${stages}::text[])) OR EXISTS(SELECT 1 FROM "VenueReturnReview" WHERE "stageId"=ANY(${stages}::text[])) OR usd_country_correction_sanction_graph_safe(${scope.countryCode},${scope.seriesCode}) IS DISTINCT FROM true AS found`;
  if(!blocking||blocking.found)throw hold();
  await assertCurrentCountryPartnerAdmin(tx,scope);
  const latest=currentPolicy(rev,scope.countryCode,scope.seriesCode);
  if(release()!==rev||!latest||JSON.stringify(policyTuple(latest))!==JSON.stringify(policyTuple(policy)))throw hold();
  const boundPlanDigest=hash(['usd-national-official-correction-bound-preview',1,rev,scope.actorId,scope.operationId,scope.receiptDigest,policyTuple(policy),plan.planDigest]);
  const old=selected.results.find(r=>r.resultId===input.resultId);if(!old)throw hold();
  return {e,selected,old,plan,policy,boundPlanDigest};
}
/** Unmounted preview: physically no domain writes, but intentionally uses
 * ReadCommitted and the established NOWAIT history/authority fences. It is
 * not a public review endpoint, correction authority, or legal approval. */
export function previewNationalOfficialCorrection(db:Pick<PrismaService,'$transaction'>,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){
 const rev=release(),input=readNationalCorrectionInput(raw);if(!id(stageId))throw invalid();
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='5000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);
  const scope=await beginCountryPartnerAdminWrite(tx,req);
  const {plan,boundPlanDigest}=await prepareLockedNationalCorrection(tx,scope,stageId,input,rev);
  return {...plan,planDigest:boundPlanDigest};
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:30000}).catch(e=>translateCountryPartnerAdminConflict(e));
}
