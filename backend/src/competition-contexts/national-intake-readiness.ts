import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,HttpException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {assertCentralLegacyAuthority,isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {currentProtocolConsentVersion,requiresProtocolRepresentative} from '../auth/protocol-consent-document';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {entryFeeCentralReady} from '../entry-fees/entry-fee-readiness';
import {isoCurrencyExponent} from '../entry-fees/iso-currency-exponent';
import {assertEntryFeeVenueReady} from '../entry-fees/venue-fee-readiness';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {currentRegistrationFeeQuote} from '../registrations/entry-fee-registration';
import {configurationStillPending,pendingEquipmentClassProjection} from '../registrations/pending-configuration';
import {isBassRaceStageClass,MAX_REGISTRATION_CLASS_IDS,planRegistrationClassNumbers} from '../registrations/registration-class-numbering';
import {draftCountryCode} from './draft-catalog-validation';
import {assertFreshRegionalStaffCredential,readRegionalStaffCredential} from './regional-staff-active-read';

export const NATIONAL_INTAKE_PREVIEW_GATE='USD_NATIONAL_INTAKE_PREVIEW';
export const NATIONAL_INTAKE_PREVIEW_GATE_VALUE='national-intake-readiness-v1';
export const NATIONAL_INTAKE_PREVIEW_RELEASE='USD_NATIONAL_INTAKE_PREVIEW_RELEASE_SHA';
const flags={snapshotOnly:true as const,registrationAuthorized:false as const,numberReservationAuthorized:false as const,paymentAuthorized:false as const,staffAuthorityGranted:false as const,legalAcceptanceCaptured:false as const};
const invalid=()=>new BadRequestException('Укажите точный этап, существующего участника, автомобиль и классы');
const missing=()=>new NotFoundException('Цель проверки недоступна');
const denied=()=>new ForbiddenException('Проверка доступна только центральному администратору');
const stale=()=>new ConflictException('Данные проверки изменились. Повторите проверку.');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&v.trim()===v;
const version=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.@:-]{1,160}$/.test(v);
const date=(v:unknown):v is Date=>v instanceof Date&&Number.isFinite(v.getTime());
const nonblank=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const country=(v:unknown):v is string=>{try{return typeof v==='string'&&v!=='RU'&&draftCountryCode(v)===v;}catch{return false;}};
const series=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&v!=='INT'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
function exact(value:unknown,keys:readonly string[]){if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;const p=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)||!p[k].enumerable||!Object.hasOwn(p[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,p[k].value]));}
export function readNationalIntakeInput(value:unknown){const p=exact(value,['stageId','participantId','carId','classIds']);if(!p||!id(p.stageId)||!id(p.participantId)||!id(p.carId)||!Array.isArray(p.classIds)||isProxy(p.classIds)||p.classIds.length<1||p.classIds.length>MAX_REGISTRATION_CLASS_IDS)throw invalid();const ds=Object.getOwnPropertyDescriptors(p.classIds);const list=Array.from({length:p.classIds.length},(_,i)=>ds[String(i)]);if(Reflect.ownKeys(ds).length!==p.classIds.length+1||list.some(d=>!d||!d.enumerable||!Object.hasOwn(d,'value')||!id(d.value)))throw invalid();const classIds=list.map(d=>d.value as string);if(new Set(classIds).size!==classIds.length)throw invalid();return {stageId:p.stageId,participantId:p.participantId,carId:p.carId,classIds};}
export type IntakePolicy={countryCode:string;seriesCode:string;legalVersion:string;protocolVersion:string;rulesRevision:string;legalEvidenceDigest:string};
/** Separate image-owned legal evidence, not the inspection policy or caller-supplied consent. */
export function readNationalIntakePolicy(raw:unknown,revision:string):IntakePolicy[]|null{const doc=exact(raw,['releaseRevision','countries']);if(!doc||!/^[a-f0-9]{40}$/.test(revision)||doc.releaseRevision!==revision||!Array.isArray(doc.countries)||doc.countries.length<1||doc.countries.length>100)return null;const rows:IntakePolicy[]=[];for(const value of doc.countries){const p=exact(value,['countryCode','seriesCode','legalVersion','protocolVersion','rulesRevision','legalEvidenceDigest']);if(!p||!country(p.countryCode)||!series(p.seriesCode)||!version(p.legalVersion)||!version(p.protocolVersion)||!version(p.rulesRevision)||typeof p.legalEvidenceDigest!=='string'||!/^[a-f0-9]{64}$/.test(p.legalEvidenceDigest)||rows.some(r=>r.countryCode===p.countryCode||r.seriesCode===p.seriesCode))return null;rows.push(p as IntakePolicy);}return rows;}
function releaseGate(){if(process.env.USD_VENUE_LAN_MODE==='true')throw denied();const revision=readReleaseInfo().revision;if(process.env[NATIONAL_INTAKE_PREVIEW_GATE]!==NATIONAL_INTAKE_PREVIEW_GATE_VALUE||!/^[a-f0-9]{40}$/.test(revision)||process.env[NATIONAL_INTAKE_PREVIEW_RELEASE]!==revision)throw new ServiceUnavailableException({code:'NATIONAL_INTAKE_PREVIEW_DISABLED',message:'Проверка региональной регистрации отключена'});return revision;}
export function currentPolicy(revision:string,countryCode:string,seriesCode:string){try{const raw=readFileSync(resolve(process.cwd(),'usd-national-intake-preview-policy.json'),'utf8');if(raw.length>65536)return null;return readNationalIntakePolicy(JSON.parse(raw),revision)?.find(r=>r.countryCode===countryCode&&r.seriesCode===seriesCode)??null;}catch{return null;}}
type Db=Pick<PrismaService,'$transaction'>;type Credential=Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
type Blocker='STAGE_NOT_OPEN_FOR_INTAKE'|'REGISTRY_CURRENCY_UNAVAILABLE'|'LEGAL_COUNTRY_POLICY_MISSING'|'LEGAL_DOCUMENTS_MISMATCH'|'LEGAL_CURRENT_CONSENT_REQUIRED'|'PARTICIPANT_MERGED'|'CAR_INACTIVE'|'ACTIVE_SANCTION'|'PRIOR_CONFIGURATION_REQUIRED'|'PRIOR_CONFIGURATION_HISTORY_LIMIT'|'CLASS_UNAVAILABLE'|'CLASS_NUMBER_PLAN_INVALID'|'CLASS_LIMIT_REACHED'|'ALREADY_REGISTERED'|'REREGISTRATION_UNSUPPORTED'|'NUMBER_LINEAGE_HOLD'|'SHARED_INSPECTION_FAILED'|'OFFLINE_RECONCILIATION_REQUIRED'|'FEE_RUNTIME_DISABLED'|'FEE_TARIFF_UNAVAILABLE'|'FEE_HISTORY_REVIEW_REQUIRED';
const stageScope=(stageId:string,countryCode:string,seriesCode:string)=>({id:stageId,hostCountryCode:countryCode,season:{seriesCode}});
async function withNationalSnapshot<T>(db:Db,req:Credential,run:(tx:Prisma.TransactionClient,revision:string,actorId:string)=>Promise<T>){
 const revision=releaseGate(),cred=readRegionalStaffCredential(req);
 if(cred.user.role!=='ADMIN'||cred.user.sportAuthorityMode!=='LEGACY_RU'||cred.user.customRoleId)throw denied();assertCentralLegacyAuthority(cred.user.sub);
 // The only row locks are actual central-admin identity/session; data reads use
 // one REPEATABLE READ snapshot. No stage mutex/number allocation/write, so
 // result is evidence, not a reservation or live acceptance promise.
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='2000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='3000ms'`;
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${cred.user.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT`;
  if(admin.length!==1||admin[0].id!==cred.user.sub)throw denied();await assertFreshRegionalStaffCredential(tx,cred);if(releaseGate()!==revision)throw stale();
  return run(tx,revision,cred.user.sub);
 },{isolationLevel:'RepeatableRead',maxWait:2000,timeout:10000});}catch(e){if(isLegacyRawLockConflict(e)||isPrismaWriteConflict(e))throw stale();throw e;}
}
export async function loadNationalStage(tx:Prisma.TransactionClient,stageId:string){
  const rows=await tx.$queryRaw<{id:string;seasonId:string;seasonStatus:string;seasonActive:boolean;seriesCode:string;hostCountryCode:string;currencyCode:string;currencyExponent:number|null;status:string;resultsPublishedAt:Date|null;rulesSnapshot:unknown}[]>`SELECT st.id,st."seasonId",se.status::text AS "seasonStatus",se."isActive" AS "seasonActive",cs.code AS "seriesCode",c.code AS "hostCountryCode",c."currencyCode",c."currencyExponent",st.status::text AS status,st."resultsPublishedAt",st."rulesSnapshot" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE st.id=${stageId} AND NOT st."isDeleted" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code<>'RU' AND cs.code NOT IN ('RU','INT')`;
  const stage=rows[0];if(rows.length!==1||!stage||stage.id!==stageId||!country(stage.hostCountryCode)||!series(stage.seriesCode))throw missing();
  return stage;
}
type NationalStage=Awaited<ReturnType<typeof loadNationalStage>>;
async function stageOpen(tx:Prisma.TransactionClient,stage:NationalStage){return stage.status==='PUBLISHED'&&stage.seasonStatus==='ACTIVE'&&stage.seasonActive===true&&stage.resultsPublishedAt===null&&!await tx.auditLog.findFirst({where:{action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stage.id},select:{id:true}});}
export const consentOwnerSelect={isActive:true,emailVerifiedAt:true,privacyConsentAt:true,privacyConsentVersion:true,termsAcceptedAt:true,termsVersion:true,protocolConsentAt:true,protocolConsentVersion:true,protocolConsentRevokedAt:true} as const satisfies Prisma.UserSelect;
type ConsentOwner=Prisma.UserGetPayload<{select:typeof consentOwnerSelect}>;
export async function documentsReady(tx:Prisma.TransactionClient,stage:NationalStage,policy:IntakePolicy){const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true,registration:true,contacts:true,footer:true}});const legal=settings?.legal as Record<string,unknown>|null,reg=settings?.registration as {rulesDocument?:{published?:{id?:unknown;blocks?:unknown[]}}}|null,contacts=settings?.contacts as {email?:unknown}|null,footer=settings?.footer as {email?:unknown}|null,rules=stage.rulesSnapshot as {revisionId?:unknown;blocks?:unknown[]}|null;
 return !!legal&&legal.legalApproved===true&&legal.legalVersion===policy.legalVersion&&nonblank(legal.ipName)&&nonblank(legal.privacyText)&&nonblank(legal.consentText)&&nonblank(legal.termsText)&&nonblank(contacts?.email??footer?.email)&&currentProtocolConsentVersion(legal)===policy.protocolVersion&&reg?.rulesDocument?.published?.id===policy.rulesRevision&&Array.isArray(reg.rulesDocument.published.blocks)&&reg.rulesDocument.published.blocks.length>0&&rules?.revisionId===policy.rulesRevision&&Array.isArray(rules.blocks)&&rules.blocks.length>0;}
export function consentReady(owner:ConsentOwner|null,birthDate:unknown,policy:IntakePolicy){return !!owner&&owner.isActive===true&&date(owner.emailVerifiedAt)&&date(owner.privacyConsentAt)&&owner.privacyConsentVersion==='privacy-v'+policy.legalVersion&&date(owner.termsAcceptedAt)&&owner.termsVersion==='terms-v'+policy.legalVersion&&date(owner.protocolConsentAt)&&owner.protocolConsentVersion==='protocol-v'+policy.protocolVersion&&owner.protocolConsentRevokedAt===null&&date(birthDate)&&!requiresProtocolRepresentative(birthDate);}
export function readNationalIntakeReadiness(db:Db,req:Credential,raw:unknown){
 const input=readNationalIntakeInput(raw);
 return withNationalSnapshot(db,req,async(tx,revision)=>{
  const stage=await loadNationalStage(tx,input.stageId);
  const person=await tx.participant.findUnique({where:{id:input.participantId},select:{id:true,birthDate:true,mergeAsSource:{select:{targetId:true}},user:{select:consentOwnerSelect}}});
  const car=await tx.car.findUnique({where:{id:input.carId},select:{id:true,participantId:true,isActive:true}});
  if(!person||person.id!==input.participantId||!car||car.id!==input.carId||car.participantId!==person.id)throw missing();
  const blockers=new Set<Blocker>();
  if(!await stageOpen(tx,stage))blockers.add('STAGE_NOT_OPEN_FOR_INTAKE');
  const currencyValid=stage.currencyExponent!==null&&isoCurrencyExponent(stage.currencyCode)===stage.currencyExponent;if(!currencyValid)blockers.add('REGISTRY_CURRENCY_UNAVAILABLE');
  if(person.mergeAsSource)blockers.add('PARTICIPANT_MERGED');if(!car.isActive)blockers.add('CAR_INACTIVE');
  const policy=currentPolicy(revision,stage.hostCountryCode,stage.seriesCode);if(!policy)blockers.add('LEGAL_COUNTRY_POLICY_MISSING');
  if(policy){if(!await documentsReady(tx,stage,policy))blockers.add('LEGAL_DOCUMENTS_MISMATCH');if(!consentReady(person.user,person.birthDate,policy))blockers.add('LEGAL_CURRENT_CONSENT_REQUIRED');}
  if(await tx.disqualification.findFirst({where:{participantId:person.id,status:'ACTIVE',OR:[{scope:'FORMAT'},{scope:'SEASON',seasonId:stage.seasonId},{scope:'STAGE',stageId:stage.id}]},select:{id:true}}))blockers.add('ACTIVE_SANCTION');
  const prior=await tx.registration.findMany({where:{participantId:person.id,status:'ACTIVE',stageId:{not:stage.id},stage:{isDeleted:false,date:{lt:new Date()},hostCountryCode:stage.hostCountryCode,season:{seriesCode:stage.seriesCode}},configurationSnapshot:{path:['configurationPending'],equals:true}},select:{configurationSnapshot:true,classes:pendingEquipmentClassProjection},orderBy:{id:'asc'},take:129});
  if(prior.length>128)blockers.add('PRIOR_CONFIGURATION_HISTORY_LIMIT');else if(prior.some(r=>configurationStillPending(r.configurationSnapshot,r.classes)))blockers.add('PRIOR_CONFIGURATION_REQUIRED');
  const catalog=await tx.stageClass.findMany({where:{stageId:stage.id,stage:stageScope(stage.id,stage.hostCountryCode,stage.seriesCode),classId:{in:input.classIds},isActive:true,class:{isActive:true,direction:{isActive:true}}},select:{classId:true,participantLimit:true,class:{select:{directionId:true,name:true,code:true,direction:{select:{name:true}}}}}});
  let numberPlan:ReturnType<typeof planRegistrationClassNumbers>|null=null;
  if(catalog.length!==input.classIds.length||new Set(catalog.map(r=>r.classId)).size!==input.classIds.length)blockers.add('CLASS_UNAVAILABLE');else{
   const dirs=catalog.filter(r=>!isBassRaceStageClass(r.class.name,r.class.direction.name)).map(r=>r.class.directionId);
   try{if(new Set(dirs).size!==dirs.length)throw Error('duplicate direction');numberPlan=planRegistrationClassNumbers(input.classIds,catalog);}catch{blockers.add('CLASS_NUMBER_PLAN_INVALID');}
   const counts=await tx.registrationClass.groupBy({by:['classId'],where:{classId:{in:input.classIds},registration:{stageId:stage.id,status:'ACTIVE',stage:stageScope(stage.id,stage.hostCountryCode,stage.seriesCode)}},_count:{_all:true}});const byClass=new Map(counts.map(r=>[r.classId,r._count._all]));if(catalog.some(r=>r.participantLimit!==null&&(!Number.isSafeInteger(r.participantLimit)||r.participantLimit<1||(byClass.get(r.classId)??0)>=r.participantLimit)))blockers.add('CLASS_LIMIT_REACHED');
  }
  const existing=await tx.registration.findUnique({where:{stageId_carId:{stageId:stage.id,carId:car.id}},select:{status:true}});if(existing)blockers.add(existing.status==='ACTIVE'?'ALREADY_REGISTERED':'REREGISTRATION_UNSUPPORTED');
  const shared=await tx.participantStageInspection.findUnique({where:{participantId_stageId:{participantId:person.id,stageId:stage.id}},select:{status:true}});if(shared?.status==='FAILED')blockers.add('SHARED_INSPECTION_FAILED');
  const [lineage]=await tx.$queryRaw<{bad:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Registration" r WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' AND (r."participantNumber"<=0 OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id) OR (SELECT count(*) FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."isPrimary")<>1 OR NOT EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."stageId"=r."stageId" AND n."isPrimary" AND n.number=r."participantNumber"))) OR EXISTS(SELECT 1 FROM "RegistrationNumber" n JOIN "Registration" r ON r.id=n."registrationId" WHERE (n."stageId"=${stage.id} OR r."stageId"=${stage.id}) AND (n."stageId"<>r."stageId" OR (r.status='ACTIVE' AND (n.number<=0 OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."numberId"=n.id AND rc."registrationId"=r.id))))) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' AND (n."registrationId"<>r.id OR n."stageId"<>r."stageId")) AS bad`;
  if(lineage?.bad!==false)blockers.add('NUMBER_LINEAGE_HOLD');
  // Existing signed venue journal or fee history is not repaired or ignored.
  const [offline]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" g WHERE g."stageId"=${stage.id} AND (g."acceptedAt" IS NULL OR g."lastJournalHash" IS NULL OR g."lastJournalHash" !~ '^[a-f0-9]{64}$') AND NOT (g."revokedAt" IS NOT NULL AND g."acceptedAt" IS NULL AND g."lastJournalHash" IS NULL AND g."venueFingerprint" IS NULL AND g."venuePublicKeyPem" IS NULL AND EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.action='VENUE_UNUSED_GRANT_CLOSED' AND a.entity='VenueSyncAuthorization' AND a."entityId"=g.id AND a.metadata->>'stageId'=g."stageId" AND a.metadata->'noLocalDataConfirmed'='true'::jsonb))) OR EXISTS(SELECT 1 FROM "VenueReturnReview" r JOIN "VenueSyncAuthorization" g ON g.id=r."authorizationId" WHERE (r."stageId"=${stage.id} OR g."stageId"=${stage.id}) AND r.status<>'APPLIED') AS blocked`;
  if(offline?.blocked!==false)blockers.add('OFFLINE_RECONCILIATION_REQUIRED');
  if(await tx.entryFeeParticipationCycle.findFirst({where:{stageId:stage.id},select:{id:true}}))blockers.add('FEE_HISTORY_REVIEW_REQUIRED');
  const feeGate=entryFeeCentralReady();if(!feeGate)blockers.add('FEE_RUNTIME_DISABLED');
  let diagnosticAmount:null|{currencyCode:string;currencyExponent:number;totalMinor:string;lines:{kind:string;quantity:number;unitMinor:string;totalMinor:string}[]}=null;
  if(feeGate&&blockers.size===0&&currencyValid&&stage.currencyExponent!==null){try{await assertEntryFeeVenueReady(tx,stage.id);const q=await currentRegistrationFeeQuote(tx,{id:stage.id,seasonId:stage.seasonId,seasonStatus:stage.seasonStatus,seriesCode:stage.seriesCode,hostCountryCode:stage.hostCountryCode,currency:{code:stage.currencyCode,exponent:stage.currencyExponent}},car.id,input.classIds,catalog.map(r=>r.classId));diagnosticAmount={currencyCode:q.currency.code,currencyExponent:q.currency.exponent,totalMinor:String(q.totalMinor),lines:q.lines.map(l=>({kind:l.kind,quantity:l.quantity,unitMinor:String(l.unitMinor),totalMinor:String(l.totalMinor)}))};}catch(e){if(e instanceof ConflictException)blockers.add('FEE_TARIFF_UNAVAILABLE');else throw e;}}
  return {status:blockers.size?'HOLD' as const:'EVIDENCE_READY' as const,stageId:stage.id,seasonId:stage.seasonId,countryCode:stage.hostCountryCode,seriesCode:stage.seriesCode,selectedClassCount:input.classIds.length,numberPlan:numberPlan?{primaryClassCount:numberPlan.primaryClassCount,requiredNumberCount:numberPlan.requiredNumberCount}:null,diagnosticAmount,blockers:[...blockers],...flags};
 });
}

