#!/usr/bin/env node
/** USD venue laptop: signed stage-only PostgreSQL import.
 *
 * Fail closed: this program is never an online importer.
 * --dry-run (default) does no DB work. --apply STAGE_UUID is explicit and
 * requires an isolated venue DB, same-origin signed package,
 * verified public key, and a pinned stage. No production credentials.
 *
 * Run INSIDE the isolated usd-venue API image after local Prisma migrations;
 * the importer and verifier scripts are mounted read-only from the reviewed
 * deploy/venue-lan checkout. NEVER mount a production volume here.
 */
import {randomUUID} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {verifyVenueStageHandoff} from './verify-stage-package.mjs';

const packageExitCodes={PACKAGE_EXPIRED:20,PACKAGE_NOT_YET_VALID:21,PACKAGE_INVALID_WINDOW:22,STAGE_ALREADY_INSTALLED:23};

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_FILE=12*1024*1024+256*1024;
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const assertUuid=(value,context)=>{
 if(typeof value!=='string'||!UUID.test(value))throw new Error('Некорректный UUID: '+context);
 return value;
};
const nonBlank=(value,context)=>{
 if(typeof value!=='string'||!value.trim())throw new Error('Отсутствует значение: '+context);
 return value;
};
const parsedDate=(value,context)=>{
 const time=Date.parse(String(value??''));
 if(!Number.isFinite(time))throw new Error('Некорректная дата: '+context);
 return new Date(time);
};
const requiredCount=(value,context)=>{
 if(!Number.isSafeInteger(value)||value<=0)throw new Error('Некорректный номер: '+context);
 return value;
};
function addUnique(target,id,label){
 if(target.has(id))throw new Error('Повтор идентификатора '+label);
 target.add(id);
}
function maybeDate(value,context){return value==null?undefined:parsedDate(value,context);}
function maybeJSON(value){return value==null?undefined:value;}

const legacyConfigurationName='USD VENUE: снимок регистрации';
const legacyVersionDescription='Только локальный FK. Источник оборудования: Registration.configurationSnapshot.';
const equipmentModels=[
 ['carHeadUnit','headUnits'],['carBattery','batteries'],['carGenerator','generators'],
 ['carAudioComponent','audioComponents'],['carAmplifier','amplifiers'],
];

async function canRestoreLegacyConfigurationVersion(tx,versionId,carId){
 const row=await tx.carConfigurationVersion.findUnique({
  where:{id:versionId},
  include:{configuration:true,_count:{select:Object.fromEntries(equipmentModels.map(([,field])=>[field,true]))}},
 });
 const config=row?.configuration;
 return config?.carId===carId&&config.name===legacyConfigurationName
  &&config.isActive===false&&config.currentVersion===1&&row.version===1
  &&row.vibrationIsolation===null&&row.additionalDescription===legacyVersionDescription
  &&equipmentModels.every(([,field])=>row._count[field]===0);
}

/** Restore signed central versions inside the isolated-stage transaction.
 * Legacy packages used a placeholder for the original registration version ID.
 * Only an untouched placeholder from that same car can receive its signed data.
 * Existing registration snapshots and locally edited versions stay immutable.
 */
async function restoreSignedVenueConfigurations(tx,configurations,{shared=false}={}){
 let addedConfigurations=0,addedVersions=0;
 for(const config of configurations??[]){
  const existing=shared?await tx.carConfiguration.findUnique({where:{id:config.id}}):null;
  if(existing&&existing.carId!==config.carId)
   throw Object.assign(new Error('Конфигурация принадлежит другому автомобилю'),{venueConfigurationConflict:true});
  if(!existing){
   await tx.carConfiguration.create({data:{
    id:config.id,carId:config.carId,name:config.name,isActive:config.isActive,
    currentVersion:config.currentVersion,createdAt:parsedDate(config.createdAt,'конфигурация'),
    updatedAt:parsedDate(config.updatedAt,'конфигурация'),
   }});
   addedConfigurations++;
  }
  for(const version of config.versions){
   const prior=shared?await tx.carConfigurationVersion.findUnique({where:{id:version.id}}):null;
   if(prior?.configurationId===config.id)continue;
   const data={
    configurationId:config.id,version:version.version,
    vibrationIsolation:version.vibrationIsolation,
    additionalDescription:version.additionalDescription,
    createdAt:parsedDate(version.createdAt,'версия конфигурации'),
   };
   if(prior){
    if(!await canRestoreLegacyConfigurationVersion(tx,version.id,config.carId)){
     throw Object.assign(new Error('Версия конфигурации уже привязана к другой конфигурации'),{venueConfigurationConflict:true});
    }
    // Keep the version primary key used by registrations on past stages.
    await tx.carConfigurationVersion.update({where:{id:version.id},data});
   }else{
    await tx.carConfigurationVersion.create({data:{id:version.id,...data}});
   }
   // Insert audio components before amplifier-component junction rows.
   for(const [table,field] of equipmentModels){
    const rows=field==='amplifiers'?version.amplifiers.map(({componentLinks,...amp})=>amp):version[field];
    if(rows.length)await tx[table].createMany({data:rows});
   }
   const links=version.amplifiers.flatMap(amplifier=>amplifier.componentLinks);
   if(links.length)await tx.carAmplifierComponent.createMany({data:links});
   addedVersions++;
  }
  // Retained seasons may discover newer central versions. Only advance the
  // pointer; never downgrade or replace a locally edited newer version.
  if(existing&&config.currentVersion>existing.currentVersion){
   await tx.carConfiguration.update({
    where:{id:config.id},data:{currentVersion:config.currentVersion},
   });
  }
 }
 return {addedConfigurations,addedVersions};
}

/** Never allow a caller or environment variable to redirect writes to Ubuntu. */
export function assertVenueImportEnvironment(env,stageId){
 if(env.USD_VENUE_LAN_MODE!=='true'||!UUID.test(env.VENUE_STAGE_ID??''))
  throw new Error('Импорт разрешён только на локальной площадке USD');
 if(env.VENUE_STAGE_ID!==stageId)
  throw new Error('UUID этапа не совпадает с закреплённым этапом площадки');
 let db;
 try{db=new URL(env.DATABASE_URL)}catch{
  throw new Error('Адрес локальной базы данных недопустим');
 }
 const dbName=env.VENUE_DB_NAME;
 const dbUser=env.VENUE_DB_USER;
 const safeName=/^usd_venue(?:_[a-z0-9]{1,20})?$/;
 if(!safeName.test(dbName??'')||!safeName.test(dbUser??'')
  ||db.hostname!=='db'||db.port!=='5432'
  ||!['postgresql:','postgres:'].includes(db.protocol)
  ||db.pathname!=='/'+dbName||decodeURIComponent(db.username)!==dbUser
  ||!env.VENUE_DB_PASSWORD||decodeURIComponent(db.password)!==env.VENUE_DB_PASSWORD
  ||(db.search!==''&&db.search!=='?schema=public')
  ||db.hash||db.searchParams.has('host')||db.searchParams.has('hostaddr'))
  throw new Error('Импорт в публичную или постороннюю базу запрещён');
}

/** Return a fully validated immutable operation plan without opening DB.
 * The full, signed payload is NEVER emitted to stdout/logs.
 */

// Validate only the centrally signed public overlay, not arbitrary CMS fields.

export function planVenueStageImport(signed,publicPem,env,now=Date.now()){
 return buildVenueImportPlan(signed,verifyVenueStageHandoff(signed,publicPem,now),env,now);
}

/** Validate the same signed domain and independently pinned baseline for
 * inspection and rehearsal. Neither entry point exports a writable plan. */
