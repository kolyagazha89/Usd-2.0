import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {draftCountryCode} from './draft-catalog-validation';
import type {CountryPartnerAdminCredential} from './country-partner-admin-authority';
import {readNationalIntakeV2Quote,registerNationalIntakeV2} from './national-intake-v2';

type Tx=Prisma.TransactionClient;
type Db=Pick<PrismaService,'$transaction'>;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.@:-]{1,160}$/.test(v);
const revision=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const country=(v:unknown):v is string=>{try{return typeof v==='string'&&draftCountryCode(v)===v;}catch{return false;}};
const year=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const invalid=()=>new BadRequestException('Укажите отдельное подтверждение исторического представительства и точную версию политики');
const held=()=>new ConflictException('Историческое представительство требует сверки');
const disabled=()=>new ServiceUnavailableException('Историческое представительство пока отключено');
const denied=()=>new ForbiddenException('Историческое представительство подтверждает только владелец профиля при новой предрегистрации');
const sha=(v:Buffer)=>createHash('sha256').update(v).digest('hex');
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;
 const ds=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(ds).length!==keys.length||keys.some(k=>!Object.hasOwn(ds,k)||!ds[k].enumerable||!Object.hasOwn(ds[k],'value')))return null;
 return Object.fromEntries(keys.map(k=>[k,ds[k].value])) as Record<string,unknown>;
}
const captureKeys=['affirmed','representedCountryCode','expectedDeclarationRevision','expectedPolicyDigest','captureConsentVersion'];
function captureInput(raw:unknown){
 const r=exact(raw,captureKeys);
 if(!r||r.affirmed!==true||!country(r.representedCountryCode)||!uuid(r.expectedDeclarationRevision)||!digest(r.expectedPolicyDigest)||!version(r.captureConsentVersion))throw invalid();
 return {representedCountryCode:r.representedCountryCode,expectedDeclarationRevision:r.expectedDeclarationRevision,expectedPolicyDigest:r.expectedPolicyDigest,captureConsentVersion:r.captureConsentVersion};
}
/** An independent release-owned document for private event capture only.
 * Digest pin is configured separately, not supplied by the athlete or
 * derived from an existing intake/publication/qualification policy. No real
 * policy is bundled/activated. Approval of retention/legal terms is a
 * prerequisite, not a result of this structural parser. */
