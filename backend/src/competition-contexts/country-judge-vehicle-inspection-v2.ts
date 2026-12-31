import {readCountryNationalAdmissionWitness} from './country-national-admission-witness';
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {currentProtocolConsentVersion,requiresProtocolRepresentative} from '../auth/protocol-consent-document';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';
import {inspectionTransactionConflict,setInspectionLockTimeout} from '../common/inspection-concurrency';
import type {V2Credential as RegionalCalendarCredential} from './country-judge-operations-v2-authority';
import {inspectionStageLockHint,requireJudgeInspectionOperationAuthority,type JudgeScope} from './country-judge-operations-v2-authority';
import {judgeInspectionReadLimiter,tryJudgeReadConcurrency} from './regional-judge-inspection-read-limit';
import {INSPECTION_CAPABILITY,type JudgeInspectionPolicy} from './regional-judge-inspection-policy';

type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Input={operationId:string;registrationId:string;status:'PASSED'|'FAILED';notes:string|null};
const invalid=()=>new BadRequestException('Укажите точную регистрацию и решение инспекции');
const conflict=(code='REGIONAL_JUDGE_INSPECTION_STATE_CHANGED')=>new ConflictException({code,message:'Инспекция недоступна для текущего состояния регистрации. Обновите данные.'});
const notFound=()=>new NotFoundException('Регистрация недоступна');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const date=(v:unknown):v is Date=>v instanceof Date&&Number.isFinite(v.getTime());
export function readRegionalVehicleInspectionInput(value:unknown):Input{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();const keys=['operationId','registrationId','status','notes'],d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 const r=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(!uuid(r.operationId)||!id(r.registrationId)||(r.status!=='PASSED'&&r.status!=='FAILED')||r.notes!==null&&(typeof r.notes!=='string'||r.notes.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cf}]/u.test(r.notes)))throw invalid();
 const notes=typeof r.notes==='string'?r.notes.trim()||null:null;if(r.status==='FAILED'&&!notes)throw invalid();return {operationId:r.operationId,registrationId:r.registrationId,status:r.status,notes};
}
const select={id:true,stageId:true,participantId:true,carId:true,configurationVersionId:true,configurationSnapshot:true,participantNumber:true,source:true,status:true,participantStageInspectionId:true,teamIdAtInspection:true,teamNameAtInspection:true,teamAffiliationCapturedAt:true,rulesAcceptedAt:true,rulesVersion:true,privacyConsentAt:true,privacyConsentVersion:true,termsAcceptedAt:true,termsVersion:true,protocolConsentAt:true,protocolConsentVersion:true,consentCapturedByUserId:true,stage:{select:{id:true,seasonId:true,status:true,isDeleted:true,resultsPublishedAt:true,hostCountryCode:true,rulesSnapshot:true,season:{select:{seriesCode:true,status:true,isActive:true}}},},inspection:{select:{id:true,status:true,notes:true,createdByUserId:true,checkedByUserId:true,checkedAt:true}},stageInspection:{select:{id:true}},results:{select:{id:true},take:1},numbers:{select:{id:true,registrationId:true,stageId:true,number:true,isPrimary:true}},classes:{select:{id:true,registrationId:true,classId:true,numberId:true,number:{select:{id:true,registrationId:true,stageId:true}},class:{select:{id:true,isActive:true,direction:{select:{isActive:true}}}},results:{select:{id:true},take:1}}},car:{select:{id:true,participantId:true,isActive:true,brand:true,model:true}},configurationVersion:{select:{id:true,version:true,configuration:{select:{id:true,carId:true}}}},participant:{select:{id:true,birthDate:true,user:{select:{id:true,isActive:true,emailVerifiedAt:true,privacyConsentAt:true,privacyConsentVersion:true,termsAcceptedAt:true,termsVersion:true,protocolConsentAt:true,protocolConsentVersion:true,protocolConsentRevokedAt:true}}}}} as const satisfies Prisma.RegistrationSelect;
type Registration=Prisma.RegistrationGetPayload<{select:typeof select}>;
const scopeWhere=(scope:JudgeScope):Prisma.RegistrationWhereInput=>({stageId:scope.stageId,stage:{hostCountryCode:scope.countryCode,isDeleted:false,status:'PUBLISHED',resultsPublishedAt:null,season:{seriesCode:scope.seriesCode,status:'ACTIVE',isActive:true}}});
async function readRegistration(tx:Tx,registrationId:string,scope:JudgeScope){return tx.registration.findUnique({where:{id:registrationId,AND:[scopeWhere(scope)]},select});}
async function lockRegistrationGraph(tx:Tx,r:Registration,scope:JudgeScope){
 // Canonical identity rows and existing membership/team are locked without
 // waiting after stage/registration advisory locks; avoid inversion with
 // profile merge, sanctions, deletion or catalog/domain writers.
 const participant=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Participant" WHERE id=${r.participantId} FOR UPDATE NOWAIT`;
 const car=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Car" WHERE id=${r.carId} AND "participantId"=${r.participantId} AND "isActive"=true FOR SHARE NOWAIT`;
 const version=await tx.$queryRaw<{id:string}[]>`SELECT v.id FROM "CarConfigurationVersion" v JOIN "CarConfiguration" c ON c.id=v."configurationId" WHERE v.id=${r.configurationVersionId} AND c."carId"=${r.carId} FOR SHARE OF v,c NOWAIT`;
 if(participant.length!==1||car.length!==1||version.length!==1||!r.participant.user)throw conflict('REGIONAL_JUDGE_REGISTRATION_LINEAGE');
 const owner=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${r.participant.user.id} AND "participantId"=${r.participantId} FOR SHARE NOWAIT`;
 if(owner.length!==1)throw conflict('REGIONAL_JUDGE_REGISTRATION_LINEAGE');
 const numbers=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "RegistrationNumber" WHERE "registrationId"=${r.id} AND "stageId"=${scope.stageId} ORDER BY id FOR SHARE NOWAIT`;
 const classes=await tx.$queryRaw<{id:string}[]>`SELECT rc.id FROM "RegistrationClass" rc JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=rc."registrationId" AND rn."stageId"=${scope.stageId} JOIN "Class" cl ON cl.id=rc."classId" JOIN "Direction" d ON d.id=cl."directionId" JOIN "StageClass" sc ON sc."stageId"=${scope.stageId} AND sc."classId"=rc."classId" WHERE rc."registrationId"=${r.id} AND cl."isActive"=true AND d."isActive"=true AND sc."isActive"=true ORDER BY rc.id FOR SHARE OF rc,rn,cl,d,sc NOWAIT`;
 if(numbers.length<1||numbers.length!==r.numbers.length||classes.length<1||classes.length!==r.classes.length)throw conflict('REGIONAL_JUDGE_REGISTRATION_LINEAGE');
}
function validLineage(r:Registration|null,scope:JudgeScope,actorId:string):r is Registration{
 if(!r||r.stageId!==scope.stageId||r.stage.id!==scope.stageId||r.stage.hostCountryCode!==scope.countryCode||r.stage.season.seriesCode!==scope.seriesCode||r.stage.season.status!=='ACTIVE'||!r.stage.season.isActive||r.stage.status!=='PUBLISHED'||r.stage.isDeleted||r.stage.resultsPublishedAt||r.status!=='ACTIVE'||!['ON_SITE','PRE_REGISTRATION'].includes(r.source)||r.car.id!==r.carId||r.car.participantId!==r.participantId||!r.car.isActive||r.participant.id!==r.participantId||r.participant.user?.id===actorId||r.configurationVersion.id!==r.configurationVersionId||r.configurationVersion.configuration.carId!==r.carId||!r.configurationSnapshot||typeof r.configurationSnapshot!=='object'||Array.isArray(r.configurationSnapshot)||(r.configurationSnapshot as {configurationId?:unknown}).configurationId!==r.configurationVersion.configuration.id||(r.configurationSnapshot as {version?:unknown}).version!==r.configurationVersion.version||!r.numbers.length||!r.classes.length)return false;
 const primary=r.numbers.filter(n=>n.isPrimary),ids=new Set(r.numbers.map(n=>n.id));return primary.length===1&&primary[0].number===r.participantNumber&&Number.isSafeInteger(r.participantNumber)&&r.participantNumber>0&&ids.size===r.numbers.length&&r.numbers.every(n=>n.registrationId===r.id&&n.stageId===scope.stageId&&Number.isSafeInteger(n.number)&&n.number>0)&&r.classes.every(c=>c.registrationId===r.id&&c.class.id===c.classId&&c.class.isActive&&c.class.direction.isActive&&ids.has(c.numberId)&&c.number.id===c.numberId&&c.number.registrationId===r.id&&c.number.stageId===scope.stageId);
}
/** The participation cycle is mandatory, including a zero-price assessment.
 * Canonical stage+registration mutexes already held; lock the state to exclude
 * collection/refund and re-assessment until inspection commits. */