async function verifiedPendingVenueImport(signed,publicPem,env,baselineSha256,now){
 // Old kit containers mount only import-stage and verify-stage.
 const {verifyPendingEquipmentBaseline}=await import('./pending-equipment-interchange.mjs');
 const base=verifyPendingEquipmentBaseline(signed,publicPem,{stageId:env.VENUE_STAGE_ID,baselineSha256,now});
 const plan=buildVenueImportPlan(signed,{stageId:base.stageId,registrations:base.registrations,
  publicKeyFingerprint:signed.integrity.publicKeyFingerprint},env,now,{inspectPending:true});
 return {base,plan};
}
export async function inspectPendingVenueStageImport(signed,publicPem,env,baselineSha256,now=Date.now()){
 const {base,plan}=await verifiedPendingVenueImport(signed,publicPem,env,baselineSha256,now);
 return Object.freeze({mode:'READ_ONLY_PENDING_EQUIPMENT',applicable:false,baselineFormat:2,returnFormat:3,
  ...plan.summary,sha256:plan.packageHash,awaitingDocumentation:base.awaitingDocumentation,documentedLater:base.documentedLater});
}
export function assertPendingVenueRehearsalEnvironment(env){
 if(env.NODE_ENV!=='test'||env.USD_PENDING_EQUIPMENT_REHEARSAL!=='true'
  ||env.VENUE_DB_NAME!=='usd_venue_ci'||env.VENUE_DB_USER!=='usd_venue_ci')
  throw new Error('PENDING_VENUE_REHEARSAL_ONLY');
}
export async function assertPendingVenueRehearsalDatabase(tx){
 const rows=await tx.$queryRawUnsafe(`SELECT current_database()='usd_venue_ci' AND current_user='usd_venue_ci'
    AND inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) AND current_setting('server_version_num')::integer / 10000=18
    AND current_setting('usd.rehearsal',true)='pending_install_823' AS allowed`);
 if(rows.length!==1||rows[0].allowed!==true)throw new Error('PENDING_VENUE_REHEARSAL_ONLY');
 // Prisma PG normalizes timestamps without carrying the database's timezone.
 // Keep both SQL and persisted recorder dates in UTC, including CI Berlin.
 await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
}
/** Candidate standalone installation on the disposable PostgreSQL 18 venue
 * only. No public/admin/kit CLI changes, shared-stage refresh or legacy FK
 * fallback. Re-check the actual database inside the single write transaction. */
export async function rehearsePendingVenueStageImport(signed,publicPem,env,baselineSha256,prisma){
 assertPendingVenueRehearsalEnvironment(env);
 const {plan}=await verifiedPendingVenueImport(structuredClone(signed),publicPem,env,baselineSha256,Date.now());
 return applyVerifiedVenueStageImport(plan,prisma,{pendingRehearsal:true});
}
function buildVenueImportPlan(signed,verified,env,now,{inspectPending=false}={}){
 assertVenueImportEnvironment(env,verified.stageId);
 if(!/^[a-f0-9]{64}$/.test(env.VENUE_SIGNING_KEY_FINGERPRINT??'')
  ||env.VENUE_SIGNING_KEY_FINGERPRINT!==verified.publicKeyFingerprint)
  throw new Error('Доверенный отпечаток ключа подписи не совпадает с пакетом');
 const snapshot=signed.snapshot,stage=snapshot.stage;
 const season=stage.season;
 if(!isObject(season)||assertUuid(stage.seasonId,'сезон')!==assertUuid(season.id,'сезон')
  ||!Number.isSafeInteger(season.year)||season.year<2000||season.year>2100)
  throw new Error('Неверная связь сезона');
 nonBlank(season.name,'сезон');
 if(season.status!==undefined&&!['ACTIVE','DRAFT','ARCHIVED'].includes(season.status))
  throw new Error('Неверный статус сезона');
 const policy=snapshot.venuePolicy;
 if(policy!==undefined){
  if(!isObject(policy)||!isObject(policy.legal)||policy.legal.legalApproved!==true
   ||!String(policy.legal.legalVersion??'').trim()
   ||!String(policy.legal.ipName??'').trim()
   ||!String(policy.legal.operatorAddress??'').trim()
   ||!String(policy.legal.personalDataEmail??'').trim()
   ||!String(policy.legal.privacyText??'').trim()
   ||!String(policy.legal.consentText??'').trim()
   ||!String(policy.legal.termsText??'').trim()
   ||!isObject(policy.legal.documents?.officialProtocolConsent)
   ||!/^legal-document-officialProtocolConsent-[A-Za-z0-9_-]+$/.test(String(policy.legal.documents.officialProtocolConsent.targetId??''))
   ||!String(policy.legal.documents.officialProtocolConsent.url??'').trim()
   ||!Array.isArray(policy.legal.documents.officialProtocolConsent.blocks)
   ||!policy.legal.documents.officialProtocolConsent.blocks.length
   ||JSON.stringify(policy.legal.documents.officialProtocolConsent.blocks).length>300000
   ||!/^\S+@\S+\.\S+$/.test(policy.contactEmail??'')
   ||!isObject(policy.rulesPublished)||!String(policy.rulesPublished.id??'').trim()
   ||!Array.isArray(policy.rulesPublished.blocks)||!policy.rulesPublished.blocks.length)
   throw new Error('Не утверждены юридические документы, контакт или регламент');
 }

 if(!Number.isSafeInteger(stage.stageNumber)||stage.stageNumber<1
  ||!['PUBLISHED','COMPLETED'].includes(stage.status))
  throw new Error('Неверный статус или номер этапа');
 nonBlank(stage.name,'этап');
 parsedDate(stage.date,'этап');
 const directionIds=new Set(),directionMap=new Map(),classIds=new Set(),stageClassIds=new Set();
 for(const sc of stage.stageClasses){
  assertUuid(sc.id,'класс этапа');addUnique(stageClassIds,sc.id,'класс этапа');
  assertUuid(sc.classId,'класс');addUnique(classIds,sc.classId,'класс');
  if(!isObject(sc.class)||sc.class.id!==sc.classId)throw new Error('Несовпадение класса этапа');
  const cl=sc.class,dir=cl.direction;
  assertUuid(dir?.id,'направление');
  nonBlank(dir?.name,'направление');
  if(!directionIds.has(dir.id)){directionIds.add(dir.id);directionMap.set(dir.id,dir);}
  else if(directionMap.get(dir.id)?.name!==dir.name)
   throw new Error('Конфликт справочника направлений');
  nonBlank(cl.code,'код класса');nonBlank(cl.name,'название класса');
  if(!Number.isSafeInteger(sc.sortOrder)||!Number.isSafeInteger(cl.sortOrder)
    ||!Number.isSafeInteger(dir.sortOrder))
   throw new Error('Порядок классов должен быть числом');
 }

 const directoryPeople=new Map(),directoryCars=new Map();
 if(snapshot.participantDirectory!==undefined){
  if(!Array.isArray(snapshot.participantDirectory)||snapshot.participantDirectory.length>25000)
   throw new Error('Некорректный размер справочника участников');
  const participantFields=new Set(['id','firstName','lastName','middleName','city','team','isPublic','cars']);
  const carFields=new Set(['id','participantId','brand','model','registrationCountry','registrationNumber','color','isPublic','isActive']);
  for(const person of snapshot.participantDirectory){
   if(!isObject(person)||Object.keys(person).some(k=>!participantFields.has(k))
    ||!UUID.test(person.id??'')||directoryPeople.has(person.id)
    ||typeof person.isPublic!=='boolean'||typeof person.firstName!=='string'
    ||typeof person.lastName!=='string'||!Array.isArray(person.cars)||person.cars.length>250)
    throw new Error('Лишние личные поля или повтор участника справочника');
   directoryPeople.set(person.id,person);
   for(const car of person.cars){
    if(!isObject(car)||Object.keys(car).some(k=>!carFields.has(k))
     ||!UUID.test(car.id??'')||directoryCars.has(car.id)||car.participantId!==person.id
     ||typeof car.brand!=='string'||typeof car.model!=='string'
     ||typeof car.registrationNumber!=='string'||typeof car.isPublic!=='boolean'
     ||typeof car.isActive!=='boolean')
     throw new Error('Автомобиль принадлежит другому участнику или содержит запрещённые поля');
    directoryCars.set(car.id,car);
   }
  }
 }
 const people=new Map(),cars=new Map(),versions=new Map(),registrations=new Set(),
  numbers=new Set(),numberIds=new Set(),registeredClassIds=new Set(),resultIds=new Set(),
  stageInspections=new Map();
 let resultCount=0;
 for(const reg of snapshot.registrations){
  addUnique(registrations,assertUuid(reg.id,'регистрация'),'регистрации');
  if(reg.stageId!==snapshot.stageId)throw new Error('Регистрация чужого этапа');
  if(reg.status==='ACTIVE')requiredCount(reg.participantNumber,'участник');
  const person=reg.participant,car=reg.car;
  if(!isObject(person)||!isObject(car)||reg.participantId!==person.id||reg.carId!==car.id
    ||car.participantId!==person.id)
   throw new Error('Сломана связь участника и автомобиля');
  assertUuid(person.id,'участник');assertUuid(car.id,'автомобиль');
  // Cancelled central registrations retain their original identity and no
  // competition numbers or results. Historical imported profiles/cars can
  // legitimately have empty text; never manufacture a new identity for them.
  for(const [value,field] of [[person.lastName,'фамилия'],[person.firstName,'имя'],
   [car.brand,'марка автомобиля'],[car.model,'модель автомобиля'],[car.registrationNumber,'госномер автомобиля']]){
   if(reg.status==='CANCELLED'){
    if(typeof value!=='string')throw new Error('Отсутствует значение: '+field);
   }else nonBlank(value,field);
  }
  if(people.has(person.id)&&JSON.stringify(people.get(person.id))!==JSON.stringify(person))
   throw new Error('Конфликт данных одного участника');
  people.set(person.id,person);
  if(cars.has(car.id))throw new Error('Повтор автомобиля в регистрациях одного этапа');
  cars.set(car.id,car);
  if(!isObject(reg.configurationSnapshot))
   throw new Error('Нет неизменяемого снимка конфигурации');
  if(inspectPending&&reg.configurationVersionId===null){
   // Already validated by the signed pair baseline checker, including
   // source, exact pending marker and immutable later evidence.
  }else{
   if(!UUID.test(reg.configurationVersionId??''))throw new Error('Неверная конфигурация автомобиля');
   if(versions.has(reg.configurationVersionId))throw new Error('Повтор исходной версии конфигурации');
   versions.set(reg.configurationVersionId,car.id);
  }
  parsedDate(reg.registeredAt,'регистрация');
  const localNumbers=new Set(),localClassIds=new Set();
  for(const no of reg.numbers){
   const noId=assertUuid(no.id,'номер');
   requiredCount(no.number,'стартовый номер');
   addUnique(numberIds,noId,'номера');addUnique(numbers,no.number,'стартового номера');
   localNumbers.add(noId);
  }
  for(const cl of reg.classes){
   const clId=assertUuid(cl.id,'класс регистрации');
   addUnique(registeredClassIds,clId,'класс регистрации');
   if(!classIds.has(cl.classId)||!localNumbers.has(cl.numberId)||!isObject(cl.class)
    ||cl.class.id!==cl.classId)
    throw new Error('Класс регистрации чужого этапа или номера');
   localClassIds.add(clId);
   if(cl.inspection)validateInspection(cl.inspection);
  }
  if(reg.inspection)validateInspection(reg.inspection);
  if(reg.stageInspection){
   validateInspection(reg.stageInspection);
   if(reg.stageInspection.stageId!==snapshot.stageId
    ||reg.stageInspection.participantId!==person.id)
    throw new Error('Неверная принадлежность инспекции этапа');
   const prior=stageInspections.get(person.id);
   if(prior&&JSON.stringify(prior)!==JSON.stringify(reg.stageInspection))
    throw new Error('Конфликт инспекций одного участника');
   stageInspections.set(person.id,reg.stageInspection);
  }
  for(const result of reg.results){
   assertUuid(result.id,'результат');addUnique(resultIds,result.id,'результата');
   if(!localClassIds.has(result.registrationClassId)
    ||!Number.isFinite(Number(result.value))||Number(result.value)<0)
    throw new Error('Неверный результат или чужой класс');
   if(result.place!=null&&(!Number.isSafeInteger(result.place)||result.place<1||result.place>999))
    throw new Error('Некорректное место');
   resultCount++;
  }
 }
 return {
  packageHash:signed.integrity.sha256,verifiedAt:new Date(now).toISOString(),
  snapshot,
  registrations:snapshot.registrations,
  participantDirectory:snapshot.participantDirectory,
  configurations:snapshot.configurations??[],
  summary:{stageId:verified.stageId,registrations:verified.registrations,
   classes:classIds.size,results:resultCount},
 };
}
/** TTL applies to first import, not to recovery of the exact committed
 * package. Only a database receipt created during the signed validity window
 * can supply the historical verification time; caller-provided time cannot.
 */
