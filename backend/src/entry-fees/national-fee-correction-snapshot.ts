import {BadRequestException,ConflictException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import type {Prisma} from '../generated/prisma/client';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';
import {lockEntryFeeIdentityRead} from './entry-fee-identity-lock';
import {assertEntryFeeVenueReady} from './venue-fee-readiness';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from '../competition-contexts/country-partner-admin-authority';
import {readCountryNationalAdmissionWitness} from '../competition-contexts/country-national-admission-witness';
import {requireNationalIntakeV2Revision} from '../competition-contexts/national-intake-v2';
import {assertCountryStageIntakeConfigured} from '../competition-contexts/country-partner-stage-registration-proof';
import {currentPolicy,documentsReady,loadNationalStage} from '../competition-contexts/national-intake-readiness';
import {nationalFeeSnapshotDigest,planNationalFeeCorrection,type NationalFeeRequest,type NationalFeeSnapshot} from './national-fee-correction-plan';

type Db=Pick<PrismaService,'$transaction'>;
type Locator={stageId:string;registrationId:string;operationId:string};
export type FeeCorrectionContext={tx:Prisma.TransactionClient;grant:CountryPartnerAdminScope;releaseSha:string;legalEvidenceDigest:string};
const MAX_HISTORY_RECEIPTS=256;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const missing=()=>new NotFoundException('Финансовая история недоступна');
const stale=()=>new ConflictException('Требуется полная актуальная финансовая сверка');
function revision(){
 const sha=requireNationalIntakeV2Revision();
 if(process.env.USD_NATIONAL_FEE_CORRECTION_PREVIEW!=='national-fee-correction-preview-v1'||process.env.USD_NATIONAL_FEE_CORRECTION_PREVIEW_SHA!==sha)
  throw new ServiceUnavailableException('Предварительная сверка оплаты отключена');
 return sha;
}
function locator(input:Locator){if(!id(input.stageId)||!id(input.registrationId)||!uuid(input.operationId))throw new BadRequestException('Укажите точную регистрацию и операцию');return input;}
type LedgerRow={
 id:string;operationId:string;requestDigest:string;cycleId:string;assessmentId:string;assessmentRevision:number;
 kind:string;amountMinor:bigint;tender:string|null;occurredAt:Date|null;originalCollectionId:string|null;originalKind:string|null;evidenceRef:string|null;
 registrationId:string;stageId:string;seasonId:string;countryCode:string;seriesCode:string;currencyCode:string;currencyExponent:number;
};
const tender=(v:string|null):v is 'CASH'|'BANK_TRANSFER'=>v==='CASH'||v==='BANK_TRANSFER';

/** Internal, unmounted transaction adapter. All readers and the separately
 * gated writer share the same scope/identity/receipt/stage/cycle locks. Never
 * expose the raw snapshot or unrelated receipts in an HTTP response. */
export async function withNationalFeeCorrectionSnapshot<T>(db:Db,req:CountryPartnerAdminCredential,input:Locator,use:(s:NationalFeeSnapshot,ctx:FeeCorrectionContext)=>T|Promise<T>,replay?:(ctx:FeeCorrectionContext)=>Promise<T|null>){
 const sha=revision();const target=locator(input);
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='5000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await lockEntryFeeIdentityRead(tx);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_RECEIPT_OPERATION'),hashtext(${target.operationId}))`;
  const grant=await beginCountryPartnerAdminWrite(tx,req);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${target.stageId}))`;await lockCatalogAdmission(tx);
  const locked=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode"
   WHERE st.id=${target.stageId} AND c.code=${grant.countryCode} AND cs.code=${grant.seriesCode} AND c.code<>'RU' AND cs.code NOT IN ('RU','INT') AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND NOT st."isDeleted"
   FOR UPDATE OF st FOR SHARE OF s, cs, c`;
  if(locked.length!==1||locked[0].id!==target.stageId)throw missing();
  await assertCurrentCountryPartnerAdmin(tx,grant);
  const stage=await loadNationalStage(tx,target.stageId);
  if(stage.hostCountryCode!==grant.countryCode||stage.seriesCode!==grant.seriesCode)throw missing();
  if(stage.status!=='PUBLISHED'||stage.seasonStatus!=='ACTIVE'||!stage.seasonActive||stage.resultsPublishedAt!==null||
    await tx.auditLog.findFirst({where:{action:'STAGE_RESULTS_PUBLISHED',entity:'Stage',entityId:stage.id},select:{id:true}}))throw stale();
  await assertEntryFeeVenueReady(tx,stage.id);
  await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
  const policy=currentPolicy(sha,stage.hostCountryCode,stage.seriesCode);
  if(!policy||!await documentsReady(tx,stage,policy))throw stale();
  const proof=await assertCountryStageIntakeConfigured(tx,stage.id);
  const [legal]=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" o JOIN "SiteSettings" s ON s.id='default'
   WHERE o."stageId"=${stage.id} AND o.action='OPEN' AND o."legalEvidenceDigest"=${policy.legalEvidenceDigest}
   AND o."rulesSnapshot"->'blocks'=s.registration->'rulesDocument'->'published'->'blocks') AS safe`;
  if(!proof||legal?.safe!==true)throw stale();
  const ctx={tx,grant,releaseSha:sha,legalEvidenceDigest:policy.legalEvidenceDigest};
  // Replay remains scoped and release/legal/current-grant checked even if
  // cancellation has made the original active snapshot unavailable.
  if(replay){const previous=await replay(ctx);if(previous!==null){await assertCurrentCountryPartnerAdmin(tx,grant);if(revision()!==sha)throw stale();return previous;}}

  if(!await tx.registration.findFirst({where:{id:target.registrationId,stageId:stage.id,status:'ACTIVE'},select:{id:true}}))throw missing();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${target.registrationId}))`;
  const rows=await tx.$queryRaw<{id:string;stageId:string;carId:string;status:string;source:string}[]>`SELECT id,"stageId","carId",status::text AS status,source::text AS source FROM "Registration" WHERE id=${target.registrationId} AND "stageId"=${stage.id} AND status='ACTIVE' FOR UPDATE`;
  const registration=rows[0];if(rows.length!==1||!registration||registration.id!==target.registrationId||registration.stageId!==stage.id)throw missing();
  const stateLocks=await tx.$queryRaw<{cycleId:string}[]>`SELECT "cycleId" FROM "EntryFeeCycleState" WHERE "registrationId"=${registration.id} AND status='ACTIVE' FOR UPDATE`;
  if(stateLocks.length!==1)throw stale();
  const cycles=await tx.entryFeeParticipationCycle.findMany({where:{registrationId:registration.id,state:{status:'ACTIVE'}},include:{state:{include:{currentAssessment:true}}},take:2});
  const cycle=cycles[0],state=cycle?.state,assessment=state?.currentAssessment;
  if(cycles.length!==1||!state||!assessment||cycle.id!==stateLocks[0].cycleId||state.registrationId!==registration.id||
    cycle.stageId!==stage.id||cycle.seasonId!==stage.seasonId||cycle.seriesCode!==stage.seriesCode||cycle.countryCode!==stage.hostCountryCode||
    cycle.carId!==registration.carId||cycle.source!==registration.source||state.currentRevision!==1||assessment.revision!==1||assessment.cycleId!==cycle.id||
    stage.currencyCode!==cycle.currencyCode||stage.currencyExponent!==cycle.currencyExponent)throw stale();
  const witness=await readCountryNationalAdmissionWitness(tx,registration.id);
  if(!witness?.safe||witness.cycleId!==cycle.id||witness.assessmentId!==assessment.id||witness.quoteDigest!==assessment.quoteDigest)throw stale();

  // All rows for this registration, including prior cycles; hard fail at
  // MAX+1, never use a partial ledger. Unique global operation ID is probed
  // separately by exact requested UUID (not a scan or disclosure of other users).
  const ledger=await tx.$queryRaw<LedgerRow[]>`SELECT r.id,r."operationId",r."requestDigest",r."cycleId",r."assessmentId",r."assessmentRevision",r.kind::text AS kind,r."amountMinor",
   r.tender::text AS tender,r."occurredAt",r."originalCollectionId",r."originalKind"::text AS "originalKind",r."evidenceRef",
   c."registrationId",c."stageId",c."seasonId",c."countryCode",c."seriesCode",c."currencyCode",c."currencyExponent"
   FROM "EntryFeeReceipt" r JOIN "EntryFeeParticipationCycle" c ON c.id=r."cycleId"
   WHERE c."registrationId"=${registration.id} ORDER BY r.id LIMIT ${MAX_HISTORY_RECEIPTS+1}`;
  if(ledger.length>MAX_HISTORY_RECEIPTS)throw stale();
  const receipts:NationalFeeSnapshot['receipts'][number][]=[];
  const otherOperationIds:string[]=[],otherTenderEvidence:NationalFeeSnapshot['otherTenderEvidence'][number][]=[];
  for(const r of ledger){
   if(r.registrationId!==registration.id||r.stageId!==stage.id||r.seasonId!==stage.seasonId||r.countryCode!==stage.hostCountryCode||r.seriesCode!==stage.seriesCode||
    r.currencyCode!==cycle.currencyCode||r.currencyExponent!==cycle.currencyExponent||typeof r.evidenceRef!=='string'||
    (r.kind!=='COLLECTION'&&r.kind!=='REFUND'&&r.kind!=='CORRECTION_REVERSAL')||
    (r.kind==='CORRECTION_REVERSAL'?r.tender!==null:!tender(r.tender))||
    (r.originalKind!==null&&r.originalKind!=='COLLECTION'))throw stale();
   if(r.cycleId===cycle.id){
    receipts.push({id:r.id,operationId:r.operationId,requestDigest:r.requestDigest,cycleId:r.cycleId,assessmentId:r.assessmentId,assessmentRevision:r.assessmentRevision,kind:r.kind,amountMinor:r.amountMinor.toString(),
     tender:tender(r.tender)?r.tender:null,occurredAt:r.occurredAt?.toISOString()??null,originalCollectionId:r.originalCollectionId,originalKind:r.originalKind,evidenceRef:r.evidenceRef});
   }else{
    otherOperationIds.push(r.operationId);
    if((r.kind==='COLLECTION'||r.kind==='REFUND')&&tender(r.tender))otherTenderEvidence.push({kind:r.kind,tender:r.tender,evidenceRef:r.evidenceRef});
   }
  }
  const global=await tx.entryFeeReceipt.findUnique({where:{operationId:target.operationId},select:{operationId:true}});
  if(global&&!ledger.some(r=>r.operationId===global.operationId))otherOperationIds.push(global.operationId);
  // The writer's cancellation has no financial EntryFeeReceipt. Detect that
  // UUID too when the additive table exists; exact 179 read-only rehearsal
  // remains supported without installing the later migration.
  const [capability]=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryNationalFeeMutation"') IS NOT NULL AS present`;
  if(capability?.present===true&&!ledger.some(r=>r.operationId===target.operationId)&&!otherOperationIds.includes(target.operationId)){
   const existing=await tx.$queryRaw<{exists:boolean}[]>`SELECT (EXISTS(SELECT 1 FROM "CountryNationalFeeMutation" WHERE "operationId"=${target.operationId}::uuid) OR EXISTS(SELECT 1 FROM "EntryFeeReceipt" WHERE lower("operationId")=${target.operationId})) AS exists`;
   if(existing[0]?.exists===true)otherOperationIds.push(target.operationId);
  }
  if(!capability||typeof capability.present!=='boolean')throw stale();
  const canonical={registrationId:registration.id,stageId:stage.id,seasonId:stage.seasonId,countryCode:stage.hostCountryCode,seriesCode:stage.seriesCode};
  const currency={currencyCode:cycle.currencyCode,currencyExponent:cycle.currencyExponent};
  const s:NationalFeeSnapshot={stage:{...canonical,...currency,hostCountryCode:stage.hostCountryCode,seriesKind:'NATIONAL',status:'PUBLISHED',isDeleted:false,resultsPublishedAt:null},
   registration:{registrationId:registration.id,stageId:stage.id,status:'ACTIVE'},
   cycle:{...canonical,...currency,id:cycle.id,status:'ACTIVE',source:cycle.source},
   assessment:{id:assessment.id,cycleId:cycle.id,revision:assessment.revision,quoteDigest:assessment.quoteDigest,totalMinor:assessment.totalMinor.toString()},
   witness,receipts,otherOperationIds,otherTenderEvidence};
  await assertCurrentCountryPartnerAdmin(tx,grant);if(revision()!==sha)throw stale();
  const result=await use(s,ctx);
  await assertCurrentCountryPartnerAdmin(tx,grant);if(revision()!==sha)throw stale();
  return result;
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}