async function requireFeeSettled(tx:Tx,r:Registration,scope:JudgeScope){
 const witness=await readCountryNationalAdmissionWitness(tx,r.id);if(!witness?.safe||witness.stageId!==scope.stageId||witness.countryCode!==scope.countryCode||witness.seriesCode!==scope.seriesCode)throw conflict('COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED');
 const rows=await tx.$queryRaw<{cycleId:string;assessmentId:string;totalMinor:bigint;classIds:string[]}[]>`SELECT c.id AS "cycleId",a.id AS "assessmentId",a."totalMinor",a."classIds" FROM "EntryFeeParticipationCycle" c JOIN "EntryFeeCycleState" s ON s."cycleId"=c.id AND s."registrationId"=c."registrationId" JOIN "EntryFeeAssessment" a ON a.id=s."currentAssessmentId" AND a."cycleId"=c.id AND a.revision=s."currentRevision" WHERE c."registrationId"=${r.id} AND c."stageId"=${scope.stageId} AND c."seasonId"=${r.stage.seasonId} AND c."countryCode"=${scope.countryCode} AND c."seriesCode"=${scope.seriesCode} AND c."carId"=${r.carId} AND s.status='ACTIVE' FOR SHARE OF c,s,a NOWAIT`;
 const classes=r.classes.map(c=>c.classId).sort();
 if(rows.length!==1||rows[0].totalMinor<0n||JSON.stringify([...rows[0].classIds].sort())!==JSON.stringify(classes))throw conflict('COUNTRY_JUDGE_FEE_ASSESSMENT_REQUIRED');
 const [row]=await tx.$queryRaw<{net:bigint;unsupported:boolean}[]>`SELECT COALESCE(SUM(CASE WHEN kind='COLLECTION' THEN "amountMinor" ELSE -"amountMinor" END),0)::bigint AS net,COALESCE(bool_or(kind='COLLECTION' AND (tender NOT IN ('CASH','BANK_TRANSFER') OR tender IS NULL)),false) AS unsupported FROM "EntryFeeReceipt" WHERE "cycleId"=${rows[0].cycleId}`;
 if(!row||row.net!==rows[0].totalMinor||row.unsupported)throw conflict('COUNTRY_JUDGE_FEE_NOT_SETTLED');
}
async function requireLegal(tx:Tx,r:Registration,policy:JudgeInspectionPolicy){
 const settings=await tx.$queryRaw<{legal:unknown;registration:unknown;contacts:unknown;footer:unknown}[]>`SELECT legal,registration,contacts,footer FROM "SiteSettings" WHERE id='default' FOR SHARE NOWAIT`;
 if(settings.length!==1)throw conflict('REGIONAL_JUDGE_CONSENT_REQUIRED');
 const legal=settings[0].legal as Record<string,unknown>,regSettings=settings[0].registration as {rulesDocument?:{published?:{id?:unknown;blocks?:unknown[]}}}|null,contacts=settings[0].contacts as {email?:unknown}|null,footer=settings[0].footer as {email?:unknown}|null,stageRules=r.stage.rulesSnapshot as {revisionId?:unknown;blocks?:unknown[]}|null,owner=r.participant.user;
 const nonblank=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
 if(!legal||legal.legalApproved!==true||legal.legalVersion!==policy.legalVersion||!nonblank(legal.ipName)||!nonblank(legal.privacyText)||!nonblank(legal.consentText)||!nonblank(legal.termsText)||!nonblank(contacts?.email??footer?.email)||currentProtocolConsentVersion(legal)!==policy.protocolVersion||regSettings?.rulesDocument?.published?.id!==policy.rulesRevision||!regSettings.rulesDocument.published.blocks?.length||stageRules?.revisionId!==policy.rulesRevision||!stageRules.blocks?.length||r.rulesVersion!==policy.rulesRevision||!date(r.rulesAcceptedAt)||!id(r.consentCapturedByUserId)||!date(r.privacyConsentAt)||r.privacyConsentVersion!=='privacy-v'+policy.legalVersion||!date(r.termsAcceptedAt)||r.termsVersion!=='terms-v'+policy.legalVersion||!date(r.protocolConsentAt)||r.protocolConsentVersion!=='protocol-v'+policy.protocolVersion||!owner||owner.isActive!==true||!date(owner.emailVerifiedAt)||!date(owner.privacyConsentAt)||owner.privacyConsentVersion!=='privacy-v'+policy.legalVersion||!date(owner.termsAcceptedAt)||owner.termsVersion!=='terms-v'+policy.legalVersion||!date(owner.protocolConsentAt)||owner.protocolConsentVersion!=='protocol-v'+policy.protocolVersion||owner.protocolConsentRevokedAt!==null||!date(r.participant.birthDate)||requiresProtocolRepresentative(r.participant.birthDate))throw conflict('REGIONAL_JUDGE_CONSENT_REQUIRED');
}
async function requireNoSanction(tx:Tx,r:Registration){
 // Participant FOR UPDATE blocks new sanction FK insertion until commit;
 // existing revocation only removes a prohibition, never permits bypass.
 const active=await tx.disqualification.findFirst({where:{participantId:r.participantId,status:'ACTIVE',OR:[{scope:'FORMAT'},{scope:'SEASON',seasonId:r.stage.seasonId},{scope:'STAGE',stageId:r.stageId}]},select:{id:true}});
 if(active)throw conflict('REGIONAL_JUDGE_SANCTION_ACTIVE');
}
async function freezeTeam(tx:Tx,r:Registration,scope:JudgeScope,now:Date){
 if(r.teamAffiliationCapturedAt)return;
 const prior=await tx.registration.findFirst({where:{...scopeWhere(scope),participantId:r.participantId,id:{not:r.id},teamAffiliationCapturedAt:{not:null}},orderBy:[{teamAffiliationCapturedAt:'asc'},{id:'asc'}],select:{teamIdAtInspection:true,teamNameAtInspection:true,teamAffiliationCapturedAt:true}});
 const memberships=prior?[]:await tx.$queryRaw<{teamId:string;name:string;status:string;isActive:boolean}[]>`SELECT tm."teamId",t.name,tm.status,t."isActive" FROM "TeamMembership" tm JOIN "Team" t ON t.id=tm."teamId" WHERE tm."participantId"=${r.participantId} FOR SHARE OF tm,t NOWAIT`;
 if(memberships.length>1)throw conflict('REGIONAL_JUDGE_TEAM_LINEAGE');const team=memberships[0]?.status==='APPROVED'&&memberships[0].isActive?memberships[0]:null;
 const changed=await tx.registration.updateMany({where:{id:r.id,...scopeWhere(scope),teamAffiliationCapturedAt:null},data:{teamIdAtInspection:prior?prior.teamIdAtInspection:team?.teamId??null,teamNameAtInspection:prior?prior.teamNameAtInspection:team?.name??null,teamAffiliationCapturedAt:prior?.teamAffiliationCapturedAt??now}});
 if(changed.count!==1)throw conflict();
}
type Authority=Awaited<ReturnType<typeof requireJudgeInspectionOperationAuthority>>;
async function lockOperationStage(tx:Tx,req:RegionalCalendarCredential,hint:{actorId:string;stageId:string},operationId:string|null,read:boolean){
 await setInspectionLockTimeout(tx);await tx.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;await lockEntryFeeIdentityRead(tx);if(read)await tryJudgeReadConcurrency(tx,hint.actorId);
 if(operationId!==null)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'country-judge-v2-inspection-operation:'+operationId}))`;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bassrace-import:'+hint.stageId}))`;await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${hint.stageId}))`;await lockCatalogAdmission(tx);
 return requireJudgeInspectionOperationAuthority(tx,req,hint.stageId);
}
async function lockOperationRegistration(tx:Tx,authority:Authority,registrationId:string){const scope=authority.row;
 const identity=await tx.registration.findUnique({where:{id:registrationId,AND:[scopeWhere(scope)]},select:{id:true}});if(!identity)throw notFound();
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registrationId}))`;
 const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Registration" WHERE id=${registrationId} AND "stageId"=${scope.stageId} FOR UPDATE NOWAIT`;
 if(locked.length!==1||locked[0].id!==registrationId)throw notFound();
 let r=await readRegistration(tx,registrationId,scope);if(!validLineage(r,scope,authority.actorId))throw notFound();await lockRegistrationGraph(tx,r,scope);
 r=await readRegistration(tx,registrationId,scope);if(!validLineage(r,scope,authority.actorId))throw conflict('REGIONAL_JUDGE_REGISTRATION_LINEAGE');return r;
}
async function operationPrerequisites(tx:Tx,r:Registration,scope:JudgeScope,policy:JudgeInspectionPolicy){await requireFeeSettled(tx,r,scope);await requireLegal(tx,r,policy);await requireNoSanction(tx,r);}
async function requireNewInspection(tx:Tx,r:Registration,scope:JudgeScope){
 if(r.inspection||r.participantStageInspectionId||r.stageInspection||r.results.length||r.classes.some(c=>c.results.length))throw conflict('REGIONAL_JUDGE_INSPECTION_ALREADY_EXISTS');
 if(await tx.auditLog.findFirst({where:{entity:'Stage',entityId:scope.stageId,action:'STAGE_RESULTS_PUBLISHED'},select:{id:true}}))throw conflict('REGIONAL_JUDGE_STAGE_ALREADY_PUBLISHED');
}
const operationHash=(input:Input,authority:Authority)=>hash(['usd-country-judge-v2-inspection-operation',1,input.operationId,authority.actorId,authority.row.receiptDigest,authority.row.policyDigest,authority.row.countryCode,authority.row.seriesCode,authority.row.stageId,input.registrationId,input.status,input.notes]);
type OperationAudit={userId:string|null;entityId:string|null;metadata:unknown};
async function operationAudit(tx:Tx,operationId:string){return tx.$queryRaw<OperationAudit[]>`SELECT "userId","entityId",metadata FROM "AuditLog" WHERE action='COUNTRY_JUDGE_V2_VEHICLE_INSPECTION_CREATED' AND metadata->>'operationId'=${operationId} LIMIT 2`;}
function receiptMatches(prior:OperationAudit[],r:Registration,input:Input,authority:Authority){const a=prior[0],m=a?.metadata as {requestDigest?:unknown;registrationId?:unknown;inspectionId?:unknown;stageId?:unknown;authorityReceiptDigest?:unknown}|null;return prior.length===1&&a.userId===authority.actorId&&m?.requestDigest===operationHash(input,authority)&&m.registrationId===r.id&&m.stageId===authority.row.stageId&&m.authorityReceiptDigest===authority.row.receiptDigest&&!!r.inspection&&r.inspection.id===a.entityId&&r.inspection.id===m.inspectionId&&r.inspection.status===input.status&&r.inspection.notes===input.notes&&r.inspection.createdByUserId===authority.actorId&&r.inspection.checkedByUserId===authority.actorId;}
const action='COUNTRY_JUDGE_V2_VEHICLE_INSPECTION_CREATED';
function result(scope:JudgeScope,input:Input,inspection:{id:string;status:string;checkedAt:Date},replayed:boolean){return {capability:INSPECTION_CAPABILITY,registrationId:input.registrationId,stageId:scope.stageId,inspectionId:inspection.id,status:inspection.status,checkedAt:inspection.checkedAt.toISOString(),replayed,externalNotificationDelivered:false as const,globalAuthority:false as const,resultWriteAuthorized:false as const};}
/** Real create-once inspection in a narrow exact national stage. No call to
 * legacy InspectionsService (RU scope/notification semantics). No result,
 * fee, registration/class mutation except frozen team on successful pass.
 * Audit operation ID is locked and checked before idempotent replay. */
