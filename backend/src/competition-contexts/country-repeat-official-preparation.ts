import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {isBassRaceClass} from '../common/bassrace-class';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {lockNationalOfficialStage,assertNationalOfficialAliasScopeSafe,prepareNationalOfficialCandidate,type NationalOfficialStage} from './country-first-official-protocol';
import {readLockedSecondNationalPriorEvidence,lockSecondNationalHistory} from './country-repeat-official-prior-evidence';
import {planSecondNationalProtocol,type SecondNationalProtocolEvidence} from './country-repeat-official-protocol';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {readSecondProtocolPublication,secondProtocolReceiptHash,type SecondReceipt,type RecordTransition} from './country-second-official-protocol-receipt';

export const REPEAT_PROTOCOL_GATE='USD_COUNTRY_SECOND_OFFICIAL_PROTOCOL';
export const REPEAT_PROTOCOL_GATE_VALUE='country-second-official-protocol-v1';
export const REPEAT_PROTOCOL_RELEASE_SHA='USD_COUNTRY_SECOND_OFFICIAL_PROTOCOL_RELEASE_SHA';
const MAX=100;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stale=()=>new ConflictException('Состав, доказательства или правила повторного протокола изменились');
const invalid=()=>new BadRequestException('Укажите подтверждённую точную версию повторного протокола');
const unavailable=()=>new ServiceUnavailableException({code:'COUNTRY_SECOND_OFFICIAL_PROTOCOL_DISABLED',message:'Повторная публикация национального протокола отключена'});
function exact(raw:unknown,keys:readonly string[]){if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))return null;const p=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)||!p[k].enumerable||!Object.hasOwn(p[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,p[k].value]));}
export type SecondProtocolPolicy={countryCode:string;seriesCode:string;rulesRevision:string;legalEvidenceDigest:string;priorPolicyDigest:string;reconciliationEvidenceDigest:string;mode:'SECOND_REGULAR_NON_TIED_DB_MPS_ONLY'};
export function readSecondProtocolPolicy(raw:unknown,release:string){
 const doc=exact(raw,['releaseRevision','countries']);if(!doc||!/^[a-f0-9]{40}$/.test(release)||doc.releaseRevision!==release||!Array.isArray(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;
 const policies:SecondProtocolPolicy[]=[];
 for(const rawPolicy of doc.countries){const p=exact(rawPolicy,['countryCode','seriesCode','rulesRevision','legalEvidenceDigest','priorPolicyDigest','reconciliationEvidenceDigest','mode']);
  if(!p||typeof p.countryCode!=='string'||!/^[A-Z]{2}$/.test(p.countryCode)||p.countryCode==='RU'||typeof p.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(p.seriesCode)||['RU','INT'].includes(p.seriesCode)||!id(p.rulesRevision)||![p.legalEvidenceDigest,p.priorPolicyDigest,p.reconciliationEvidenceDigest].every(digest)||p.mode!=='SECOND_REGULAR_NON_TIED_DB_MPS_ONLY'||policies.some(r=>r.countryCode===p.countryCode||r.seriesCode===p.seriesCode))return null;
  policies.push(p as SecondProtocolPolicy);
 }
 return policies;
}
export function secondProtocolPublishInput(raw:unknown){
 const x=exact(raw,['operationId','expectedRevision','expectedPriorReceiptDigest','expectedPlanDigest','confirmed']);
 if(!x||!uuid(x.operationId)||!isCanonicalStageInstant(x.expectedRevision)||!digest(x.expectedPriorReceiptDigest)||!digest(x.expectedPlanDigest)||x.confirmed!==true)throw invalid();
 return {operationId:x.operationId,expectedRevision:x.expectedRevision,expectedPriorReceiptDigest:x.expectedPriorReceiptDigest,expectedPlanDigest:x.expectedPlanDigest,confirmed:true as const};
}
export function secondProtocolPolicyDigest(p:SecondProtocolPolicy){return hash(['usd-country-second-official-protocol-policy',1,p.countryCode,p.seriesCode,p.rulesRevision,p.legalEvidenceDigest,p.priorPolicyDigest,p.reconciliationEvidenceDigest,p.mode]);}
function release(){const r=readReleaseInfo().revision;if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[REPEAT_PROTOCOL_GATE]!==REPEAT_PROTOCOL_GATE_VALUE||!/^[a-f0-9]{40}$/.test(r)||process.env[REPEAT_PROTOCOL_RELEASE_SHA]!==r)throw unavailable();return r;}
function policy(revision:string,scope:CountryPartnerAdminScope){try{const raw=readFileSync(resolve(process.cwd(),'usd-second-official-protocol-policy.json'),'utf8');if(raw.length>65536)throw unavailable();const p=readSecondProtocolPolicy(JSON.parse(raw),revision)?.find(x=>x.countryCode===scope.countryCode&&x.seriesCode===scope.seriesCode);if(p)return p;}catch{/* absent reviewed policy denies */}throw unavailable();}
type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
export async function prepareSecondOfficialProtocol(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:SecondProtocolPolicy,rev:string){
 if(p.countryCode!==scope.countryCode||p.seriesCode!==scope.seriesCode||stage.countryCode!==scope.countryCode||stage.seriesCode!==scope.seriesCode||release()!==rev||secondProtocolPolicyDigest(policy(rev,scope))!==secondProtocolPolicyDigest(p))throw stale();
 const prior=await readLockedSecondNationalPriorEvidence(tx,scope);
 // StageMetadata and explicit final pointer are independent rows. Re-read the
 // canonical stage after the history/catalog table fences, never rely on the
 // earlier isFinal claim even if the Stage revision did not change.
 const currentStage=await lockNationalOfficialStage(tx,scope,stage.id);
 if(currentStage.revision!==stage.revision||currentStage.kind!=='REGULAR'||stage.kind!=='REGULAR'||currentStage.isFinal||stage.isFinal)throw stale();
 stage=currentStage;
 if(prior.priorReceipt.policyDigest!==p.priorPolicyDigest||prior.priorStage.stageId===stage.id)throw stale();
 const previousDate=await tx.stage.findUnique({where:{id:prior.priorStage.stageId},select:{startsAt:true}});
 // Publication order must not silently let an older scheduled stage become the
 // second stage. Cross-season all-time record policy remains explicit.
 if(!previousDate?.startsAt||!stage.startsAt||stage.startsAt.getTime()<=previousDate.startsAt.getTime())throw stale();
 const candidate=await prepareNationalOfficialCandidate(tx,scope,stage,p,rev);
 const classIds=[...new Set([...prior.priorResults.map(x=>x.classId),...candidate.classes.map(x=>x.classId)])].sort();
 if(classIds.length<1||classIds.length>MAX)throw stale();
 const catalog=await tx.class.findMany({where:{id:{in:classIds}},select:{id:true,name:true,code:true,unit:true,isActive:true,direction:{select:{name:true,isActive:true}}},orderBy:{id:'asc'},take:MAX+1});
 if(catalog.length!==classIds.length||catalog.some(c=>!c.isActive||!c.direction.isActive||!['DB','MPS'].includes(c.unit)||isBassRaceClass(c)))throw stale();
 const classes=catalog.map(c=>({classId:c.id,name:c.name,code:c.code,directionName:c.direction.name,unit:c.unit as 'DB'|'MPS',approved:true}));
 const projection={stageId:stage.id,seasonId:stage.seasonId,hostCountryCode:stage.countryCode,countryCode:stage.countryCode,seriesCode:stage.seriesCode,kind:'REGULAR' as const,revision:stage.revision};
 const e:SecondNationalProtocolEvidence={...prior,scope:{countryCode:scope.countryCode,seriesCode:scope.seriesCode},stage:projection,expectedStageRevision:stage.revision,expectedPriorReceiptDigest:prior.priorReceipt.receiptDigest,classes,candidates:candidate.entries.map(x=>({...x,...projection,verified:true,eligible:true}))};
 const plan=planSecondNationalProtocol(e);
 // Bind the exact current grant/actor, both stage receipts, release/policy,
 // complete candidate lineage and independent prior/record plan.
 const boundDigest=hash(['usd-country-second-official-protocol-plan',1,rev,scope.actorId,scope.operationId,scope.receiptDigest,secondProtocolPolicyDigest(p),plan.planDigest,candidate.closeOperationId,candidate.calendarPublicationOperationId,candidate.entries.map(x=>[x.registrationId,x.registrationClassId,x.classId,x.numberId,x.number,x.participantId,x.carId,x.actorId,x.measurementOperationId,x.receiptDigest,x.admissionReceiptDigest,x.value,x.unit,x.place])]);
 await assertCurrentCountryPartnerAdmin(tx,scope);if(release()!==rev||secondProtocolPolicyDigest(policy(rev,scope))!==secondProtocolPolicyDigest(p))throw stale();
 return {prior,candidate,plan,boundDigest};
}
/** Internal only. No controller, public serialisation, generated policy or
 * official mutation. A missing legal/rules/reconciliation decision denies. */
async function withSecondScope<T>(db:Db,req:CountryPartnerAdminCredential,stageId:string,operationId:string|null,work:(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:SecondProtocolPolicy,rev:string)=>Promise<T>){
 const rev=release();if(!id(stageId))throw invalid();
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='5000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);const scope=await beginCountryPartnerAdminWrite(tx,req);
  if(operationId)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-official-protocol-operation'),hashtext(${operationId}))`;
  const stage=await lockNationalOfficialStage(tx,scope,stageId),p=policy(rev,scope);
  await tx.$executeRaw`LOCK TABLE public."Disqualification" IN SHARE MODE NOWAIT`;
  return work(tx,scope,stage,p,rev);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:30000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}
export function previewSecondOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string){return withSecondScope(db,req,stageId,null,async(tx,scope,stage,p,rev)=>{
  const {prior,candidate,plan,boundDigest}=await prepareSecondOfficialProtocol(tx,scope,stage,p,rev);
  return {status:'READY_FOR_REVIEW' as const,stageId,revision:stage.revision,expectedPriorReceiptDigest:prior.priorReceipt.receiptDigest,planDigest:boundDigest,entries:candidate.entries.map(x=>({number:x.number,classId:x.classId,value:x.value,unit:x.unit,place:x.place})),recordActions:plan.recordActions.map(x=>({classId:x.classId,kind:x.kind})),officialProtocol:false as const,publicationAuthorized:false as const};
 });}

