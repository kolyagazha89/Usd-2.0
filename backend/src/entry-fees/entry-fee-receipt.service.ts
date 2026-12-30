import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma,type EntryFeeParticipationCycle,type EntryFeeCycleState,type EntryFeeReceipt,type EntryFeeReceiptKind} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {validRef} from './entry-fee-admin-input';
import {entryFeeBalance} from './entry-fee-balance';
import {entryFeeCentralReady} from './entry-fee-readiness';
import {assertEntryFeeVenueReady} from './venue-fee-readiness';
import {lockEntryFeeIdentityRead} from './entry-fee-identity-lock';
import {parseReceiptInput,type ReceiptInput} from './entry-fee-receipt-input';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
type StageRow={id:string;seasonId:string;seriesCode:string;hostCountryCode:string|null;status:string;seasonStatus:string;isDeleted:boolean};
type RegistrationRow={id:string;stageId:string;carId:string;status:string};
type CountryRow={code:string;currencyCode:string;currencyExponent:number|null};
const denied=()=>new ForbiddenException('ENTRY_FEE_FINANCE_ADMIN_REQUIRED');
const bad=()=>new BadRequestException('ENTRY_FEE_RECEIPT_INPUT_INVALID');
const missing=()=>new NotFoundException('ENTRY_FEE_TARGET_NOT_FOUND');
const conflict=(message='ENTRY_FEE_CHANGED')=>new ConflictException(message);
const unavailable=()=>new ServiceUnavailableException('ENTRY_FEES_NOT_READY');
const readTx={isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:15_000};
const writeTx={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15_000};
const receiptLimit=50;

function assertPrincipal(actor:Actor) {
  if(process.env.USD_VENUE_LAN_MODE==='true'||actor?.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!validRef(actor.sub))throw denied();
}
function requireReady(actor:Actor) {
  assertPrincipal(actor);if(!entryFeeCentralReady())throw unavailable();
}
async function freshAdmin(tx:Tx,actor:Actor,lock:boolean) {
  assertPrincipal(actor);
  const rows=lock
    ? await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`
    : await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`;
  if(rows.length!==1||rows[0].id!==actor.sub)throw denied();
}
async function netAmount(tx:Tx,cycleId:string){
  const [row]=await tx.$queryRaw<{netMinor:string}[]>`
    SELECT COALESCE(SUM(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0)::text AS "netMinor"
    FROM "EntryFeeReceipt" WHERE "cycleId"=${cycleId}`;
  if(!row||!/^\d+$/.test(row.netMinor))throw conflict('ENTRY_FEE_BALANCE_INCONSISTENT');
  return BigInt(row.netMinor);
}
async function adjustedAmount(tx:Tx,cycleId:string,originalId:string){
  const [row]=await tx.$queryRaw<{amountMinor:string}[]>`
    SELECT COALESCE(SUM("amountMinor"::numeric),0)::text AS "amountMinor" FROM "EntryFeeReceipt"
    WHERE "cycleId"=${cycleId} AND "originalCollectionId"=${originalId} AND kind IN ('CORRECTION_REVERSAL','REFUND')`;
  if(!row||!/^\d+$/.test(row.amountMinor))throw conflict('ENTRY_FEE_BALANCE_INCONSISTENT');
  return BigInt(row.amountMinor);
}
function balance(assessed:bigint,net:bigint){
  try{return entryFeeBalance(assessed,net);}catch{throw conflict('ENTRY_FEE_BALANCE_INCONSISTENT');}
}
function receiptView(row:EntryFeeReceipt,cycle:EntryFeeParticipationCycle){
  return {
    id:row.id,operationId:row.operationId,cycleId:row.cycleId,assessmentId:row.assessmentId,assessmentRevision:row.assessmentRevision,
    kind:row.kind,amountMinor:row.amountMinor.toString(),currencyCode:cycle.currencyCode,currencyExponent:cycle.currencyExponent,
    tender:row.tender,occurredAt:row.occurredAt?.toISOString()??null,evidenceRef:row.evidenceRef,reason:row.reason,
    originalCollectionId:row.originalCollectionId,recordedAt:row.recordedAt.toISOString(),
  }; // no actorId or digests
}
function requestDigest(kind:EntryFeeReceiptKind,registrationId:string,actorId:string,input:ReceiptInput){
  return createHash('sha256').update(JSON.stringify(['usd.entry-fee-receipt',1,kind,registrationId,actorId,
    input.operationId,input.cycleId,input.assessmentId,input.revision,input.currencyCode,input.currencyExponent,input.amountMinor,
    input.evidenceRef,input.confirmed,'tender' in input?input.tender:null,'occurredAt' in input?input.occurredAt:null,
    'originalCollectionId' in input?input.originalCollectionId:null,'reason' in input?input.reason:null])).digest('hex');
}
async function exactCycle(tx:Tx,registrationId:string,id:string){
  const cycle=await tx.entryFeeParticipationCycle.findUnique({where:{id}});
  if(!cycle||cycle.registrationId!==registrationId||cycle.seriesCode!=='RU')throw missing();
  return cycle;
}
function assertState(state:EntryFeeCycleState,cycle:EntryFeeParticipationCycle){
  if(state.registrationId!==cycle.registrationId||state.cycleId!==cycle.id)throw conflict('ENTRY_FEE_CYCLE_INCONSISTENT');
}