export function parseAthleteRepresentationCapturePolicy(raw:unknown,release:string){
 const p=exact(raw,['version','releaseRevision','purpose','decision','stageId','seasonId','seasonYear','seriesCode','hostCountryCode','captureConsentVersion','privacyConsentVersion','retentionPolicyDigest']);
 if(!p||p.version!==1||!revision(release)||p.releaseRevision!==release||p.purpose!=='PRIVATE_EVENT_REPRESENTATION_CAPTURE_ONLY'||p.decision!=='APPROVED'||!id(p.stageId)||!id(p.seasonId)||!year(p.seasonYear)||!series(p.seriesCode)||['RU','INT'].includes(p.seriesCode)||!country(p.hostCountryCode)||p.hostCountryCode==='RU'||!version(p.captureConsentVersion)||!version(p.privacyConsentVersion)||!digest(p.retentionPolicyDigest))return null;
 return {stageId:p.stageId,seasonId:p.seasonId,seasonYear:p.seasonYear,seriesCode:p.seriesCode,hostCountryCode:p.hostCountryCode,captureConsentVersion:p.captureConsentVersion,privacyConsentVersion:p.privacyConsentVersion,retentionPolicyDigest:p.retentionPolicyDigest,releaseSha:release};
}
function currentCapturePolicy(){
 const release=readReleaseInfo().revision;
 if(process.env.USD_VENUE_LAN_MODE==='true'||process.env.USD_ATHLETE_REPRESENTATION_CAPTURE!=='national-self-registration-v1'||!revision(release)||process.env.USD_ATHLETE_REPRESENTATION_CAPTURE_RELEASE_SHA!==release||!digest(process.env.USD_ATHLETE_REPRESENTATION_CAPTURE_POLICY_SHA256))throw disabled();
 try{
  const body=readFileSync(resolve(process.cwd(),'usd-athlete-representation-capture-policy.json'));
  if(body.length>16384)throw disabled();
  const capturePolicyDigest=sha(body);
  if(capturePolicyDigest!==process.env.USD_ATHLETE_REPRESENTATION_CAPTURE_POLICY_SHA256)throw disabled();
  const policy=parseAthleteRepresentationCapturePolicy(JSON.parse(body.toString('utf8')),release);
  if(!policy)throw disabled();
  return {...policy,capturePolicyDigest};
 }catch{throw disabled();}
}
type EvidenceRow={registrationId:string;stageId:string;seasonId:string;seasonYear:number;seriesCode:string;hostCountryCode:string;representedCountryCode:string;declarationRevision:string;declaredAt:Date;registeredAt:Date;capturedAt:Date;capturePolicyDigest:string;retentionPolicyDigest:string;captureConsentVersion:string;privacyConsentVersion:string;releaseSha:string;admissionReceiptDigest:string;receiptDigest:string;safe:boolean};
async function readRow(tx:Tx,registrationId:string){
 const rows=await tx.$queryRaw<EvidenceRow[]>`SELECT q."registrationId",q."stageId",q."seasonId",q."seasonYear",q."seriesCode",q."hostCountryCode",q."representedCountryCode",q."declarationRevision"::text,q."declaredAt",q."registeredAt",q."capturedAt",q."capturePolicyDigest",q."retentionPolicyDigest",q."captureConsentVersion",q."privacyConsentVersion",q."releaseSha",q."admissionReceiptDigest",q."receiptDigest",usd_rep_capture_receipt_safe(q) AS safe FROM "AthleteRegistrationRepresentationReceipt" q WHERE q."registrationId"=${registrationId}`;
 if(rows.length>1)throw held();
 return rows[0]??null;
}
const registrationKeys=['stageId','participantId','carId','classIds','configurationVersionId','operationId','quoteDigest','rulesAccepted'];
function strictRegisterInput(raw:unknown){
 const r=exact(raw,registrationKeys);if(!r||!Array.isArray(r.classIds)||isProxy(r.classIds)||Object.getPrototypeOf(r.classIds)!==Array.prototype)throw invalid();
 const ds=Object.getOwnPropertyDescriptors(r.classIds);const n=r.classIds.length;
 if(n<1||n>100||Reflect.ownKeys(ds).length!==n+1||Array.from({length:n},(_,i)=>ds[String(i)]).some(d=>!d?.enumerable||!Object.hasOwn(d,'value')))throw invalid();
 return readNationalIntakeV2Quote({...r,classIds:Array.from({length:n},(_,i)=>ds[String(i)].value)},true) as ReturnType<typeof readNationalIntakeV2Quote>&{operationId:string};
}

/** Internal, unmounted adapter over the actual authenticated SELF V2 intake.
 * Ordinary V2 register routes never call this function. The adapter only
 * places transaction-local intent before the existing trusted transaction;
 * native registration-insert and admission-insert triggers alone capture
 * and finalize the receipt. Replay checks an existing exact receipt and
 * cannot retroactively attach evidence to any ordinary earlier admission.
 * No online payment, public publication or sporting eligibility authority. */