export async function createRegionalJudgeVehicleInspection(db:Db,req:RegionalCalendarCredential,value:unknown){
 const input=readRegionalVehicleInspectionInput(value),hint=await inspectionStageLockHint(db,req);
 return db.$transaction(async tx=>{
  const authority=await lockOperationStage(tx,req,hint,input.operationId,false),scope=authority.row,r=await lockOperationRegistration(tx,authority,input.registrationId),reqHash=operationHash(input,authority);
  await operationPrerequisites(tx,r,scope,authority.policy);
  const prior=await operationAudit(tx,input.operationId);
  if(prior.length){if(!receiptMatches(prior,r,input,authority)||!r.inspection)throw conflict('REGIONAL_JUDGE_INSPECTION_OPERATION_CONFLICT');return result(scope,input,r.inspection,true);}
  await requireNewInspection(tx,r,scope);
  const now=new Date(),created=await tx.inspection.create({data:{registrationId:r.id,status:input.status,notes:input.notes,createdByUserId:authority.actorId,checkedByUserId:authority.actorId,checkedAt:now},select:{id:true,status:true,checkedAt:true}});
  if(input.status==='PASSED')await freezeTeam(tx,r,scope,now);
  await tx.auditLog.create({data:{userId:authority.actorId,action,entity:'Inspection',entityId:created.id,metadata:{operationId:input.operationId,requestDigest:reqHash,authorityReceiptDigest:scope.receiptDigest,registrationId:r.id,stageId:scope.stageId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,inspectionId:created.id,status:input.status,notesDigest:hash(input.notes),capability:INSPECTION_CAPABILITY,externalNotificationDelivered:false}}});
  return result(scope,input,created,false);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:12000}).catch(inspectionTransactionConflict);
}