@Injectable()
export class EntryFeeReceiptService {
  constructor(private readonly db:PrismaService){}

  async access(actor:Actor){
    assertPrincipal(actor);
    return this.db.$transaction(async tx=>{await freshAdmin(tx,actor,true);return{enabled:entryFeeCentralReady()};},readTx);
  }

  async details(actor:Actor,registrationId:unknown,cycleId?:unknown,beforeReceiptId?:unknown){
    requireReady(actor);
    if(!validRef(registrationId)||(cycleId!==undefined&&!validRef(cycleId))||(beforeReceiptId!==undefined&&!validRef(beforeReceiptId)))throw bad();
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const registration=await tx.registration.findUnique({where:{id:registrationId},select:{
        id:true,status:true,stage:{select:{status:true,isDeleted:true,hostCountryCode:true,hostCountry:{select:{currencyCode:true,currencyExponent:true}},season:{select:{seriesCode:true,status:true}}}},
      }});
      if(!registration)throw missing();
      const cycles=await tx.entryFeeParticipationCycle.findMany({where:{registrationId,seriesCode:'RU'},
        orderBy:{cycleNumber:'desc'},take:100,include:{state:true}});
      const cycleList=cycles.map(row=>{
        if(!row.state)throw conflict('ENTRY_FEE_CYCLE_INCONSISTENT');
        assertState(row.state,row);
        return {cycleId:row.id,cycleNumber:row.cycleNumber,cycleStatus:row.state.status};
      });
      const selected=cycleId!==undefined?await exactCycle(tx,registrationId,cycleId as string):
        registration.status==='ACTIVE'?cycles.find(row=>row.state?.status==='ACTIVE')??null:cycles[0]??null;
      if(!selected){
        if((registration.stage.season.seriesCode??'RU')!=='RU')throw missing();
        if(beforeReceiptId!==undefined)throw missing();
        return {entryFee:{status:'UNKNOWN' as const},collectionAllowed:false,cycles:cycleList,receipts:[],nextBeforeReceiptId:null};
      }
      const state=await tx.entryFeeCycleState.findUnique({where:{cycleId:selected.id}});
      if(!state)throw conflict('ENTRY_FEE_CYCLE_INCONSISTENT');
      assertState(state,selected);
      const assessment=await tx.entryFeeAssessment.findUnique({where:{id:state.currentAssessmentId}});
      if(!assessment||assessment.cycleId!==selected.id||assessment.revision!==state.currentRevision)throw conflict('ENTRY_FEE_ASSESSMENT_INCONSISTENT');
      if(beforeReceiptId!==undefined){
        const cursor=await tx.entryFeeReceipt.findUnique({where:{id:beforeReceiptId as string},select:{cycleId:true}});
        if(!cursor||cursor.cycleId!==selected.id)throw missing();
      }
      const records=await tx.entryFeeReceipt.findMany({where:{cycleId:selected.id},orderBy:[{recordedAt:'desc'},{id:'desc'}],
        ...(beforeReceiptId!==undefined?{cursor:{id:beforeReceiptId as string},skip:1}:{}),take:receiptLimit+1});
      const originals=records.slice(0,receiptLimit).filter(row=>row.kind==='COLLECTION').map(row=>row.id);
      // One bounded grouped SQL sum for all visible originals; no amount ever
      // inferred from a single receipt while ignoring previous reversals/refunds.
      const adjustments=originals.length?await tx.$queryRaw<{originalId:string;amountMinor:string}[]>`
        SELECT "originalCollectionId" AS "originalId",SUM("amountMinor"::numeric)::text AS "amountMinor"
        FROM "EntryFeeReceipt" WHERE "cycleId"=${selected.id}
          AND "originalCollectionId" IN (${Prisma.join(originals)}) AND kind IN ('CORRECTION_REVERSAL','REFUND')
        GROUP BY "originalCollectionId"`: [];
      const totals=new Map(adjustments.map(row=>[row.originalId,BigInt(row.amountMinor)]));
      const net=await netAmount(tx,selected.id);
      const amounts=balance(assessment.totalMinor,net);
      const receipts=records.slice(0,receiptLimit).map(row=>{
        const remaining=row.kind==='COLLECTION'?row.amountMinor-(totals.get(row.id)??0n):null;
        if(remaining!==null&&(remaining<0n||remaining>row.amountMinor))throw conflict('ENTRY_FEE_BALANCE_INCONSISTENT');
        return {...receiptView(row,selected),remainingAdjustableMinor:remaining===null?null:(remaining<net?remaining:net).toString()};
      });
      const stage=registration.stage;
      let collectionAllowed=state.status==='ACTIVE'&&registration.status==='ACTIVE'&&amounts.dueMinor!=='0'&&
        (stage.season.seriesCode??'RU')==='RU'&&stage.season.status==='ACTIVE'&&!stage.isDeleted&&stage.status==='PUBLISHED'&&
        stage.hostCountryCode===selected.countryCode&&stage.hostCountry?.currencyCode===selected.currencyCode&&
        stage.hostCountry?.currencyExponent===selected.currencyExponent;
      let collectionBlockedReason:string|null=null;
      if(collectionAllowed){
        // Read-only UI hint; authoritative collection rechecks under stage lock.
        try{await assertEntryFeeVenueReady(tx,selected.stageId);}
        catch(error){if(!(error instanceof ConflictException))throw error;collectionAllowed=false;collectionBlockedReason='FEE_VENUE_RECONCILIATION_REQUIRED';}
      }
      return {collectionAllowed,collectionBlockedReason,entryFee:{...amounts,cycleId:selected.id,assessmentId:assessment.id,revision:assessment.revision,cycleStatus:state.status,
          currencyCode:selected.currencyCode,currencyExponent:selected.currencyExponent},
        cycles:cycleList,receipts,nextBeforeReceiptId:records.length>receiptLimit?records[receiptLimit-1].id:null};
    },readTx);
  }

  async collect(actor:Actor,registrationId:unknown,body:unknown){return this.record(actor,registrationId,'COLLECTION',body);}
  async reverse(actor:Actor,registrationId:unknown,body:unknown){return this.record(actor,registrationId,'CORRECTION_REVERSAL',body);}
  async refund(actor:Actor,registrationId:unknown,body:unknown){return this.record(actor,registrationId,'REFUND',body);}

  private async record(actor:Actor,registrationId:unknown,kind:EntryFeeReceiptKind,raw:unknown){
    requireReady(actor);if(!validRef(registrationId))throw bad();
    const input=parseReceiptInput(kind,raw);
    const digest=requestDigest(kind,registrationId,actor.sub,input);
    try{return await this.db.$transaction(async tx=>{
      await lockEntryFeeIdentityRead(tx);
      // Global immutable operation ID; same retry is frozen regardless of
      // later assessment/cycle changes. No money or inspection side effects.
      await freshAdmin(tx,actor,false);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_RECEIPT_OPERATION'),hashtext(${input.operationId}))`;
      const existing=await tx.entryFeeReceipt.findUnique({where:{operationId:input.operationId}});
      if(existing){
        await freshAdmin(tx,actor,true);
        if(existing.actorId!==actor.sub||existing.requestDigest!==digest||existing.kind!==kind||existing.cycleId!==input.cycleId)
          throw conflict('ENTRY_FEE_OPERATION_CONFLICT');
        return receiptView(existing,await exactCycle(tx,registrationId,existing.cycleId));
      }
      const cycle=await exactCycle(tx,registrationId,input.cycleId);
      if(cycle.currencyCode!==input.currencyCode||cycle.currencyExponent!==input.currencyExponent)throw conflict('ENTRY_FEE_CURRENCY_CHANGED');

      // Order shared with registration/class changes: stage advisory + row,
      // country, registration advisory + row, then the current cycle state.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cycle.stageId}))`;
      const [stage]=await tx.$queryRaw<StageRow[]>`SELECT st.id,st."seasonId",COALESCE(se."seriesCode",'RU') AS "seriesCode",
        st."hostCountryCode",st.status::text AS status,se.status::text AS "seasonStatus",st."isDeleted"
        FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${cycle.stageId} FOR UPDATE OF st FOR SHARE OF se`;
      if(!stage||stage.id!==cycle.stageId||stage.seasonId!==cycle.seasonId)throw conflict('ENTRY_FEE_STAGE_CHANGED');
      const [country]=await tx.$queryRaw<CountryRow[]>`SELECT code,"currencyCode","currencyExponent" FROM "Country" WHERE code=${cycle.countryCode} FOR SHARE`;
      if(!country||country.code!==cycle.countryCode)throw conflict('ENTRY_FEE_CURRENCY_CHANGED');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registrationId}))`;
      const [registration]=await tx.$queryRaw<RegistrationRow[]>`SELECT id,"stageId","carId",status::text AS status FROM "Registration" WHERE id=${registrationId} FOR UPDATE`;
      if(!registration||registration.id!==cycle.registrationId||registration.stageId!==cycle.stageId||registration.carId!==cycle.carId)
        throw conflict('ENTRY_FEE_REGISTRATION_CHANGED');
      const [state]=await tx.$queryRaw<EntryFeeCycleState[]>`SELECT * FROM "EntryFeeCycleState" WHERE "cycleId"=${cycle.id} FOR UPDATE`;
      if(!state)throw conflict('ENTRY_FEE_CYCLE_INCONSISTENT');
      assertState(state,cycle);
      await freshAdmin(tx,actor,true);
      if(!entryFeeCentralReady())throw unavailable();
      if(state.currentAssessmentId!==input.assessmentId||state.currentRevision!==input.revision)
        throw conflict('ENTRY_FEE_ASSESSMENT_CHANGED');
      const assessment=await tx.entryFeeAssessment.findUnique({where:{id:state.currentAssessmentId}});
      if(!assessment||assessment.cycleId!==cycle.id||assessment.revision!==state.currentRevision)throw conflict('ENTRY_FEE_ASSESSMENT_INCONSISTENT');

      const net=await netAmount(tx,cycle.id);
      const totals=balance(assessment.totalMinor,net);
      const amountMinor=BigInt(input.amountMinor);
      const occurredAt='occurredAt' in input?new Date(input.occurredAt):null;
      let originalCollectionId:string|null=null;
      if(kind==='COLLECTION'){
        if(state.status!=='ACTIVE'||registration.status!=='ACTIVE'||stage.seriesCode!=='RU'||stage.isDeleted||
           stage.status!=='PUBLISHED'||stage.seasonStatus!=='ACTIVE'||stage.hostCountryCode!==cycle.countryCode||
           country.currencyCode!==cycle.currencyCode||country.currencyExponent!==cycle.currencyExponent)
          throw conflict('ENTRY_FEE_COLLECTION_CLOSED');
        await assertEntryFeeVenueReady(tx,cycle.stageId);
        if(totals.dueMinor==='0'||amountMinor!==BigInt(totals.dueMinor))throw conflict('ENTRY_FEE_EXACT_DUE_REQUIRED');
        if(!occurredAt||occurredAt<cycle.createdAt||occurredAt<assessment.createdAt)throw conflict('ENTRY_FEE_EVIDENCE_TIME_INVALID');
      }else{
        // Deliberate, separate ADMIN-only recovery actions, even after closure.
        // Currency remains frozen; current catalog edits cannot erase evidence.
        if(!('originalCollectionId' in input))throw bad();
        const original=await tx.entryFeeReceipt.findUnique({where:{id:input.originalCollectionId}});
        if(!original||original.cycleId!==cycle.id||original.kind!=='COLLECTION')throw missing();
        originalCollectionId=original.id;
        const adjusted=await adjustedAmount(tx,cycle.id,original.id);
        const remaining=original.amountMinor-adjusted;
        if(remaining<0n||amountMinor>remaining||amountMinor>net)throw conflict('ENTRY_FEE_ADJUSTMENT_EXCEEDS_BALANCE');
        if(kind==='REFUND'&&(!occurredAt||!original.occurredAt||occurredAt<original.occurredAt))throw conflict('ENTRY_FEE_EVIDENCE_TIME_INVALID');
      }

      // A new operation UUID is not a new real payment. Under the same
      // registration + cycle-state locks, reject duplicate actual tender references across
      // all immutable participation cycles of this registration, even after
      // a correction/refund or class increase opens a new outstanding balance.
      // Original spelling remains immutable evidence; normalization is only
      // for comparison. A legitimate re-recording needs a separately designed
      // supervisor reconciliation, never an edited reference or duplicate row.
      if('tender' in input){
        const duplicate=await tx.$queryRaw<{id:string}[]>`SELECT r.id FROM "EntryFeeReceipt" r JOIN "EntryFeeParticipationCycle" c ON c.id=r."cycleId"
          WHERE c."registrationId"=${registrationId} AND r.kind=${kind}::"EntryFeeReceiptKind"
            AND r.tender=${input.tender}::"EntryFeeTender"
            AND lower(normalize(r."evidenceRef", NFKC))=lower(normalize(${input.evidenceRef}::text, NFKC))
          LIMIT 1`;
        if(duplicate.length)throw conflict('ENTRY_FEE_EVIDENCE_ALREADY_RECORDED');
      }
      const row=await tx.entryFeeReceipt.create({data:{
        id:input.operationId,operationId:input.operationId,requestDigest:digest,cycleId:cycle.id,
        assessmentId:assessment.id,assessmentRevision:assessment.revision,kind,amountMinor,actorId:actor.sub,
        tender:'tender' in input?input.tender:null,occurredAt,evidenceRef:input.evidenceRef,
        reason:'reason' in input?input.reason:null,originalCollectionId,originalKind:originalCollectionId?'COLLECTION':null,
      }});
      await tx.auditLog.create({data:{userId:actor.sub,entity:'EntryFeeReceipt',entityId:row.id,
        action:`ENTRY_FEE_${kind}`,metadata:{receiptId:row.id,operationId:row.operationId,registrationId,cycleId:cycle.id,
          stageId:cycle.stageId,seriesCode:cycle.seriesCode,assessmentId:assessment.id,assessmentRevision:assessment.revision,
          currencyCode:cycle.currencyCode,currencyExponent:cycle.currencyExponent,amountMinor:row.amountMinor.toString(),originalCollectionId,
        }}});
      return receiptView(row,cycle);
    },writeTx);}catch(error){
      if(isPrismaWriteConflict(error)||(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'))
        throw conflict('ENTRY_FEE_CONCURRENT_CHANGE');
      throw error;
    }
  }
}