export async function registerNationalSelfWithRepresentationEvidence(db:Db,req:CountryPartnerAdminCredential,registration:unknown,affirmation:unknown){
 const input=strictRegisterInput(registration),accepted=captureInput(affirmation),policy=currentCapturePolicy();
 const actorId=req.user?.sub;
 if(!id(actorId)||req.user.role!=='PARTICIPANT'||req.user.customRoleId||req.user.participantId!==input.participantId)throw denied();
 if(input.stageId!==policy.stageId||accepted.captureConsentVersion!==policy.captureConsentVersion||accepted.expectedPolicyDigest!==policy.capturePolicyDigest)throw held();
 const intent={version:1,registrationId:input.operationId,participantId:input.participantId,actorId,stageId:policy.stageId,seasonId:policy.seasonId,seasonYear:policy.seasonYear,seriesCode:policy.seriesCode,hostCountryCode:policy.hostCountryCode,representedCountryCode:accepted.representedCountryCode,declarationRevision:accepted.expectedDeclarationRevision,capturePolicyDigest:policy.capturePolicyDigest,retentionPolicyDigest:policy.retentionPolicyDigest,captureConsentVersion:policy.captureConsentVersion,privacyConsentVersion:policy.privacyConsentVersion,releaseSha:policy.releaseSha};
 let saved:EvidenceRow|null=null;
 // V2 has a single callback transaction entrypoint (not a batch). The
 // adapter forwards exactly that callback/options to the original Db. No
 // transaction/service is reimplemented and no auth checks are substituted.
 const transaction=async<T>(run:(tx:Tx)=>Promise<T>,options?:{maxWait?:number;timeout?:number;isolationLevel?:Prisma.TransactionIsolationLevel})=>{
  if(typeof run!=='function')throw held();
  return db.$transaction(async tx=>{
   const context=JSON.stringify(intent);
   const [mode]=await tx.$queryRaw<{setting:string|null}[]>`SELECT current_setting('usd.athlete_rep_capture_intent',true) AS setting`;
   if(mode?.setting)throw held();
   const [set]=await tx.$queryRaw<{setting:string}[]>`SELECT set_config('usd.athlete_rep_capture_intent',${context},true) AS setting`;
   if(set?.setting!==context)throw held();
   const result=await run(tx);
   // Must use the original V2 result and same transaction. Even on replay
   // a receipt must already exist and match the original accepted revision.
   const r=await readRow(tx,input.operationId);
   if(!r||!r.safe||r.registrationId!==input.operationId||r.stageId!==policy.stageId||r.seasonId!==policy.seasonId||r.seasonYear!==policy.seasonYear||r.seriesCode!==policy.seriesCode||r.hostCountryCode!==policy.hostCountryCode||r.representedCountryCode!==accepted.representedCountryCode||r.declarationRevision!==accepted.expectedDeclarationRevision||r.capturePolicyDigest!==policy.capturePolicyDigest||r.retentionPolicyDigest!==policy.retentionPolicyDigest||r.captureConsentVersion!==policy.captureConsentVersion||r.privacyConsentVersion!==policy.privacyConsentVersion||r.releaseSha!==policy.releaseSha||!digest(r.receiptDigest)||await tx.athleteRegistrationRepresentationPending.findUnique({where:{registrationId:input.operationId},select:{registrationId:true}})||currentCapturePolicy().capturePolicyDigest!==policy.capturePolicyDigest)throw held();
   saved=r;
   return result;
  },options);
 };
 // The Prisma overload also accepts a batch; V2 always invokes the callback
 // and the adapter above explicitly refuses any other shape.
 const ordinary=await registerNationalIntakeV2({$transaction:transaction as Db['$transaction']},req,input,true);
 if(saved===null)throw held();
 const receipt=saved as EvidenceRow;
 return {registration:ordinary,representationReceipt:{status:'EVIDENCE_RECORDED' as const,receiptDigest:receipt.receiptDigest,capturePolicyPinnedAtWrite:true as const,qualificationAuthorized:false as const,publicRepresentationAuthorized:false as const,awardAuthorized:false as const}};
}

/** Same-registration historical evidence only. A receipt survives subsequent
 * declaration changes/deletion; it is not citizenship, identity proof, a
 * cross-event country assignment or a legal/publication/qualification grant.
 * Internal reader outputs confidential country/revision and digests only. */