export async function planInstalledVenueStageImport(signed,pem,env,prisma,now=Date.now()){
 try{return planVenueStageImport(signed,pem,env,now)}catch(error){
  if(error?.venuePackageFailure!=='PACKAGE_EXPIRED')throw error;
  const expires=Date.parse(signed.snapshot.expiresAt);
  assertVenueImportEnvironment(env,signed?.snapshot?.stageId);
  const receipt=await prisma.auditLog.findFirst({
   where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:signed.snapshot.stageId},
   select:{metadata:true,createdAt:true},
  });
  const committed=receipt?.createdAt instanceof Date?receipt.createdAt.getTime():NaN;
  const imported=receipt?.metadata?.verifiedAt?Date.parse(receipt.metadata.verifiedAt):committed;
  if(receipt?.metadata?.sha256!==signed?.integrity?.sha256||!Number.isFinite(imported)||!Number.isFinite(committed)||imported>committed
   ||imported>expires||imported<Date.parse(signed.snapshot.generatedAt)-300000)throw error;
  return planVenueStageImport(signed,pem,env,imported);
 }
}
/** A resumable stage is bound to its exact original signed package, not
 * just a valid signature from a trusted central signer. */
export async function assertInstalledVenueStageReceipt(plan,prisma){
 if(!plan?.packageHash||!plan?.snapshot?.stageId||!prisma?.stage||!prisma?.auditLog)
  throw new Error('Нет подтверждённого исходного пакета этапа');
 const stageId=plan.snapshot.stageId;
 const [stage,receipt]=await Promise.all([
  prisma.stage.findUnique({where:{id:stageId},select:{id:true}}),
  prisma.auditLog.findFirst({
   where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stageId},
   select:{metadata:true},
  }),
 ]);
 if(!stage)throw new Error('Исходный этап не установлен в локальной базе');
 if(receipt?.metadata?.sha256!==plan.packageHash)
  throw new Error('Исходный пакет установленного этапа не совпадает с подписанным файлом');
 return plan;
}
function validateInspection(inspection){
 assertUuid(inspection.id,'инспекция');
 if(!['PASSED','FAILED'].includes(inspection.status))
  throw new Error('Недопустимый статус инспекции');
 parsedDate(inspection.checkedAt,'инспекция');
 if(inspection.status==='FAILED'&&!String(inspection.notes??'').trim())
  throw new Error('При FAILED требуется причина инспекции');
}
const sortById=(a,b)=>a.id.localeCompare(b.id);

/** Never migrate or judge with the bootstrap PostgreSQL superuser.
 * A copied old venue_db volume may still have the unsafe historical owner.
 */
export async function assertVenueDatabaseRole(tx){
 const roles=await tx.$queryRawUnsafe('SELECT rolsuper FROM pg_roles WHERE rolname = current_user');
 if(!Array.isArray(roles)||roles.length!==1||roles[0].rolsuper!==false)
  throw new Error('Локальный API не имеет права работать с PostgreSQL superuser');
}

/** Acquire the same root-DB write fence as the SiteSettingsService.
 * The serializable importer rolls back rather than replacing a newer CMS row
 * if its snapshot was taken before the competing commit. */
async function lockVenueSettings(tx){
 await tx.$queryRawUnsafe("SELECT 1::int AS acquired FROM pg_advisory_xact_lock(hashtext('usd-site-settings'))");
}

/** Only a verified stage package supplies this private, time-limited index.
 * Never rewrite Participant, the original package receipt or judge events. */
