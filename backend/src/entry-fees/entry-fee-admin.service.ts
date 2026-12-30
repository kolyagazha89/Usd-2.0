import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma, type CountryEntryFeeTariffVersion, type StageEntryFeeTariffVersion, type EntryFeeTariffOperation } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { parseTariffEdit, parsePage, validCountry, validRef, validSeries, type ScopeKind, type TariffEdit, type StageTariffEdit } from './entry-fee-admin-input';
import { isoCurrencyExponent } from './iso-currency-exponent';
import {resolveScopedStageSchedule,resolveStageSchedule,type StageSchedule,type ScopedStageSchedule} from '../stages/stage-schedule';

type Actor = AuthenticatedRequest['user'];
type Tx = Prisma.TransactionClient;
type TariffVersion = CountryEntryFeeTariffVersion|StageEntryFeeTariffVersion;
type CountryRow = {code:string;name:string;currencyCode:string;currencyExponent:number|null;isEnabled:boolean};
type StageRow = {id:string;seasonId:string;seriesCode:string;hostCountryCode:string|null;status:string;isDeleted:boolean};
const bad = ()=>new BadRequestException('ENTRY_FEE_INPUT_INVALID');
const denied = ()=>new ForbiddenException('ENTRY_FEE_ADMIN_REQUIRED');
const conflict = (message='ENTRY_FEE_CHANGED')=>new ConflictException(message);
const missing = ()=>new NotFoundException('ENTRY_FEE_TARGET_NOT_FOUND');
const readTx={isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:15_000};
const writeTx={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15_000};
const historyLimit=50;

function publicVersion(row:TariffVersion|null) {
  if(!row)return null;
  const {baseMinor,additionalClassMinor,...other}=row;
  return {...other,baseMinor:baseMinor.toString(),additionalClassMinor:additionalClassMinor.toString(),createdAt:row.createdAt.toISOString()};
}
const countrySelect = {
  code:true,name:true,isEnabled:true,currencyCode:true,currencyExponent:true,
  entryFeeTariffCurrents:{select:{version:{select:{
    id:true,countryCode:true,revision:true,currencyCode:true,currencyExponent:true,enabled:true,baseMinor:true,additionalClassMinor:true,createdAt:true,
  }}}},
} satisfies Prisma.CountrySelect;
type CountryDetail=Prisma.CountryGetPayload<{select:typeof countrySelect}>;
function countryDetail(row:CountryDetail|null) {
  if(!row)return null;
  const {entryFeeTariffCurrents,...country}=row;
  return {...country,expectedCurrencyExponent:isoCurrencyExponent(country.currencyCode),current:publicVersion(entryFeeTariffCurrents[0]?.version??null)};
}
const stageSelect = {
  id:true,name:true,stageNumber:true,status:true,isDeleted:true,hostCountryCode:true,
  season:{select:{id:true,name:true,year:true,seriesCode:true}},
  hostCountry:{select:countrySelect},
  entryFeeTariffCurrents:{select:{version:{select:{
    id:true,stageId:true,countryCode:true,revision:true,currencyCode:true,currencyExponent:true,enabled:true,baseMinor:true,additionalClassMinor:true,createdAt:true,
  }}}},
} satisfies Prisma.StageSelect;
type StageDetail=Prisma.StageGetPayload<{select:typeof stageSelect}>;
function stageDetail(row:StageDetail) {
  const {entryFeeTariffCurrents,hostCountry,season,...stage}=row;
  const country=countryDetail(hostCountry);
  const override=publicVersion(entryFeeTariffCurrents[0]?.version??null);
  const inheritedCountryTariff=country?.current??null;
  return {...stage,season:{...season,seriesCode:season.seriesCode??'RU'},country,override,inheritedCountryTariff,effective:override??inheritedCountryTariff};
}
function requestDigest(kind:ScopeKind,target:string,actorId:string,input:TariffEdit) {
  const stage='expectedHostCountryCode' in input?[input.expectedHostCountryCode,input.expectedSeasonId,input.expectedSeriesCode]:null;
  const set=input.mode==='SET'?[input.enabled,input.baseMinor,input.additionalClassMinor]:null;
  return createHash('sha256').update(JSON.stringify(['usd.entry-fee-edit',1,kind,target,actorId,input.operationId,
    input.expectedCurrentVersionId,input.mode,input.currencyCode,input.currencyExponent,stage,set])).digest('hex');
}
function assertPrincipal(actor:Actor) {
  if(process.env.USD_VENUE_LAN_MODE==='true'||actor?.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!validRef(actor.sub)) throw denied();
}
async function freshAdmin(tx:Tx,actor:Actor,lock:boolean) {
  assertPrincipal(actor);
  const rows=lock
    ? await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`
    : await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`;
  if(rows.length!==1||rows[0].id!==actor.sub)throw denied();
}
function history(rows:TariffVersion[]) {
  const items=rows.slice(0,historyLimit).map(publicVersion);
  return {items,nextBeforeRevision:rows.length>historyLimit?rows[historyLimit-1].revision:null};
}

