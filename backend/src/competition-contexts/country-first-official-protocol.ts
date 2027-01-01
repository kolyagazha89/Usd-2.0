import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {countryAdminPolicyAllows} from '../common/regional-country-admin-policy';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';
import {isBassRaceClass} from '../common/bassrace-class';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {assertCountryStageIntakeConfigured} from './country-partner-stage-registration-proof';
import {readCountryNationalAdmissionWitness} from './country-national-admission-witness';
import {countryFirstOfficialProtocolReceiptHash,readCountryFirstOfficialProtocolPublication,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {validateCountryJudgeMeasurementForPublication} from './country-judge-measurement-v2';
import {planExactNonTiedProtocolRanks,type VerifiedProtocolMeasurement} from './country-official-protocol-readiness';
import {currentPolicy,documentsReady,loadNationalStage} from './national-intake-readiness';
import {isCanonicalStageInstant} from './stage-draft-revision';

// Deliberately UNMOUNTED until later correction/sanction reconciliation and
// erasure policy are proven. No operational policy file is shipped.
export const FIRST_PROTOCOL_GATE='USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL';
export const FIRST_PROTOCOL_GATE_VALUE='country-first-official-protocol-v1';
export const FIRST_PROTOCOL_RELEASE_SHA='USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL_RELEASE_SHA';
const MAX=100;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const denied=()=>new ForbiddenException('Публикация национального протокола недоступна');
const unavailable=()=>new ServiceUnavailableException({code:'COUNTRY_FIRST_OFFICIAL_PROTOCOL_DISABLED',message:'Публикация первого национального протокола отключена'});
const invalid=()=>new BadRequestException('Укажите подтверждённую точную версию протокола');
const stale=()=>new ConflictException('Состав или доказательства протокола изменились. Повторите проверку.');
const missing=()=>new NotFoundException('Национальный этап недоступен');
function exact(value:unknown,keys:readonly string[]){if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;const p=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)||!p[k].enumerable||!Object.hasOwn(p[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,p[k].value]));}
export function readFirstProtocolPublishInput(value:unknown){const x=exact(value,['operationId','expectedRevision','expectedPlanDigest','confirmed']);if(!x||!uuid(x.operationId)||!isCanonicalStageInstant(x.expectedRevision)||!digest(x.expectedPlanDigest)||x.confirmed!==true)throw invalid();return {operationId:x.operationId,expectedRevision:x.expectedRevision,expectedPlanDigest:x.expectedPlanDigest,confirmed:true as const};}
export type FirstProtocolPolicy={countryCode:string;seriesCode:string;rulesRevision:string;legalEvidenceDigest:string;reconciliationEvidenceDigest:string;mode:'FIRST_EVER_NON_TIED_DB_MPS_ONLY'};
export function readFirstProtocolPolicy(raw:unknown,release:string){const doc=exact(raw,['releaseRevision','countries']);if(!doc||!/^[a-f0-9]{40}$/.test(release)||doc.releaseRevision!==release||!Array.isArray(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;const policies:FirstProtocolPolicy[]=[];for(const value of doc.countries){const p=exact(value,['countryCode','seriesCode','rulesRevision','legalEvidenceDigest','reconciliationEvidenceDigest','mode']);if(!p||typeof p.countryCode!=='string'||!/^[A-Z]{2}$/.test(p.countryCode)||p.countryCode==='RU'||typeof p.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(p.seriesCode)||['RU','INT'].includes(p.seriesCode)||!id(p.rulesRevision)||!digest(p.legalEvidenceDigest)||!digest(p.reconciliationEvidenceDigest)||p.mode!=='FIRST_EVER_NON_TIED_DB_MPS_ONLY'||policies.some(r=>r.countryCode===p.countryCode||r.seriesCode===p.seriesCode))return null;policies.push(p as FirstProtocolPolicy);}return policies;}
function release(){const r=readReleaseInfo().revision;if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[FIRST_PROTOCOL_GATE]!==FIRST_PROTOCOL_GATE_VALUE||!/^[a-f0-9]{40}$/.test(r)||process.env[FIRST_PROTOCOL_RELEASE_SHA]!==r)throw unavailable();return r;}
function policy(revision:string,scope:CountryPartnerAdminScope){try{const raw=readFileSync(resolve(process.cwd(),'usd-first-official-protocol-policy.json'),'utf8');if(raw.length>65536)throw unavailable();const p=readFirstProtocolPolicy(JSON.parse(raw),revision)?.find(x=>x.countryCode===scope.countryCode&&x.seriesCode===scope.seriesCode);if(p)return p;}catch{/* absent reviewed policy denies */}throw unavailable();}
const policyDigest=(p:FirstProtocolPolicy)=>hash(['usd-first-official-protocol-policy',1,p.countryCode,p.seriesCode,p.rulesRevision,p.legalEvidenceDigest,p.reconciliationEvidenceDigest,p.mode]);
type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
export type NationalOfficialStage={id:string;seasonId:string;countryCode:string;seriesCode:string;revision:string;status:string;registrationOpen:boolean;resultsPublishedAt:Date|null;date:Date;startsAt:Date|null;rulesSnapshot:unknown;kind:string;isFinal:boolean};
export type NationalOfficialEntry=VerifiedProtocolMeasurement&{registrationId:string;numberId:string;number:number;participantId:string;carId:string;actorId:string;measurementOperationId:string;admissionReceiptDigest:string;place:number};

export async function lockNationalOfficialStage(tx:Tx,scope:CountryPartnerAdminScope,stageId:string){
 // Same critical lock order as judge/intake; caller took identity before actor.
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-first-national-protocol:'+scope.seriesCode}))`;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bassrace-import:'+stageId}))`;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
 await lockCatalogAdmission(tx);
 const locked=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE st.id=${stageId} AND NOT st."isDeleted" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=${scope.countryCode} AND cs.code=${scope.seriesCode} AND c.code<>'RU' AND cs.code NOT IN ('RU','INT') FOR UPDATE OF st FOR SHARE OF se,cs,c NOWAIT`;
 if(locked.length!==1||locked[0].id!==stageId)throw missing();await assertCurrentCountryPartnerAdmin(tx,scope);
 const rows=await tx.$queryRaw<NationalOfficialStage[]>`SELECT st.id,st."seasonId",cs."countryCode",cs.code AS "seriesCode",st.status::text AS status,st."registrationOpen",st."resultsPublishedAt",st.date,st."startsAt",st."rulesSnapshot",to_char(st."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,COALESCE((SELECT m.kind FROM "StageMetadata" m WHERE m."stageId"=st.id),'REGULAR') AS kind,EXISTS(SELECT 1 FROM "StageMetadata" m WHERE m."stageId"=st.id AND m.kind='FINAL') OR EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id) AS "isFinal" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE st.id=${stageId} AND NOT st."isDeleted" AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=${scope.countryCode} AND cs.code=${scope.seriesCode}`;
 const stage=rows[0];if(rows.length!==1||!stage||stage.id!==stageId||!countryAdminPolicyAllows({role:'PARTNER',countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:null},{kind:'NATIONAL',countryCode:stage.countryCode,seriesCode:stage.seriesCode,hostCountryCode:stage.countryCode,seasonId:stage.seasonId,stageId},'results.publish'))throw denied();return stage;
}
async function priorSeriesHistory(tx:Tx,stage:NationalOfficialStage){
 // Broad contradictory lineage is an explicit refusal, not a row to clear.
 const rows=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE se."seriesCode"=${stage.seriesCode}) OR EXISTS(SELECT 1 FROM "Result" z JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r ON r.id=rc."registrationId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE se."seriesCode"=${stage.seriesCode}) OR EXISTS(SELECT 1 FROM "Record" rec WHERE rec."seriesCode"=${stage.seriesCode} OR EXISTS(SELECT 1 FROM "Season" se WHERE se.id=rec."seasonId" AND se."seriesCode"=${stage.seriesCode}) OR EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=rec."stageId" AND se."seriesCode"=${stage.seriesCode})) OR EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE se."seriesCode"=${stage.seriesCode} AND (st."resultsPublishedAt" IS NOT NULL OR EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='Stage' AND a."entityId"=st.id AND a.action IN ('STAGE_RESULTS_PUBLISHED','COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED')))) AS found`;
 if(rows.length!==1||rows[0].found!==false)throw new ConflictException('Для серии уже есть официальный протокол или рекорд. Требуется полноценная сверка истории.');
}
function projection(stage:NationalOfficialStage,entries:NationalOfficialEntry[],digest:string){return {stageId:stage.id,countryCode:stage.countryCode,seriesCode:stage.seriesCode,revision:stage.revision,planDigest:digest,entries:entries.map(x=>({number:x.number,classId:x.classId,value:x.value,unit:x.unit,place:x.place})),firstProtocolOnly:true as const,officialProtocol:false as const,publicationAuthorized:false as const};}
/** Prospective or current-head retry only. Historical acknowledged receipts
 * stay independently readable, never gain current publication authority. */