async function readHint(db:Db,req:RegionalCalendarCredential){const hint=await inspectionStageLockHint(db,req);judgeInspectionReadLimiter.consume(hint.actorId);return hint;}
const readOptions={isolationLevel:'ReadCommitted' as const,maxWait:3000,timeout:12000};
/** Positive capability proof, not a blanket grant or target approval. */
export async function readRegionalJudgeInspectionCapability(db:Db,req:RegionalCalendarCredential){const hint=await readHint(db,req);return db.$transaction(async tx=>{
 const a=await lockOperationStage(tx,req,hint,null,true),s=a.row;
 return {capability:INSPECTION_CAPABILITY,role:'JUDGE' as const,countryCode:s.countryCode,seriesCode:s.seriesCode,stageId:s.stageId,inspectionCreateCapability:true as const,requiresExactTarget:true as const,globalAuthority:false as const,resultWriteAuthorized:false as const};
},readOptions).catch(inspectionTransactionConflict);}
export function readExactSticker(value:unknown):number{if(typeof value!=='string'||! /^(?:[1-9]\d{0,5}|1000000)$/.test(value))throw invalid();return Number(value);}
function blockerCode(e:unknown):string|null{if(!(e instanceof ConflictException))return null;const res=e.getResponse();return typeof res==='object'&&res!==null&&'code' in res&&typeof res.code==='string'?res.code:'REGIONAL_JUDGE_INSPECTION_STATE_CHANGED';}
/** Exactly one existing own-stage registration ID or stage sticker number.
 * No list/search/participant locator, no plate/contact/name/history. Same
 * lock/eligibility checks as creation; snapshot only, no mutation or promise
 * that a later command will succeed. Sensitive fields hidden when legal,
 * financial or sanction predicates fail. */
