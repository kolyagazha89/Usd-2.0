import {countryPartnerAdminModeSelected} from './country-partner-admin-authority';
import {createHash,randomUUID} from 'node:crypto';
import {requireMatchingPartnerProposalReview} from './partner-event-draft-review-consistency';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {readReleaseInfo} from '../release-info';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {lockStageSeason} from '../stages/stage-final-state';
import {draftCountryCode} from './draft-catalog-validation';
import {scopedStageDraftReleaseEnabled} from './scoped-stage-draft';
import {requireScopedSeasonYearContract} from './scoped-season-draft';
import {readScopedStageStamp,isCanonicalStageInstant} from './stage-draft-revision';
import {centralPartnerProposal,requireCurrentPartnerProposalAuthority} from './partner-event-draft';
import {withPartnerProposalCentralRead,withRegionalStaffCentralAdmin} from './regional-staff-active-read';

type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;type Req=Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
type Decision='APPROVED_DRAFT'|'REJECTED';
type Identity={userId:string;operationId:string;countryCode:string;seriesCode:string};
type Scope={countryCode:string;seriesCode:string;seasonId:string};
type Input=Scope&{operationId:string;expectedRevision:string;expectedReceiptDigest:string;decision:Decision;reason:string|null};
type Receipt=Scope&{operationId:string;proposalId:string;ownerId:string;reviewerId:string|null;decision:Decision;proposalRevision:string;proposalGeneration:number;proposalReceiptDigest:string;authorityOperationId:string;stageId:string|null;stageNumber:number|null;stageUpdatedAtText:string|null;reason:string|null;releaseSha:string;requestDigest:string;receiptDigest:string;createdAtText:string};
const invalid=()=>new BadRequestException('Укажите точную заявку, её версию и решение');
const denied=()=>new ForbiddenException('Рассмотрение заявок недоступно');
const stale=()=>new ConflictException('Заявка или полномочия изменились. Обновите список.');
const missing=()=>new NotFoundException('Заявка не найдена');
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const flags={publicationAuthorized:false as const,financialAuthority:false as const,registrationAuthorized:false as const,globalAuthority:false as const};
export const PARTNER_REVIEW_RELEASE='USD_PARTNER_PROPOSAL_REVIEW_RELEASE';
export const PARTNER_REVIEW_RELEASE_SHA='USD_PARTNER_PROPOSAL_REVIEW_RELEASE_SHA';
export const PARTNER_REVIEW_RELEASE_VALUE='proposal-central-review-v1';
function revision(){const r=readReleaseInfo().revision;return process.env.USD_VENUE_LAN_MODE!=='true'&&!countryPartnerAdminModeSelected()&&process.env[PARTNER_REVIEW_RELEASE]===PARTNER_REVIEW_RELEASE_VALUE&&sha(r)&&process.env[PARTNER_REVIEW_RELEASE_SHA]===r?r:null;}
function gate(){const r=revision();if(!r)throw new ServiceUnavailableException({code:'PARTNER_PROPOSAL_REVIEW_DISABLED',message:'Рассмотрение заявок отключено'});return r;}
function exact(raw:unknown,keys:readonly string[],optional:readonly string[]=[]){if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();const ds=Object.getOwnPropertyDescriptors(raw),ks=Reflect.ownKeys(ds);if(keys.some(k=>!Object.hasOwn(ds,k))||ks.some(k=>typeof k!=='string'||![...keys,...optional].includes(k)||!ds[k].enumerable||!Object.hasOwn(ds[k],'value')))throw invalid();return Object.fromEntries(ks.map(k=>[k,ds[k as string].value]));}
function scope(r:Record<string,unknown>):Scope{let countryCode:string;try{countryCode=draftCountryCode(r.countryCode);}catch{throw invalid();}if(countryCode!==r.countryCode||countryCode==='RU'||typeof r.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)||['RU','INT'].includes(r.seriesCode)||!id(r.seasonId))throw invalid();return {countryCode,seriesCode:r.seriesCode,seasonId:r.seasonId};}
export function readPartnerReviewInput(raw:unknown):Input{
 const r=exact(raw,['operationId','expectedRevision','expectedReceiptDigest','expectedCountryCode','expectedSeriesCode','expectedSeasonId','decision','reason']);
 if(!uuid(r.operationId)||!uuid(r.expectedRevision)||!digest(r.expectedReceiptDigest)||(r.decision!=='APPROVED_DRAFT'&&r.decision!=='REJECTED')||r.reason!==null&&(typeof r.reason!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(r.reason)))throw invalid();
 const reason=typeof r.reason==='string'?r.reason.trim().normalize('NFC')||null:null;if(reason&&reason.length>1000||r.decision==='REJECTED'&&!reason)throw invalid();
 return {...scope({countryCode:r.expectedCountryCode,seriesCode:r.expectedSeriesCode,seasonId:r.expectedSeasonId}),operationId:r.operationId,expectedRevision:r.expectedRevision,expectedReceiptDigest:r.expectedReceiptDigest,decision:r.decision as Decision,reason};
}
type Filter=Scope&{status:'PENDING'|Decision|'ALL';cursor:{updatedAt:string;id:string}|null};
export function readPartnerReviewFilter(raw:unknown):Filter{
 const r=exact(raw,['countryCode','seriesCode','seasonId','status'],['cursor']),s=scope(r);if(typeof r.status!=='string'||!['PENDING','APPROVED_DRAFT','REJECTED','ALL'].includes(r.status))throw invalid();let cursor:Filter['cursor']=null;
 if(r.cursor!==undefined){if(typeof r.cursor!=='string'||r.cursor.length>512||!/^[A-Za-z0-9_-]+$/.test(r.cursor))throw invalid();try{const bytes=Buffer.from(r.cursor,'base64url');if(bytes.toString('base64url')!==r.cursor)throw invalid();const x=exact(JSON.parse(bytes.toString('utf8')),['scope','status','updatedAt','id']);if(JSON.stringify(x.scope)!==JSON.stringify(s)||x.status!==r.status||!isCanonicalStageInstant(x.updatedAt)||!uuid(x.id))throw invalid();cursor={updatedAt:x.updatedAt,id:x.id};}catch{throw invalid();}}
 return {...s,status:r.status as Filter['status'],cursor};
}
const sameScope=(a:Scope,b:Scope)=>a.countryCode===b.countryCode&&a.seriesCode===b.seriesCode&&a.seasonId===b.seasonId;
function receiptHash(r:Omit<Receipt,'receiptDigest'>){return hash(['usd-partner-proposal-central-review',1,r.operationId,r.proposalId,r.ownerId,r.decision,r.proposalRevision,r.proposalGeneration,r.proposalReceiptDigest,r.authorityOperationId,[r.countryCode,r.seriesCode,r.seasonId],r.stageId,r.stageNumber,r.stageUpdatedAtText,r.reason,r.releaseSha,r.requestDigest,r.createdAtText]);}
function validReceipt(r:Receipt){return uuid(r.operationId)&&uuid(r.proposalId)&&id(r.ownerId)&&uuid(r.proposalRevision)&&digest(r.proposalReceiptDigest)&&uuid(r.authorityOperationId)&&Number.isSafeInteger(r.proposalGeneration)&&r.proposalGeneration>=1&&r.proposalGeneration<=256&&sha(r.releaseSha)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&isCanonicalStageInstant(r.createdAtText)&&((r.decision==='APPROVED_DRAFT'&&uuid(r.stageId)&&Number.isSafeInteger(r.stageNumber)&&r.stageNumber!>=1&&r.stageNumber!<=999&&isCanonicalStageInstant(r.stageUpdatedAtText))||(r.decision==='REJECTED'&&r.stageId===null&&r.stageNumber===null&&r.stageUpdatedAtText===null&&typeof r.reason==='string'&&r.reason.length>0))&&receiptHash(r)===r.receiptDigest;}
async function reviewRows(tx:Tx,proposalId:string,operationId:string|null=null){const rows=await tx.$queryRaw<Receipt[]>`SELECT *,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText",to_char("stageUpdatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "stageUpdatedAtText" FROM "PartnerEventDraftReview" WHERE "proposalId"=${proposalId}::uuid OR "operationId"=${operationId}::uuid LIMIT 2`;if(rows.length>1||rows.some(r=>!validReceipt(r)))throw stale();return rows[0]??null;}
function reviewProjection(r:Receipt|null){return r?{decision:r.decision,operationId:r.operationId,proposalRevision:r.proposalRevision,proposalReceiptDigest:r.proposalReceiptDigest,receiptDigest:r.receiptDigest,stageId:r.stageId,stageNumber:r.stageNumber,reason:r.reason,createdAt:r.createdAtText,...flags}:null;}
async function routeIdentity(tx:Tx,proposalId:string):Promise<Identity>{const rows=await tx.$queryRaw<Identity[]>`SELECT "ownerId" AS "userId","authorityOperationId"::text AS "operationId","countryCode","seriesCode" FROM "PartnerEventDraftProposal" WHERE id=${proposalId}::uuid`;if(rows.length!==1||!id(rows[0].userId)||!uuid(rows[0].operationId))throw missing();return rows[0];}
function proposalProjection(p:Awaited<ReturnType<typeof centralPartnerProposal>>){return {id:p.id,ownerId:p.ownerId,seasonId:p.seasonId,countryCode:p.countryCode,seriesCode:p.seriesCode,name:p.name,city:p.city,calendarDate:p.calendarDate,revision:p.revision,generation:p.generation,receiptDigest:p.receiptDigest,updatedAt:p.updatedAtText};}
export function readCentralPartnerProposals(db:Db,req:Req,raw:unknown){const f=readPartnerReviewFilter(raw);return withPartnerProposalCentralRead(db,req,async tx=>{
 const parent=await tx.$queryRaw<{id:string}[]>`SELECT s.id FROM "Season" s JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" WHERE s.id=${f.seasonId} AND cs.code=${f.seriesCode} AND cs."countryCode"=${f.countryCode} AND cs.kind='NATIONAL'`;if(parent.length!==1)throw missing();
 const rows=await tx.$queryRaw<(Identity&{id:string;updatedAtText:string})[]>`SELECT p.id::text,p."ownerId" AS "userId",p."authorityOperationId"::text AS "operationId",p."countryCode",p."seriesCode",to_char(p."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAtText" FROM "PartnerEventDraftProposal" p LEFT JOIN "PartnerEventDraftReview" r ON r."proposalId"=p.id WHERE p."countryCode"=${f.countryCode} AND p."seriesCode"=${f.seriesCode} AND p."seasonId"=${f.seasonId} AND (${f.status}='ALL' OR (${f.status}='PENDING' AND r."operationId" IS NULL) OR r.decision::text=${f.status}) AND (${f.cursor?.updatedAt??null}::timestamptz IS NULL OR (p."updatedAt",p.id)<(${f.cursor?.updatedAt??null}::timestamptz,${f.cursor?.id??null}::uuid)) ORDER BY p."updatedAt" DESC,p.id DESC LIMIT 51`;
 const page=rows.slice(0,50),items=[];for(const x of page){const p=await centralPartnerProposal(tx,x,x.id);const r=await reviewRows(tx,x.id);if(!sameScope(p,f)||p.updatedAtText!==x.updatedAtText||f.status!=='ALL'&&(r?.decision??'PENDING')!==f.status)throw stale();items.push({...proposalProjection(p),review:reviewProjection(requireMatchingPartnerProposalReview(p,r))});}
 const last=page.at(-1),nextCursor=rows.length>50&&last?Buffer.from(JSON.stringify({scope:{countryCode:f.countryCode,seriesCode:f.seriesCode,seasonId:f.seasonId},status:f.status,updatedAt:last.updatedAtText,id:last.id})).toString('base64url'):null;
 return {items,nextCursor,reviewEnabled:revision()!==null,approvalPreflightRequired:true as const,...flags};
});}
export function readCentralPartnerProposal(db:Db,req:Req,proposalId:unknown){if(!uuid(proposalId))throw invalid();return withPartnerProposalCentralRead(db,req,async tx=>{const identity=await routeIdentity(tx,proposalId),p=await centralPartnerProposal(tx,identity,proposalId),r=await reviewRows(tx,proposalId);return {...proposalProjection(p),review:reviewProjection(requireMatchingPartnerProposalReview(p,r)),reviewEnabled:revision()!==null,approvalPreflightRequired:true as const,...flags};});}
async function stageNumber(tx:Tx,p:Awaited<ReturnType<typeof centralPartnerProposal>>){
 if(!scopedStageDraftReleaseEnabled())throw new ServiceUnavailableException({code:'PARTNER_PROPOSAL_STAGE_CONTRACT_DISABLED',message:'Создание черновиков этапов отключено'});
 await requireScopedSeasonYearContract(tx);
 await tx.$executeRaw`LOCK TABLE public."Stage" IN SHARE UPDATE EXCLUSIVE MODE`;
 await lockStageSeason(tx,p.seasonId);
 const [index]=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid=i.indexrelid JOIN pg_catalog.pg_am am ON am.oid=x.relam WHERE i.indrelid='public."Stage"'::regclass AND x.relname='Stage_seasonId_stageNumber_key' AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate AND NOT i.indisexclusion AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=2 AND i.indnatts=2 AND am.amname='btree' AND pg_get_indexdef(i.indexrelid,1,true)='"seasonId"' AND pg_get_indexdef(i.indexrelid,2,true)='"stageNumber"') AS safe`;if(index?.safe!==true)throw stale();
 const season=await tx.$queryRaw<{id:string}[]>`SELECT s.id FROM "Season" s JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE s.id=${p.seasonId} AND s.year=EXTRACT(YEAR FROM ${p.calendarDate}::date) AND s.status='ACTIVE' AND s."isActive" AND cs.kind='NATIONAL' AND cs.code=${p.seriesCode} AND c.code=${p.countryCode} AND cs."isEnabled" AND c."isEnabled" FOR SHARE OF s,cs,c NOWAIT`;if(season.length!==1)throw stale();
 const duplicate=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Stage" WHERE "seasonId"=${p.seasonId} AND "hostCountryCode"=${p.countryCode} AND name=${p.name} AND city IS NOT DISTINCT FROM ${p.city}::text AND date>=${p.calendarDate}::date::timestamp AND date<${p.calendarDate}::date::timestamp+interval '1 day' LIMIT 1`;if(duplicate.length)throw stale();
 const max=(await tx.stage.aggregate({where:{seasonId:p.seasonId},_max:{stageNumber:true}}))._max.stageNumber;if(max!==null&&(!Number.isSafeInteger(max)||max<1||max>=999))throw stale();return (max??0)+1;
}
export async function writeCentralPartnerReview(db:Db,req:Req,proposalId:unknown,raw:unknown){
 if(!uuid(proposalId))throw invalid();const input=readPartnerReviewInput(raw);gate();const hint=await withPartnerProposalCentralRead(db,req,tx=>routeIdentity(tx,proposalId));
 try{return await withRegionalStaffCentralAdmin(db,req,hint.userId,async(tx,c)=>{
  const releaseSha=gate();if(c.user.customRoleId)throw denied();const actor=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND "customRoleId" IS NULL`;if(actor.length!==1)throw denied();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-partner-review:'+input.operationId}))`;
  const p=await centralPartnerProposal(tx,hint,proposalId,true);if(!sameScope(p,input)||p.revision!==input.expectedRevision||p.receiptDigest!==input.expectedReceiptDigest)throw stale();
  const requestDigest=hash(['usd-partner-review-request',1,c.user.sub,proposalId,input]),prior=await reviewRows(tx,proposalId,input.operationId);
  requireMatchingPartnerProposalReview(p,prior);
  if(prior){if(prior.operationId!==input.operationId||prior.proposalId!==proposalId||prior.reviewerId!==c.user.sub||prior.requestDigest!==requestDigest)throw stale();return {...reviewProjection(prior),replayed:true,...flags};}
  let stageId:string|null=null,number:number|null=null,stamp:string|null=null;
  if(input.decision==='APPROVED_DRAFT'){await requireCurrentPartnerProposalAuthority(tx,hint);number=await stageNumber(tx,p);stageId=randomUUID();stamp=new Date().toISOString();}
  const body:Omit<Receipt,'receiptDigest'>={operationId:input.operationId,proposalId,ownerId:p.ownerId,reviewerId:c.user.sub,decision:input.decision,proposalRevision:p.revision,proposalGeneration:p.generation,proposalReceiptDigest:p.receiptDigest,authorityOperationId:p.authorityOperationId,seasonId:p.seasonId,countryCode:p.countryCode,seriesCode:p.seriesCode,stageId,stageNumber:number,stageUpdatedAtText:stamp,reason:input.reason,releaseSha,requestDigest,createdAtText:new Date().toISOString()};
  const receiptDigest=receiptHash(body);
  const added=await tx.$executeRaw`INSERT INTO "PartnerEventDraftReview" ("operationId","proposalId","ownerId","reviewerId",decision,"proposalRevision","proposalGeneration","proposalReceiptDigest","authorityOperationId","seasonId","countryCode","seriesCode","stageId","stageNumber","stageUpdatedAt",reason,"releaseSha","requestDigest","receiptDigest","createdAt") VALUES (${body.operationId}::uuid,${proposalId}::uuid,${body.ownerId},${body.reviewerId},${body.decision}::"PartnerEventDraftReviewDecision",${body.proposalRevision}::uuid,${body.proposalGeneration},${body.proposalReceiptDigest},${body.authorityOperationId}::uuid,${body.seasonId},${body.countryCode},${body.seriesCode},${stageId},${number},${stamp}::timestamptz,${body.reason},${releaseSha},${requestDigest},${receiptDigest},${body.createdAtText}::timestamptz)`;
  if(added!==1)throw stale();
  if(stageId!==null&&number!==null&&stamp!==null){
   const made=await tx.$executeRaw`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,city,date,"hostCountryCode",status,"isDeleted","registrationOpen","updatedAt") VALUES (${stageId},${p.seasonId},${number},${p.name},${p.city},${p.calendarDate}::date::timestamp+interval '12 hours',${p.countryCode},'DRAFT',false,false,${stamp}::timestamptz)`;
   const actual=await readScopedStageStamp(tx,stageId);if(made!==1||!actual||actual.dateText!==p.calendarDate+'T12:00:00.000Z'||actual.updatedAtText!==stamp)throw stale();
  }
  const saved=await reviewRows(tx,proposalId,input.operationId);if(!saved||saved.receiptDigest!==receiptDigest)throw stale();requireMatchingPartnerProposalReview(p,saved);
  await tx.auditLog.create({data:{userId:c.user.sub,action:'PARTNER_EVENT_PROPOSAL_REVIEWED',entity:'PartnerEventDraftProposal',entityId:proposalId,metadata:{operationId:input.operationId,receiptDigest,decision:input.decision,stageId,...flags}}});
  return {...reviewProjection(saved),replayed:false,...flags};
 });}catch(e){if(isLegacyRawLockConflict(e)||isPrismaWriteConflict(e)||!!e&&typeof e==='object'&&'code' in e&&['P2002','P2003'].includes(String(e.code)))throw stale();throw e;}
}