export async function readHistoricalRegistrationRepresentation(tx:Tx,input:unknown){
 const r=exact(input,['registrationId','stageId','seasonId','seriesCode','hostCountryCode','year']);
 if(!r||!id(r.registrationId)||!id(r.stageId)||!id(r.seasonId)||!series(r.seriesCode)||!country(r.hostCountryCode)||!year(r.year))throw invalid();
 const [mode]=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regprocedure('public.usd_rep_capture_receipt_safe("AthleteRegistrationRepresentationReceipt")') IS NOT NULL AS "schemaReady"`;
 if(mode?.readOnly!=='on'||!['repeatable read','serializable'].includes(mode.isolation)||!mode.schemaReady)throw held();
 const target=await tx.registration.findUnique({where:{id:r.registrationId},select:{stageId:true,stage:{select:{isDeleted:true,seasonId:true,hostCountryCode:true,season:{select:{id:true,year:true,seriesCode:true}}}}}});
 if(!target||target.stage.isDeleted||target.stageId!==r.stageId||target.stage.seasonId!==r.seasonId||target.stage.hostCountryCode!==r.hostCountryCode||target.stage.season.id!==r.seasonId||target.stage.season.year!==r.year||target.stage.season.seriesCode!==r.seriesCode)throw held();
 const receipt=await readRow(tx,r.registrationId);
 if(!receipt)return {status:'HOLD_NO_EVENT_REPRESENTATION_RECEIPT' as const,evidence:null,capturePolicyApprovalProven:false as const,actualEventParticipationProven:false as const,identityOrCitizenshipProven:false as const,qualificationAuthorized:false as const,publicRepresentationAuthorized:false as const,awardAuthorized:false as const};
 if(!receipt.safe||receipt.stageId!==r.stageId||receipt.seasonId!==r.seasonId||receipt.seasonYear!==r.year||receipt.seriesCode!==r.seriesCode||receipt.hostCountryCode!==r.hostCountryCode||!country(receipt.representedCountryCode)||!uuid(receipt.declarationRevision)||!digest(receipt.receiptDigest)||!digest(receipt.admissionReceiptDigest))throw held();
 const evidence={representedCountryCode:receipt.representedCountryCode,declarationRevision:receipt.declarationRevision,declaredAt:receipt.declaredAt,registeredAt:receipt.registeredAt,capturedAt:receipt.capturedAt,capturePolicyDigest:receipt.capturePolicyDigest,retentionPolicyDigest:receipt.retentionPolicyDigest,captureConsentVersion:receipt.captureConsentVersion,admissionReceiptDigest:receipt.admissionReceiptDigest,receiptDigest:receipt.receiptDigest};
 return {status:'EVENT_REPRESENTATION_EVIDENCE_VERIFIED' as const,evidence,capturePolicyApprovalProven:false as const,actualEventParticipationProven:false as const,identityOrCitizenshipProven:false as const,qualificationAuthorized:false as const,publicRepresentationAuthorized:false as const,awardAuthorized:false as const};
}

/** Bounded stage-level structural coverage for a future national-to-final
 * qualification engine. Includes both receipt and admission/registration
 * provenance directions. Does not infer cross-event athlete identity or
 * actual qualifying participation, and never approves archived policy. */
export async function readStageRegistrationRepresentationEvidence(tx:Tx,input:unknown){
 const r=exact(input,['stageId','seasonId','seriesCode','year','countryCode','hostCountryCode']);
 if(!r||!id(r.stageId)||!id(r.seasonId)||!series(r.seriesCode)||!year(r.year)||!country(r.hostCountryCode)||(r.countryCode!==null&&!country(r.countryCode))||(r.seriesCode==='INT')!==(r.countryCode===null)||(r.seriesCode==='RU')!==(r.countryCode==='RU')||(r.countryCode!==null&&r.countryCode!==r.hostCountryCode))throw invalid();
 const [mode]=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regprocedure('public.usd_rep_capture_receipt_safe("AthleteRegistrationRepresentationReceipt")') IS NOT NULL AS "schemaReady"`;
 if(mode?.readOnly!=='on'||!['repeatable read','serializable'].includes(mode.isolation)||!mode.schemaReady)throw held();
 const stage=await tx.stage.findUnique({where:{id:r.stageId},select:{id:true,seasonId:true,hostCountryCode:true,isDeleted:true,status:true,updatedAt:true,season:{select:{id:true,year:true,seriesCode:true,series:{select:{code:true,kind:true,countryCode:true}}}}}});
 if(!stage||stage.isDeleted||stage.seasonId!==r.seasonId||stage.hostCountryCode!==r.hostCountryCode||stage.season.id!==r.seasonId||stage.season.year!==r.year||stage.season.seriesCode!==r.seriesCode||stage.season.series?.code!==r.seriesCode||stage.season.series.countryCode!==r.countryCode||stage.season.series.kind!==(r.countryCode===null?'INTERNATIONAL':'NATIONAL'))throw held();
 const max=300;
 const registrations=await tx.registration.findMany({where:{stageId:r.stageId},orderBy:{id:'asc'},take:max+1,select:{id:true,status:true}});
 if(registrations.length>max)throw held();
 const rows=await tx.$queryRaw<{registrationId:string;stageId:string;seasonId:string;seasonYear:number;seriesCode:string;hostCountryCode:string;representedCountryCode:string;declarationRevision:string;receiptDigest:string;admissionReceiptDigest:string;safe:boolean}[]>`
 WITH targets AS (
  (SELECT q."registrationId" FROM "AthleteRegistrationRepresentationReceipt" q WHERE q."stageId"=${r.stageId} ORDER BY q."registrationId" LIMIT ${max+1})
  UNION (SELECT q."registrationId" FROM "CountryNationalAdmissionWitness" w JOIN "AthleteRegistrationRepresentationReceipt" q ON q."registrationId"=w."registrationId" WHERE w."stageId"=${r.stageId} ORDER BY q."registrationId" LIMIT ${max+1})
  UNION (SELECT q."registrationId" FROM "Registration" reg JOIN "AthleteRegistrationRepresentationReceipt" q ON q."registrationId"=reg.id WHERE reg."stageId"=${r.stageId} ORDER BY q."registrationId" LIMIT ${max+1})
  ORDER BY "registrationId" LIMIT ${max+1}
 )
 SELECT q."registrationId",q."stageId",q."seasonId",q."seasonYear",q."seriesCode",q."hostCountryCode",q."representedCountryCode",q."declarationRevision"::text,q."receiptDigest",q."admissionReceiptDigest",usd_rep_capture_receipt_safe(q) AS safe
 FROM targets t JOIN "AthleteRegistrationRepresentationReceipt" q ON q."registrationId"=t."registrationId" ORDER BY q."registrationId" LIMIT ${max+1}`;
 const ids=new Map(registrations.map(x=>[x.id,x.status]));
 if(rows.length>max||new Set(rows.map(x=>x.registrationId)).size!==rows.length||rows.some(x=>!ids.has(x.registrationId)||!x.safe||x.stageId!==r.stageId||x.seasonId!==r.seasonId||x.seasonYear!==r.year||x.seriesCode!==r.seriesCode||x.hostCountryCode!==r.hostCountryCode||!country(x.representedCountryCode)||!uuid(x.declarationRevision)||!digest(x.receiptDigest)||!digest(x.admissionReceiptDigest)))throw held();
 const activeRegistrations=registrations.filter(x=>x.status==='ACTIVE').length;
 const active=rows.filter(x=>ids.get(x.registrationId)==='ACTIVE');
 const contextDigest=sha(Buffer.from(JSON.stringify(['USD_STAGE_REGISTRATION_REPRESENTATION_EVIDENCE',1,[r.stageId,r.seasonId,r.seriesCode,r.year,r.countryCode,r.hostCountryCode],stage.status,stage.updatedAt,registrations,rows])));
 return {version:1,capability:'INTERNAL_STAGE_REGISTRATION_REPRESENTATION_EVIDENCE' as const,status:'HOLD_POLICY_ARCHIVE_AND_QUALIFICATION_RULES' as const,contextDigest,activeRegistrations,activeRegistrationReceiptEvidence:active.length,activeRegistrationsWithoutReceipt:activeRegistrations-active.length,cancelledRegistrationReceiptEvidence:rows.filter(x=>ids.get(x.registrationId)==='CANCELLED').length,
  capturePolicyApprovalProven:false as const,actualEventParticipationProven:false as const,identityOrCitizenshipProven:false as const,qualificationAuthorized:false as const,publicRepresentationAuthorized:false as const,awardAuthorized:false as const};
}