async function installVenueUsdIdIndex(tx,plan,{baseline,refreshRoster=false}={}){
 const {snapshot,packageHash}=plan;
 const current=await tx.siteSettings.findUnique({where:{id:'default'},select:{registration:true}});
 const prior=isObject(current?.registration)?current.registration:{};
 const previous=prior.venueUsdIdSnapshot;
 // The initial receipt predates the optional field and stays immutable.
 // For an already installed stage its signed generation time also fences
 // imports when the initial Windows kit could not create an index.
 const persisted=previous?.stageId===snapshot.stageId?{
  generatedAt:previous.generatedAt,packageSha256:previous.packageSha256,
 }:undefined;
 const original=baseline?{generatedAt:baseline.createdAt,packageSha256:baseline.sha256}:undefined;
 const incomingTime=Date.parse(snapshot.generatedAt);
 for(const fence of [persisted,original]){
  const appliedTime=Date.parse(fence?.generatedAt);
  if(!Number.isFinite(appliedTime))continue;
  if(incomingTime<appliedTime){
   if(refreshRoster)throw new Error('USD_ID_STAGE_PACKAGE_OLDER');
   return false;
  }
  if(incomingTime===appliedTime){
   if(fence.packageSha256===packageHash)return false;
   // Old, non-index directory-only updates remain append-compatible.
   if(persisted||snapshot.venueUsdIds!==undefined||refreshRoster)throw new Error('USD_ID_STAGE_PACKAGE_CONFLICT');
  }
 }
 if(snapshot.venueUsdIds===undefined&&!persisted&&!refreshRoster)return false;
 // Installing a newer baseline/roster without the optional index must not
 // revive an older index on replay. A null entries value is a tombstone.
 const venueUsdIdSnapshot={
  stageId:snapshot.stageId,packageSha256:packageHash,generatedAt:snapshot.generatedAt,expiresAt:snapshot.expiresAt,
  entries:snapshot.venueUsdIds===undefined?null:
   Object.fromEntries(snapshot.venueUsdIds.map(({participantId,digest})=>[digest,participantId])),
 };
 const registration={...prior,venueUsdIdSnapshot};
 if(current){await tx.siteSettings.update({where:{id:'default'},data:{registration}})}
 else{
  // Approval and regulation never come from the lookup index.
  await tx.siteSettings.create({data:{
   id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{items:[]},
   contacts:{},social:{},seo:{},legal:{},footer:{},registration,
  }});
 }
 return snapshot.venueUsdIds!==undefined;
}
const indexReceipt=(plan,hasIndex)=>hasIndex?{
 venueUsdIdGeneratedAt:plan.snapshot.generatedAt,venueUsdIdExpiresAt:plan.snapshot.expiresAt,
}:{};

/** One SQL transaction, one stage, empty local domain. Never upsert source
 * history and never replace an existing venue snapshot or local judge edits.
 */
