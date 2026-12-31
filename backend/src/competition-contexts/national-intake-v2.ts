import {createCountryNationalAdmissionWitness,readCountryNationalAdmissionWitness} from './country-national-admission-witness';
import {createHash,randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';
import {entryFeeCentralReady} from '../entry-fees/entry-fee-readiness';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {assertEntryFeeVenueReady} from '../entry-fees/venue-fee-readiness';
import {entryFeeBalance} from '../entry-fees/entry-fee-balance';
import {isoCurrencyExponent} from '../entry-fees/iso-currency-exponent';
import {currentRegistrationFeeQuote,freezeRegistrationFee,serializeFeeQuote} from '../registrations/entry-fee-registration';
import {configurationStillPending,pendingEquipmentClassProjection} from '../registrations/pending-configuration';
import {isBassRaceStageClass,MAX_REGISTRATION_CLASS_IDS,planRegistrationClassNumbers} from '../registrations/registration-class-numbering';
import {missingEquipmentRequirement} from '../registrations/equipment-admission';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {consentOwnerSelect,consentReady,currentPolicy,documentsReady,loadNationalStage,NationalIntakeLookupLimiter} from './national-intake-readiness';
import {assertFreshRegionalStaffCredential,readRegionalStaffCredential} from './regional-staff-active-read';
import {assertCountryStageIntakeOpen,assertCountryStageIntakeConfigured} from './country-partner-stage-registration-proof';
type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
const invalid=()=>new BadRequestException('Укажите точные данные регистрации или оплаты');
const unavailable=()=>new ServiceUnavailableException('Региональная регистрация отключена');
const stale=()=>new ConflictException('Данные регистрации или оплаты изменились. Обновите страницу.');
const missing=()=>new NotFoundException('Цель регистрации недоступна');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const baseKeys=['stageId','participantId','carId','classIds','configurationVersionId'];
type QuoteInput={stageId:string;participantId:string;carId:string;classIds:string[];configurationVersionId:string};
type RegisterInput=QuoteInput&{operationId:string;quoteDigest:string;rulesAccepted:true};
type DetailsInput={stageId:string;registrationId:string};
type PaymentInput=DetailsInput&{operationId:string;assessmentRevision:number;quoteDigest:string;tender:'CASH'|'BANK_TRANSFER';amountMinor:string;confirmed:true};
function exact(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.getPrototypeOf(raw)!==Object.prototype)throw invalid();const r=raw as Record<string,unknown>;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))throw invalid();return r;}
export function readNationalIntakeV2Quote(raw:unknown,register=false):QuoteInput|RegisterInput{
 const r=exact(raw,register?[...baseKeys,'operationId','quoteDigest','rulesAccepted']:baseKeys);
 if(!id(r.stageId)||!id(r.participantId)||!id(r.carId)||!id(r.configurationVersionId)||!Array.isArray(r.classIds)||r.classIds.length<1||r.classIds.length>MAX_REGISTRATION_CLASS_IDS||r.classIds.some(x=>!id(x))||new Set(r.classIds).size!==r.classIds.length)throw invalid();
 if(register&&(!uuid(r.operationId)||!digest(r.quoteDigest)||r.rulesAccepted!==true))throw invalid();
 return {...r,classIds:[...r.classIds]} as QuoteInput|RegisterInput;
}
export function readNationalIntakeV2Payment(raw:unknown):PaymentInput{
 const r=exact(raw,['stageId','registrationId','operationId','assessmentRevision','quoteDigest','tender','amountMinor','confirmed']);
 if(!id(r.stageId)||!id(r.registrationId)||!uuid(r.operationId)||!Number.isInteger(r.assessmentRevision)||Number(r.assessmentRevision)<1||Number(r.assessmentRevision)>2147483647||!digest(r.quoteDigest)||(r.tender!=='CASH'&&r.tender!=='BANK_TRANSFER')||typeof r.amountMinor!=='string'||!/^[1-9][0-9]{0,15}$/.test(r.amountMinor)||BigInt(r.amountMinor)>BigInt(Number.MAX_SAFE_INTEGER)||r.confirmed!==true)throw invalid();
 return r as PaymentInput;
}
export function requireNationalIntakeV2Revision(){
 const revision=readReleaseInfo().revision;
 if(!entryFeeCentralReady()||process.env.USD_NATIONAL_INTAKE_V2!=='national-intake-v2'||!/^[a-f0-9]{40}$/.test(revision)||process.env.USD_NATIONAL_INTAKE_V2_RELEASE_SHA!==revision)throw unavailable();
 return revision;
}
type Stage=Awaited<ReturnType<typeof loadNationalStage>>;
type IntakeScope=Pick<CountryPartnerAdminScope,'actorId'|'operationId'|'receiptDigest'>;
type IntakeSource='ON_SITE'|'PRE_REGISTRATION';
async function scoped<T>(db:Db,req:CountryPartnerAdminCredential,stageId:string,run:(tx:Tx,scope:IntakeScope,stage:Stage,revision:string)=>Promise<T>,receiptOperationId?:string,selfParticipantId?:string){
 const revision=requireNationalIntakeV2Revision();if(!id(stageId))throw invalid();
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);
  if(receiptOperationId)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_RECEIPT_OPERATION'),hashtext(${receiptOperationId}))`;
  let partner:CountryPartnerAdminScope|null=null,scope:IntakeScope;
  if(selfParticipantId){
   const cred=readRegionalStaffCredential(req);
   if(cred.user.role!=='PARTICIPANT'||cred.user.customRoleId||req.user.participantId!==selfParticipantId)throw new ForbiddenException('Требуется собственный профиль');
   const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${cred.user.sub} AND "participantId"=${selfParticipantId} AND role='PARTICIPANT' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
   if(rows.length!==1)throw missing();await assertFreshRegionalStaffCredential(tx,cred);
   scope={actorId:cred.user.sub,operationId:'SELF',receiptDigest:hash(['self',cred.user.sub,selfParticipantId])};
  }else{partner=await beginCountryPartnerAdminWrite(tx,req);scope=partner;}
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;await lockCatalogAdmission(tx);
  const locked=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE st.id=${stageId} AND c.code<>'RU' AND cs.code NOT IN ('RU','INT') AND (${partner?.countryCode??null}::text IS NULL OR c.code=${partner?.countryCode??null}) AND (${partner?.seriesCode??null}::text IS NULL OR cs.code=${partner?.seriesCode??null}) AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND NOT st."isDeleted" FOR UPDATE OF st FOR SHARE OF s, cs, c`;
  if(locked.length!==1)throw missing();
  if(partner)await assertCurrentCountryPartnerAdmin(tx,partner);else await assertFreshRegionalStaffCredential(tx,readRegionalStaffCredential(req));if(requireNationalIntakeV2Revision()!==revision)throw stale();
  const stage=await loadNationalStage(tx,stageId);
  if(partner&&(stage.hostCountryCode!==partner.countryCode||stage.seriesCode!==partner.seriesCode))throw missing();
  if(stage.status!=='PUBLISHED'||stage.seasonStatus!=='ACTIVE'||!stage.seasonActive||stage.resultsPublishedAt!==null||await tx.auditLog.findFirst({where:{action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stageId},select:{id:true}}))throw stale();
  await assertEntryFeeVenueReady(tx,stageId);
  return run(tx,scope,stage,revision);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}
const responseScope=(stage:Stage)=>({stageId:stage.id,countryCode:stage.hostCountryCode,seriesCode:stage.seriesCode});
async function policy(tx:Tx,stage:Stage,revision:string){
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 const p=currentPolicy(revision,stage.hostCountryCode,stage.seriesCode);
 if(!p||!await documentsReady(tx,stage,p))throw new ConflictException('Для страны не утверждены правила и юридические документы');
 const [proof]=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" o JOIN "SiteSettings" s ON s.id='default' WHERE o."stageId"=${stage.id} AND o.action='OPEN' AND o."legalEvidenceDigest"=${p.legalEvidenceDigest} AND o."rulesSnapshot"->'blocks'=s.registration->'rulesDocument'->'published'->'blocks') AS safe`;if(proof?.safe!==true)throw stale();return p;
}
async function person(tx:Tx,stage:Stage,revision:string,participantId:string){
 const p=await policy(tx,stage,revision);
 await tx.$queryRaw`SELECT id FROM "Participant" WHERE id=${participantId} FOR UPDATE NOWAIT`;
 await tx.$queryRaw`SELECT id FROM "User" WHERE "participantId"=${participantId} FOR SHARE`;
 const participant=await tx.participant.findUnique({where:{id:participantId},select:{id:true,firstName:true,lastName:true,birthDate:true,mergeAsSource:{select:{targetId:true}},user:{select:{id:true,...consentOwnerSelect}}}});
 if(!participant||participant.mergeAsSource||!participant.user||!consentReady(participant.user,participant.birthDate,p))throw missing();
 if(await tx.disqualification.findFirst({where:{participantId,status:'ACTIVE',OR:[{scope:'FORMAT'},{scope:'SEASON',seasonId:stage.seasonId},{scope:'STAGE',stageId:stage.id}]},select:{id:true}}))throw new ForbiddenException('Участник не допущен к этапу');
 return {participant,consent:participant.user,p};
}
async function catalog(tx:Tx,stage:Stage,classIds?:string[]){
 const rows=await tx.stageClass.findMany({where:{stageId:stage.id,isActive:true,...(classIds?{classId:{in:classIds}}:{}),class:{isActive:true,direction:{isActive:true}}},select:{classId:true,customName:true,participantLimit:true,class:{select:{name:true,code:true,directionId:true,direction:{select:{name:true}}}}},orderBy:[{sortOrder:'asc'},{classId:'asc'}],take:129});
 if(rows.length>128||classIds&&rows.length!==classIds.length)throw stale();
 const usage=await tx.registrationClass.groupBy({by:['classId'],where:{classId:{in:rows.map(r=>r.classId)},registration:{stageId:stage.id,status:'ACTIVE'}},_count:{_all:true}});
 const counts=new Map(usage.map(r=>[r.classId,r._count._all]));return rows.filter(r=>r.participantLimit===null||Number.isSafeInteger(r.participantLimit)&&r.participantLimit>0&&(counts.get(r.classId)??0)<r.participantLimit);
}
const configInclude={configuration:true,headUnits:true,audioComponents:true,amplifiers:{include:{componentLinks:true}},batteries:true,generators:true} as const;
async function prepare(tx:Tx,stage:Stage,revision:string,input:QuoteInput,source:IntakeSource){
 await assertCountryStageIntakeOpen(tx,stage.id);
 const [today]=await tx.$queryRaw<{onSite:boolean;preRegistration:boolean}[]>`SELECT "eventTimeZone" IS NOT NULL AND (CURRENT_TIMESTAMP AT TIME ZONE "eventTimeZone")::date=date::date AS "onSite", CURRENT_TIMESTAMP BETWEEN "registrationStartsAt" AND "registrationEndsAt" AS "preRegistration" FROM "Stage" WHERE id=${stage.id}`;if(source==='ON_SITE'?today?.onSite!==true:today?.preRegistration!==true)throw new ConflictException(source==='ON_SITE'?'Регистрация на месте доступна в день этапа':'Предрегистрация вне установленного срока');
 const who=await person(tx,stage,revision,input.participantId);
 const old=await tx.registration.findMany({where:{participantId:input.participantId,status:'ACTIVE',stageId:{not:stage.id},stage:{isDeleted:false,date:{lt:new Date()},hostCountryCode:stage.hostCountryCode,season:{seriesCode:stage.seriesCode}},configurationSnapshot:{path:['configurationPending'],equals:true}},select:{configurationSnapshot:true,classes:pendingEquipmentClassProjection},take:129});
 if(old.length>128||old.some(r=>configurationStillPending(r.configurationSnapshot,r.classes)))throw new ConflictException('Заполните конфигурацию предыдущего этапа');
 await tx.$queryRaw`SELECT id FROM "Car" WHERE id=${input.carId} FOR SHARE`;
 const car=await tx.car.findFirst({where:{id:input.carId,participantId:input.participantId,isActive:true},select:{id:true}});
 if(!car)throw missing();
 if(await tx.registration.findUnique({where:{stageId_carId:{stageId:stage.id,carId:car.id}},select:{id:true}}))throw stale();
 const classes=await catalog(tx,stage,input.classIds);if(classes.length!==input.classIds.length)throw stale();
 const dirs=classes.filter(r=>!isBassRaceStageClass(r.class.name,r.class.direction.name)).map(r=>r.class.directionId);if(new Set(dirs).size!==dirs.length)throw invalid();
 let plan:ReturnType<typeof planRegistrationClassNumbers>;try{plan=planRegistrationClassNumbers(input.classIds,classes);}catch{throw invalid();}
 const shared=await tx.participantStageInspection.findUnique({where:{participantId_stageId:{participantId:input.participantId,stageId:stage.id}},select:{id:true,status:true}});if(shared?.status==='FAILED')throw stale();
  const [lineage]=await tx.$queryRaw<{bad:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Registration" r WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' AND (r."participantNumber"<=0 OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id) OR (SELECT count(*) FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."isPrimary")<>1 OR NOT EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."stageId"=r."stageId" AND n."isPrimary" AND n.number=r."participantNumber"))) OR EXISTS(SELECT 1 FROM "RegistrationNumber" n JOIN "Registration" r ON r.id=n."registrationId" WHERE (n."stageId"=${stage.id} OR r."stageId"=${stage.id}) AND (n."stageId"<>r."stageId" OR (r.status='ACTIVE' AND (n.number<=0 OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."numberId"=n.id AND rc."registrationId"=r.id))))) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE r."stageId"=${stage.id} AND r.status='ACTIVE' AND (n."registrationId"<>r.id OR n."stageId"<>r."stageId")) AS bad`;
  if(lineage?.bad!==false)throw new ConflictException('Нарушена история стартовых номеров');

 const configurationRows=await tx.$queryRaw<{id:string}[]>`SELECT v.id FROM "CarConfigurationVersion" v JOIN "CarConfiguration" c ON c.id=v."configurationId" WHERE v.id=${input.configurationVersionId} AND c."carId"=${car.id} AND c."isActive" FOR SHARE OF v,c NOWAIT`;
 if(configurationRows.length!==1||configurationRows[0].id!==input.configurationVersionId)throw missing();
 const config=await tx.carConfigurationVersion.findFirst({where:{id:input.configurationVersionId,configuration:{carId:car.id,isActive:true}},include:configInclude});
 if(!config||config.additionalDescription==='USD_ON_SITE_DRAFT_PENDING')throw missing();
 if(config)for(const c of classes){const error=missingEquipmentRequirement(c.class,config.audioComponents);if(error)throw new BadRequestException(error);}
 if(stage.currencyExponent===null||isoCurrencyExponent(stage.currencyCode)!==stage.currencyExponent)throw stale();
 const quote=await currentRegistrationFeeQuote(tx,{id:stage.id,seasonId:stage.seasonId,seasonStatus:stage.seasonStatus,seriesCode:stage.seriesCode,hostCountryCode:stage.hostCountryCode,currency:{code:stage.currencyCode,exponent:stage.currencyExponent}},car.id,input.classIds,classes.map(r=>r.classId));
 return {who,car,classes,plan,shared,config,quote};
}
export function quoteNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,raw:unknown,self=false){const input=readNationalIntakeV2Quote(raw) as QuoteInput;return scoped(db,req,input.stageId,async(tx,_scope,stage,revision)=>{
 const q=await prepare(tx,stage,revision,input,self?'PRE_REGISTRATION':'ON_SITE'),serialized=serializeFeeQuote(q.quote);return {...responseScope(stage),...input,quoteDigest:q.quote.digest,totalMinor:serialized.totalMinor,currencyCode:q.quote.currency.code,currencyExponent:q.quote.currency.exponent,lines:serialized.lines};},undefined,self?input.participantId:undefined);}
