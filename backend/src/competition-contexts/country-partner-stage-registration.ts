import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {currentProtocolConsentVersion} from '../auth/protocol-consent-document';
import {type CountryPartnerAdminCredential,withCountryPartnerAdmin} from './country-partner-admin-authority';
import {lockCountryPartnerCalendarStage,readCountryPartnerCalendarStage} from './country-partner-stages';
import {countryCalendarPublicationReceipt,matchesCountryCalendarPublication} from './country-partner-calendar-publication';
import {countryStageRegistrationProof,countryStageTerminalProof,readCountryStageConfiguredClasses} from './country-partner-stage-registration-proof';
import {currentPolicy} from './national-intake-readiness';
import {isCanonicalStageInstant} from './stage-draft-revision';
export {assertCountryStageIntakeConfigured,assertCountryStageIntakeOpen} from './country-partner-stage-registration-proof';
type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type CatalogClass={classId:string;participantLimit:number|null};
type Input={operationId:string;expectedRevision:string;action:'OPEN';classes:CatalogClass[];registrationStartsAt:string;registrationEndsAt:string}|{operationId:string;expectedRevision:string;action:'CLOSE'};
const invalid=()=>new BadRequestException('Укажите точную версию этапа, классы и сроки регистрации');
const stale=()=>new ConflictException('Этап или настройки регистрации изменились');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
function exact(v:unknown,keys:string[]){if(!v||typeof v!=='object'||isProxy(v)||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw invalid();const ds=Object.getOwnPropertyDescriptors(v);if(Reflect.ownKeys(ds).length!==keys.length||keys.some(k=>!Object.hasOwn(ds,k)||!ds[k].enumerable||!Object.hasOwn(ds[k],'value')))throw invalid();return Object.fromEntries(keys.map(k=>[k,ds[k].value]));}
export function readCountryStageRegistrationInput(v:unknown):Input{
 if(!v||typeof v!=='object'||isProxy(v))throw invalid();const a=Object.getOwnPropertyDescriptor(v,'action')?.value;
 const p=exact(v,a==='OPEN'?['operationId','expectedRevision','action','classes','registrationStartsAt','registrationEndsAt']:['operationId','expectedRevision','action']);
 if(!uuid(p.operationId)||!isCanonicalStageInstant(p.expectedRevision)||!['OPEN','CLOSE'].includes(p.action))throw invalid();
 if(p.action==='CLOSE')return p as Input;
 if(!Array.isArray(p.classes)||isProxy(p.classes)||p.classes.length<1||p.classes.length>128||!isCanonicalStageInstant(p.registrationStartsAt)||!isCanonicalStageInstant(p.registrationEndsAt)||p.registrationStartsAt>=p.registrationEndsAt)throw invalid();
 const ds=Object.getOwnPropertyDescriptors(p.classes);if(Reflect.ownKeys(ds).length!==p.classes.length+1)throw invalid();
 const classes=Array.from({length:p.classes.length},(_,i)=>{const d=ds[String(i)];if(!d||!Object.hasOwn(d,'value'))throw invalid();const x=exact(d.value,['classId','participantLimit']);if(!id(x.classId)||x.participantLimit!==null&&(!Number.isSafeInteger(x.participantLimit)||x.participantLimit<1||x.participantLimit>10000))throw invalid();return x as CatalogClass;});
 if(new Set(classes.map(c=>c.classId)).size!==classes.length)throw invalid();
 return {...p,classes} as Input;
}
function release(){const sha=readReleaseInfo().revision;if(process.env.USD_VENUE_LAN_MODE==='true'||process.env.USD_COUNTRY_STAGE_REGISTRATION!=='country-stage-registration-v1'||!(/^[a-f0-9]{40}$/.test(sha))||process.env.USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA!==sha)return null;return sha;}
function requireRelease(){const sha=release();if(!sha)throw new ServiceUnavailableException('Национальная регистрация отключена');return sha;}
async function legalRules(tx:Tx,sha:string,country:string,series:string){
 const policy=currentPolicy(sha,country,series);if(!policy)throw new ConflictException('Юридическая политика страны не утверждена');
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 const s=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true,registration:true,contacts:true,footer:true}});
 const legal=s?.legal as Record<string,unknown>|null,reg=s?.registration as {rulesDocument?:{published?:{id?:unknown;blocks?:unknown[];fileName?:unknown;url?:unknown;publishedAt?:unknown}}}|null,p=reg?.rulesDocument?.published;
 const contacts=s?.contacts as {email?:unknown}|null,footer=s?.footer as {email?:unknown}|null;
 const nonblank=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
 if(!legal||legal.legalApproved!==true||legal.legalVersion!==policy.legalVersion||currentProtocolConsentVersion(legal)!==policy.protocolVersion||![legal.ipName,legal.privacyText,legal.consentText,legal.termsText,contacts?.email??footer?.email].every(nonblank)||!p||p.id!==policy.rulesRevision||!Array.isArray(p.blocks)||!p.blocks.length)throw new ConflictException('Документы страны не соответствуют утверждённой версии');
 const rules={revisionId:p.id,blocks:p.blocks,fileName:String(p.fileName??'Регламент USD'),url:String(p.url??''),publishedAt:String(p.publishedAt??''),capturedAt:new Date().toISOString()};
 if(JSON.stringify(rules).length>1000000)throw stale();return {rules,legalEvidenceDigest:policy.legalEvidenceDigest};
}
export function readCountryStageRegistration(db:Db,req:CountryPartnerAdminCredential,stageId:string){
 if(!id(stageId))throw invalid();return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
  const stage=await readCountryPartnerCalendarStage(tx,scope,stageId),pub=await countryCalendarPublicationReceipt(tx,stageId);
  const terminal=stage.status==='COMPLETED'&&pub?await countryStageTerminalProof(tx,stageId):null;
  if(stage.status==='COMPLETED'&&pub&&(!terminal||terminal.revision!==stage.revision||terminal.publicationOperationId!==pub.operationId))throw stale();
  const p=terminal??await countryStageRegistrationProof(tx,stageId);
  if(p&&p.safe!==true)throw stale();
  const configuredClasses=p?readCountryStageConfiguredClasses(p.classes):[];
  const configuredIds=configuredClasses.map(c=>c.classId);
  const activeClasses=await tx.class.findMany({where:p?{id:{in:configuredIds}}:{isActive:true,direction:{isActive:true}},select:{id:true,name:true,direction:{select:{name:true}}},orderBy:{id:'asc'},take:129});
  if(activeClasses.length>128||p&&activeClasses.length!==configuredIds.length)throw stale();
  const sha=release();let legalReady=false;if(sha&&!p&&pub){try{await legalRules(tx,sha,scope.countryCode,scope.seriesCode);legalReady=true;}catch(e){if(!(e instanceof ConflictException))throw e;}}
  return {stageId,revision:stage.revision,status:p?.action??'UNCONFIGURED',canOpen:legalReady&&!p&&!!pub&&await matchesCountryCalendarPublication(tx,scope,stage,pub),canClose:!!release()&&p?.action==='OPEN',classes:activeClasses.map(c=>({classId:c.id,name:c.name,direction:c.direction.name})),configuredClasses,officialProtocolPublished:!!terminal,officialProtocolPublishedAt:terminal?.officialProtocolPublishedAt??null,registrationStartsAt:p?.registrationStartsAt??null,registrationEndsAt:p?.registrationEndsAt??null,onlinePayment:false};
 });
}
export async function writeCountryStageRegistration(db:Db,req:CountryPartnerAdminCredential,stageId:string,v:unknown){
 if(!id(stageId))throw invalid();const input=readCountryStageRegistrationInput(v);requireRelease();
 return withCountryPartnerAdmin(db,req,true,async(tx,scope)=>{
  const sha=requireRelease(),stage=await lockCountryPartnerCalendarStage(tx,scope,stageId),pub=await countryCalendarPublicationReceipt(tx,stageId);
  if(!pub||stage.status!=='PUBLISHED')throw stale();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-registration-op'),hashtext(${input.operationId}))`;
  const digest=createHash('sha256').update(JSON.stringify([scope.actorId,scope.operationId,scope.receiptDigest,stageId,input])).digest('hex');
  const existing=await tx.$queryRaw<{stageId:string;requestDigest:string;action:string;operationId:string}[]>`SELECT "stageId","requestDigest",action,"operationId"::text FROM "CountryPartnerStageRegistrationOperation" WHERE "operationId"=${input.operationId}::uuid LIMIT 1`;
  const p=await countryStageRegistrationProof(tx,stageId);
  if(existing[0]){if(existing[0].stageId!==stageId||existing[0].requestDigest!==digest||existing[0].action!==input.action||p?.safe!==true||p.action!==input.action)throw stale();return {stageId,revision:p.revision,status:p.action,operationId:input.operationId,replayed:true,onlinePayment:false};}
  if(stage.revision!==input.expectedRevision||p&&p.safe!==true)throw stale();
  let rules:unknown,classes:CatalogClass[],start:string,end:string,legalEvidenceDigest:string;
  if(input.action==='OPEN'){
   if(p||!await matchesCountryCalendarPublication(tx,scope,stage,pub)||Date.parse(input.registrationEndsAt)>Date.parse(pub.startsAt)+24*3600000||Date.parse(input.registrationEndsAt)<=Date.now())throw stale();
   const legal=await legalRules(tx,sha,scope.countryCode,scope.seriesCode);rules=legal.rules;legalEvidenceDigest=legal.legalEvidenceDigest;classes=input.classes;start=input.registrationStartsAt;end=input.registrationEndsAt;
   await tx.$queryRaw`SELECT c.id FROM "Class" c JOIN "Direction" d ON d.id=c."directionId" WHERE c.id=ANY(${classes.map(c=>c.classId)}::text[]) AND c."isActive" AND d."isActive" FOR SHARE OF c,d`.then((rows:unknown)=>{if(!Array.isArray(rows)||rows.length!==classes.length)throw stale();});
  }else{
   if(p?.action!=='OPEN')throw stale();
   const [r]=await tx.$queryRaw<{rulesSnapshot:unknown;classes:CatalogClass[];legalEvidenceDigest:string}[]>`SELECT "rulesSnapshot",classes,"legalEvidenceDigest" FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=${stageId} AND action='OPEN'`;if(!r)throw stale();rules=r.rulesSnapshot;classes=r.classes;legalEvidenceDigest=r.legalEvidenceDigest;start=p.registrationStartsAt;end=p.registrationEndsAt;
  }
  const revision=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1)).toISOString();
  await tx.$executeRaw`INSERT INTO "CountryPartnerStageRegistrationOperation" ("operationId","stageId","publicationOperationId","actorId","grantOperationId","grantReceiptDigest",action,"previousRevision",revision,"rulesSnapshot",classes,"registrationStartsAt","registrationEndsAt","legalEvidenceDigest","releaseSha","requestDigest") VALUES (${input.operationId}::uuid,${stageId},${pub.operationId}::uuid,${scope.actorId},${scope.operationId}::uuid,${scope.receiptDigest},${input.action},${stage.revision}::timestamptz,${revision}::timestamptz,${JSON.stringify(rules)}::jsonb,${JSON.stringify(classes)}::jsonb,${start}::timestamptz AT TIME ZONE 'UTC',${end}::timestamptz AT TIME ZONE 'UTC',${legalEvidenceDigest},${sha},${digest})`;
  if(input.action==='OPEN')await tx.stageClass.createMany({data:classes.map((c,i)=>({...c,stageId,sortOrder:i}))});
  const changed=await tx.$executeRaw`UPDATE "Stage" SET "registrationOpen"=${input.action==='OPEN'},"rulesSnapshot"=${JSON.stringify(rules)}::jsonb,"registrationStartsAt"=${start}::timestamptz AT TIME ZONE 'UTC',"registrationEndsAt"=${end}::timestamptz AT TIME ZONE 'UTC',"updatedAt"=${revision}::timestamptz WHERE id=${stageId} AND "updatedAt"=${stage.revision}::timestamptz`;
  if(changed!==1||(await countryStageRegistrationProof(tx,stageId))?.safe!==true)throw stale();
  await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_STAGE_REGISTRATION_'+input.action,entity:'Stage',entityId:stageId,metadata:{operationId:input.operationId,publicationOperationId:pub.operationId,revision,onlinePayment:false}}});
  return {stageId,revision,status:input.action,operationId:input.operationId,replayed:false,onlinePayment:false};
 });
}