export async function applyVenueStageImport(plan,prisma,{shared=false,onProgress=()=>{}}={}){
 if(plan?.snapshot?.format===2||plan?.mode==='READ_ONLY_PENDING_EQUIPMENT')throw new Error('PENDING_EQUIPMENT_WRITER_NOT_AVAILABLE');
 return applyVerifiedVenueStageImport(plan,prisma,{shared,onProgress});
}
async function applyVerifiedVenueStageImport(plan,prisma,{shared=false,onProgress=()=>{},pendingRehearsal=false}){
 if(!plan?.snapshot?.stage||!plan?.packageHash||!prisma?.$transaction)
  throw new Error('Некорректный проверенный план импорта');
 const stage=plan.snapshot.stage,regs=plan.registrations;
 let failurePhase='DB_PRECHECK';
 const progress=phase=>{failurePhase=phase;onProgress(phase)};
 const batchSize=250;
 const insertBatches=async(model,rows,tx)=>{
  for(let offset=0;offset<rows.length;offset+=batchSize){
   // Every item passed signature and UUID validation. No skipDuplicates:
   // concurrent identities and dirty volumes remain a hard failure.
   await tx[model].createMany({data:rows.slice(offset,offset+batchSize)});
  }
 };
 try{
 return await prisma.$transaction(async tx=>{
  if(pendingRehearsal){
   await assertPendingVenueRehearsalDatabase(tx);
  }
  // Static SQL, no input interpolation. Serialize repeated apply attempts.
  await tx.$queryRawUnsafe('SELECT 1::int AS acquired FROM pg_advisory_xact_lock(1827726187)');
  await lockVenueSettings(tx);
  if(shared){
   const roles=await tx.$queryRawUnsafe('SELECT current_user AS name, rolsuper FROM pg_roles WHERE rolname=current_user');
   if(roles.length!==1||roles[0].name!=='usd_venue_root'||roles[0].rolsuper!==true)
    throw new Error('Пополнение базы требует локального установщика USD');
   const existing=await tx.stage.findUnique({where:{id:stage.id}});
   if(existing){
    const receipt=await tx.auditLog.findFirst({where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stage.id},select:{metadata:true}});
    if(receipt?.metadata?.sha256!==plan.packageHash)
     throw new Error('Этап уже импортирован из другого пакета. Судейские данные сохранены.');
    return {...plan.summary,sha256:plan.packageHash,replayed:true};
   }
   // Only the short-lived root importer can bypass its own seed writes.
   // The API never receives this role/password; the flag ends at COMMIT.
   await tx.$queryRawUnsafe("SELECT set_config('usd_venue.importing','true',true)");
  }else{
   await assertVenueDatabaseRole(tx);
   const existing=await tx.stage.findUnique({where:{id:stage.id}});
   if(existing){
    const receipt=await tx.auditLog.findFirst({where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stage.id},select:{metadata:true}});
    if(receipt?.metadata?.sha256===plan.packageHash&&(!pendingRehearsal||receipt.metadata.packageFormat===2))
     return {...plan.summary,sha256:plan.packageHash,replayed:true};
    throw new Error('Этап уже импортирован из другого пакета. Судейские данные сохранены.');
   }
  }
  // An installed legacy stage may still resume and export its existing data.
  // A NEW stage with live legal intake must have an explicit signed ban list.
  if(plan.snapshot.venuePolicy&&!Array.isArray(plan.snapshot.disqualifications))
   throw new Error('Для нового этапа отсутствует подписанный список дисквалификаций. Скачайте новый пакет на основном USD.');
  const createShared=async(model,data)=>{
   if(shared){
    const previous=await tx[model].findUnique({where:{id:data.id}});
    if(previous){
     if(model==='car'&&previous.participantId!==data.participantId)
      throw new Error('Автомобиль принадлежит другому участнику');
     if(model==='class'&&previous.directionId!==data.directionId)
      throw new Error('Класс принадлежит другому направлению');
     return previous;
    }
   }
   return tx[model].create({data});
  };
  const domain=['stage','season','direction','class','stageClass','participant','car',
   'registration','registrationNumber','registrationClass','result','inspection','participantStageInspection'];
  const counts=await Promise.all(domain.map(table=>tx[table].count()));
  if(!shared&&counts.some(x=>x!==0))throw new Error('Локальная база не пуста: импорт запрещён без ручной ревизии');
  progress('STAGE_CATALOG');
  await createShared('season',{id:stage.season.id,name:stage.season.name,
   year:stage.season.year,status:stage.season.status??'DRAFT'});
  const directions=new Map(),classes=[];
  for(const sc of stage.stageClasses){
   directions.set(sc.class.direction.id,sc.class.direction);
   classes.push(sc.class);
  }
  for(const d of [...directions.values()].sort(sortById))
   await createShared('direction',{id:d.id,name:d.name,sortOrder:d.sortOrder,isActive:d.isActive});
  for(const cl of classes.sort(sortById))
   await createShared('class',{
    id:cl.id,directionId:cl.direction.id,code:cl.code,name:cl.name,
    unit:cl.unit,sortOrder:cl.sortOrder,isActive:cl.isActive,
   });
  await tx.stage.create({data:{
   id:stage.id,seasonId:stage.seasonId,stageNumber:stage.stageNumber,name:stage.name,
   city:stage.city??null,date:parsedDate(stage.date,'этап'),venue:stage.venue??null,
   address:stage.address??null,status:stage.status,registrationOpen:stage.registrationOpen,
   registrationStartsAt:maybeDate(stage.registrationStartsAt,'начало регистрации'),
   registrationEndsAt:maybeDate(stage.registrationEndsAt,'завершение регистрации'),
   resultsPublishedAt:maybeDate(stage.resultsPublishedAt,'публикация результатов'),
   rulesSnapshot:maybeJSON(stage.rulesSnapshot),
  }});
  for(const sc of [...stage.stageClasses].sort(sortById))
   await tx.stageClass.create({data:{
    id:sc.id,stageId:stage.id,classId:sc.classId,sortOrder:sc.sortOrder,
    isActive:sc.isActive,participantLimit:sc.participantLimit??null,
    customName:sc.customName??null,description:sc.description??null,
    settings:maybeJSON(sc.settings),
   }});
  progress('SIGNED_POLICY');
  if(plan.snapshot.venuePolicy){
   const policy=plan.snapshot.venuePolicy;
   // The official Prisma migrations seed SiteSettings/default with component
   // catalogs. It is not participant/competition data and may already exist.
   // Preserve those catalogs, but never overwrite a previously approved
   // local/central legal policy or any other settings row.
   const settingsCount=await tx.siteSettings.count();
   if(settingsCount>1)throw new Error('Посторонние настройки в локальной базе');
   const current=await tx.siteSettings.findUnique({
    where:{id:'default'},select:{legal:true,contacts:true,registration:true,catalogs:true},
   });
   if(settingsCount===1&&!current)
    throw new Error('Посторонний ID настроек в локальной базе');
   const currentLegal=current?.legal??{};
   if(currentLegal&&typeof currentLegal==='object'
    &&currentLegal.legalApproved===true&&!shared)
    throw new Error('Нельзя перезаписывать действующую юридическую политику');
   const update={
    ...(policy.vehicleDirectory!==undefined?{catalogs:{...(current?.catalogs??{}),vehicleDirectory:policy.vehicleDirectory}}:{}),
    legal:policy.legal,
    contacts:{...(current?.contacts??{}),email:policy.contactEmail},
    registration:{...(current?.registration??{}),
     enabled:true,rulesDocument:{published:policy.rulesPublished},
     ...(Array.isArray(plan.snapshot.disqualifications)?{
      venueDisqualificationSnapshot:{stageId:stage.id,
       generatedAt:plan.snapshot.generatedAt,records:plan.snapshot.disqualifications},
     }:{})},
   };
   if(current){
    await tx.siteSettings.update({where:{id:'default'},data:update});
   }else{
    await tx.siteSettings.create({data:{
     id:'default',branding:{},homepage:{},stream:{},liveResults:{},
     navigation:{items:[]},social:{},seo:{},footer:{},catalogs:{},
     partners:[],news:[],...update,
    }});
   }
  }
  if(shared&&!plan.snapshot.venuePolicy){
   const current=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true,registration:true}});
   if(current)await tx.siteSettings.update({where:{id:'default'},data:{
    legal:{...(current.legal??{}),legalApproved:false},
    registration:{...(current.registration??{}),enabled:false,rulesDocument:{published:null}},
   }});
  }
  const people=new Map(),cars=new Map(),inspectMap=new Map();
  for(const person of plan.participantDirectory??[]){
   people.set(person.id,person);
   for(const car of person.cars)cars.set(car.id,car);
  }

  for(const r of regs){
   const existingPerson=people.get(r.participant.id);
   if(existingPerson&&[existingPerson.firstName,existingPerson.lastName].join('|')!==[r.participant.firstName,r.participant.lastName].join('|'))
    throw new Error('Несовпадение исходного профиля регистрации и справочника');
   const existingCar=cars.get(r.car.id);
   if(existingCar&&existingCar.participantId!==r.participant.id)
    throw new Error('Автомобиль регистрации принадлежит другому участнику');
   if(!existingPerson)people.set(r.participant.id,r.participant);
   if(!existingCar)cars.set(r.car.id,r.car);
   if(r.stageInspection)inspectMap.set(r.participant.id,r.stageInspection);
  }
  const participantRows=[...people.values()].sort(sortById).map(person=>({
   id:person.id,firstName:person.firstName,lastName:person.lastName,
   middleName:person.middleName??null,city:person.city??null,team:person.team??null,
   isPublic:person.isPublic===true,
  }));
  progress('PARTICIPANTS');
  if(shared){
   for(const data of participantRows)await createShared('participant',data);
  }else await insertBatches('participant',participantRows,tx);
  const carRows=[...cars.values()].sort(sortById).map(car=>({
   id:car.id,participantId:car.participantId,brand:car.brand,model:car.model,
   registrationCountry:car.registrationCountry,registrationNumber:car.registrationNumber,
   color:car.color??null,isPublic:car.isPublic===true,isActive:car.isActive===true,
  }));
  progress('CARS');
  if(shared){
   for(const data of carRows)await createShared('car',data);
  }else await insertBatches('car',carRows,tx);
  progress('CONFIGURATIONS');
  await restoreSignedVenueConfigurations(tx,plan.configurations,{shared});
  progress('REGISTRATIONS');
  for(const r of regs){
   // New signed packages already installed the original version UUIDs and
   // equipment above. Old signed files retain their FK-only fallback.
   if(!pendingRehearsal&&plan.snapshot.configurations===undefined){
    const version=shared?await tx.carConfigurationVersion.findUnique({
     where:{id:r.configurationVersionId},include:{configuration:true},
    }):null;
    if(version&&version.configuration.carId!==r.carId)
     throw new Error('Версия конфигурации принадлежит другому автомобилю');
    if(!version){
     const configId=randomUUID();
     await tx.carConfiguration.create({data:{
      id:configId,carId:r.carId,name:legacyConfigurationName,
      isActive:false,
     }});
     await tx.carConfigurationVersion.create({data:{
      id:r.configurationVersionId,configurationId:configId,version:1,
      additionalDescription:legacyVersionDescription,
     }});
    }
   }
   await tx.registration.create({data:{
    id:r.id,stageId:r.stageId,participantId:r.participantId,carId:r.carId,
    configurationVersionId:r.configurationVersionId,
    configurationSnapshot:r.configurationSnapshot,participantNumber:r.participantNumber,
    source:r.source,status:r.status,registeredAt:parsedDate(r.registeredAt,'регистрация'),
    teamIdAtInspection:r.teamIdAtInspection??null,
    teamNameAtInspection:r.teamNameAtInspection??null,
   }});
   for(const n of r.numbers)
    await tx.registrationNumber.create({data:{
     id:n.id,stageId:stage.id,registrationId:r.id,number:n.number,isPrimary:n.isPrimary,
    }});
   for(const cl of r.classes)
    await tx.registrationClass.create({data:{
     id:cl.id,registrationId:r.id,classId:cl.classId,numberId:cl.numberId,
    }});
   if(r.inspection)await tx.inspection.create({data:{
    id:r.inspection.id,registrationId:r.id,status:r.inspection.status,
    checkedAt:parsedDate(r.inspection.checkedAt,'инспекция'),
    notes:r.inspection.notes??null,
   }});
  }
  progress('INSPECTIONS_RESULTS');
  for(const ins of [...inspectMap.values()].sort(sortById))
   await tx.participantStageInspection.create({data:{
    id:ins.id,participantId:ins.participantId,stageId:ins.stageId,
    status:ins.status,checkedAt:parsedDate(ins.checkedAt,'инспекция'),notes:ins.notes??null,
   }});
  for(const r of regs){
   if(r.stageInspection)
    await tx.registration.update({where:{id:r.id},
     data:{participantStageInspectionId:r.stageInspection.id}});
   for(const cl of r.classes){
    const ins=cl.inspection;
    if(ins)await tx.registrationClassInspection.create({data:{
     id:ins.id,registrationClassId:cl.id,status:ins.status,
     checkedAt:parsedDate(ins.checkedAt,'инспекция'),notes:ins.notes??null,
    }});
   }
   for(const score of r.results)
    await tx.result.create({data:{
     id:score.id,registrationId:r.id,registrationClassId:score.registrationClassId,
     value:String(score.value),unit:score.unit,place:score.place??null,
     isBest:score.isBest===true,verificationStatus:score.verificationStatus,
    }});
  }
  const wroteIndex=await installVenueUsdIdIndex(tx,plan);
  progress('RECEIPT');
  let admittedAt;
  if(pendingRehearsal){
   const rows=await tx.$queryRawUnsafe('SELECT floor(extract(epoch from clock_timestamp()) * 1000)::float8 AS ms');
   const ms=rows[0]?.ms;
   admittedAt=new Date(ms);
   if(!Number.isFinite(ms)||ms<Date.parse(plan.verifiedAt)||ms>Date.parse(plan.snapshot.expiresAt))
    throw new Error('PENDING_VENUE_ADMISSION_EXPIRED');
  }
  await tx.auditLog.create({data:{
   ...(admittedAt?{createdAt:admittedAt}:{}),
   action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stage.id,
   metadata:{sha256:plan.packageHash,...(pendingRehearsal?{packageFormat:2}:{}),...indexReceipt(plan,wroteIndex),registrationCount:regs.length,
    resultCount:plan.summary.results,createdAt:plan.snapshot.generatedAt,verifiedAt:plan.verifiedAt},
  }});
  if(shared){
   const changed=await tx.$executeRawUnsafe('UPDATE venue_private.active_stage SET stage_id=$1 WHERE singleton=true',stage.id);
   if(changed!==1)throw new Error('Не удалось выбрать активный этап: импорт отменён');
  }
  return {...plan.summary,sha256:plan.packageHash};
 },{isolationLevel:'Serializable',timeout:120000});
 }catch(error){
  // Only predefined phase names travel into the Windows error dialog.
  // Keep original exception for tests; never print SQL, PII or credentials.
  if(error&&typeof error==='object'){
   try{error.venueImportPhase=failurePhase}catch{}
  }
  throw error;
 }
}