async function findDetails(tx:Tx,stage:Stage,registrationId:string){
 const registration=await tx.registration.findFirst({where:{id:registrationId,stageId:stage.id,status:'ACTIVE'},select:{id:true,participantId:true,stageId:true,carId:true,participantNumber:true,classes:{select:{classId:true}}}});if(!registration)throw missing();
 const witness=await readCountryNationalAdmissionWitness(tx,registrationId);if(!witness?.safe)throw stale();
 const cycles=await tx.entryFeeParticipationCycle.findMany({where:{registrationId,stageId:stage.id,seasonId:stage.seasonId,seriesCode:stage.seriesCode,countryCode:stage.hostCountryCode,carId:registration.carId,state:{status:'ACTIVE'}},include:{state:{include:{currentAssessment:true}}},take:2});
 const cycle=cycles[0],state=cycle?.state,assessment=state?.currentAssessment;
 if(cycles.length!==1||!state||!assessment||state.registrationId!==registrationId||assessment.cycleId!==cycle.id||assessment.revision!==state.currentRevision||assessment.classIds.length!==registration.classes.length||!registration.classes.every(r=>assessment.classIds.includes(r.classId)))throw stale();
 const [sum]=await tx.$queryRaw<{net:string}[]>`SELECT COALESCE(SUM(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0)::text AS net FROM "EntryFeeReceipt" WHERE "cycleId"=${cycle.id}`;
 if(!sum||!/^\d+$/.test(sum.net))throw stale();
 const amounts=entryFeeBalance(assessment.totalMinor,BigInt(sum.net));
 const [day]=await tx.$queryRaw<{today:boolean}[]>`SELECT "eventTimeZone" IS NOT NULL AND (CURRENT_TIMESTAMP AT TIME ZONE "eventTimeZone")::date=date::date AS today FROM "Stage" WHERE id=${stage.id}`;
 return {registration,cycle,state,assessment,amounts,day:day?.today===true};
}
function detailsProjection(stage:Stage,d:Awaited<ReturnType<typeof findDetails>>){return {...responseScope(stage),registrationId:d.registration.id,participantNumber:d.registration.participantNumber,assessmentRevision:d.state.currentRevision,quoteDigest:d.assessment.quoteDigest,totalMinor:d.amounts.assessedMinor,paidMinor:d.amounts.collectedMinor,dueMinor:d.amounts.dueMinor,currencyCode:d.cycle.currencyCode,currencyExponent:d.cycle.currencyExponent,paymentAuthorized:d.day&&d.cycle.currencyCode===stage.currencyCode&&d.cycle.currencyExponent===stage.currencyExponent&&d.amounts.dueMinor!=='0',onlinePaymentAuthorized:false};}
export function registerNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,raw:unknown,self=false){const input=readNationalIntakeV2Quote(raw,true) as RegisterInput;return scoped(db,req,input.stageId,async(tx,scope,stage,revision)=>{
 const requestDigest=hash(['national-intake-v2',scope.actorId,scope.operationId,scope.receiptDigest,input.stageId,input.participantId,input.carId,input.classIds,input.configurationVersionId,input.operationId,input.quoteDigest,input.rulesAccepted]);
 const previous=await tx.registration.findUnique({where:{id:input.operationId},select:{stageId:true,participantId:true,carId:true}});
 if(previous){if(previous.stageId!==stage.id||previous.participantId!==input.participantId||previous.carId!==input.carId)throw stale();const receipt=await readCountryNationalAdmissionWitness(tx,input.operationId);if(!receipt?.safe||receipt.requestDigest!==requestDigest)throw stale();await person(tx,stage,revision,input.participantId);return {...detailsProjection(stage,await findDetails(tx,stage,input.operationId)),replayed:true,...(self?{paymentAuthorized:false}:{})};}
 const source:IntakeSource=self?'PRE_REGISTRATION':'ON_SITE';const data=await prepare(tx,stage,revision,input,source);if(data.quote.digest!==input.quoteDigest)throw stale();
 const config=data.config;
 const used=await tx.registrationNumber.findMany({where:{stageId:stage.id},select:{number:true}}),legacy=await tx.registration.findMany({where:{stageId:stage.id},select:{participantNumber:true}});const occupied=new Set([...used.map(r=>r.number),...legacy.map(r=>r.participantNumber)]),numbers:{id:string;stageId:string;number:number;isPrimary:boolean;registrationId:string}[]=[];
 for(let n=1;numbers.length<data.plan.requiredNumberCount;n++){if(n>2147483647)throw stale();if(!occupied.has(n))numbers.push({id:randomUUID(),stageId:stage.id,number:n,isPrimary:numbers.length===0,registrationId:input.operationId});}
 const now=new Date(),u=data.who.consent;
 await tx.registration.create({data:{id:input.operationId,stageId:stage.id,participantId:input.participantId,carId:input.carId,participantStageInspectionId:data.shared?.id??null,configurationVersionId:config.id,configurationSnapshot:{configurationPending:false,configurationId:config.configurationId,configurationName:config.configuration.name,version:config.version,vibrationIsolation:config.vibrationIsolation,additionalDescription:config.additionalDescription,headUnits:config.headUnits,audioComponents:config.audioComponents,amplifiers:config.amplifiers,batteries:config.batteries,generators:config.generators} as unknown as Prisma.InputJsonValue,participantNumber:numbers[0].number,source,status:'ACTIVE',rulesAcceptedAt:now,rulesVersion:data.who.p.rulesRevision,privacyConsentAt:u.privacyConsentAt,privacyConsentVersion:u.privacyConsentVersion,termsAcceptedAt:u.termsAcceptedAt,termsVersion:u.termsVersion,protocolConsentAt:u.protocolConsentAt,protocolConsentVersion:u.protocolConsentVersion,consentCapturedByUserId:scope.actorId}});
 await tx.registrationNumber.createMany({data:numbers});
 let bass=data.plan.bassOnPrimaryId?0:1;await tx.registrationClass.createMany({data:input.classIds.map(classId=>({registrationId:input.operationId,classId,numberId:(data.plan.bassRaceClassIds.includes(classId)?numbers[bass++]:numbers[0]).id}))});
 await freezeRegistrationFee(tx,input.operationId,1,source,scope.actorId,data.quote);
 await createCountryNationalAdmissionWitness(tx,{registrationId:input.operationId,stageId:stage.id,seasonId:stage.seasonId,countryCode:stage.hostCountryCode,seriesCode:stage.seriesCode,quoteDigest:data.quote.digest,source,grantOperationId:self?null:scope.operationId,grantReceiptDigest:self?null:scope.receiptDigest,requestDigest,releaseSha:revision});
 await tx.auditLog.create({data:{userId:scope.actorId,action:'NATIONAL_INTAKE_V2_CREATED',entity:'Registration',entityId:input.operationId,metadata:{requestDigest,...responseScope(stage),quoteDigest:data.quote.digest,operationId:input.operationId}}});
 return {...detailsProjection(stage,await findDetails(tx,stage,input.operationId)),replayed:false,...(self?{paymentAuthorized:false}:{})};
},undefined,self?input.participantId:undefined);}
export function detailsNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,raw:unknown){const r=exact(raw,['stageId','registrationId']);if(!id(r.stageId)||!id(r.registrationId))throw invalid();const input=r as DetailsInput;return scoped(db,req,input.stageId,async(tx,_scope,stage,revision)=>{await assertCountryStageIntakeConfigured(tx,stage.id);const d=await findDetails(tx,stage,input.registrationId);await person(tx,stage,revision,d.registration.participantId);return detailsProjection(stage,d);});}
export function paymentNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,raw:unknown){const input=readNationalIntakeV2Payment(raw);return scoped(db,req,input.stageId,async(tx,scope,stage,revision)=>{
 await assertCountryStageIntakeConfigured(tx,stage.id);
 if(!await tx.registration.findFirst({where:{id:input.registrationId,stageId:stage.id,status:'ACTIVE'},select:{id:true}}))throw missing();
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.registrationId}))`;
 const registrationLock=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Registration" WHERE id=${input.registrationId} AND "stageId"=${stage.id} AND status='ACTIVE' FOR UPDATE`;
 if(registrationLock.length!==1||registrationLock[0].id!==input.registrationId)throw missing();
 await tx.$queryRaw`SELECT "cycleId" FROM "EntryFeeCycleState" WHERE "registrationId"=${input.registrationId} AND status='ACTIVE' FOR UPDATE`;
 const d=await findDetails(tx,stage,input.registrationId);await person(tx,stage,revision,d.registration.participantId);
 const requestDigest=hash(['national-intake-payment-v2',scope.actorId,scope.operationId,scope.receiptDigest,input.stageId,input.registrationId,input.operationId,input.assessmentRevision,input.quoteDigest,input.tender,input.amountMinor,input.confirmed]);
 const prior=await tx.entryFeeReceipt.findUnique({where:{operationId:input.operationId}});
 if(prior){if(prior.cycleId!==d.cycle.id||prior.actorId!==scope.actorId||prior.requestDigest!==requestDigest)throw stale();return {...detailsProjection(stage,d),replayed:true,receiptId:prior.id};}
 if(!d.day||d.state.currentRevision!==input.assessmentRevision||d.assessment.quoteDigest!==input.quoteDigest||d.amounts.dueMinor!==input.amountMinor||d.cycle.currencyCode!==stage.currencyCode||d.cycle.currencyExponent!==stage.currencyExponent)throw stale();

 const row=await tx.entryFeeReceipt.create({data:{id:input.operationId,operationId:input.operationId,requestDigest,cycleId:d.cycle.id,assessmentId:d.assessment.id,assessmentRevision:d.state.currentRevision,kind:'COLLECTION',amountMinor:BigInt(input.amountMinor),actorId:scope.actorId,tender:input.tender,occurredAt:new Date(),evidenceRef:input.operationId}});
 await tx.auditLog.create({data:{userId:scope.actorId,action:'NATIONAL_INTAKE_V2_PAYMENT_RECORDED',entity:'EntryFeeReceipt',entityId:row.id,metadata:{...responseScope(stage),registrationId:input.registrationId,receiptId:row.id,amountMinor:input.amountMinor,tender:input.tender}}});
 return {...detailsProjection(stage,await findDetails(tx,stage,input.registrationId)),receiptId:row.id,replayed:false};
},input.operationId);}
const limiter=new NationalIntakeLookupLimiter();
export function lookupNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,raw:unknown){const r=exact(raw,['stageId','query']);if(!id(r.stageId)||typeof r.query!=='string'||!/^[a-f0-9]{48}$/.test(r.query))throw invalid();const stageId=r.stageId,query=r.query;
 return scoped(db,req,stageId,async(tx,scope,stage,revision)=>{limiter.consume(scope.actorId);const concurrent=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-national-intake-v2-lookup'),hashtext(${scope.actorId})) AS locked`;if(concurrent[0]?.locked!==true)throw stale();await assertCountryStageIntakeConfigured(tx,stage.id);const target=await tx.participant.findUnique({where:{usdIdToken:query},select:{id:true}});if(!target)throw missing();const who=await person(tx,stage,revision,target.id);if(!await tx.participant.findFirst({where:{id:target.id,usdIdToken:query},select:{id:true}}))throw missing();
 return intakeOptions(tx,stage,target.id,who.participant,false);
 });}