export async function readRegionalJudgeInspectionTarget(db:Db,req:RegionalCalendarCredential,locator:{kind:'registration';registrationId:string}|{kind:'number';number:number}){
 if(locator.kind==='registration'&&!id(locator.registrationId)||locator.kind==='number'&&(!Number.isSafeInteger(locator.number)||locator.number<1||locator.number>1000000))throw invalid();
 const hint=await readHint(db,req);return db.$transaction(async tx=>{
  const a=await lockOperationStage(tx,req,hint,null,true);let registrationId:string,stickerId:string|null=null,matchedNumber:number|null=null;
  if(locator.kind==='registration')registrationId=locator.registrationId;
  else{const rows=await tx.$queryRaw<{id:string;registrationId:string;number:number}[]>`SELECT rn.id,rn."registrationId",rn.number FROM "RegistrationNumber" rn JOIN "Registration" r ON r.id=rn."registrationId" AND r."stageId"=rn."stageId" WHERE rn."stageId"=${a.row.stageId} AND rn.number=${locator.number} AND r.status='ACTIVE' LIMIT 2`;if(rows.length!==1||rows[0].number!==locator.number||!id(rows[0].registrationId)||!id(rows[0].id))throw notFound();registrationId=rows[0].registrationId;stickerId=rows[0].id;matchedNumber=locator.number;}
  const r=await lockOperationRegistration(tx,a,registrationId);if(stickerId!==null&&!r.numbers.some(n=>n.id===stickerId&&n.number===matchedNumber))throw notFound();
  const base={capability:INSPECTION_CAPABILITY,stageId:a.row.stageId,registrationId:r.id,snapshotOnly:true as const,globalAuthority:false as const,resultWriteAuthorized:false as const};
  try{await operationPrerequisites(tx,r,a.row,a.policy);}catch(e){const blocker=blockerCode(e);if(!blocker)throw e;return {...base,canCreate:false as const,blocker,matchedNumber:null,participantNumber:null,car:null,inspection:null};}
  let blocker:string|null=null;try{await requireNewInspection(tx,r,a.row);}catch(e){blocker=blockerCode(e);if(!blocker)throw e;}
  return {...base,canCreate:blocker===null,blocker,matchedNumber,participantNumber:r.participantNumber,car:{brand:r.car.brand,model:r.car.model},inspection:r.inspection?{id:r.inspection.id,status:r.inspection.status,checkedAt:r.inspection.checkedAt.toISOString()}:null};
 },readOptions).catch(inspectionTransactionConflict);
}
/** Authoritative lost-write reconciliation. The original operation UUID lock
 * serializes any in-flight create. Only exact current grant + own committed
 * receipt + matching actual inspection is returned. Absence is authoritative
 * at this locked snapshot; another actor's receipt looks absent. Revocation,
 * stale/changed receipt or target failure never returns a guessed outcome. */