/** Extend an already installed stage with centrally signed reference identities.
 * Runs only in a short-lived local root importer, with judging paused.
 * Never touches Registration, Result, the original signed baseline or journal.
 * Every INSERT is into an existing central UUID, not a new local-generated ID.
 */
export async function applyVenueParticipantDirectory(plan,prisma,{stageId,refreshRoster=false}={}){
 if(plan?.snapshot?.format===2||plan?.mode==='READ_ONLY_PENDING_EQUIPMENT')throw new Error('PENDING_EQUIPMENT_WRITER_NOT_AVAILABLE');
 if(!plan?.packageHash||!prisma?.$transaction||!Array.isArray(plan.participantDirectory)
  ||plan.snapshot?.stageId!==stageId)
  throw new Error('Нет проверенного справочника для этого этапа');
 let phase='DIRECTORY_PRECHECK';
 try{return await prisma.$transaction(async tx=>{
  await tx.$queryRawUnsafe('SELECT 1::int AS acquired FROM pg_advisory_xact_lock(1827726187)');
  await lockVenueSettings(tx);
  const role=await tx.$queryRawUnsafe('SELECT current_user AS name,rolsuper FROM pg_roles WHERE rolname=current_user');
  if(role.length!==1||role[0].name!=='usd_venue_root'||role[0].rolsuper!==true)
   throw new Error('Пополнение справочника разрешено только локальному root-установщику');
  const installed=await tx.stage.findUnique({where:{id:stageId}});
  if(!installed)throw new Error('Этот этап ещё не установлен');
  const receipts=await tx.auditLog.findFirst({
   where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stageId},
   select:{metadata:true},
  });
  if(receipts?.metadata?.packageFormat!==undefined&&receipts.metadata.packageFormat!==1)
   throw new Error('PENDING_VENUE_REFRESH_NOT_AVAILABLE');
  if(!/^[a-f0-9]{64}$/.test(receipts?.metadata?.sha256??''))
   throw new Error('Нет исходной подписанной установки этапа');
  const active=await tx.$queryRawUnsafe('SELECT stage_id AS "stageId" FROM venue_private.active_stage WHERE singleton=true');
  if(active.length!==1||active[0].stageId!==stageId)
   throw new Error('Нельзя обновить исторический или неактивный этап');
  if(refreshRoster){
   if(plan.snapshot.stage.resultsPublishedAt)throw new Error('ROSTER_RESULTS_PUBLISHED');
   const changes=await tx.$queryRawUnsafe('SELECT EXISTS(SELECT 1 FROM venue_private.operation_journal WHERE stage_id=$1) AS changed',stageId);
   if(changes.length!==1||changes[0].changed)throw new Error('ROSTER_ALREADY_USED');
  }
  const already=await tx.auditLog.findFirst({
   where:{action:'VENUE_PARTICIPANT_DIRECTORY_IMPORTED',entity:'Stage',entityId:stageId},
   orderBy:{createdAt:'desc'},select:{metadata:true},
  });
  if(!refreshRoster&&already?.metadata?.sha256===plan.packageHash)
   return {addedParticipants:0,addedCars:0,replayed:true};
  phase='DIRECTORY_PLATES';
  const lookalike={A:'А',B:'В',E:'Е',K:'К',M:'М',H:'Н',O:'О',P:'Р',C:'С',T:'Т',Y:'У',X:'Х'};
  const normalizedPlate=car=>{
   // Old centrally signed cars may legitimately have no plate assigned yet.
   // Empty identifiers are never evidence that two cars are identical.
   if(!String(car.registrationNumber??'').trim())return '';
   const value=String(car.registrationNumber).normalize('NFKC').toLocaleUpperCase('ru-RU')
    .replace(/[\u200B-\u200D\uFEFF]/g,'').trim();
   const letters=car.registrationCountry==='RU'
    ?[...value].map(x=>lookalike[x]??x).join('').replace(/[|\s.\-_/\\]/g,'')
    :value.replace(/\s+/g,' ');
   return car.registrationCountry+':'+letters.replace(/[^\p{L}\p{N}]/gu,'');
  };
  const currentCars=await tx.car.findMany({select:{id:true,participantId:true,registrationNumber:true,registrationCountry:true}});
  const sourceCarIds=new Set(plan.participantDirectory.flatMap(person=>person.cars.map(car=>car.id)));
  const plates=new Map();
  for(const car of currentCars){
   const plate=normalizedPlate(car);
   if(!plate)continue;
   if(!plates.has(plate))plates.set(plate,new Set());
   plates.get(plate).add(car.id);
  }
  let addedParticipants=0,addedCars=0;
  // Identical plates on different centrally signed car IDs may be historical
  // data; retain both identities. A new local-only car with an occupied plate
  // needs manual review, never an automatic reassignment or overwrite.
  for(const person of plan.participantDirectory){
   for(const car of person.cars){
    const plate=normalizedPlate(car);
    if(!plate)continue;
    const owners=plates.get(plate)??new Set();
    if([...owners].some(id=>id!==car.id&&!sourceCarIds.has(id)))
     throw new Error('MANUAL_REVIEW: госномер уже занят локальным автомобилем под другим ID');
    owners.add(car.id);
    plates.set(plate,owners);
   }
  }
  phase='DIRECTORY_IDENTITIES';
  const localPeople=new Set((await tx.participant.findMany({select:{id:true}})).map(person=>person.id));
  const localCars=new Map(currentCars.map(car=>[car.id,car]));
  const peopleToAdd=[],carsToAdd=[];
  for(const person of plan.participantDirectory){
   if(!localPeople.has(person.id)){
    peopleToAdd.push({
     id:person.id,firstName:person.firstName,lastName:person.lastName,
     middleName:person.middleName??null,city:person.city??null,
     team:person.team??null,isPublic:person.isPublic===true,
    });
   }
   for(const car of person.cars){
    const prior=localCars.get(car.id);
    if(prior){
     if(prior.participantId!==person.id)throw new Error('Автомобиль привязан к другому участнику');
     continue;
    }
    carsToAdd.push({
     id:car.id,participantId:person.id,brand:car.brand,model:car.model,
     registrationCountry:car.registrationCountry,registrationNumber:car.registrationNumber,
     color:car.color??null,isPublic:car.isPublic===true,isActive:car.isActive===true,
    });
   }
  }
  await tx.$queryRawUnsafe("SELECT set_config('usd_venue.importing','true',true)");
  // Match the initial import's bounded batches, without skipDuplicates or
  // updates: concurrent collisions must roll back rather than reassign IDs.
  for(const [model,rows] of [['participant',peopleToAdd],['car',carsToAdd]]){
   for(let offset=0;offset<rows.length;offset+=250){
    const batch=rows.slice(offset,offset+250);
    const inserted=await tx[model].createMany({data:batch});
    if(inserted.count!==batch.length)throw new Error('DIRECTORY_INSERT_COUNT_MISMATCH');
   }
  }
  addedParticipants=peopleToAdd.length;
  addedCars=carsToAdd.length;
  // An upgraded signed directory can add the real configurations of existing
  // central profiles. A locally modified version still blocks the transaction.
  phase='DIRECTORY_CONFIGURATIONS';
  const equipment=await restoreSignedVenueConfigurations(tx,plan.configurations,{shared:true});
  phase='DIRECTORY_USD_ID';
  const wroteIndex=await installVenueUsdIdIndex(tx,plan,{baseline:receipts.metadata,refreshRoster});
  phase='DIRECTORY_ROSTER';
  const roster=refreshRoster?await refreshVenueRegistrations(tx,plan,stageId):{};
  phase='DIRECTORY_RECEIPT';
  await tx.auditLog.create({data:{
   action:'VENUE_PARTICIPANT_DIRECTORY_IMPORTED',entity:'Stage',entityId:stageId,
   metadata:{sha256:plan.packageHash,...indexReceipt(plan,wroteIndex),participantCount:plan.participantDirectory.length,
    addedParticipants,addedCars,...equipment,...roster},
  }});
  return {addedParticipants,addedCars,...equipment,...roster,replayed:false};
 },{isolationLevel:'Serializable',timeout:120000});
 }catch(error){
  if(error&&typeof error==='object'){try{error.venueImportPhase=phase}catch{}}
  throw error;
 }
}