export async function assertNationalOfficialAliasScopeSafe(tx:Tx,stage:NationalOfficialStage,rcids:string[]){
 await tx.$executeRaw`LOCK TABLE "Disqualification","ParticipantMergeRedirect" IN SHARE MODE NOWAIT`;
 const [installed]=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regprocedure('public.usd_country_official_alias_scope_safe(text,text,text,text,text[])') IS NOT NULL AS present`;
 if(installed?.present!==true)throw stale();
 const [guard]=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_official_alias_scope_safe(${stage.countryCode},${stage.seriesCode},${stage.id},${stage.seasonId},${rcids}::text[]) AS safe`;
 if(guard?.safe!==true)throw stale();
}
export async function prepareNationalOfficialCandidate(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:Pick<FirstProtocolPolicy,"rulesRevision"|"legalEvidenceDigest">,releaseRevision:string){
 await assertCurrentCountryPartnerAdmin(tx,scope);
 if(stage.status!=='PUBLISHED'||stage.resultsPublishedAt!==null||stage.registrationOpen||stage.kind!=='REGULAR'||stage.isFinal||!stage.startsAt||stage.startsAt.getTime()>Date.now()||!isCanonicalStageInstant(stage.revision))throw stale();
 const rules=stage.rulesSnapshot as {revisionId?:unknown}|null;if(rules?.revisionId!==p.rulesRevision)throw stale();
 const proof=await assertCountryStageIntakeConfigured(tx,stage.id);if(proof.action!=='CLOSE'||proof.revision!==stage.revision)throw stale();
 const legalProof=await tx.$queryRaw<{legalEvidenceDigest:string;closeOperationId:string;calendarPublicationOperationId:string}[]>`SELECT "legalEvidenceDigest","operationId"::text AS "closeOperationId","publicationOperationId"::text AS "calendarPublicationOperationId" FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=${stage.id} AND action='CLOSE' AND revision=${stage.revision}::timestamptz`;if(legalProof.length!==1||legalProof[0].legalEvidenceDigest!==p.legalEvidenceDigest)throw stale();
 const livePolicy=currentPolicy(releaseRevision,scope.countryCode,scope.seriesCode);if(!livePolicy||livePolicy.legalEvidenceDigest!==p.legalEvidenceDigest||livePolicy.rulesRevision!==p.rulesRevision)throw stale();
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE NOWAIT`;
 if(!await documentsReady(tx,await loadNationalStage(tx,stage.id),livePolicy))throw stale();
 const rulesExact=await tx.$queryRaw<{safe:boolean}[]>`SELECT ((ss.registration->'rulesDocument'->'published'->'blocks')=(st."rulesSnapshot"->'blocks')) IS TRUE AS safe FROM "SiteSettings" ss JOIN "Stage" st ON st.id=${stage.id} WHERE ss.id='default'`;if(rulesExact.length!==1||rulesExact[0].safe!==true)throw stale();
 // Only confirmed, fully local, first-ever stage with no unresolved withdrawals,
 // imports, offline, classes unsupported by the non-tied numeric score policy.
 const bad=await tx.$queryRaw<{bad:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Registration" r WHERE r."stageId"=${stage.id} AND (r.status<>'ACTIVE' OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id))) OR EXISTS(SELECT 1 FROM "VenueSyncAuthorization" z WHERE z."stageId"=${stage.id}) OR EXISTS(SELECT 1 FROM "VenueReturnReview" z WHERE z."stageId"=${stage.id}) OR EXISTS(SELECT 1 FROM "ImportJob" z WHERE z."stageId"=${stage.id}) OR EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" z WHERE z."stageId"=${stage.id}) AS bad`;
 if(bad.length!==1||bad[0].bad!==false)throw stale();
 const classes=await tx.stageClass.findMany({where:{stageId:stage.id},select:{classId:true,isActive:true,class:{select:{name:true,code:true,unit:true,isActive:true,direction:{select:{name:true,isActive:true}}}}},orderBy:{classId:'asc'},take:MAX+1});
 if(!classes.length||classes.length>MAX||classes.some(x=>!x.isActive||!x.class.isActive||!x.class.direction.isActive||!['DB','MPS'].includes(x.class.unit)||isBassRaceClass(x.class)))throw stale();
 const expected=await tx.$queryRaw<{registrationId:string;registrationClassId:string;classId:string;numberId:string;number:number;participantId:string;carId:string;unit:string}[]>`SELECT r.id AS "registrationId",rc.id AS "registrationClassId",rc."classId",n.id AS "numberId",n.number,r."participantId",r."carId",cl.unit::text AS unit FROM "Registration" r JOIN "RegistrationClass" rc ON rc."registrationId"=r.id JOIN "RegistrationNumber" n ON n.id=rc."numberId" AND n."registrationId"=r.id AND n."stageId"=r."stageId" JOIN "Class" cl ON cl.id=rc."classId" WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' ORDER BY rc.id LIMIT ${MAX+1}`;
 const count=await tx.registrationClass.count({where:{registration:{stageId:stage.id,status:'ACTIVE'}}});if(!expected.length||expected.length>MAX||expected.length!==count||classes.some(c=>!expected.some(e=>e.classId===c.classId))||expected.some(e=>!classes.some(c=>c.classId===e.classId)))throw stale();
 await assertNationalOfficialAliasScopeSafe(tx,stage,expected.map(x=>x.registrationClassId));
 const candidates=await tx.$queryRaw<{operationId:string;registrationClassId:string}[]>`SELECT m."operationId"::text,m."registrationClassId" FROM "CountryJudgeMeasurementCandidateV2" m WHERE m."stageId"=${stage.id} OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=m."registrationClassId" AND r."stageId"=${stage.id}) ORDER BY m."registrationClassId" LIMIT ${MAX+1}`;
 if(candidates.length!==expected.length||new Set(candidates.map(c=>c.operationId)).size!==expected.length||new Set(candidates.map(c=>c.registrationClassId)).size!==expected.length)throw stale();
 const verified:Omit<NationalOfficialEntry,'place'>[]=[];
 for(const c of candidates){const row=await validateCountryJudgeMeasurementForPublication(tx,c.operationId,stage.id,scope.countryCode,scope.seriesCode),e=expected.find(x=>x.registrationClassId===c.registrationClassId);
  if(!e||!['DB','MPS'].includes(row.unit)||row.registrationClassId!==e.registrationClassId||row.registrationId!==e.registrationId||row.participantId!==e.participantId||row.classId!==e.classId||row.numberId!==e.numberId||row.unit!==e.unit)throw stale();
  const grant=await tx.$queryRaw<{valid:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" a WHERE a."operationId"=${row.authorityOperationId}::uuid AND a."assignmentId"=${row.assignmentId}::uuid AND a."userId"=${row.actorId} AND a.kind='ACTIVE_JUDGE_CALENDAR' AND a."createdAt"<=${row.createdAtText}::timestamptz AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" later WHERE later."assignmentId"=a."assignmentId" AND later.generation>a.generation AND later."createdAt"<=${row.createdAtText}::timestamptz)) AS valid`;
  if(grant.length!==1||grant[0].valid!==true)throw stale();
  const audit=await tx.auditLog.findMany({where:{action:'COUNTRY_JUDGE_V2_PRIVATE_MEASUREMENT_CAPTURED',entity:'CountryJudgeMeasurementCandidateV2',entityId:row.operationId,userId:row.actorId},select:{metadata:true},take:2});
  if(audit.length!==1||(audit[0].metadata as {receiptDigest?:unknown}|null)?.receiptDigest!==row.receiptDigest)throw stale();
  const admission=await readCountryNationalAdmissionWitness(tx,e.registrationId);
  if(!admission?.safe||admission.registrationId!==e.registrationId||admission.stageId!==stage.id||admission.seasonId!==stage.seasonId||admission.countryCode!==scope.countryCode||admission.seriesCode!==scope.seriesCode||!digest(admission.receiptDigest))throw stale();
  verified.push({...e,receiptDigest:row.receiptDigest,admissionReceiptDigest:admission.receiptDigest,measurementOperationId:row.operationId,value:row.value,unit:row.unit as 'DB'|'MPS',actorId:row.actorId});
 }
 const ranks=planExactNonTiedProtocolRanks(verified),entries=ranks.map(x=>({...verified.find(v=>v.registrationClassId===x.registrationClassId)!,place:x.place}));
 // Make all competing record pair writers serialize by their existing series
 // namespace, but never invoke the RU writer on national data.
 for(const cls of classes)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-record:'+stage.seriesCode}),hashtext(${cls.classId}))`;
 return {entries,classes:classes.map(x=>({classId:x.classId,name:x.class.name,code:x.class.code,directionName:x.class.direction.name,unit:x.class.unit as "DB"|"MPS",approved:true})),closeOperationId:legalProof[0].closeOperationId,calendarPublicationOperationId:legalProof[0].calendarPublicationOperationId};
}
async function prepare(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:FirstProtocolPolicy){
 await priorSeriesHistory(tx,stage);const {entries,closeOperationId,calendarPublicationOperationId}=await prepareNationalOfficialCandidate(tx,scope,stage,p,release());await priorSeriesHistory(tx,stage);
 const planDigest=hash(['usd-first-official-protocol-plan',1,stage.id,stage.seasonId,scope.countryCode,scope.seriesCode,stage.revision,policyDigest(p),entries.map(x=>[x.registrationId,x.registrationClassId,x.classId,x.numberId,x.number,x.participantId,x.carId,x.actorId,x.measurementOperationId,x.receiptDigest,x.admissionReceiptDigest,x.value,x.unit,x.place])]);
 return {entries,planDigest,closeOperationId,calendarPublicationOperationId};
}

