import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma, type CountryEntryFeeTariffVersion, type StageEntryFeeTariffVersion, type EntryFeeTariffOperation } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { readReleaseInfo } from '../release-info';
import { isLegacyRawLockConflict } from '../auth/legacy-authority-lock';
import { countryAdminPolicyAllows } from '../common/regional-country-admin-policy';
import {
  beginCountryPartnerAdminWrite,
  assertCurrentCountryPartnerAdmin,
  requireAuthenticatedCountryPartnerAdmin,
  type CountryPartnerAdminScope,
} from '../competition-contexts/country-partner-admin-authority';
import { parseTariffEdit, parsePage, validCountry, validRef, validSeries, type ScopeKind, type TariffEdit, type StageTariffEdit } from './entry-fee-admin-input';
import { isoCurrencyExponent } from './iso-currency-exponent';
import {resolveScopedStageSchedule,resolveStageSchedule,type StageSchedule,type ScopedStageSchedule} from '../stages/stage-schedule';

type Actor = AuthenticatedRequest['user'];
type Credential = Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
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
export const PARTNER_TARIFF_GATE='USD_PARTNER_COUNTRY_TARIFF_ADMIN_RELEASE';
export const PARTNER_TARIFF_GATE_VALUE='partner-country-tariff-admin-v1';
export const PARTNER_TARIFF_RELEASE_SHA='USD_PARTNER_COUNTRY_TARIFF_ADMIN_RELEASE_SHA';
const partnerDenied=()=>new ForbiddenException('ENTRY_FEE_COUNTRY_PARTNER_REQUIRED');
function assertPartnerPrincipal(req:Credential){
  if(process.env.USD_VENUE_LAN_MODE==='true'||req?.user?.role!=='PARTICIPANT'||req.user.sportAuthorityMode!=='SCOPED'||
    req.user.customRoleId||req.user.customRole||!validRef(req.user.sub))throw partnerDenied();
  const sha=readReleaseInfo().revision;
  if(!/^[a-f0-9]{40}$/.test(sha)||process.env[PARTNER_TARIFF_GATE]!==PARTNER_TARIFF_GATE_VALUE||
    process.env[PARTNER_TARIFF_RELEASE_SHA]!==sha)throw new ServiceUnavailableException({code:'PARTNER_COUNTRY_TARIFF_ADMIN_DISABLED',message:'Управление тарифами страны отключено'});
}
function assertPartnerScope(scope:CountryPartnerAdminScope,actorId:string){
  // This rollout is explicit non-Russian national scope only. The existing RU
  // writer and INT host's fee configuration remain central.
  if(scope.actorId!==actorId||!validCountry(scope.countryCode)||scope.countryCode==='RU'||
    !validSeries(scope.seriesCode)||scope.seriesCode==='RU'||scope.seriesCode==='INT')throw partnerDenied();
}
function requireTariffMembership(scope:CountryPartnerAdminScope,operation:string,stage?:{id:string;seasonId:string;hostCountryCode:string|null}){
  const assignment={role:'PARTNER',countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:null};
  const series={kind:'NATIONAL',countryCode:scope.countryCode,seriesCode:scope.seriesCode};
  const target=stage?{...series,stageId:stage.id,seasonId:stage.seasonId,hostCountryCode:stage.hostCountryCode}:series;
  // Additional closed V2 operation membership only, after independently
  // verified durable authority and canonical relation. Never a role grant.
  if(!countryAdminPolicyAllows(assignment,target,operation))throw partnerDenied();
}
function partnerStageWhere(scope:CountryPartnerAdminScope) {
  return {isDeleted:false,hostCountryCode:scope.countryCode,season:{seriesCode:scope.seriesCode}};
}
function scopedRequestDigest(kind:ScopeKind,target:string,actorId:string,input:TariffEdit,scope:CountryPartnerAdminScope){
  return createHash('sha256').update(JSON.stringify(['usd.partner-country-tariff-edit',1,scope.operationId,scope.receiptDigest,
    scope.countryCode,scope.seriesCode,requestDigest(kind,target,actorId,input)])).digest('hex');
}
function translatePartnerError(error:unknown):never{
  if(isLegacyRawLockConflict(error)||isPrismaWriteConflict(error))throw conflict('ENTRY_FEE_CONCURRENT_CHANGE');
  throw error;
}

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
type StageTariffIdentity={id:string;stageId:string;countryCode:string;currencyCode:string;currencyExponent:number};
type TariffOperationScope=Pick<EntryFeeTariffOperation,'id'|'scopeKind'|'mode'|'countryCode'|'stageId'|'seasonId'|'seriesCode'|'currencyCode'|'currencyExponent'|'resultVersionId'>;
function matchesPartnerStageVersion(op:TariffOperationScope|null|undefined,version:StageTariffIdentity,seasonId:string,scope:CountryPartnerAdminScope){
  return !!op&&op.id===version.id&&op.scopeKind==='STAGE'&&op.mode==='SET'&&op.resultVersionId===version.id&&op.stageId===version.stageId&&
    op.countryCode===version.countryCode&&version.countryCode===scope.countryCode&&op.seasonId===seasonId&&op.seriesCode===scope.seriesCode&&
    op.currencyCode===version.currencyCode&&op.currencyExponent===version.currencyExponent;
}
async function checkPartnerStageRows(tx:Tx,scope:CountryPartnerAdminScope,rows:StageDetail[]){
  for(const row of rows){
    if(row.isDeleted||row.hostCountryCode!==scope.countryCode||row.season.seriesCode!==scope.seriesCode||
      row.hostCountry?.code!==scope.countryCode||!row.hostCountry.isEnabled||row.entryFeeTariffCurrents.length>1)throw missing();
    requireTariffMembership(scope,'tariffs.stage.view',{id:row.id,seasonId:row.season.id,hostCountryCode:row.hostCountryCode});
  }
  const ids=rows.flatMap(row=>row.entryFeeTariffCurrents.map(pointer=>pointer.version.id));
  if(!ids.length)return;
  // A stage version is visible only with exact immutable creation provenance.
  // Never project an INT / historical foreign-series override as a local one.
  const ops=await tx.entryFeeTariffOperation.findMany({where:{id:{in:ids}}});
  const byId=new Map(ops.map(op=>[op.id,op]));
  for(const row of rows){
    for(const {version} of row.entryFeeTariffCurrents)if(version.stageId!==row.id||!matchesPartnerStageVersion(byId.get(version.id),version,row.season.id,scope))throw conflict('ENTRY_FEE_HISTORY_INCONSISTENT');
  }
}
async function readPartnerStageVersions(tx:Tx,scope:CountryPartnerAdminScope,id:string,seasonId:string,beforeRevision:unknown,before:number){
  // Stage versions themselves have no series or season column. Join the
  // immutable operation identity BEFORE sorting/paging, not after projection.
  const cursor=beforeRevision!==undefined?before:null;
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT v.id FROM "StageEntryFeeTariffVersion" v JOIN "EntryFeeTariffOperation" op ON op.id=v.id AND op."resultVersionId"=v.id
    WHERE v."stageId"=${id} AND v."countryCode"=${scope.countryCode} AND op."scopeKind"='STAGE' AND op.mode='SET'
    AND op."stageId"=v."stageId" AND op."countryCode"=v."countryCode" AND op."seasonId"=${seasonId} AND op."seriesCode"=${scope.seriesCode}
    AND op."currencyCode"=v."currencyCode" AND op."currencyExponent"=v."currencyExponent"
    AND (${cursor}::int IS NULL OR v.revision<${cursor}::int) ORDER BY v.revision DESC LIMIT 51`;
  const ids=rows.map(row=>row.id);
  if(ids.length>51||new Set(ids).size!==ids.length)throw conflict('ENTRY_FEE_HISTORY_INCONSISTENT');
  const versions=await tx.stageEntryFeeTariffVersion.findMany({where:{id:{in:ids},stageId:id,countryCode:scope.countryCode},orderBy:{revision:'desc'}});
  if(versions.length!==ids.length||versions.some((v,i)=>v.id!==ids[i]))throw conflict('ENTRY_FEE_HISTORY_INCONSISTENT');
  return versions;
}
async function denyForeignCountryInheritance(tx:Tx,scope:CountryPartnerAdminScope){
  // Country defaults previously applied to every physical host including INT,
  // so a national edit must not implicitly change another series' live/draft
  // tariff. Country UPDATE + short NOWAIT table SHARE locks on stage/season/
  // override protect this predicate from concurrent host, series, status and
  // override changes. No other-series identifiers are exposed.
  const rows=await tx.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId"
    WHERE st."hostCountryCode"=${scope.countryCode} AND st."isDeleted"=false
    AND (st.status IN ('DRAFT','PUBLISHED') OR st."registrationOpen")
    AND se."seriesCode" IS DISTINCT FROM ${scope.seriesCode}
    AND NOT EXISTS(SELECT 1 FROM "StageEntryFeeTariffCurrent" ptr WHERE ptr."stageId"=st.id AND ptr."countryCode"=st."hostCountryCode")) AS blocked`;
  if(rows.length!==1||rows[0].blocked!==false)throw conflict('ENTRY_FEE_SHARED_COUNTRY_DEFAULT_CONFLICT');
}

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
      return this.readCountry(tx,code,beforeRevision,before);
    },readTx);
  }

  private async readCountry(tx:Tx,code:string,beforeRevision:unknown,before:number) {
      const row=await tx.country.findUnique({where:{code},select:countrySelect});
      if(!row)throw missing();
      const country=countryDetail(row)!;
      const versions=await tx.countryEntryFeeTariffVersion.findMany({where:{countryCode:code,...(beforeRevision!==undefined?{revision:{lt:before}}:{})},orderBy:{revision:'desc'},take:historyLimit+1});
      return {country,current:country.current,history:history(versions)};
  }

  private async withPartnerRead<T>(req:Credential,run:(tx:Tx,scope:CountryPartnerAdminScope)=>Promise<T>){
    assertPartnerPrincipal(req);
    try{return await this.db.$transaction(async tx=>{
      await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;
      const scope=await requireAuthenticatedCountryPartnerAdmin(tx,req);
      assertPartnerScope(scope,req.user.sub);
      return run(tx,scope);
    },readTx);}catch(error){return translatePartnerError(error);}
  }

  async partnerCountries(req:Credential){
    return this.withPartnerRead(req,async(tx,scope)=>{
      requireTariffMembership(scope,'tariffs.country.view');
      const row=await tx.country.findUnique({where:{code:scope.countryCode},select:countrySelect});
      if(!row||row.code!==scope.countryCode||!row.isEnabled)throw partnerDenied();
      return {items:[countryDetail(row)]};
    });
  }
  async partnerCountry(req:Credential,code:unknown,beforeRevision?:unknown){
    if(!validCountry(code))throw bad();
    const before=parsePage(beforeRevision,2147483647,2147483647);
    return this.withPartnerRead(req,async(tx,scope)=>{
      if(code!==scope.countryCode)throw partnerDenied();
      requireTariffMembership(scope,'tariffs.country.view');
      const result=await this.readCountry(tx,code,beforeRevision,before);
      if(result.country.code!==scope.countryCode||!result.country.isEnabled)throw partnerDenied();
      return result;
    });
  }

  async stages(actor:Actor,pageValue?:unknown,countryCode?:unknown) {
    assertPrincipal(actor);
    if(countryCode!==undefined&&!validCountry(countryCode))throw bad();
    const page=parsePage(pageValue,1,100000),limit=50;
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      const where:Prisma.StageWhereInput={isDeleted:false,...(countryCode!==undefined?{hostCountryCode:countryCode as string}:{})};
      return this.readStages(tx,where,page,limit);
    },readTx);
  }

  private async readStages(tx:Tx,where:Prisma.StageWhereInput,page:number,limit:number,scope?:CountryPartnerAdminScope) {
      const total=await tx.stage.count({where});
      const rows=await tx.stage.findMany({where,select:stageSelect,orderBy:[{date:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit});
      if(scope)await checkPartnerStageRows(tx,scope,rows);
      return {items:rows.map(stageDetail),pagination:{page,limit,total,pages:Math.ceil(total/limit)}};
  }

  async partnerStages(req:Credential,pageValue?:unknown){
    const page=parsePage(pageValue,1,100000);
    return this.withPartnerRead(req,async(tx,scope)=>{
      requireTariffMembership(scope,'stages.list');
      return this.readStages(tx,partnerStageWhere(scope),page,50,scope);
    });
  }

  async stage(actor:Actor,id:unknown,beforeRevision?:unknown) {
    assertPrincipal(actor);
    if(!validRef(id))throw bad();
    const before=parsePage(beforeRevision,2147483647,2147483647);
    return this.db.$transaction(async tx=>{
      await freshAdmin(tx,actor,true);
      return this.readStage(tx,id,beforeRevision,before);
    },readTx);
  }

  private async readStage(tx:Tx,id:string,beforeRevision:unknown,before:number,scope?:CountryPartnerAdminScope) {
      const row=await tx.stage.findUnique({where:{id,...(scope?partnerStageWhere(scope):{})},select:{...stageSelect,date:true,startTimeMsk:true,eventTimeZone:true}});
      if(!row||scope&&(row.isDeleted||row.hostCountryCode!==scope.countryCode||row.season.seriesCode!==scope.seriesCode))throw missing();
      if(scope)await checkPartnerStageRows(tx,scope,[row]);
      const versions=scope?await readPartnerStageVersions(tx,scope,id,row.season.id,beforeRevision,before)
        :await tx.stageEntryFeeTariffVersion.findMany({where:{stageId:id,...(beforeRevision!==undefined?{revision:{lt:before}}:{})},orderBy:{revision:'desc'},take:historyLimit+1});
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
  }

  async partnerStage(req:Credential,id:unknown,beforeRevision?:unknown){
    if(!validRef(id))throw bad();
    const before=parsePage(beforeRevision,2147483647,2147483647);
    return this.withPartnerRead(req,async(tx,scope)=>this.readStage(tx,id,beforeRevision,before,scope));
  }

  async editPartnerCountry(req:Credential,code:unknown,body:unknown){
    assertPartnerPrincipal(req);if(!validCountry(code))throw bad();
    return this.edit(req.user,'COUNTRY',code,parseTariffEdit('COUNTRY',body),req);
  }
  async editPartnerStage(req:Credential,id:unknown,body:unknown){
    assertPartnerPrincipal(req);if(!validRef(id))throw bad();
    return this.edit(req.user,'STAGE',id,parseTariffEdit('STAGE',body),req);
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

  private async edit(actor:Actor,kind:ScopeKind,target:string,input:TariffEdit,regional?:Credential) {
    try { return await this.db.$transaction(async tx=>{
      // Regional authority starts with the global authority mutex and fresh
      // User/session, but does NOT take the registry SHARE locks yet. Acquire
      // the established stage -> country UPDATE lock order before the final
      // authority check; never attempt SHARE -> UPDATE upgrade.
      if(regional)await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;
      const scope=regional?await beginCountryPartnerAdminWrite(tx,regional):null;
      if(scope){
        assertPartnerScope(scope,actor.sub);
        const expected=input as StageTariffEdit;
        if(kind==='COUNTRY'?target!==scope.countryCode:expected.expectedHostCountryCode!==scope.countryCode||expected.expectedSeriesCode!==scope.seriesCode)throw partnerDenied();
      }else await freshAdmin(tx,actor,false);
      const digest=scope?scopedRequestDigest(kind,target,actor.sub,input,scope):requestDigest(kind,target,actor.sub,input);
      // Global operation identity even if two requests target different scopes.
      // Namespace separate from existing stage/registration advisory locks.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_ADMIN_OPERATION'),hashtext(${input.operationId}))`;
      const existing=await tx.entryFeeTariffOperation.findUnique({where:{id:input.operationId}});
      const matchOperation=()=>existing?.actorId===actor.sub&&existing.requestDigest===digest&&existing.scopeKind===kind&&
        (kind==='COUNTRY'?existing.countryCode===target:existing.stageId===target);
      if(existing&&!scope){
        await freshAdmin(tx,actor,true);
        if(!matchOperation())throw conflict('ENTRY_FEE_OPERATION_CONFLICT');
        return this.receipt(tx,existing); // legacy exact replay never re-points current
      }

      let stage:StageRow|null=null;
      let countryCode=target;
      if(kind==='STAGE'){
        // Match registration/inspection stage serialization before row locks.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${target}))`;
        const [row]=scope
          ?await tx.$queryRaw<StageRow[]>`SELECT st.id,st."seasonId",se."seriesCode",st."hostCountryCode",st.status::text AS status,st."isDeleted"
            FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${target}
            AND st."hostCountryCode"=${scope.countryCode} AND se."seriesCode"=${scope.seriesCode} AND st."isDeleted"=false
            FOR UPDATE OF st NOWAIT FOR SHARE OF se NOWAIT`
          :await tx.$queryRaw<StageRow[]>`SELECT st.id,st."seasonId",COALESCE(se."seriesCode",'RU') AS "seriesCode",
            st."hostCountryCode",st.status::text AS status,st."isDeleted"
            FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${target} FOR UPDATE OF st FOR SHARE OF se`;
        if(!row||scope&&(row.id!==target||row.seriesCode!==scope.seriesCode||row.hostCountryCode!==scope.countryCode||row.isDeleted))throw missing();
        const expected=input as StageTariffEdit;
        if(row.isDeleted||(!existing&&!['DRAFT','PUBLISHED'].includes(row.status)))throw conflict('ENTRY_FEE_STAGE_CLOSED');
        if(!validCountry(row.hostCountryCode)||!validSeries(row.seriesCode)||row.hostCountryCode!==expected.expectedHostCountryCode||
          row.seasonId!==expected.expectedSeasonId||row.seriesCode!==expected.expectedSeriesCode)throw conflict('ENTRY_FEE_STAGE_CONTEXT_CHANGED');
        stage=row;countryCode=row.hostCountryCode;
      }
      // Country defaults can currently affect INT stages. Stabilize the
      // inherited-default predicate before locking Country, even against a
      // concurrent stage host/scope/status or tariff-current mutation. NOWAIT
      // ensures normal competition writes cannot be held up by this check.
      if(scope&&kind==='COUNTRY'&&!existing)await tx.$executeRaw`LOCK TABLE "Stage", "Season", "StageEntryFeeTariffCurrent" IN SHARE MODE NOWAIT`;
      const [country]=scope
        ?await tx.$queryRaw<CountryRow[]>`SELECT code,name,"currencyCode","currencyExponent","isEnabled" FROM "Country" WHERE code=${countryCode} FOR UPDATE NOWAIT`
        :await tx.$queryRaw<CountryRow[]>`SELECT code,name,"currencyCode","currencyExponent","isEnabled" FROM "Country" WHERE code=${countryCode} FOR UPDATE`;
      if(!country)throw missing();
      if(scope){
        if(!country.isEnabled||country.code!==scope.countryCode)throw partnerDenied();
        // This verifies the SAME current persisted grant, live session and exact
        // enabled national registry, after taking stronger country UPDATE.
        await assertCurrentCountryPartnerAdmin(tx,scope);
        requireTariffMembership(scope,kind==='COUNTRY'?'tariffs.country.update':'tariffs.stage.update',stage??undefined);
        if(existing){
          if(!matchOperation()||existing.countryCode!==scope.countryCode||
            (kind==='STAGE'&&(existing.seasonId!==stage?.seasonId||existing.seriesCode!==scope.seriesCode)))throw conflict('ENTRY_FEE_OPERATION_CONFLICT');
          return this.receipt(tx,existing);
        }
        // Currency is central configuration, NOT a national tariff privilege.
        if(country.currencyExponent!==input.currencyExponent)throw conflict('ENTRY_FEE_CURRENCY_CHANGED');
        if(kind==='COUNTRY')await denyForeignCountryInheritance(tx,scope);
      }else await freshAdmin(tx,actor,true);
      if(country.currencyCode!==input.currencyCode||
        (country.currencyExponent!==input.currencyExponent&&(country.currencyExponent!==null||kind!=='COUNTRY')))throw conflict('ENTRY_FEE_CURRENCY_CHANGED');

      const pointer=kind==='COUNTRY'
        ? await tx.countryEntryFeeTariffCurrent.findUnique({where:{countryCode}})
        : await tx.stageEntryFeeTariffCurrent.findUnique({where:{stageId:target}});
      const original=pointer?.versionId??null;
      if(original!==input.expectedCurrentVersionId)throw conflict('ENTRY_FEE_CURRENT_CHANGED');
      if(scope&&stage&&original!==null){
        const version=await tx.stageEntryFeeTariffVersion.findUnique({where:{id:original}});
        const operation=await tx.entryFeeTariffOperation.findUnique({where:{id:original}});
        if(!version||version.stageId!==stage.id||!matchesPartnerStageVersion(operation,version,stage.seasonId,scope))throw conflict('ENTRY_FEE_HISTORY_INCONSISTENT');
      }
      // When no tariff was configured, the country admin explicitly submits
      // the ISO-validated exponent. Stage editors cannot configure the country.
      if(!scope&&country.currencyExponent===null)await tx.country.update({where:{code:countryCode},data:{currencyExponent:input.currencyExponent}});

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
          ...(scope?{authorityOperationId:scope.operationId,authorityReceiptDigest:scope.receiptDigest,authoritySeriesCode:scope.seriesCode}:{}),
          originalVersionId:original,resultVersionId,mode:input.mode,currencyCode:input.currencyCode,currencyExponent:input.currencyExponent,
          ...(input.mode==='SET'?{enabled:input.enabled,baseMinor:input.baseMinor,additionalClassMinor:input.additionalClassMinor}:{})},
      }});
      return this.receipt(tx,operation);
    },writeTx); } catch(error) {
      // A raw/older writer or deadlock must never produce a second revision.
      // Return a retryable conflict; the same operation ID remains safe.
      if(isPrismaWriteConflict(error)||(regional&&isLegacyRawLockConflict(error))||(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'))
        throw conflict('ENTRY_FEE_CONCURRENT_CHANGE');
      throw error;
    }
  }
}