async function refreshVenueRegistrations(tx,plan,stageId){
 const classes=await tx.stageClass.findMany({where:{stageId},select:{classId:true,isActive:true}});
 const enabled=new Map(classes.map(row=>[row.classId,row.isActive]));
 if(enabled.size!==plan.snapshot.stage.stageClasses.length||plan.snapshot.stage.stageClasses.some(row=>
  enabled.get(row.classId)!==row.isActive))throw new Error('ROSTER_STAGE_CLASSES_CHANGED');

 const current=await tx.registration.findMany({where:{stageId},include:{
  numbers:true,classes:{include:{inspection:{select:{id:true}},results:{select:{id:true}}}},
  inspection:{select:{id:true}},results:{select:{id:true}},
 }});
 const existing=new Map(current.map(row=>[row.id,row]));
 const incoming=new Map(plan.registrations.map(row=>[row.id,row]));
 if(current.some(row=>row.status==='ACTIVE'&&!incoming.has(row.id)))throw new Error('ROSTER_SIGNED_REGISTRATION_MISSING');
 const competitionData=row=>Boolean(row.inspection||row.stageInspection||row.participantStageInspectionId||
  row.results?.length||row.classes.some(value=>value.inspection||value.results?.length));
 const orderById=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
 const layout=row=>JSON.stringify({status:row.status,participantNumber:row.participantNumber,
  configurationVersionId:row.configurationVersionId,
  numbers:orderById(row.numbers).map(n=>[n.id,n.number,n.isPrimary]),
  classes:orderById(row.classes).map(c=>[c.id,c.classId,c.numberId]),
 });
 const changes=[];
 for(const row of plan.registrations){
  const old=existing.get(row.id);
  if(old&&(old.participantId!==row.participantId||old.carId!==row.carId))throw new Error('ROSTER_REGISTRATION_OWNER_CHANGED');
  if(old&&layout(old)===layout(row))continue;
  if((old&&competitionData(old))||competitionData(row))throw new Error('ROSTER_COMPETITION_DATA');
  changes.push({row,old});
 }

 // Release only the numbers of changed rows inside this transaction, so a
 // pair of registrations can exchange numbers without transient collisions.
 const assigned=new Set([...current,...plan.registrations].map(row=>row.participantNumber));
 let temporaryNumber=-1;
 for(const {old} of changes){
  if(!old)continue;
  while(assigned.has(temporaryNumber))temporaryNumber--;
  await tx.registrationClass.deleteMany({where:{registrationId:old.id}});
  await tx.registrationNumber.deleteMany({where:{registrationId:old.id}});
  await tx.registration.update({where:{id:old.id},data:{participantNumber:temporaryNumber--}});
 }
 for(const {row,old} of changes){
  const data={configurationVersionId:row.configurationVersionId,configurationSnapshot:row.configurationSnapshot,
   participantNumber:row.participantNumber,status:row.status,source:row.source,
   registeredAt:parsedDate(row.registeredAt,'регистрация')};
  if(old)await tx.registration.update({where:{id:row.id},data});
  else await tx.registration.create({data:{...data,id:row.id,stageId,participantId:row.participantId,carId:row.carId}});
  for(const number of row.numbers)await tx.registrationNumber.create({data:{...number,stageId,registrationId:row.id}});
  for(const {id,classId,numberId} of row.classes)await tx.registrationClass.create({data:{id,classId,numberId,registrationId:row.id}});
 }
 return {refreshedRegistrations:changes.length,activeRegistrations:plan.registrations.filter(r=>r.status==='ACTIVE').length};
}

/** Fixed allowlist only: no SQL text, file paths, names, tokens or private
 * package fields are ever copied into installer stdout. */