/** Internal review/commit entry points only: no controller exists. Both require
 * an image-owned reviewed legal + reconciliation policy; no synthetic policy
 * file is shipped. Each takes fresh locks and reruns the complete plan. */
async function scoped<T>(db:Db,req:CountryPartnerAdminCredential,stageId:string,operationId:string|null,work:(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:FirstProtocolPolicy,revision:string)=>Promise<T>){
 const rev=release();if(!id(stageId))throw invalid();
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='5000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);const scope=await beginCountryPartnerAdminWrite(tx,req);
  if(operationId)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-official-protocol-operation'),hashtext(${operationId}))`;
  const stage=await lockNationalOfficialStage(tx,scope,stageId),p=policy(rev,scope);if(release()!==rev)throw stale();
  // Administrative FORMAT sanctions currently reconcile RU only; a reviewed
  // future reconciliation policy is prerequisite, and this lock prevents a
  // sanction mutation between the validated snapshot and commit itself.
  await tx.$executeRaw`LOCK TABLE public."Disqualification" IN SHARE MODE NOWAIT`;
  return work(tx,scope,stage,p,rev);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:30000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}
export function previewFirstOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string){return scoped(db,req,stageId,null,async(tx,scope,stage,p)=>{const plan=await prepare(tx,scope,stage,p);return projection(stage,plan.entries,plan.planDigest);});}
/** Exact same-command terminal replay via immutable publication receipt.
 * Current live graph must still match; a later lawful erasure, sanction,
 * correction or verified second protocol deliberately returns HOLD rather
 * than replaying the obsolete all-series-first graph. Historical terminal
 * receipt remains readable and immutable. */
