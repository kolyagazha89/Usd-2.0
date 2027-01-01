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
import {currentPolicy,documentsReady,loadNationalStage} from './national-intake-readiness';
import {readLockedNationalOfficialChainEvidence} from './country-official-protocol-chain-evidence';
import {verifyNationalOfficialChain,planNextNationalProtocol,reviewHistoricalProtocol,type NextProtocolEvidence} from './country-official-protocol-chain';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {MAX_PROTOCOL_ENTRIES,MAX_NATIONAL_PROTOCOLS,readSubsequentProtocolPublication,subsequentProtocolReceiptHash,type SubsequentProtocolReceipt} from './country-subsequent-official-protocol-receipt';
import type {RecordTransition} from './country-second-official-protocol-receipt';

export const NEXT_PROTOCOL_GATE='USD_COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL';
export const NEXT_PROTOCOL_GATE_VALUE='country-subsequent-official-protocol-v1';
export const NEXT_PROTOCOL_RELEASE_SHA='USD_COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_RELEASE_SHA';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stale=()=>new ConflictException('Доказательства, правила или цепочка национальных протоколов изменились');
const invalid=()=>new BadRequestException('Укажите подтверждённую точную версию цепочки протоколов');
const unavailable=()=>new ServiceUnavailableException({code:'COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_DISABLED',message:'Последующая публикация национального протокола отключена'});
function exact(raw:unknown,keys:readonly string[]){if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))return null;const p=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)||!p[k].enumerable||!Object.hasOwn(p[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,p[k].value]));}
export type NextProtocolPolicy={countryCode:string;seriesCode:string;rulesRevision:string;legalEvidenceDigest:string;priorPolicyDigest:string;reconciliationEvidenceDigest:string;mode:'SUBSEQUENT_REGULAR_NON_TIED_DB_MPS_ONLY'};
export function readNextProtocolPolicy(raw:unknown,rev:string){
 const doc=exact(raw,['releaseRevision','countries']);if(!doc||!/^[a-f0-9]{40}$/.test(rev)||doc.releaseRevision!==rev||!Array.isArray(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;
 const policies:NextProtocolPolicy[]=[];
 for(const rawPolicy of doc.countries){const p=exact(rawPolicy,['countryCode','seriesCode','rulesRevision','legalEvidenceDigest','priorPolicyDigest','reconciliationEvidenceDigest','mode']);
  if(!p||typeof p.countryCode!=='string'||!/^[A-Z]{2}$/.test(p.countryCode)||p.countryCode==='RU'||typeof p.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(p.seriesCode)||['RU','INT'].includes(p.seriesCode)||!id(p.rulesRevision)||![p.legalEvidenceDigest,p.priorPolicyDigest,p.reconciliationEvidenceDigest].every(digest)||p.mode!=='SUBSEQUENT_REGULAR_NON_TIED_DB_MPS_ONLY'||policies.some(r=>r.countryCode===p.countryCode||r.seriesCode===p.seriesCode))return null;
  policies.push(p as NextProtocolPolicy);
 }
 return policies;
}
export function readNextProtocolPublishInput(raw:unknown){
 const x=exact(raw,['operationId','expectedOrdinal','expectedStageRevision','expectedHeadDigest','expectedHistoryDigest','expectedPlanDigest','confirmed']);
 if(!x||!uuid(x.operationId)||!Number.isSafeInteger(x.expectedOrdinal)||x.expectedOrdinal<3||x.expectedOrdinal>MAX_NATIONAL_PROTOCOLS||!isCanonicalStageInstant(x.expectedStageRevision)||![x.expectedHeadDigest,x.expectedHistoryDigest,x.expectedPlanDigest].every(digest)||x.confirmed!==true)throw invalid();
 return {operationId:x.operationId,expectedOrdinal:x.expectedOrdinal as number,expectedStageRevision:x.expectedStageRevision,expectedHeadDigest:x.expectedHeadDigest as string,expectedHistoryDigest:x.expectedHistoryDigest as string,expectedPlanDigest:x.expectedPlanDigest as string,confirmed:true as const};
}
function historicalInput(raw:unknown){
 const r=exact(raw,['operationId','expectedPlanDigest','expectedReceiptDigest']);if(!r||!uuid(r.operationId)||!digest(r.expectedPlanDigest)||!digest(r.expectedReceiptDigest))throw invalid();return {operationId:r.operationId,expectedPlanDigest:r.expectedPlanDigest,expectedReceiptDigest:r.expectedReceiptDigest};
}
export function nextProtocolPolicyDigest(p:NextProtocolPolicy){return hash(['usd-country-subsequent-official-protocol-policy',1,p.countryCode,p.seriesCode,p.rulesRevision,p.legalEvidenceDigest,p.priorPolicyDigest,p.reconciliationEvidenceDigest,p.mode]);}
function release(){const r=readReleaseInfo().revision;if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[NEXT_PROTOCOL_GATE]!==NEXT_PROTOCOL_GATE_VALUE||!/^[a-f0-9]{40}$/.test(r)||process.env[NEXT_PROTOCOL_RELEASE_SHA]!==r)throw unavailable();return r;}
function policy(revision:string,scope:CountryPartnerAdminScope){try{const raw=readFileSync(resolve(process.cwd(),'usd-subsequent-official-protocol-policy.json'),'utf8');if(raw.length>65536)throw unavailable();const p=readNextProtocolPolicy(JSON.parse(raw),revision)?.find(x=>x.countryCode===scope.countryCode&&x.seriesCode===scope.seriesCode);if(p)return p;}catch{/* absent reviewed policy denies */}throw unavailable();}
type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
async function withScope<T>(db:Db,req:CountryPartnerAdminCredential,stageId:string,work:(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:NextProtocolPolicy,rev:string)=>Promise<T>,operationId:string|null=null){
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
async function reassert(tx:Tx,scope:CountryPartnerAdminScope,rev:string,p:NextProtocolPolicy){await assertCurrentCountryPartnerAdmin(tx,scope);if(release()!==rev||nextProtocolPolicyDigest(policy(rev,scope))!==nextProtocolPolicyDigest(p))throw stale();}
async function prepare(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:NextProtocolPolicy,rev:string){
 const prior=await readLockedNationalOfficialChainEvidence(tx,scope),chain=verifyNationalOfficialChain(prior);
 if(chain.head.receipt.policyDigest!==p.priorPolicyDigest)throw stale();
 const fresh=await lockNationalOfficialStage(tx,scope,stage.id);
 if(fresh.revision!==stage.revision||fresh.kind!=='REGULAR'||stage.kind!=='REGULAR'||fresh.isFinal||stage.isFinal||!fresh.startsAt)throw stale();
 const kinds=await tx.$queryRaw<{kind:string}[]>`SELECT COALESCE(m.kind,'REGULAR') AS kind FROM "Stage" st LEFT JOIN "StageMetadata" m ON m."stageId"=st.id WHERE st.id=${stage.id}`;
 if(kinds.length!==1||kinds[0].kind!=='REGULAR')throw stale();
 stage=fresh;
 const candidate=await prepareNationalOfficialCandidate(tx,scope,stage,p,rev);
 const classIds=[...new Set([...prior.classes.map(c=>c.classId),...candidate.classes.map(c=>c.classId)])].sort();
 if(classIds.length<1||classIds.length>MAX_PROTOCOL_ENTRIES)throw stale();
 const catalog=await tx.class.findMany({where:{id:{in:classIds}},select:{id:true,name:true,code:true,unit:true,isActive:true,direction:{select:{name:true,isActive:true}}},orderBy:{id:'asc'},take:MAX_PROTOCOL_ENTRIES+1});
 if(catalog.length!==classIds.length||catalog.some(c=>!c.isActive||!c.direction.isActive||!['DB','MPS'].includes(c.unit)||isBassRaceClass(c)))throw stale();
 const classes=catalog.map(c=>({classId:c.id,name:c.name,code:c.code,directionName:c.direction.name,unit:c.unit as 'DB'|'MPS',approved:true}));
 const projection={stageId:stage.id,seasonId:stage.seasonId,hostCountryCode:stage.countryCode,countryCode:stage.countryCode,seriesCode:stage.seriesCode,kind:'REGULAR' as const,revision:stage.revision,startsAt:stage.startsAt!.toISOString()};
 const e:NextProtocolEvidence={...prior,classes,candidateStage:projection,candidateMeasurements:candidate.entries.map(x=>({...x,...projection,verified:true,eligible:true})),expectedStageRevision:stage.revision,expectedHeadDigest:chain.head.receipt.receiptDigest,expectedHistoryDigest:chain.historyDigest};
 const plan=planNextNationalProtocol(e);
 const boundDigest=hash(['usd-country-subsequent-official-protocol-plan',1,rev,scope.actorId,scope.operationId,scope.receiptDigest,nextProtocolPolicyDigest(p),plan.planDigest,candidate.closeOperationId,candidate.calendarPublicationOperationId,candidate.entries.map(x=>[x.registrationId,x.registrationClassId,x.classId,x.numberId,x.number,x.participantId,x.carId,x.actorId,x.measurementOperationId,x.receiptDigest,x.admissionReceiptDigest,x.value,x.unit,x.place])]);
 await reassert(tx,scope,rev,p);
 return {prior,chain,candidate,plan,boundDigest};
}
/** Internal bounded next-stage review only; no route exists. */
export function previewNextOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string){
 return withScope(db,req,stageId,async(tx,scope,stage,p,rev)=>{
  const {plan,candidate,boundDigest}=await prepare(tx,scope,stage,p,rev);
  return {status:'READY_FOR_REVIEW' as const,stageId,ordinal:plan.ordinal,revision:stage.revision,expectedHeadDigest:plan.priorReceiptDigest,expectedHistoryDigest:plan.historyDigest,planDigest:boundDigest,entries:candidate.entries.map(x=>({number:x.number,classId:x.classId,value:x.value,unit:x.unit,place:x.place})),recordActions:plan.recordActions.map(x=>({classId:x.classId,kind:x.kind})),officialProtocol:false as const,publicationAuthorized:false as const};
 });
}
/**
 * Historical exact acknowledgment, not a reconstruction of past current flags.
 * Current same original partner grant and explicit reviewed current policy are
 * required; another authorized partner or erased original actor cannot replay.
 * No raw receipt/result identity is returned.
 */
export function reviewHistoricalNationalProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){
 const input=historicalInput(raw);
 return withScope(db,req,stageId,async(tx,scope,stage,p,rev)=>{
  const evidence=await readLockedNationalOfficialChainEvidence(tx,scope),chain=verifyNationalOfficialChain(evidence);
  if(chain.head.receipt.policyDigest!==p.priorPolicyDigest)throw stale();
  const livePolicy=currentPolicy(rev,scope.countryCode,scope.seriesCode);if(!livePolicy||livePolicy.legalEvidenceDigest!==p.legalEvidenceDigest||livePolicy.rulesRevision!==p.rulesRevision)throw stale();
  await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE NOWAIT`;
  if(!await documentsReady(tx,await loadNationalStage(tx,stageId),livePolicy))throw stale();
  const selected=evidence.publications.find(x=>x.stage.stageId===stageId&&x.receipt.operationId===input.operationId);
  if(!selected||selected.receipt.planDigest!==input.expectedPlanDigest||selected.receipt.receiptDigest!==input.expectedReceiptDigest||selected.receipt.actorId!==scope.actorId||selected.receipt.grantOperationId!==scope.operationId||selected.receipt.grantReceiptDigest!==scope.receiptDigest||stage.status!=='COMPLETED'||stage.revision!==selected.receipt.revision)throw stale();
  await reassert(tx,scope,rev,p);
  return reviewHistoricalProtocol(evidence,stageId,input.operationId);
 });
}

function completion(r:SubsequentProtocolReceipt,replayed:boolean){return {status:'COMPLETED' as const,stageId:r.stageId,ordinal:r.ordinal,planDigest:r.planDigest,resultsPublishedAt:r.revision,resultCount:r.results.length,recordCount:r.results.filter(x=>x.recordId!==null).length,publicationAuthorized:true as const,replayed,externalNotificationDelivered:false as const};}
async function assertNativeChain(tx:Tx,scope:CountryPartnerAdminScope,allowPending:boolean){
 const rows=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_official_chain_graph(${scope.countryCode},${scope.seriesCode},${allowPending}) AS safe`;
 if(rows.length!==1||rows[0].safe!==true)throw stale();
}
/** Internal default-OFF N writer. All record/result mutations must be consumed
 * by an immutable pending receipt and verified by deferred whole-chain SQL. */
export function writeNextOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){
 const input=readNextProtocolPublishInput(raw);
 return withScope(db,req,stageId,async(tx,scope,stage,p,rev)=>{
  const priorReceipt=await readSubsequentProtocolPublication(tx,stageId,input.operationId,true);
  if(priorReceipt){
   const evidence=await readLockedNationalOfficialChainEvidence(tx,scope),chain=verifyNationalOfficialChain(evidence);
   const canonical=await lockNationalOfficialStage(tx,scope,stageId);
   if(priorReceipt.stageId!==stageId||priorReceipt.operationId!==input.operationId||priorReceipt.ordinal!==input.expectedOrdinal||priorReceipt.actorId!==scope.actorId||priorReceipt.countryCode!==scope.countryCode||priorReceipt.seriesCode!==scope.seriesCode||priorReceipt.seasonId!==canonical.seasonId||priorReceipt.priorReceiptDigest!==input.expectedHeadDigest||priorReceipt.priorHistoryDigest!==input.expectedHistoryDigest||priorReceipt.previousRevision!==input.expectedStageRevision||priorReceipt.planDigest!==input.expectedPlanDigest||priorReceipt.grantOperationId!==scope.operationId||priorReceipt.grantReceiptDigest!==scope.receiptDigest||priorReceipt.policyDigest!==nextProtocolPolicyDigest(p)||priorReceipt.releaseSha!==rev||canonical.kind!=='REGULAR'||canonical.isFinal||canonical.status!=='COMPLETED'||canonical.registrationOpen||canonical.revision!==priorReceipt.revision||canonical.resultsPublishedAt?.toISOString()!==priorReceipt.revision||chain.head.receipt.operationId!==priorReceipt.operationId)throw stale();
   await assertNationalOfficialAliasScopeSafe(tx,canonical,priorReceipt.results.map(x=>x.registrationClassId));await reassert(tx,scope,rev,p);return completion(priorReceipt,true);
  }
  const {chain,candidate,plan,boundDigest}=await prepare(tx,scope,stage,p,rev);
  if(stage.revision!==input.expectedStageRevision||plan.ordinal!==input.expectedOrdinal||plan.priorReceiptDigest!==input.expectedHeadDigest||plan.historyDigest!==input.expectedHistoryDigest||boundDigest!==input.expectedPlanDigest)throw stale();
  const winners=new Set(plan.recordActions.flatMap(x=>x.kind==='RETAIN'?[]:[x.winnerRegistrationClassId]));
  const results=candidate.entries.map(x=>({id:randomUUID(),registrationId:x.registrationId,registrationClassId:x.registrationClassId,value:x.value,unit:x.unit,place:x.place,isBest:winners.has(x.registrationClassId),isHistorical:false,verificationStatus:'NOT_REQUIRED' as const,createdByUserId:x.actorId}));
  const records=candidate.entries.flatMap((x,i)=>winners.has(x.registrationClassId)?[{id:randomUUID(),seriesCode:stage.seriesCode,classId:x.classId,seasonId:stage.seasonId,stageId:stage.id,participantId:x.participantId,carId:x.carId,resultId:results[i].id,value:x.value,unit:x.unit,achievedAt:stage.date,isCurrent:true,isManualOverride:false}]:[]);
  const transitions:RecordTransition[]=plan.recordActions.map(act=>{
   const old=chain.current.get(act.classId),next=records.find(r=>r.classId===act.classId);
   if(act.kind==='RETAIN'&&(!old||next||act.recordId!==old.recordId)||act.kind==='CREATE'&&(old||!next)||act.kind==='SUPERSEDE'&&(!old||!next||old.recordId!==act.demoteRecordId||old.resultId!==act.clearBestResultId))throw stale();
   return {classId:act.classId,kind:act.kind,oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next?.id??null,newResultId:next?.resultId??null};
  });
  const publishedAt=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1,Date.parse(chain.head.receipt.revision)+1));
  const body:Omit<SubsequentProtocolReceipt,'receiptDigest'>={ordinal:plan.ordinal,operationId:input.operationId,stageId,seasonId:stage.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,priorOperationId:chain.head.receipt.operationId,priorReceiptDigest:chain.head.receipt.receiptDigest,priorHistoryDigest:chain.historyDigest,closeOperationId:candidate.closeOperationId,calendarPublicationOperationId:candidate.calendarPublicationOperationId,actorId:scope.actorId,previousRevision:stage.revision,revision:publishedAt.toISOString(),grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,legalEvidenceDigest:p.legalEvidenceDigest,policyDigest:nextProtocolPolicyDigest(p),releaseSha:rev,planDigest:boundDigest,results:results.map((r,i)=>({resultId:r.id,registrationClassId:r.registrationClassId,measurementOperationId:candidate.entries[i].measurementOperationId,receiptDigest:candidate.entries[i].receiptDigest,admissionReceiptDigest:candidate.entries[i].admissionReceiptDigest,place:r.place,recordId:records.find(y=>y.resultId===r.id)?.id??null})),transitions};
  const receiptDigest=subsequentProtocolReceiptHash(body);
  const inserted=await tx.$executeRaw`INSERT INTO "CountrySubsequentOfficialProtocolPublication" (ordinal,"operationId","stageId","seasonId","countryCode","seriesCode","priorOperationId","priorReceiptDigest","priorHistoryDigest","closeOperationId","calendarPublicationOperationId","actorId","previousRevision",revision,"grantOperationId","grantReceiptDigest","legalEvidenceDigest","policyDigest","releaseSha","planDigest",results,transitions,"receiptDigest") VALUES (${body.ordinal},${body.operationId}::uuid,${body.stageId},${body.seasonId},${body.countryCode},${body.seriesCode},${body.priorOperationId}::uuid,${body.priorReceiptDigest},${body.priorHistoryDigest},${body.closeOperationId}::uuid,${body.calendarPublicationOperationId}::uuid,${body.actorId},${body.previousRevision}::timestamptz,${body.revision}::timestamptz,${body.grantOperationId}::uuid,${body.grantReceiptDigest},${body.legalEvidenceDigest},${body.policyDigest},${rev},${body.planDigest},${JSON.stringify(body.results)}::jsonb,${JSON.stringify(transitions)}::jsonb,${receiptDigest})`;
  if(inserted!==1)throw stale();
  for(const t of transitions.filter(t=>t.kind==='SUPERSEDE')){
   if((await tx.record.updateMany({where:{id:t.oldRecordId!,resultId:t.oldResultId,seriesCode:scope.seriesCode,isCurrent:true,isManualOverride:false},data:{isCurrent:false}})).count!==1)throw stale();
   if((await tx.result.updateMany({where:{id:t.oldResultId!,isBest:true},data:{isBest:false}})).count!==1)throw stale();
  }
  if((await tx.result.createMany({data:results})).count!==results.length)throw stale();
  if(records.length&&(await tx.record.createMany({data:records})).count!==records.length)throw stale();
  const saved=await readSubsequentProtocolPublication(tx,stageId,input.operationId,true);if(!saved||saved.receiptDigest!==receiptDigest)throw stale();
  await assertNativeChain(tx,scope,true);
  if((await tx.stage.updateMany({where:{id:stageId,seasonId:stage.seasonId,hostCountryCode:scope.countryCode,season:{seriesCode:scope.seriesCode},status:'PUBLISHED',isDeleted:false,registrationOpen:false,resultsPublishedAt:null,updatedAt:new Date(stage.revision)},data:{status:'COMPLETED',resultsPublishedAt:publishedAt,updatedAt:publishedAt}})).count!==1)throw stale();
  await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_PUBLISHED',entity:'Stage',entityId:stageId,metadata:{ordinal:body.ordinal,operationId:input.operationId,receiptDigest,planDigest:boundDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,externalNotificationDelivered:false}}});
  await tx.auditLog.create({data:{userId:scope.actorId,action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stageId,metadata:{operationId:input.operationId,planDigest:boundDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,published:true,previousPublishedAt:null}}});
  return completion(saved,false);
 },input.operationId);
}