export function classifyVenueImportFailure(error){
 const reason=typeof error?.message==='string'?error.message:'';
 if(reason==='PENDING_EQUIPMENT_WRITER_NOT_AVAILABLE')return reason;
 if(/^ROSTER_(ALREADY_USED|STAGE_CLASSES_CHANGED|SIGNED_REGISTRATION_MISSING|REGISTRATION_OWNER_CHANGED|COMPETITION_DATA|RESULTS_PUBLISHED)$/.test(reason))return reason;
 if(reason==='USD_ID_STAGE_PACKAGE_CONFLICT'||reason==='USD_ID_STAGE_PACKAGE_OLDER')return 'INSTALLED_PACKAGE_MISMATCH';
 if(Object.hasOwn(packageExitCodes,error?.venuePackageFailure))return error.venuePackageFailure;
 if(error?.venueConfigurationConflict===true)return 'CONFIGURATION_VERSION_CONFLICT';
 if(reason==='DIRECTORY_INSERT_COUNT_MISMATCH')return 'DIRECTORY_INSERT_COUNT_MISMATCH';
 if(reason==='MANUAL_REVIEW: госномер уже занят локальным автомобилем под другим ID')return 'DIRECTORY_PLATE_CONFLICT';
 if(reason==='Автомобиль привязан к другому участнику')return 'DIRECTORY_CAR_OWNER_CONFLICT';
 if(reason==='Пополнение справочника разрешено только локальному root-установщику')return 'DIRECTORY_ROOT_REQUIRED';
 if(reason==='Нельзя обновить исторический или неактивный этап')return 'DIRECTORY_INACTIVE_STAGE';
 if(reason==='Этот этап ещё не установлен'||reason==='Нет исходной подписанной установки этапа')return 'DIRECTORY_NOT_INSTALLED';
 if(reason==='Отсутствует значение: госномер автомобиля')return 'SIGNED_REGISTRATION_PLATE_MISSING';
 if(reason==='Отсутствует значение: марка автомобиля'||reason==='Отсутствует значение: модель автомобиля')return 'SIGNED_REGISTRATION_CAR_INCOMPLETE';
 if(reason==='Отсутствует значение: фамилия'||reason==='Отсутствует значение: имя')return 'SIGNED_REGISTRATION_NAME_INCOMPLETE';
 if(reason==='Не утверждены юридические документы, контакт или регламент')return 'SIGNED_POLICY_INVALID';
 if(reason==='Некорректный размер справочника участников')return 'SIGNED_DIRECTORY_INVALID';
 if(/Повтор или повреждение участника справочника|Лишние личные поля или повтор участника справочника|Автомобиль принадлежит другому участнику или содержит запрещённые поля|Повтор или повреждение автомобиля справочника/.test(reason))return 'SIGNED_DIRECTORY_INVALID';
 if(/Цифровая подпись не подтверждена|Доверенный отпечаток ключа подписи не совпадает|Контрольная сумма пакета не совпадает|Нужен открытый ключ Ed25519/.test(reason))return 'SIGNATURE_OR_TRUST';
 if(/Адрес локальной базы данных недопустим|Импорт в публичную или постороннюю базу запрещён/.test(reason))return 'LOCAL_DATABASE_CONFIG';
 if(/UUID этапа не совпадает|этапа не совпадает с закреплённым|Импорт разрешён только на локальной площадке/.test(reason))return 'STAGE_SCOPE';

 // Stable, non-sensitive explanations for failures that otherwise appear only
 // as DATABASE_DB_PRECHECK. Never echo underlying SQL, names or connection URL.
 if(/Локальный API не имеет права работать с PostgreSQL superuser/.test(reason))return 'DATABASE_UNSAFE_SUPERUSER_ROLE';
 const sqlstate=typeof error?.meta?.code==='string'?error.meta.code:'';
 if(sqlstate==='42501')return 'DATABASE_PERMISSION_DENIED';
 if(sqlstate==='42P01'||sqlstate==='42703')return 'DATABASE_SCHEMA_MISMATCH';
 if(sqlstate==='28P01'||sqlstate==='28000')return 'DATABASE_AUTH_FAILED';
 if(sqlstate==='3D000')return 'DATABASE_NOT_FOUND';
 if(/^08[0-9A-Z]{3}$/.test(sqlstate))return 'DATABASE_CONNECTION';
 if(/Этап уже импортирован из другого пакета|исходной подписанной установки|пакета не совпадает/.test(reason))return 'INSTALLED_PACKAGE_MISMATCH';
 const phase=['DB_PRECHECK','STAGE_CATALOG','SIGNED_POLICY','PARTICIPANTS','CARS','CONFIGURATIONS','REGISTRATIONS','INSPECTIONS_RESULTS','RECEIPT','DIRECTORY_PRECHECK','DIRECTORY_PLATES','DIRECTORY_IDENTITIES','DIRECTORY_CONFIGURATIONS','DIRECTORY_ROSTER','DIRECTORY_USD_ID','DIRECTORY_RECEIPT','DIRECTORY_PACKAGE_VALIDATION']
  .includes(error?.venueImportPhase)?error.venueImportPhase:null;
 const prismaCode=typeof error?.code==='string'&&/^P(?:10(?:0[0-3]|17)|20(?:00|02|03|04|10|11|21|22|24|25|28|34))$/.test(error.code)
  ?error.code:null;
 if(prismaCode)return 'DATABASE_'+prismaCode+(phase?'_'+phase:'');
 if(phase)return 'DATABASE_'+phase;
 return 'UNCLASSIFIED';
}
async function main(){
 const [file,keyFile,mode,confirmedId,...extra]=process.argv.slice(2);
 if(!file||!keyFile||extra.length||!['--dry-run','--apply','--check-installed','--check-uninstalled','--apply-directory','--prepare-roster','--check-pending-stage'].includes(mode)
  ||((mode==='--apply'||mode==='--check-pending-stage')&&!confirmedId))
  throw new Error('Usage: import-stage.mjs STAGE.json PUBLIC_KEY.pem --dry-run OR --apply STAGE_UUID OR --check-pending-stage BASELINE_SHA256');
 if((await stat(file)).size>MAX_FILE)throw new Error('Пакет слишком большой');
 const [raw,key]=await Promise.all([readFile(file,'utf8'),readFile(keyFile,'utf8')]);
 const signed=JSON.parse(raw);
 if(mode==='--check-pending-stage'){
  const summary=await inspectPendingVenueStageImport(signed,key,process.env,confirmedId);
  process.stdout.write(JSON.stringify(summary)+'\n');
  return;
 }
 // Reject v2 at the legacy transport boundary before loading Prisma or
 // connecting to a database. Registration writer compatibility is separate.
 if(signed?.snapshot?.format===2)throw new Error('PENDING_EQUIPMENT_WRITER_NOT_AVAILABLE');
 if(mode==='--dry-run'){
  const plan=planVenueStageImport(signed,key,process.env);
  process.stdout.write('USD VENUE IMPORT DRY RUN — NO DATABASE CONNECTION\n');
  process.stdout.write(JSON.stringify({...plan.summary,sha256:plan.packageHash})+'\n');
  return;
 }
 assertVenueImportEnvironment(process.env,signed?.snapshot?.stageId);
 // Resolve Prisma dependencies ONLY AFTER security, signature and dry-run gates.
 const require=createRequire(import.meta.url);
 const {PrismaPg}=require('@prisma/adapter-pg');
 const {PrismaClient}=require('/app/dist/generated/prisma/client.js');
 const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
 try{
  if(mode==='--check-uninstalled'){
   const stageId=signed.snapshot.stageId;
   if(await prisma.stage.findUnique({where:{id:stageId},select:{id:true}}))
    throw Object.assign(new Error('Этап уже есть в локальной базе'),{venuePackageFailure:'STAGE_ALREADY_INSTALLED'});
   const receipt=await prisma.auditLog.findFirst({
    where:{action:'VENUE_STAGE_PACKAGE_IMPORTED',entity:'Stage',entityId:stageId},select:{id:true},
   });
   if(receipt)throw Object.assign(new Error('Найдена запись об импорте этапа'),{venuePackageFailure:'STAGE_ALREADY_INSTALLED'});
   return;
  }
  let plan;
  try{plan=await planInstalledVenueStageImport(signed,key,process.env,prisma)}catch(error){
   if((mode==='--apply-directory'||mode==='--prepare-roster')&&error&&typeof error==='object'){
    try{error.venueImportPhase='DIRECTORY_PACKAGE_VALIDATION'}catch{}
   }
   throw error;
  }
  if(mode==='--apply-directory'||mode==='--prepare-roster'){
   const imported=await applyVenueParticipantDirectory(plan,prisma,{stageId:plan.snapshot.stageId,refreshRoster:mode==='--prepare-roster'});
   process.stdout.write('USD VENUE PARTICIPANT DIRECTORY IMPORTED — EXISTING IDS PRESERVED\n');
   process.stdout.write(JSON.stringify(imported)+'\n');
   return;
  }
  if(mode==='--check-installed'){
   await assertInstalledVenueStageReceipt(plan,prisma);
   process.stdout.write('USD VENUE PACKAGE VERIFIED — NO DATABASE WRITES\n');
   process.stdout.write(JSON.stringify(plan.summary)+'\n');
   return;
  }
  if(confirmedId!==plan.summary.stageId)throw new Error('UUID не совпадает с этапом');
  const result=await applyVenueStageImport(plan,prisma,{
   shared:process.env.VENUE_SHARED_IMPORT==='true',
   onProgress:phase=>process.stderr.write('USD VENUE IMPORT PHASE: '+phase+'\n'),
  });
  process.stdout.write('USD VENUE STAGE IMPORTED INTO ISOLATED LOCAL DB\n');
  process.stdout.write(JSON.stringify(result)+'\n');
 }finally{await prisma.$disconnect()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(error=>{
  // Fixed diagnostic codes only. Never echo the underlying error string:
  // it could contain credentials, a file path, SQL or participant metadata.
  const code=classifyVenueImportFailure(error);
  console.error('USD VENUE IMPORT REFUSED: '+code);
  process.exitCode=packageExitCodes[code]??1;
 });
}