async function readTerminalReplay(tx:Tx,scope:CountryPartnerAdminScope,stage:NationalOfficialStage,p:FirstProtocolPolicy,input:ReturnType<typeof readFirstProtocolPublishInput>){
 const prior=await readCountryFirstOfficialProtocolPublication(tx,stage.id);
 if(!prior)return null;
 if(prior.operationId!==input.operationId||prior.actorId!==scope.actorId||prior.stageId!==stage.id||prior.seasonId!==stage.seasonId||prior.countryCode!==scope.countryCode||prior.seriesCode!==scope.seriesCode||prior.planDigest!==input.expectedPlanDigest||prior.previousRevision!==input.expectedRevision||prior.grantOperationId!==scope.operationId||prior.grantReceiptDigest!==scope.receiptDigest||prior.policyDigest!==policyDigest(p)||stage.kind!=='REGULAR'||stage.isFinal||stage.status!=='COMPLETED'||!stage.resultsPublishedAt||stage.registrationOpen||stage.revision!==prior.revision||stage.resultsPublishedAt.toISOString()!==prior.revision)throw stale();
 const locks=await tx.$queryRaw<{id:string}[]>`SELECT r.id FROM "Registration" r JOIN "Participant" p ON p.id=r."participantId" JOIN "User" u ON u."participantId"=p.id WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' ORDER BY r.id LIMIT ${MAX+1} FOR SHARE OF r,p,u NOWAIT`;if(!locks.length||locks.length>MAX)throw stale();
 await assertNationalOfficialAliasScopeSafe(tx,stage,prior.results.map(x=>x.registrationClassId));
 const proof=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_first_official_protocol_graph(p) AS safe FROM "CountryFirstOfficialProtocolPublication" p WHERE p."operationId"=${prior.operationId}::uuid`;if(proof.length!==1||proof[0].safe!==true)throw stale();
 return {status:'COMPLETED' as const,publicationAuthorized:true as const,stageId:stage.id,planDigest:input.expectedPlanDigest,resultsPublishedAt:stage.resultsPublishedAt.toISOString(),resultCount:prior.results.length,recordCount:prior.results.filter(x=>x.place===1).length,replayed:true,externalNotificationDelivered:false as const};
}
export function writeFirstOfficialProtocol(db:Db,req:CountryPartnerAdminCredential,stageId:string,raw:unknown){const input=readFirstProtocolPublishInput(raw);return scoped(db,req,stageId,input.operationId,async(tx,scope,stage,p,rev)=>{
 const replay=await readTerminalReplay(tx,scope,stage,p,input);if(replay)return replay;
 const plan=await prepare(tx,scope,stage,p);if(stage.revision!==input.expectedRevision||plan.planDigest!==input.expectedPlanDigest)throw stale();
 const resultRows=plan.entries.map(x=>({id:randomUUID(),registrationId:x.registrationId,registrationClassId:x.registrationClassId,value:x.value,unit:x.unit,place:x.place,isBest:x.place===1,isHistorical:false,verificationStatus:'NOT_REQUIRED' as const,createdByUserId:x.actorId}));
 if((await tx.result.createMany({data:resultRows})).count!==resultRows.length)throw stale();
 const records=plan.entries.flatMap((x,i)=>x.place===1?[{id:randomUUID(),seriesCode:stage.seriesCode,classId:x.classId,seasonId:stage.seasonId,stageId:stage.id,participantId:x.participantId,carId:x.carId,resultId:resultRows[i].id,value:x.value,unit:x.unit,achievedAt:stage.date,isCurrent:true,isManualOverride:false}]:[]);
 if((await tx.record.createMany({data:records})).count!==records.length)throw stale();
 const publishedAt=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1));
 const receiptBody:Omit<CountryFirstOfficialProtocolPublication,'receiptDigest'>={operationId:input.operationId,stageId:stage.id,seasonId:stage.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,closeOperationId:plan.closeOperationId,calendarPublicationOperationId:plan.calendarPublicationOperationId,actorId:scope.actorId,previousRevision:stage.revision,revision:publishedAt.toISOString(),grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,legalEvidenceDigest:p.legalEvidenceDigest,policyDigest:policyDigest(p),releaseSha:rev,planDigest:plan.planDigest,results:resultRows.map((x,i)=>({resultId:x.id,registrationClassId:x.registrationClassId,measurementOperationId:plan.entries[i].measurementOperationId,receiptDigest:plan.entries[i].receiptDigest,admissionReceiptDigest:plan.entries[i].admissionReceiptDigest,place:plan.entries[i].place,recordId:records.find(y=>y.resultId===x.id)?.id??null}))};
 const receiptDigest=countryFirstOfficialProtocolReceiptHash(receiptBody);
 const inserted=await tx.$executeRaw`INSERT INTO "CountryFirstOfficialProtocolPublication" ("operationId","stageId","seasonId","countryCode","seriesCode","closeOperationId","calendarPublicationOperationId","actorId","previousRevision",revision,"grantOperationId","grantReceiptDigest","legalEvidenceDigest","policyDigest","releaseSha","planDigest",results,"receiptDigest") VALUES (${receiptBody.operationId}::uuid,${receiptBody.stageId},${receiptBody.seasonId},${receiptBody.countryCode},${receiptBody.seriesCode},${receiptBody.closeOperationId}::uuid,${receiptBody.calendarPublicationOperationId}::uuid,${scope.actorId},${receiptBody.previousRevision}::timestamptz,${receiptBody.revision}::timestamptz,${scope.operationId}::uuid,${scope.receiptDigest},${p.legalEvidenceDigest},${receiptBody.policyDigest},${rev},${plan.planDigest},${JSON.stringify(receiptBody.results)}::jsonb,${receiptDigest})`;
 if(inserted!==1)throw stale();const receipt=await readCountryFirstOfficialProtocolPublication(tx,stage.id);if(!receipt||receipt.receiptDigest!==receiptDigest)throw stale();
 const changed=await tx.stage.updateMany({where:{id:stage.id,seasonId:stage.seasonId,hostCountryCode:scope.countryCode,season:{seriesCode:scope.seriesCode},status:'PUBLISHED',isDeleted:false,registrationOpen:false,resultsPublishedAt:null,updatedAt:new Date(stage.revision)},data:{status:'COMPLETED',resultsPublishedAt:publishedAt,updatedAt:publishedAt}});if(changed.count!==1)throw stale();
 await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED',entity:'Stage',entityId:stage.id,metadata:{operationId:input.operationId,expectedRevision:input.expectedRevision,planDigest:plan.planDigest,grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,policyDigest:policyDigest(p),countryCode:scope.countryCode,seriesCode:scope.seriesCode,releaseSha:rev,receiptDigest,results:receiptBody.results,externalNotificationDelivered:false}}});
 await tx.auditLog.create({data:{userId:scope.actorId,action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stage.id,metadata:{countryCode:scope.countryCode,seriesCode:scope.seriesCode,operationId:input.operationId,planDigest:plan.planDigest,published:true,previousPublishedAt:null}}});
 return {status:'COMPLETED' as const,publicationAuthorized:true as const,stageId:stage.id,planDigest:plan.planDigest,resultsPublishedAt:publishedAt.toISOString(),resultCount:resultRows.length,recordCount:records.length,replayed:false,externalNotificationDelivered:false as const};
 });}