const lookupInvalid=()=>new BadRequestException('Укажите точный этап, ожидаемую страну и серию и предъявленный USD ID');
const lookupMissing=()=>new NotFoundException('Участник или цель проверки недоступны');
const lookupLegalHold=()=>new ConflictException({code:'NATIONAL_INTAKE_LOOKUP_LEGAL_HOLD',message:'Для поиска по USD ID нужны утверждённые документы страны'});
const lookupLimit=()=>new HttpException({code:'NATIONAL_INTAKE_LOOKUP_LIMIT',message:'Повторите поиск позже или укажите известные идентификаторы'},429);
export function readNationalIntakeLookupInput(value:unknown){const p=exact(value,['stageId','expectedCountryCode','expectedSeriesCode','usdIdToken']);if(!p||!id(p.stageId)||!country(p.expectedCountryCode)||!series(p.expectedSeriesCode)||typeof p.usdIdToken!=='string'||!/^[a-f0-9]{48}$/.test(p.usdIdToken))throw lookupInvalid();return {stageId:p.stageId,expectedCountryCode:p.expectedCountryCode,expectedSeriesCode:p.expectedSeriesCode,usdIdToken:p.usdIdToken};}
/** Local bounded budget plus cross-process concurrent read mutex. The budget
 * stores only a hashed central actor, never the presented locator or person. */