/** Minimal projection; does not expose actual tender evidence, actor, receipt
 * digest other than target admission, or foreign/global IDs. A caller must reuse
 * the same operation UUID when asking for a plan. */
export function readNationalFeeCorrectionPreview(db:Db,req:CountryPartnerAdminCredential,input:Locator){
 return withNationalFeeCorrectionSnapshot(db,req,input,s=>{
  const common={registrationId:s.cycle.registrationId,stageId:s.cycle.stageId,seasonId:s.cycle.seasonId,countryCode:s.cycle.countryCode,seriesCode:s.cycle.seriesCode,
    currencyCode:s.cycle.currencyCode,currencyExponent:s.cycle.currencyExponent,cycleId:s.cycle.id,assessmentId:s.assessment.id,assessmentRevision:s.assessment.revision,
    admissionReceiptDigest:s.witness.receiptDigest,expectedSnapshotDigest:nationalFeeSnapshotDigest(s),operationId:input.operationId};
  const cancel=planNationalFeeCorrection(s,{...common,kind:'CANCEL'});
  // Never publish detail projection on inconsistent evidence or a duplicate op.
  if(cancel.status==='DENIED')return cancel;
  return {status:'HOLD' as const,moneyMovementAuthorized:false as const,mutationAuthorized:false as const,...common,
    cancellation:cancel,collections:s.receipts.filter(r=>r.kind==='COLLECTION').map(r=>({id:r.id,tender:r.tender,amountMinor:r.amountMinor}))};
 });
}
export function planNationalFeeCorrectionPreview(db:Db,req:CountryPartnerAdminCredential,input:NationalFeeRequest){
 return withNationalFeeCorrectionSnapshot(db,req,input,s=>planNationalFeeCorrection(s,input));
}