async function intakeOptions(tx:Tx,stage:Stage,participantId:string,participant:{firstName:string;lastName:string},self:boolean){
 const cars=await tx.car.findMany({where:{participantId:participantId,isActive:true},select:{id:true,brand:true,model:true,configurations:{where:{isActive:true},select:{name:true,currentVersion:true,versions:{select:{id:true,version:true,additionalDescription:true},orderBy:{version:'desc'},take:1}},take:65}},take:65});if(cars.length>64||cars.some(c=>c.configurations.length>64))throw stale();
 const classes=await catalog(tx,stage);
 const existing=await tx.registration.findMany({where:{stageId:stage.id,participantId:participantId,status:'ACTIVE'},select:{id:true,carId:true},take:65});if(existing.length>64)throw stale();
 const registrations=[];for(const r of existing)registrations.push({...detailsProjection(stage,await findDetails(tx,stage,r.id)),carId:r.carId,...(self?{paymentAuthorized:false}:{})});
 return {...responseScope(stage),rulesSnapshot:stage.rulesSnapshot,participant:{id:participantId,displayName:participant.firstName+' '+participant.lastName},cars:cars.map(c=>({id:c.id,brand:c.brand,model:c.model,configurations:c.configurations.flatMap(x=>x.versions.filter(v=>v.version===x.currentVersion&&v.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING').map(v=>({id:v.id,name:x.name,version:v.version})))})),classes:classes.map(c=>({id:c.classId,name:c.customName??c.class.name})),registrations};
}
export function optionsNationalIntakeSelfV2(db:Db,req:CountryPartnerAdminCredential,stageId:string){
 const participantId=req.user.participantId;if(!id(participantId))throw new ForbiddenException('Требуется собственный профиль');
 return scoped(db,req,stageId,async(tx,_scope,stage,revision)=>{await assertCountryStageIntakeConfigured(tx,stage.id);const who=await person(tx,stage,revision,participantId);const proof=await assertCountryStageIntakeConfigured(tx,stage.id);const [row]=await tx.$queryRaw<{open:boolean}[]>`SELECT CURRENT_TIMESTAMP BETWEEN "registrationStartsAt" AND "registrationEndsAt" AS open FROM "Stage" WHERE id=${stage.id}`;return {...await intakeOptions(tx,stage,participantId,who.participant,true),registrationAuthorized:proof.action==='OPEN'&&row?.open===true,paymentAuthorized:false,onlinePaymentAuthorized:false};},undefined,participantId);
}
export function capabilityNationalIntakeV2(db:Db,req:CountryPartnerAdminCredential,stageId:string){return scoped(db,req,stageId,async(tx,_scope,stage,revision)=>{await policy(tx,stage,revision);await assertCountryStageIntakeConfigured(tx,stage.id);let registrationAuthorized=true;try{await assertCountryStageIntakeOpen(tx,stage.id);}catch(e){if(!(e instanceof ConflictException))throw e;registrationAuthorized=false;}const [r]=await tx.$queryRaw<{today:boolean}[]>`SELECT "eventTimeZone" IS NOT NULL AND (CURRENT_TIMESTAMP AT TIME ZONE "eventTimeZone")::date=date::date AS today FROM "Stage" WHERE id=${stage.id}`;return {...responseScope(stage),registrationAuthorized:registrationAuthorized&&r?.today===true,paymentAuthorized:r?.today===true,onlinePaymentAuthorized:false};});}