function completion(r:SecondReceipt,replayed:boolean){return {status:'COMPLETED' as const,stageId:r.stageId,planDigest:r.planDigest,resultsPublishedAt:r.revision,resultCount:r.results.length,recordCount:r.results.filter(x=>x.recordId!==null).length,publicationAuthorized:true as const,replayed,externalNotificationDelivered:false as const};}
async function assertSecondGraph(tx:Tx,receipt:SecondReceipt){const rows=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_second_official_protocol_graph(p) AS safe FROM "CountrySecondOfficialProtocolPublication" p WHERE p."operationId"=${receipt.operationId}::uuid`;if(rows.length!==1||rows[0].safe!==true)throw stale();}
/** Unmounted experimental writer. No controller, public release, or supplied
 * policy file. A successful transaction requires the new deferred DB journal. */
export function writeSecondOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){
 const input=secondProtocolPublishInput(raw);
 return withSecondScope(db,req,stageId,input.operationId,async(tx,scope,stage,p,rev)=>{
  const priorReceipt=await readSecondProtocolPublication(tx,stageId,input.operationId,true);
  if(priorReceipt){
   await lockSecondNationalHistory(tx,scope);
   const canonical=await lockNationalOfficialStage(tx,scope,stageId);
   if(priorReceipt.stageId!==stageId||priorReceipt.operationId!==input.operationId||priorReceipt.actorId!==scope.actorId||priorReceipt.countryCode!==scope.countryCode||priorReceipt.seriesCode!==scope.seriesCode||priorReceipt.seasonId!==canonical.seasonId||priorReceipt.priorReceiptDigest!==input.expectedPriorReceiptDigest||priorReceipt.previousRevision!==input.expectedRevision||priorReceipt.planDigest!==input.expectedPlanDigest||priorReceipt.grantOperationId!==scope.operationId||priorReceipt.grantReceiptDigest!==scope.receiptDigest||priorReceipt.policyDigest!==secondProtocolPolicyDigest(p)||priorReceipt.releaseSha!==rev||canonical.status!=='COMPLETED'||canonical.kind!=='REGULAR'||canonical.isFinal||canonical.registrationOpen||canonical.revision!==priorReceipt.revision||canonical.resultsPublishedAt?.toISOString()!==priorReceipt.revision)throw stale();
   await assertNationalOfficialAliasScopeSafe(tx,canonical,priorReceipt.results.map(x=>x.registrationClassId));await assertSecondGraph(tx,priorReceipt);return completion(priorReceipt,true);
  }
  const {prior,candidate,plan,boundDigest}=await prepareSecondOfficialProtocol(tx,scope,stage,p,rev);
  if(stage.revision!==input.expectedRevision||prior.priorReceipt.receiptDigest!==input.expectedPriorReceiptDigest||boundDigest!==input.expectedPlanDigest)throw stale();
  const winners=new Set(plan.recordActions.flatMap(x=>x.kind==='RETAIN'?[]:[x.winnerRegistrationClassId]));
  const results=candidate.entries.map(x=>({id:randomUUID(),registrationId:x.registrationId,registrationClassId:x.registrationClassId,value:x.value,unit:x.unit,place:x.place,isBest:winners.has(x.registrationClassId),isHistorical:false,verificationStatus:'NOT_REQUIRED' as const,createdByUserId:x.actorId}));
  const records=candidate.entries.flatMap((x,i)=>winners.has(x.registrationClassId)?[{id:randomUUID(),seriesCode:stage.seriesCode,classId:x.classId,seasonId:stage.seasonId,stageId:stage.id,participantId:x.participantId,carId:x.carId,resultId:results[i].id,value:x.value,unit:x.unit,achievedAt:stage.date,isCurrent:true,isManualOverride:false}]:[]);
  const transitions:RecordTransition[]=plan.recordActions.map(act=>{
   const old=prior.records.find(r=>r.classId===act.classId),next=records.find(r=>r.classId===act.classId);
   if(act.kind==='RETAIN'&&(!old||next||act.recordId!==old.recordId)||act.kind==='CREATE'&&(old||!next)||act.kind==='SUPERSEDE'&&(!old||!next||old.recordId!==act.demoteRecordId||old.resultId!==act.clearBestResultId))throw stale();
   return {classId:act.classId,kind:act.kind,oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next?.id??null,newResultId:next?.resultId??null};
  });
  const publishedAt=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1));
  const body:Omit<SecondReceipt,'receiptDigest'>={operationId:input.operationId,stageId,seasonId:stage.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,priorOperationId:prior.priorReceipt.operationId,priorReceiptDigest:prior.priorReceipt.receiptDigest,closeOperationId:candidate.closeOperationId,calendarPublicationOperationId:candidate.calendarPublicationOperationId,actorId:scope.actorId,previousRevision:stage.revision,revision:publishedAt.toISOString(),grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,legalEvidenceDigest:p.legalEvidenceDigest,policyDigest:secondProtocolPolicyDigest(p),releaseSha:rev,planDigest:boundDigest,results:results.map((r,i)=>({resultId:r.id,registrationClassId:r.registrationClassId,measurementOperationId:candidate.entries[i].measurementOperationId,receiptDigest:candidate.entries[i].receiptDigest,admissionReceiptDigest:candidate.entries[i].admissionReceiptDigest,place:r.place,recordId:records.find(y=>y.resultId===r.id)?.id??null})),transitions};
  const receiptDigest=secondProtocolReceiptHash(body);
  const inserted=await tx.$executeRaw`INSERT INTO "CountrySecondOfficialProtocolPublication" ("operationId","stageId","seasonId","countryCode","seriesCode","priorOperationId","priorReceiptDigest","closeOperationId","calendarPublicationOperationId","actorId","previousRevision",revision,"grantOperationId","grantReceiptDigest","legalEvidenceDigest","policyDigest","releaseSha","planDigest",results,transitions,"receiptDigest") VALUES (${body.operationId}::uuid,${body.stageId},${body.seasonId},${body.countryCode},${body.seriesCode},${body.priorOperationId}::uuid,${body.priorReceiptDigest},${body.closeOperationId}::uuid,${body.calendarPublicationOperationId}::uuid,${body.actorId},${body.previousRevision}::timestamptz,${body.revision}::timestamptz,${body.grantOperationId}::uuid,${body.grantReceiptDigest},${body.legalEvidenceDigest},${body.policyDigest},${body.releaseSha},${body.planDigest},${JSON.stringify(body.results)}::jsonb,${JSON.stringify(transitions)}::jsonb,${receiptDigest})`;
  if(inserted!==1)throw stale();
  for(const t of transitions.filter(t=>t.kind==='SUPERSEDE')){
   if((await tx.record.updateMany({where:{id:t.oldRecordId!,resultId:t.oldResultId,seriesCode:scope.seriesCode,isCurrent:true,isManualOverride:false},data:{isCurrent:false}})).count!==1)throw stale();
   if((await tx.result.updateMany({where:{id:t.oldResultId!,isBest:true},data:{isBest:false}})).count!==1)throw stale();
  }
  if((await tx.result.createMany({data:results})).count!==results.length)throw stale();
  if(records.length&&(await tx.record.createMany({data:records})).count!==records.length)throw stale();
  const saved=await readSecondProtocolPublication(tx,stageId,input.operationId,true);if(!saved||saved.receiptDigest!==receiptDigest)throw stale();
  await assertSecondGraph(tx,saved);
  if((await tx.stage.updateMany({where:{id:stageId,seasonId:stage.seasonId,hostCountryCode:scope.countryCode,season:{seriesCode:scope.seriesCode},status:'PUBLISHED',isDeleted:false,registrationOpen:false,resultsPublishedAt:null,updatedAt:new Date(stage.revision)},data:{status:'COMPLETED',resultsPublishedAt:publishedAt,updatedAt:publishedAt}})).count!==1)throw stale();
  await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_SECOND_OFFICIAL_PROTOCOL_PUBLISHED',entity:'Stage',entityId:stageId,metadata:{operationId:input.operationId,receiptDigest,planDigest:boundDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,externalNotificationDelivered:false}}});
  await tx.auditLog.create({data:{userId:scope.actorId,action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stageId,metadata:{operationId:input.operationId,planDigest:boundDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,published:true,previousPublishedAt:null}}});
  return completion(saved,false);
 });
}
