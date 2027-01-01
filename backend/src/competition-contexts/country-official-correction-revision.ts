import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential} from './country-partner-admin-authority';
import {prepareLockedNationalCorrection,planNationalCorrectionHypothesis,readNationalCorrectionInput,type NationalCorrectionInput} from './country-official-correction-preview';
import {verifyNationalOfficialChain} from './country-official-protocol-chain';

export const CORRECTION_REVISION_GATE='USD_COUNTRY_OFFICIAL_CORRECTION_REVISION';
export const CORRECTION_REVISION_GATE_VALUE='country-official-correction-dossier-v1';
export const CORRECTION_REVISION_RELEASE_SHA='USD_COUNTRY_OFFICIAL_CORRECTION_REVISION_RELEASE_SHA';
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.@:-]{1,160}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const textHash=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const invalid=()=>new BadRequestException('Укажите точную команду и версию журнала сверки');
const hold=()=>new ConflictException({code:'COUNTRY_OFFICIAL_CORRECTION_REVISION_HOLD',message:'Журнал сверки требует повторной проверки'});
const disabled=()=>new ServiceUnavailableException({code:'COUNTRY_OFFICIAL_CORRECTION_REVISION_DISABLED',message:'Хранение пакета сверки отключено'});
type Tx=Prisma.TransactionClient;
type ApprovalMode='SAME_COUNTRY_PARTNER'|'DISTINCT_COUNTRY_PARTNER';
export type CorrectionDossierPolicy={countryCode:string;seriesCode:string;rulesRevision:string;legalEvidenceDigest:string;policyEvidenceDigest:string;approvalMode:ApprovalMode};
type DossierAction='PROPOSE'|'APPROVE';
export type CorrectionRevisionCommand={operationId:string;action:DossierAction;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null;proposalOperationId:string|null;reason:string;expectedPlanDigest:string;hypothesis:NationalCorrectionInput};
function exact(raw:unknown,keys:readonly string[]){
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))return null;
 const props=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(props).length!==keys.length||keys.some(k=>!Object.hasOwn(props,k)||!props[k].enumerable||!Object.hasOwn(props[k],'value')))return null;
 return Object.fromEntries(keys.map(k=>[k,props[k].value]));
}
export function readCorrectionRevisionPolicy(raw:unknown,rev:string):CorrectionDossierPolicy[]|null{
 const doc=exact(raw,['releaseRevision','countries']);if(!doc||!sha(rev)||doc.releaseRevision!==rev||!Array.isArray(doc.countries)||isProxy(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;
 const rows:CorrectionDossierPolicy[]=[];
 for(const rawPolicy of doc.countries){
  const p=exact(rawPolicy,['countryCode','seriesCode','rulesRevision','legalEvidenceDigest','policyEvidenceDigest','approvalMode']);
  if(!p||typeof p.countryCode!=='string'||!/^[A-Z]{2}$/.test(p.countryCode)||p.countryCode==='RU'||typeof p.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(p.seriesCode)||['RU','INT'].includes(p.seriesCode)||!version(p.rulesRevision)||![p.legalEvidenceDigest,p.policyEvidenceDigest].every(digest)||!['SAME_COUNTRY_PARTNER','DISTINCT_COUNTRY_PARTNER'].includes(p.approvalMode)||rows.some(r=>r.countryCode===p.countryCode||r.seriesCode===p.seriesCode))return null;
  rows.push(p as CorrectionDossierPolicy);
 }
 return rows;
}
export function readCorrectionRevisionCommand(raw:unknown):CorrectionRevisionCommand{
 const p=exact(raw,['operationId','action','expectedGeneration','previousOperationId','previousReceiptDigest','proposalOperationId','reason','expectedPlanDigest','hypothesis']);
 if(!p||!uuid(p.operationId)||!['PROPOSE','APPROVE'].includes(p.action)||!Number.isSafeInteger(p.expectedGeneration)||p.expectedGeneration<0||p.expectedGeneration>=128||!digest(p.expectedPlanDigest)||typeof p.reason!=='string'||p.reason.length<1||p.reason.length>240||p.reason.trim()!==p.reason||/[\p{Cc}]/u.test(p.reason)||Buffer.from(p.reason,'utf8').toString('utf8')!==p.reason)throw invalid();
 if(p.expectedGeneration===0?(p.previousOperationId!==null||p.previousReceiptDigest!==null):(!uuid(p.previousOperationId)||!digest(p.previousReceiptDigest)||p.operationId===p.previousOperationId))throw invalid();
 if(p.action==='PROPOSE'?p.proposalOperationId!==null:(!uuid(p.proposalOperationId)||p.proposalOperationId!==p.previousOperationId))throw invalid();
 const hypothesis=readNationalCorrectionInput(p.hypothesis);
 return {...p,hypothesis} as CorrectionRevisionCommand;
}
function release(){
 const rev=readReleaseInfo().revision;
 if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[CORRECTION_REVISION_GATE]!==CORRECTION_REVISION_GATE_VALUE||!sha(rev)||process.env[CORRECTION_REVISION_RELEASE_SHA]!==rev)throw disabled();
 return rev;
}
function policy(rev:string,countryCode:string,seriesCode:string){
 try{const raw=readFileSync(resolve(process.cwd(),'usd-official-correction-revision-policy.json'),'utf8');if(raw.length>65536)throw disabled();const p=readCorrectionRevisionPolicy(JSON.parse(raw),rev)?.find(x=>x.countryCode===countryCode&&x.seriesCode===seriesCode);if(p)return p;}catch{/* separate explicitly configured prospective dossier policy only */}
 throw disabled();
}
const policyTuple=(p:CorrectionDossierPolicy)=>[p.countryCode,p.seriesCode,p.rulesRevision,p.legalEvidenceDigest,p.policyEvidenceDigest,p.approvalMode];
export function correctionDossierPolicyDigest(p:CorrectionDossierPolicy,legalVersion:string,protocolVersion:string){return hash(['usd-national-correction-dossier-policy',1,p.countryCode,p.seriesCode,legalVersion,protocolVersion,p.rulesRevision,p.legalEvidenceDigest,p.policyEvidenceDigest,p.approvalMode]);}
type Projection=[Array<[string,string,string,number,number]>,Array<[number,string,string,string,string]>,[string,string,string],[string,string]];
export function correctionDossierProjection(plan:ReturnType<typeof planNationalCorrectionHypothesis>):Projection{
 return [plan.rankChanges.map(r=>[r.resultId,r.previousValue,r.proposedValue,r.previousPlace,r.projectedPlace]),plan.recordTrajectories.map(r=>[r.ordinal,r.stageId,r.kind,r.winnerResultId,r.winnerValue]),[plan.previousCurrentRecord.resultId,plan.previousCurrentRecord.recordId,plan.previousCurrentRecord.value],[plan.projectedCurrentRecord.resultId,plan.projectedCurrentRecord.value]];
}
type DossierBody={
 operationId:string;countryCode:string;seriesCode:string;generation:number;action:DossierAction;priorOperationId:string|null;priorReceiptDigest:string|null;proposalOperationId:string|null;
 stageId:string;seasonId:string;resultId:string;publicationOperationId:string;publicationReceiptDigest:string;mainHeadOrdinal:number;mainHeadOperationId:string;mainHeadReceiptDigest:string;mainHistoryDigest:string;
 measurementOperationId:string;measurementReceiptDigest:string;classId:string;unit:'DB'|'MPS';originalValue:string;proposedValue:string;reason:string;reasonDigest:string;proposalEvidenceDigest:string;
 approvalMode:ApprovalMode;policyEvidenceDigest:string;policyDigest:string;legalEvidenceDigest:string;legalVersion:string;protocolVersion:string;rulesRevision:string;releaseSha:string;actorId:string;grantOperationId:string;grantReceiptDigest:string;
 hypothesisDigest:string;previewPlanDigest:string;projection:Projection;projectionDigest:string;
};
type DossierRow=DossierBody&{requestDigest:string;receiptDigest:string;createdAtText:string;hashSafe:boolean;auditSafe:boolean};
function requestDigest(r:DossierBody){
 return hash(['usd-national-correction-dossier-request',1,r.operationId,r.countryCode,r.seriesCode,r.generation,r.action,r.priorOperationId,r.priorReceiptDigest,r.proposalOperationId,r.stageId,r.seasonId,r.resultId,r.publicationOperationId,r.publicationReceiptDigest,r.mainHeadOrdinal,r.mainHeadOperationId,r.mainHeadReceiptDigest,r.mainHistoryDigest,r.measurementOperationId,r.measurementReceiptDigest,r.classId,r.unit,r.originalValue,r.proposedValue,r.reasonDigest,r.proposalEvidenceDigest,r.policyDigest,r.releaseSha,r.actorId,r.grantOperationId,r.grantReceiptDigest,r.hypothesisDigest,r.previewPlanDigest,r.projectionDigest]);
}
const receiptDigest=(r:string,createdAtText:string)=>hash(['usd-national-correction-dossier-receipt',1,r,createdAtText]);
async function readRow(tx:Tx,operationId:string){
 const rows=await tx.$queryRaw<DossierRow[]>`SELECT r.*,to_char(r."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText", (r."receiptDigest"=usd_country_correction_receipt_digest(r) AND r."requestDigest"=usd_country_correction_request_digest(r) AND r."policyDigest"=usd_country_correction_policy_digest(r)) AS "hashSafe",usd_country_correction_revision_audit_safe(r) AS "auditSafe" FROM "CountryOfficialCorrectionRevision" r WHERE r."operationId"=${operationId}::uuid`;
 if(rows.length>1)throw hold();
 const r=rows[0];if(r&&(!r.hashSafe||!r.auditSafe||requestDigest(r)!==r.requestDigest||receiptDigest(r.requestDigest,r.createdAtText)!==r.receiptDigest||hash(r.projection)!==r.projectionDigest||textHash(r.reason)!==r.reasonDigest))throw hold();
 return r??null;
}
function projectionResponse(r:DossierRow,replayed:boolean,historicalOnly=false){
 return {status:r.action==='PROPOSE'?'PROPOSED_DOSSIER' as const:'APPROVED_DOSSIER' as const,operationId:r.operationId,stageId:r.stageId,generation:r.generation,receiptDigest:r.receiptDigest,projectionDigest:r.projectionDigest,replayed,historicalOnly,prospectiveOnly:true as const,officialProjectionApplied:false as const,publicationAuthorized:false as const,correctionAuthorized:false as const,measurementEvidenceVerified:false as const};
}
function sameProposal(a:DossierRow,b:DossierBody){
 return JSON.stringify([a.stageId,a.seasonId,a.resultId,a.publicationOperationId,a.publicationReceiptDigest,a.mainHeadOrdinal,a.mainHeadOperationId,a.mainHeadReceiptDigest,a.mainHistoryDigest,a.measurementOperationId,a.measurementReceiptDigest,a.classId,a.unit,a.originalValue,a.proposedValue,a.reason,a.reasonDigest,a.proposalEvidenceDigest,a.policyDigest,a.releaseSha,a.hypothesisDigest,a.projectionDigest])===
 JSON.stringify([b.stageId,b.seasonId,b.resultId,b.publicationOperationId,b.publicationReceiptDigest,b.mainHeadOrdinal,b.mainHeadOperationId,b.mainHeadReceiptDigest,b.mainHistoryDigest,b.measurementOperationId,b.measurementReceiptDigest,b.classId,b.unit,b.originalValue,b.proposedValue,b.reason,b.reasonDigest,b.proposalEvidenceDigest,b.policyDigest,b.releaseSha,b.hypothesisDigest,b.projectionDigest]);
}
/** Internal durable dossier operation, default OFF, no mounted controller.
 * Separate approval records review of the proposed dossier, not measurement
 * authenticity or sporting projection. Existing result/record rows are untouched. */
export function writeNationalCorrectionDossier(db:Pick<PrismaService,'$transaction'>,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){
 const rev=release(),command=readCorrectionRevisionCommand(raw);if(!id(stageId))throw invalid();
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='5000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);const scope=await beginCountryPartnerAdminWrite(tx,req);
  const [present]=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryOfficialCorrectionRevision"') IS NOT NULL AS present`;if(!present?.present)throw hold();
  const [operationLock]=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-official-protocol-operation'),hashtext(${command.operationId})) AS locked`;if(!operationLock?.locked)throw hold();
  const proof=await prepareLockedNationalCorrection(tx,scope,stageId,command.hypothesis,rev),chain=verifyNationalOfficialChain(proof.e);
  if(proof.boundPlanDigest!==command.expectedPlanDigest)throw hold();
  const configured=policy(rev,scope.countryCode,scope.seriesCode);
  if(configured.rulesRevision!==proof.policy.rulesRevision||configured.legalEvidenceDigest!==proof.policy.legalEvidenceDigest)throw hold();
  await tx.$executeRaw`LOCK TABLE "CountryOfficialCorrectionRevision" IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
  const projection=correctionDossierProjection(proof.plan);
  const body:DossierBody={operationId:command.operationId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,generation:command.expectedGeneration+1,action:command.action,priorOperationId:command.previousOperationId,priorReceiptDigest:command.previousReceiptDigest,proposalOperationId:command.proposalOperationId,stageId,seasonId:proof.selected.stage.seasonId,resultId:proof.old.resultId,publicationOperationId:proof.selected.receipt.operationId,publicationReceiptDigest:proof.selected.receipt.receiptDigest,mainHeadOrdinal:chain.head.ordinal,mainHeadOperationId:chain.head.receipt.operationId,mainHeadReceiptDigest:chain.head.receipt.receiptDigest,mainHistoryDigest:chain.historyDigest,measurementOperationId:proof.old.measurementOperationId,measurementReceiptDigest:proof.old.receiptDigest,classId:proof.old.classId,unit:proof.old.unit,originalValue:proof.old.value,proposedValue:command.hypothesis.proposedValue,reason:command.reason,reasonDigest:textHash(command.reason),proposalEvidenceDigest:command.hypothesis.proposalEvidenceDigest,approvalMode:configured.approvalMode,policyEvidenceDigest:configured.policyEvidenceDigest,policyDigest:correctionDossierPolicyDigest(configured,proof.policy.legalVersion,proof.policy.protocolVersion),legalEvidenceDigest:proof.policy.legalEvidenceDigest,legalVersion:proof.policy.legalVersion,protocolVersion:proof.policy.protocolVersion,rulesRevision:proof.policy.rulesRevision,releaseSha:rev,actorId:scope.actorId,grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,hypothesisDigest:proof.plan.planDigest,previewPlanDigest:proof.boundPlanDigest,projection,projectionDigest:hash(projection)};
  const request=requestDigest(body);
  const [headRef]=await tx.$queryRaw<{operationId:string}[]>`SELECT "operationId"::text FROM "CountryOfficialCorrectionRevision" WHERE "seriesCode"=${scope.seriesCode} ORDER BY generation DESC LIMIT 1`;
  const head=headRef?await readRow(tx,headRef.operationId):null;
  const existing=await readRow(tx,command.operationId);
  const assertCurrent=async()=>{await assertCurrentCountryPartnerAdmin(tx,scope);if(release()!==rev||JSON.stringify(policyTuple(policy(rev,scope.countryCode,scope.seriesCode)))!==JSON.stringify(policyTuple(configured)))throw hold();};
  if(existing){if(existing.requestDigest!==request||existing.reason!==body.reason||existing.actorId!==scope.actorId||existing.grantOperationId!==scope.operationId||existing.grantReceiptDigest!==scope.receiptDigest)throw hold();await assertCurrent();return projectionResponse(existing,true,head?.operationId!==existing.operationId);}
  if((head?.generation??0)!==command.expectedGeneration||(head?.operationId??null)!==command.previousOperationId||(head?.receiptDigest??null)!==command.previousReceiptDigest)throw hold();
  if(command.action==='PROPOSE'&&head&&head.action!=='APPROVE'||command.action==='APPROVE'&&(!head||head.action!=='PROPOSE'||head.operationId!==command.proposalOperationId||!sameProposal(head,body)||body.approvalMode==='DISTINCT_COUNTRY_PARTNER'&&head.actorId===body.actorId))throw hold();
  await assertCurrent();
  const createdAt=new Date(Math.max(Date.now(),head?Date.parse(head.createdAtText)+1:0)),receipt=receiptDigest(request,createdAt.toISOString());
  const inserted=await tx.$executeRaw`INSERT INTO "CountryOfficialCorrectionRevision" ("operationId","countryCode","seriesCode",generation,action,"priorOperationId","priorReceiptDigest","proposalOperationId","stageId","seasonId","resultId","publicationOperationId","publicationReceiptDigest","mainHeadOrdinal","mainHeadOperationId","mainHeadReceiptDigest","mainHistoryDigest","measurementOperationId","measurementReceiptDigest","classId",unit,"originalValue","proposedValue",reason,"reasonDigest","proposalEvidenceDigest","approvalMode","policyEvidenceDigest","policyDigest","legalEvidenceDigest","legalVersion","protocolVersion","rulesRevision","releaseSha","actorId","grantOperationId","grantReceiptDigest","hypothesisDigest","previewPlanDigest",projection,"projectionDigest","requestDigest","receiptDigest","createdAt") VALUES (${body.operationId}::uuid,${body.countryCode},${body.seriesCode},${body.generation},${body.action},${body.priorOperationId}::uuid,${body.priorReceiptDigest},${body.proposalOperationId}::uuid,${body.stageId},${body.seasonId},${body.resultId},${body.publicationOperationId}::uuid,${body.publicationReceiptDigest},${body.mainHeadOrdinal},${body.mainHeadOperationId}::uuid,${body.mainHeadReceiptDigest},${body.mainHistoryDigest},${body.measurementOperationId}::uuid,${body.measurementReceiptDigest},${body.classId},${body.unit},${body.originalValue},${body.proposedValue},${body.reason},${body.reasonDigest},${body.proposalEvidenceDigest},${body.approvalMode},${body.policyEvidenceDigest},${body.policyDigest},${body.legalEvidenceDigest},${body.legalVersion},${body.protocolVersion},${body.rulesRevision},${body.releaseSha},${body.actorId},${body.grantOperationId}::uuid,${body.grantReceiptDigest},${body.hypothesisDigest},${body.previewPlanDigest},${JSON.stringify(body.projection)}::jsonb,${body.projectionDigest},${request},${receipt},${createdAt}::timestamptz)`;
  if(inserted!==1)throw hold();
  await tx.auditLog.create({data:{entity:'CountryOfficialCorrectionRevision',entityId:body.operationId,userId:scope.actorId,action:body.action==='PROPOSE'?'COUNTRY_OFFICIAL_CORRECTION_DOSSIER_PROPOSED':'COUNTRY_OFFICIAL_CORRECTION_DOSSIER_APPROVED',metadata:{operationId:body.operationId,generation:body.generation,receiptDigest:receipt,prospectiveOnly:true,publicationAuthorized:false,officialProjectionApplied:false}}});
  const saved=await readRow(tx,body.operationId);if(!saved||saved.receiptDigest!==receipt||saved.requestDigest!==request)throw hold();
  await assertCurrent();return projectionResponse(saved,false);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:30000}).catch(e=>translateCountryPartnerAdminConflict(e));
}