export async function readRegionalJudgeInspectionOperation(db:Db,req:RegionalCalendarCredential,operationId:unknown){
 if(!uuid(operationId))throw invalid();const hint=await readHint(db,req);return db.$transaction(async tx=>{
  const a=await lockOperationStage(tx,req,hint,operationId,true),prior=await operationAudit(tx,operationId);
  if(prior.length===0||prior.length===1&&prior[0].userId!==a.actorId)return {status:'NOT_FOUND' as const,operationId,capability:INSPECTION_CAPABILITY};
  const m=prior[0]?.metadata as {registrationId?:unknown;inspectionId?:unknown;stageId?:unknown;authorityReceiptDigest?:unknown}|null;
  if(prior.length!==1||!id(m?.registrationId)||m.stageId!==a.row.stageId||m.authorityReceiptDigest!==a.row.receiptDigest)throw conflict('REGIONAL_JUDGE_INSPECTION_OPERATION_CONFLICT');
  const r=await lockOperationRegistration(tx,a,m.registrationId),inspection=r.inspection;await operationPrerequisites(tx,r,a.row,a.policy);if(!inspection||(inspection.status!=='PASSED'&&inspection.status!=='FAILED'))throw conflict('REGIONAL_JUDGE_INSPECTION_OPERATION_CONFLICT');
  const input={operationId,registrationId:r.id,status:inspection.status,notes:inspection.notes};if(!receiptMatches(prior,r,input,a))throw conflict('REGIONAL_JUDGE_INSPECTION_OPERATION_CONFLICT');
  return {status:'COMMITTED' as const,operationId,capability:INSPECTION_CAPABILITY,inspection:result(a.row,input,inspection,true)};
 },readOptions).catch(inspectionTransactionConflict);
}