export class NationalIntakeLookupLimiter{
 private readonly buckets=new Map<string,{count:number;until:number}>();private nextCleanup=0;
 constructor(private readonly clock:()=>number=Date.now){}
 consume(actorId:string){const now=this.clock();if(now>=this.nextCleanup||this.buckets.size>=4096){for(const [k,v] of this.buckets)if(v.until<=now)this.buckets.delete(k);this.nextCleanup=now+60000;}const key=createHash('sha256').update('usd-national-intake-lookup-v1:'+actorId).digest('hex');let row=this.buckets.get(key);if(!row||row.until<=now){if(!row&&this.buckets.size>=4096)throw lookupLimit();row={count:0,until:now+60000};this.buckets.set(key,row);}if(row.count>=30)throw lookupLimit();row.count++;}
}
const lookupLimiter=new NationalIntakeLookupLimiter();
function label(value:unknown,max:number){if(typeof value!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(value)||!value.trim()||value.trim().length>max)throw lookupMissing();return value.trim();}
/** An opaque USD ID is a locator, not authentication or consent. Return only
 * canonical current linked adult with exact reviewed legal/consent evidence,
 * and only bounded own active cars / current active stage classes. Never echo
 * or log the token, redirects, expired tokens, plates, contacts or histories. */
export async function readNationalIntakeLookup(db:Db,req:Credential,raw:unknown){
 const input=readNationalIntakeLookupInput(raw);
 try{return await withNationalSnapshot(db,req,async(tx,revision,actorId)=>{
  lookupLimiter.consume(actorId);const concurrent=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-national-intake-lookup-v1'),hashtext(${actorId})) AS locked`;if(concurrent.length!==1||concurrent[0].locked!==true)throw lookupLimit();
  const stage=await loadNationalStage(tx,input.stageId);if(stage.hostCountryCode!==input.expectedCountryCode||stage.seriesCode!==input.expectedSeriesCode||!await stageOpen(tx,stage))throw lookupMissing();
  const legal=currentPolicy(revision,stage.hostCountryCode,stage.seriesCode);if(!legal||!await documentsReady(tx,stage,legal))throw lookupLegalHold();
  const person=await tx.participant.findUnique({where:{usdIdToken:input.usdIdToken},select:{id:true,firstName:true,lastName:true,birthDate:true,mergeAsSource:{select:{targetId:true}},user:{select:consentOwnerSelect}}});
  if(!person||!id(person.id)||person.mergeAsSource||!consentReady(person.user,person.birthDate,legal))throw lookupMissing();
  const cars=await tx.car.findMany({where:{participantId:person.id,isActive:true},select:{id:true,brand:true,model:true},orderBy:[{brand:'asc'},{model:'asc'},{id:'asc'}],take:65});
  const classes=await tx.stageClass.findMany({where:{stageId:stage.id,stage:stageScope(stage.id,stage.hostCountryCode,stage.seriesCode),isActive:true,class:{isActive:true,direction:{isActive:true}}},select:{classId:true,customName:true,participantLimit:true,class:{select:{name:true}}},orderBy:[{sortOrder:'asc'},{classId:'asc'}],take:129});
  if(cars.length>64||classes.length>128||cars.some(r=>!id(r.id))||classes.some(r=>!id(r.classId)))throw lookupLimit();
  const usage=await tx.registrationClass.groupBy({by:['classId'],where:{classId:{in:classes.map(r=>r.classId)},registration:{stageId:stage.id,status:'ACTIVE',stage:stageScope(stage.id,stage.hostCountryCode,stage.seriesCode)}},_count:{_all:true}});const byClass=new Map(usage.map(r=>[r.classId,r._count._all]));
  const options=classes.filter(r=>r.participantLimit===null||Number.isSafeInteger(r.participantLimit)&&r.participantLimit>0&&(byClass.get(r.classId)??0)<r.participantLimit).map(r=>({id:r.classId,name:label(r.customName??r.class.name,160)}));
  const result={stageId:stage.id,seasonId:stage.seasonId,countryCode:stage.hostCountryCode,seriesCode:stage.seriesCode,participant:{id:person.id,displayName:label(person.firstName,80)+' '+label(person.lastName,80)},cars:cars.map(r=>({id:r.id,brand:label(r.brand,120),model:label(r.model,120)})),classes:options,...flags};
  if(JSON.stringify(result).toLowerCase().includes(input.usdIdToken))throw lookupMissing();return result;
 });}catch(e){if(e instanceof HttpException)throw e;/* Do not forward ORM error text; it may include SQL parameters. */throw new ServiceUnavailableException({code:'NATIONAL_INTAKE_LOOKUP_UNAVAILABLE',message:'Поиск недоступен. Повторите позже.'});}
}