@Injectable()
export class EntryFeeAdminService {
  constructor(private readonly db:PrismaService) {}

  async countries(actor:Actor) {
    assertPrincipal(actor);
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const rows=await tx.country.findMany({select:countrySelect,orderBy:{code:'asc'}});
      return {items:rows.map(countryDetail)};
    },readTx);
  }

  async country(actor:Actor,code:unknown,beforeRevision?:unknown) {
    assertPrincipal(actor);
    if(!validCountry(code))throw bad();
    const before=parsePage(beforeRevision,2147483647,2147483647);
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const row=await tx.country.findUnique({where:{code},select:countrySelect});
      if(!row)throw missing();
      const country=countryDetail(row)!;
      const versions=await tx.countryEntryFeeTariffVersion.findMany({where:{countryCode:code,...(beforeRevision!==undefined?{revision:{lt:before}}:{})},orderBy:{revision:'desc'},take:historyLimit+1});
      return {country,current:country.current,history:history(versions)};
    },readTx);
  }

  async stages(actor:Actor,pageValue?:unknown,countryCode?:unknown) {
    assertPrincipal(actor);
    if(countryCode!==undefined&&!validCountry(countryCode))throw bad();
    const page=parsePage(pageValue,1,100000),limit=50;
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const where:Prisma.StageWhereInput={isDeleted:false,...(countryCode!==undefined?{hostCountryCode:countryCode as string}:{})};
      const total=await tx.stage.count({where});
      const rows=await tx.stage.findMany({where,select:stageSelect,orderBy:[{date:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit});
      return {items:rows.map(stageDetail),pagination:{page,limit,total,pages:Math.ceil(total/limit)}};
    },readTx);
  }

  async stage(actor:Actor,id:unknown,beforeRevision?:unknown) {
    assertPrincipal(actor);
    if(!validRef(id))throw bad();
    const before=parsePage(beforeRevision,2147483647,2147483647);
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const row=await tx.stage.findUnique({where:{id},select:{...stageSelect,date:true,startTimeMsk:true,eventTimeZone:true}});
      if(!row)throw missing();
      const versions=await tx.stageEntryFeeTariffVersion.findMany({where:{stageId:id,...(beforeRevision!==undefined?{revision:{lt:before}}:{})},orderBy:{revision:'desc'},take:historyLimit+1});
      const {date,startTimeMsk,eventTimeZone,...details}=row;
      const regional=(row.season.seriesCode!=null&&row.season.seriesCode!=='RU')||(row.hostCountryCode!=null&&row.hostCountryCode!=='RU');
      const scheduleContext={date,startTimeMsk,eventTimeZone,hostCountryCode:row.hostCountryCode,season:row.season};
      // Both reads use this same RepeatableRead snapshot. A regional instant
      // must arrive as canonical UTC text from PostgreSQL, never as the
      // PrismaPg session-zone-sensitive Date. Missing/invalid proof fails
      // closed, without falling back to Moscow or a browser interpretation.
      let schedule:StageSchedule|ScopedStageSchedule;
      if(regional){
        const raw=await tx.$queryRaw<{id:string;startsAt:string|null}[]>`SELECT id, CASE WHEN "startsAt" IS NULL THEN NULL WHEN isfinite("startsAt") AND "startsAt">='0001-01-01T00:00:00Z'::timestamptz AND "startsAt"<'10000-01-01T00:00:00Z'::timestamptz THEN to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE 'INVALID' END AS "startsAt" FROM public."Stage" WHERE id=${row.id}`;
        const value=raw.length===1&&raw[0]?.id===row.id?raw[0].startsAt:undefined;
        const instant=value===null?null:typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value?value:'INVALID';
        schedule=resolveScopedStageSchedule({...scheduleContext,startsAt:instant});
      }else{
        // Preserve the existing legacy/RU projection contract and its Date
        // read; do not attach scoped proof to this branch.
        const legacy=await tx.stage.findUnique({where:{id:row.id},select:{id:true,startsAt:true}});
        schedule=resolveStageSchedule({...scheduleContext,startsAt:legacy?.id===row.id?legacy.startsAt:'INVALID'});
      }
      return {stage:{...stageDetail(details),date:Number.isFinite(date.getTime())?date.toISOString():null,schedule},history:history(versions)};
    },readTx);
  }

  async editCountry(actor:Actor,code:unknown,body:unknown) {
    assertPrincipal(actor); if(!validCountry(code))throw bad();
    return this.edit(actor,'COUNTRY',code,parseTariffEdit('COUNTRY',body));
  }
  async editStage(actor:Actor,id:unknown,body:unknown) {
    assertPrincipal(actor); if(!validRef(id))throw bad();
    return this.edit(actor,'STAGE',id,parseTariffEdit('STAGE',body));
  }

  private async receipt(tx:Tx,op:EntryFeeTariffOperation) {
    const row=op.resultVersionId===null?null:op.scopeKind==='COUNTRY'
      ? await tx.countryEntryFeeTariffVersion.findUnique({where:{id:op.resultVersionId}})
      : await tx.stageEntryFeeTariffVersion.findUnique({where:{id:op.resultVersionId}});
    if(op.resultVersionId!==null&&(!row||row.countryCode!==op.countryCode||row.currencyCode!==op.currencyCode||
      row.currencyExponent!==op.currencyExponent||(op.scopeKind==='STAGE'&&(!('stageId' in row)||row.stageId!==op.stageId))))throw conflict('ENTRY_FEE_HISTORY_INCONSISTENT');
    return {operationId:op.id,mode:op.mode,originalVersionId:op.originalVersionId,resultVersionId:op.resultVersionId,version:publicVersion(row),createdAt:op.createdAt.toISOString()};
  }

  private async edit(actor:Actor,kind:ScopeKind,target:string,input:TariffEdit) {
    const digest=requestDigest(kind,target,actor.sub,input);
    try { return await this.db.$transaction(async tx=>{
      // Global operation identity even if two requests target different scopes.
      // Namespace separate from existing stage/registration advisory locks.
      await freshAdmin(tx,actor,false);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_ADMIN_OPERATION'),hashtext(${input.operationId}))`;
      const existing=await tx.entryFeeTariffOperation.findUnique({where:{id:input.operationId}});
      if(existing){
        await freshAdmin(tx,actor,true);
        if(existing.actorId!==actor.sub||existing.requestDigest!==digest||existing.scopeKind!==kind||
           (kind==='COUNTRY'?existing.countryCode!==target:existing.stageId!==target))throw conflict('ENTRY_FEE_OPERATION_CONFLICT');
        return this.receipt(tx,existing); // exact replay never re-points current
      }

      let stage:StageRow|null=null;
      let countryCode=target;
      if(kind==='STAGE'){
        // Match registration/inspection stage serialization before row locks.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${target}))`;
        const [row]=await tx.$queryRaw<StageRow[]>`SELECT st.id,st."seasonId",COALESCE(se."seriesCode",'RU') AS "seriesCode",
          st."hostCountryCode",st.status::text AS status,st."isDeleted"
          FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${target} FOR UPDATE OF st FOR SHARE OF se`;
        if(!row)throw missing();
        const expected=input as StageTariffEdit;
        if(row.isDeleted||!['DRAFT','PUBLISHED'].includes(row.status))throw conflict('ENTRY_FEE_STAGE_CLOSED');
        if(!validCountry(row.hostCountryCode)||!validSeries(row.seriesCode)||row.hostCountryCode!==expected.expectedHostCountryCode||
          row.seasonId!==expected.expectedSeasonId||row.seriesCode!==expected.expectedSeriesCode)throw conflict('ENTRY_FEE_STAGE_CONTEXT_CHANGED');
        stage=row;countryCode=row.hostCountryCode;
      }
      const [country]=await tx.$queryRaw<CountryRow[]>`SELECT code,name,"currencyCode","currencyExponent","isEnabled" FROM "Country" WHERE code=${countryCode} FOR UPDATE`;
      if(!country)throw missing();
      await freshAdmin(tx,actor,true);
      if(country.currencyCode!==input.currencyCode||
        (country.currencyExponent!==input.currencyExponent&&(country.currencyExponent!==null||kind!=='COUNTRY')))throw conflict('ENTRY_FEE_CURRENCY_CHANGED');

      const pointer=kind==='COUNTRY'
        ? await tx.countryEntryFeeTariffCurrent.findUnique({where:{countryCode}})
        : await tx.stageEntryFeeTariffCurrent.findUnique({where:{stageId:target}});
      const original=pointer?.versionId??null;
      if(original!==input.expectedCurrentVersionId)throw conflict('ENTRY_FEE_CURRENT_CHANGED');
      // When no tariff was configured, the country admin explicitly submits
      // the ISO-validated exponent. Stage editors cannot configure the country.
      if(country.currencyExponent===null)await tx.country.update({where:{code:countryCode},data:{currencyExponent:input.currencyExponent}});

      const currency={countryCode,currencyCode:input.currencyCode,currencyExponent:input.currencyExponent};
      let resultVersionId:string|null=null;
      if(input.mode==='SET'){
        const aggregate=kind==='COUNTRY'
          ? await tx.countryEntryFeeTariffVersion.aggregate({where:{countryCode},_max:{revision:true}})
          : await tx.stageEntryFeeTariffVersion.aggregate({where:{stageId:target},_max:{revision:true}});
        const revision=(aggregate._max.revision??0)+1;
        if(revision>2147483647)throw conflict('ENTRY_FEE_REVISION_EXHAUSTED');
        const data={id:input.operationId,revision,...currency,enabled:input.enabled,
          baseMinor:BigInt(input.baseMinor),additionalClassMinor:BigInt(input.additionalClassMinor)};
        resultVersionId=input.operationId;
        if(kind==='COUNTRY'){
          await tx.countryEntryFeeTariffVersion.create({data});
          const current={...currency,versionId:resultVersionId};
          await tx.countryEntryFeeTariffCurrent.upsert({where:{countryCode},create:current,update:current});
        }else{
          await tx.stageEntryFeeTariffVersion.create({data:{...data,stageId:target}});
          const current={...currency,stageId:target,versionId:resultVersionId};
          await tx.stageEntryFeeTariffCurrent.upsert({where:{stageId:target},create:current,update:current});
        }
      }else if(pointer){
        // INHERIT is explicit and CAS-checked, never equivalent to disabling.
        await tx.stageEntryFeeTariffCurrent.delete({where:{stageId:target}});
      }

      const operation=await tx.entryFeeTariffOperation.create({data:{
        id:input.operationId,actorId:actor.sub,scopeKind:kind,mode:input.mode,...currency,
        stageId:stage?.id??null,seasonId:stage?.seasonId??null,seriesCode:stage?.seriesCode??null,
        requestDigest:digest,expectedCurrentVersionId:input.expectedCurrentVersionId,originalVersionId:original,resultVersionId,
      }});
      await tx.auditLog.create({data:{userId:actor.sub,entity:'EntryFeeTariff',entityId:target,
        action:input.mode==='SET'?'ENTRY_FEE_TARIFF_SET':'ENTRY_FEE_TARIFF_INHERIT',
        metadata:{operationId:operation.id,scopeKind:kind,countryCode,stageId:stage?.id??null,
          originalVersionId:original,resultVersionId,mode:input.mode,currencyCode:input.currencyCode,currencyExponent:input.currencyExponent,
          ...(input.mode==='SET'?{enabled:input.enabled,baseMinor:input.baseMinor,additionalClassMinor:input.additionalClassMinor}:{})},
      }});
      return this.receipt(tx,operation);
    },writeTx); } catch(error) {
      // A raw/older writer or deadlock must never produce a second revision.
      // Return a retryable conflict; the same operation ID remains safe.
      if(isPrismaWriteConflict(error)||(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'))
        throw conflict('ENTRY_FEE_CONCURRENT_CHANGE');
      throw error;
    }
  }
}