/** Private measurement composition only: no Result, inspection or grant write.
 * Caller must prove its distinct measurement authority before target access. */
export async function lockRegionalMeasurementStage(tx:Tx,req:RegionalCalendarCredential,hint:{actorId:string;stageId:string},operationId:string|null,read=false){
 await setInspectionLockTimeout(tx);await tx.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;await lockEntryFeeIdentityRead(tx);if(read)await tryJudgeReadConcurrency(tx,hint.actorId);
 if(operationId!==null)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'country-judge-v2-measurement-operation:'+operationId}))`;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bassrace-import:'+hint.stageId}))`;await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${hint.stageId}))`;await lockCatalogAdmission(tx);
 return requireJudgeInspectionOperationAuthority(tx,req,hint.stageId);
}
export async function readLockedMeasurementTarget(tx:Tx,authority:Authority,registrationId:string,registrationClassId:string){
 const stage=authority.row;
 const hint=await tx.$queryRaw<{classId:string}[]>`SELECT rc."classId" FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=${registrationClassId} AND r.id=${registrationId} AND r."stageId"=${stage.stageId}`;
 if(hint.length!==1||!id(hint[0].classId))throw notFound();
 // Shared all-time series/class record namespace before registration/inspection
 // row locks. Private measurements never update this pair.
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-record:'+stage.seriesCode}),hashtext(${hint[0].classId}))`;
 const {r,operationId}=await requirePassedMeasurementRegistration(tx,authority,registrationId);
 const target=await tx.$queryRaw<{registrationClassId:string;classId:string;numberId:string;unit:string;classCode:string;className:string;directionName:string}[]>`SELECT rc.id AS "registrationClassId",cl.id AS "classId",rn.id AS "numberId",cl.unit::text AS unit,cl.code AS "classCode",cl.name AS "className",d.name AS "directionName" FROM "RegistrationClass" rc JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=rc."registrationId" AND rn."stageId"=${stage.stageId} JOIN "Class" cl ON cl.id=rc."classId" JOIN "Direction" d ON d.id=cl."directionId" JOIN "StageClass" sc ON sc."stageId"=${stage.stageId} AND sc."classId"=cl.id WHERE rc.id=${registrationClassId} AND rc."registrationId"=${r.id} AND cl.id=${hint[0].classId} AND cl."isActive" AND d."isActive" AND sc."isActive" FOR UPDATE OF rc,rn NOWAIT`;
 if(target.length!==1||!r.classes.some(c=>c.id===target[0].registrationClassId&&c.classId===target[0].classId&&c.numberId===target[0].numberId)||!['DB','MPS'].includes(target[0].unit)||await tx.regionalJudgeMeasurementCandidate.count({where:{registrationClassId}})!==0||await tx.result.count({where:{registrationClassId}})!==0||await tx.registrationClassInspection.count({where:{registrationClassId}})!==0)throw conflict('REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED');
 return {...target[0],registrationId:r.id,subjectUserId:r.participant.user!.id,participantId:r.participantId,inspectionId:r.inspection!.id,inspectionOperationId:operationId,stageId:stage.stageId,countryCode:stage.countryCode,seriesCode:stage.seriesCode};
}

async function requirePassedMeasurementRegistration(tx:Tx,authority:Authority,registrationId:string){const stage=authority.row;
 const r=await lockOperationRegistration(tx,authority,registrationId);await operationPrerequisites(tx,r,stage,authority.policy);
 if(r.stageInspection||r.participantStageInspectionId||!r.inspection||r.inspection.status!=='PASSED'||r.inspection.checkedByUserId!==authority.actorId||r.inspection.createdByUserId!==authority.actorId||!r.teamAffiliationCapturedAt||!r.participant.user||await tx.auditLog.findFirst({where:{entity:'Stage',entityId:stage.stageId,action:'STAGE_RESULTS_PUBLISHED'},select:{id:true}}))throw conflict('REGIONAL_JUDGE_MEASUREMENT_INSPECTION_REQUIRED');
 const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Inspection" WHERE id=${r.inspection.id} AND "registrationId"=${r.id} AND status='PASSED' AND "checkedByUserId"=${authority.actorId} AND "createdByUserId"=${authority.actorId} AND notes IS NOT DISTINCT FROM ${r.inspection.notes}::text FOR SHARE NOWAIT`;
 if(locked.length!==1)throw conflict('REGIONAL_JUDGE_MEASUREMENT_INSPECTION_REQUIRED');
 const audit=await tx.$queryRaw<OperationAudit[]>`SELECT "userId","entityId",metadata FROM "AuditLog" WHERE action='COUNTRY_JUDGE_V2_VEHICLE_INSPECTION_CREATED' AND "entityId"=${r.inspection.id} LIMIT 2`;
 const operationId=(audit[0]?.metadata as {operationId?:unknown}|null)?.operationId;
 if(!uuid(operationId)||!receiptMatches(audit,r,{operationId,registrationId:r.id,status:'PASSED',notes:r.inspection.notes},authority))throw conflict('REGIONAL_JUDGE_MEASUREMENT_INSPECTION_REQUIRED');
 return {r,operationId};
}

/** Exact sticker only, stage derived from fresh actor authority. No record pair
 * writes and no broad registration/participant access. */
export async function readLockedMeasurementSticker(tx:Tx,authority:Authority,number:number){
 const stage=authority.row,rows=await tx.$queryRaw<{id:string;registrationId:string;number:number}[]>`SELECT rn.id,rn."registrationId",rn.number FROM "RegistrationNumber" rn JOIN "Registration" r ON r.id=rn."registrationId" AND r."stageId"=rn."stageId" WHERE rn."stageId"=${stage.stageId} AND rn.number=${number} AND r.status='ACTIVE' LIMIT 2`;
 if(rows.length!==1||rows[0].number!==number||!id(rows[0].registrationId)||!id(rows[0].id))throw notFound();
 const {r,operationId}=await requirePassedMeasurementRegistration(tx,authority,rows[0].registrationId);
 if(!r.numbers.some(n=>n.id===rows[0].id&&n.number===number))throw notFound();
 const classes=await tx.$queryRaw<{registrationClassId:string;classId:string;numberId:string;unit:string;classCode:string;className:string;directionName:string;blocked:boolean}[]>`SELECT rc.id AS "registrationClassId",cl.id AS "classId",rn.id AS "numberId",cl.unit::text AS unit,cl.code AS "classCode",cl.name AS "className",d.name AS "directionName",(EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementCandidate" v1 WHERE v1."registrationClassId"=rc.id) OR EXISTS(SELECT 1 FROM "Result" score WHERE score."registrationClassId"=rc.id) OR EXISTS(SELECT 1 FROM "RegistrationClassInspection" ci WHERE ci."registrationClassId"=rc.id)) AS blocked FROM "RegistrationClass" rc JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."stageId"=${stage.stageId} AND rn."registrationId"=rc."registrationId" JOIN "Class" cl ON cl.id=rc."classId" JOIN "Direction" d ON d.id=cl."directionId" JOIN "StageClass" sc ON sc."stageId"=${stage.stageId} AND sc."classId"=cl.id WHERE rc."registrationId"=${r.id} AND rn.id=${rows[0].id} AND cl."isActive" AND d."isActive" AND sc."isActive" ORDER BY rc.id LIMIT 17`;
 if(classes.length>16||classes.some(c=>!r.classes.some(x=>x.id===c.registrationClassId&&x.classId===c.classId&&x.numberId===c.numberId)))throw conflict('REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED');
 return {registrationId:r.id,stageId:stage.stageId,classes:classes.map(c=>({...c,registrationId:r.id,subjectUserId:r.participant.user!.id,participantId:r.participantId,inspectionId:r.inspection!.id,inspectionOperationId:operationId,stageId:stage.stageId,countryCode:stage.countryCode,seriesCode:stage.seriesCode}))};
}
