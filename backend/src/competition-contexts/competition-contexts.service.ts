import {createHash} from 'node:crypto';
import {preflightInternationalHost} from './international-host-preflight';
import {getRegionalStaffDraft,putRegionalStaffDraft,withdrawRegionalStaffDraft} from './regional-staff-draft';
import {listScopedStages} from './scoped-stage-catalog-read';
import {createScopedStageDraft} from './scoped-stage-draft';
import {preflightSeasonYear} from './season-year-preflight';
import {listScopedSeasons} from './scoped-season-catalog-read';
import {createScopedSeasonDraft} from './scoped-season-draft';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { draftCountryCode, readCountryDraft, readCountryDraftEdit } from './draft-catalog-validation';

const COUNTRY_SELECT = {
 code:true,name:true,currencyCode:true,locales:true,isEnabled:true,
 nationalSeries:{select:{code:true,name:true,kind:true,countryCode:true,isEnabled:true}},
} as const satisfies Prisma.CountrySelect;
type CatalogCountry = Prisma.CountryGetPayload<{select:typeof COUNTRY_SELECT}>;
type AdminActor = AuthenticatedRequest['user'];
function draftProjection(row:CatalogCountry){
 const series=row.nationalSeries;
 const canonical=series?.kind==='NATIONAL'&&series.countryCode===row.code?series:null;
 const projection={
  countryCode:row.code,countryName:row.name,currencyCode:row.currencyCode,locales:row.locales,
  countryEnabled:row.isEnabled,seriesCode:canonical?.code??null,seriesName:canonical?.name??null,
  seriesEnabled:canonical?.isEnabled??null,editable:!!canonical&&!row.isEnabled&&!canonical.isEnabled,
 };
 // A content snapshot, not an authorization token or monotonic revision.
 // Include immutable context and flags to prevent applying a stale form to
 // a changed country/series pair. Exact unchanged state can be edited.
 const editVersion=projection.editable?createHash('sha256').update('usd-country-draft-v1:'+JSON.stringify(projection)).digest('hex'):null;
 return {...projection,editVersion};
}
function assertGlobalAdmin(actor:AdminActor|undefined){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||
    typeof actor.sub!=='string'||!actor.sub.trim())throw new ForbiddenException('Управление странами доступно только центральному ADMIN');
}
// Recheck and hold the actual actor row for the full operation. A previously
// verified request principal or editable custom role cannot grant authority.
async function lockGlobalAdmin(tx:Prisma.TransactionClient,actor:AdminActor){
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(rows.length!==1||rows[0].id!==actor.sub)throw new ForbiddenException('Управление странами доступно только центральному ADMIN');
}
function translateConflict(error:unknown):never{
 if(isPrismaWriteConflict(error)||(typeof error==='object'&&error!==null&&'code' in error&&error.code==='P2002'))throw new ConflictException('Код страны или серии уже занят либо черновик изменился. Обновите каталог.');
 throw error;
}

type StageHostInput={expectedSeasonId:string;expectedSeriesCode:string;expectedHostCountryCode:string|null;hostCountryCode:string};
const hostStageId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
function readStageHostInput(value:unknown):StageHostInput {
 const keys=['expectedSeasonId','expectedSeriesCode','expectedHostCountryCode','hostCountryCode'];
 if(!value||typeof value!=='object'||Array.isArray(value)||!([Object.prototype,null] as unknown[]).includes(Object.getPrototypeOf(value)))throw new BadRequestException('Некорректные данные страны проведения');
 const row=value as Record<string,unknown>;
 const own=(key:string)=>Object.prototype.hasOwnProperty.call(row,key);
 if(Object.keys(row).length!==keys.length||keys.some(key=>!own(key))||!hostStageId(row.expectedSeasonId)||typeof row.expectedSeriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.expectedSeriesCode))throw new BadRequestException('Некорректный контекст этапа');
 return {expectedSeasonId:row.expectedSeasonId,expectedSeriesCode:row.expectedSeriesCode,expectedHostCountryCode:row.expectedHostCountryCode===null?null:draftCountryCode(row.expectedHostCountryCode),hostCountryCode:draftCountryCode(row.hostCountryCode)};
}
type StageHostRow={id:string;seasonId:string;seriesCode:string;hostCountryCode:string|null;status:string;isDeleted:boolean;registrationOpen:boolean;resultsPublishedAt:Date|null};
function hostConflict(code:string,message:string):never {throw new ConflictException({code,message});}

type HostCountry={code:string;isEnabled:boolean};
type HostSeries={code:string;kind:string;countryCode:string|null;isEnabled:boolean};
function hostMatches(stage:StageHostRow,country:HostCountry|null|undefined,series:HostSeries|null|undefined){return !!country&&!!series&&series.code===stage.seriesCode&&series.kind==='NATIONAL'&&series.countryCode===country.code;}
function stageHostChangeUnavailable(stage:StageHostRow,country:HostCountry,series:HostSeries){return stage.isDeleted||stage.registrationOpen||stage.resultsPublishedAt!==null||!['DRAFT','PUBLISHED'].includes(stage.status)||(stage.status==='PUBLISHED'&&(stage.seriesCode!=='RU'||!country.isEnabled||!series.isEnabled));}
async function hasStageHostHistory(tx:Prisma.TransactionClient,stageId:string){
 const history=await tx.stage.findUnique({where:{id:stageId},select:{_count:{select:{registrations:true,registrationNumbers:true,participantInspections:true,records:true,imports:true,disqualifications:true,entryFeeParticipationCycles:true,entryFeeTariffVersions:true,entryFeeTariffCurrents:true,entryFeeTariffOperations:true,venueSyncAuthorizations:true,marketOfflineBatches:true}}}});
 const [sandboxOrders,commercialOrders,pickupProofs,sandboxCheckouts,commercialProofs,issueGrants]=await Promise.all([
  tx.marketOrder.count({where:{receivingStageId:stageId}}),tx.marketCommercialOrder.count({where:{stageId}}),tx.marketEventPickupProof.count({where:{stageId}}),
  // The simulator may choose EVENT after a warehouse-only reservation;
  // checkout.eventId and both kinds of proof/grant have independent links.
  tx.marketSandboxCheckout.count({where:{eventId:stageId}}),tx.marketCommercialPickupProof.count({where:{stageId}}),tx.marketIssueGrant.count({where:{method:'EVENT',eventRef:stageId}}),
 ]);
 return !history||Object.values(history._count).some(value=>value!==0)||[sandboxOrders,commercialOrders,pickupProofs,sandboxCheckouts,commercialProofs,issueGrants].some(value=>value!==0);
}

@Injectable()
export class CompetitionContextsService {
  constructor(private readonly prisma: PrismaService) {}

  regionalStaffDraft(actor:AdminActor,userId:string){
   return getRegionalStaffDraft(this.prisma,actor,userId);
  }
  saveRegionalStaffDraft(actor:AdminActor,userId:string,body:unknown,ipAddress?:string){
   return putRegionalStaffDraft(this.prisma,actor,userId,body,ipAddress);
  }
  withdrawRegionalStaffDraft(actor:AdminActor,userId:string,body:unknown,ipAddress?:string){
   return withdrawRegionalStaffDraft(this.prisma,actor,userId,body,ipAddress);
  }

  scopedStageCatalog(actor:AdminActor,body:unknown){
    return listScopedStages(this.prisma,actor,body);
  }

  internationalHostPreflight(actor:AdminActor,body:unknown){
   return preflightInternationalHost(this.prisma,actor,body);
  }

  scopedSeasonCatalog(actor:AdminActor,body:unknown){
    return listScopedSeasons(this.prisma,actor,body);
  }

  seasonYearPreflight(actor:AdminActor,body:unknown){
   return preflightSeasonYear(this.prisma,actor,body);
  }

  createStageDraft(actor:AdminActor,body:unknown,ipAddress?:string){
   return createScopedStageDraft(this.prisma,actor,body,ipAddress);
  }

  createSeasonDraft(actor:AdminActor,body:unknown,ipAddress?:string){
   return createScopedSeasonDraft(this.prisma,actor,body,ipAddress);
  }

  /**
   * Expand-only capability. Deliberately never advertises an enabled new
   * sporting scope until all scoped readers, writers and offline contracts
   * have been migrated. In particular these rows are not the feature gate
   * for the country switch or public country-specific results.
   */
  async publicCatalog() {
    const series = await this.prisma.competitionSeries.findUnique({
      where: { code: 'RU' },
      include: { country: true },
    });
    const country = series?.country;
    if (!series?.isEnabled || series.kind !== 'NATIONAL' || series.countryCode !== 'RU' ||
        !country?.isEnabled || country.code !== 'RU' || country.currencyCode !== 'RUB') {
      throw new ServiceUnavailableException('Спортивный контекст временно недоступен');
    }
    return {
      version: 1,
      capability: 'FOUNDATION_ONLY' as const,
      defaultScope: 'RU' as const,
      scopes: [{ code: series.code, label: series.name, kind: series.kind, countryCode: country.code }],
      countries: [{ code: country.code, label: country.name, currencyCode: country.currencyCode, locales: country.locales }],
    };
  }

  async adminCatalog(actor:AdminActor){
   assertGlobalAdmin(actor);
   try{return await this.prisma.$transaction(async tx=>{
    await lockGlobalAdmin(tx,actor);
    const countries=await tx.country.findMany({select:COUNTRY_SELECT,orderBy:{code:'asc'}});
    const internationalSeries=await tx.competitionSeries.findMany({where:{kind:'INTERNATIONAL',countryCode:null},select:{code:true,name:true,isEnabled:true},orderBy:{code:'asc'}});
    return {version:1,capability:'DRAFT_ADMIN_ONLY' as const,countries:countries.map(draftProjection),internationalSeries};
   },{isolationLevel:'RepeatableRead'});}catch(error){return translateConflict(error);}
  }

  async createDraft(actor:AdminActor,body:unknown){
   assertGlobalAdmin(actor);
   const input=readCountryDraft(body);
   try{return await this.prisma.$transaction(async tx=>{
    await lockGlobalAdmin(tx,actor);
    // Insert, not upsert. If either unique code conflicts, the country + series
    // pair and the audit must roll back together. No feature-enable operation.
    const country=await tx.country.create({data:{
     code:input.countryCode,name:input.countryName,currencyCode:input.currencyCode,
     locales:input.locales,isEnabled:false,
    },select:{code:true,name:true,currencyCode:true,locales:true,isEnabled:true}});
    const series=await tx.competitionSeries.create({data:{
     code:input.seriesCode,name:input.seriesName,kind:'NATIONAL',countryCode:country.code,isEnabled:false,
    },select:{code:true,name:true,kind:true,countryCode:true,isEnabled:true}});
    const result=draftProjection({...country,nationalSeries:series});
    await tx.auditLog.create({data:{userId:actor.sub,action:'COUNTRY_DRAFT_CREATED',entity:'Country',entityId:country.code,metadata:result}});
    return result;
   },{isolationLevel:'Serializable'});}catch(error){return translateConflict(error);}
  }

  async editDraft(actor:AdminActor,countryCode:unknown,body:unknown){
   assertGlobalAdmin(actor);
   const code=draftCountryCode(countryCode),edit=readCountryDraftEdit(body);
   try{return await this.prisma.$transaction(async tx=>{
    await lockGlobalAdmin(tx,actor);
    // Canonical write lock order (country then its own series), not an
    // assumption that country and series codes match.
    await tx.$queryRaw`SELECT code FROM "Country" WHERE code=${code} FOR UPDATE`;
    await tx.$queryRaw`SELECT code FROM "CompetitionSeries" WHERE "countryCode"=${code} FOR UPDATE`;
    const current=await tx.country.findUnique({where:{code},select:COUNTRY_SELECT});
    if(!current)throw new NotFoundException('Страна не найдена');
    const before=draftProjection(current);
    if(!before.editable||!before.seriesCode)throw new ConflictException('Изменять можно только отключённый черновик страны и её национальной серии');
    if(before.editVersion!==edit.expectedEditVersion)throw new ConflictException('Черновик изменился. Обновите каталог.');
    const countryData:Prisma.CountryUpdateManyMutationInput={};
    if(edit.countryName!==undefined&&edit.countryName!==current.name)countryData.name=edit.countryName;
    if(edit.locales!==undefined&&JSON.stringify(edit.locales)!==JSON.stringify(current.locales))countryData.locales=edit.locales;
    const seriesChanged=edit.seriesName!==undefined&&edit.seriesName!==before.seriesName;
    if(!Object.keys(countryData).length&&!seriesChanged)return before;
    if(Object.keys(countryData).length){
     const result=await tx.country.updateMany({where:{code,isEnabled:false},data:countryData});
     if(result.count!==1)throw new ConflictException('Черновик изменился. Обновите каталог.');
    }
    if(seriesChanged){
     const result=await tx.competitionSeries.updateMany({where:{code:before.seriesCode,kind:'NATIONAL',countryCode:code,isEnabled:false},data:{name:edit.seriesName}});
     if(result.count!==1)throw new ConflictException('Черновик изменился. Обновите каталог.');
    }
    const updated=await tx.country.findUnique({where:{code},select:COUNTRY_SELECT});
    if(!updated)throw new ConflictException('Черновик изменился. Обновите каталог.');
    const after=draftProjection(updated);
    if(!after.editable||after.seriesCode!==before.seriesCode||after.currencyCode!==before.currencyCode)throw new ConflictException('Черновик изменился. Обновите каталог.');
    await tx.auditLog.create({data:{userId:actor.sub,action:'COUNTRY_DRAFT_UPDATED',entity:'Country',entityId:code,metadata:{before,after}}});
    return after;
   },{isolationLevel:'Serializable'});}catch(error){return translateConflict(error);}
  }

  /** Informational, consistent eligibility. PUT always repeats the full policy
   * under the stage mutex; a GET response never grants write authority. */
  async getStageHostCountry(actor:AdminActor,stageId:unknown){
   assertGlobalAdmin(actor);
   if(!hostStageId(stageId))throw new BadRequestException('Некорректный ID этапа');
   return this.prisma.$transaction(async tx=>{
    await lockGlobalAdmin(tx,actor);
    const [stage]=await tx.$queryRaw<StageHostRow[]>`SELECT st.id,st."seasonId",COALESCE(se."seriesCode",'RU') AS "seriesCode",st."hostCountryCode",st.status::text AS status,st."isDeleted",st."registrationOpen",st."resultsPublishedAt" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId}`;
    if(!stage)throw new NotFoundException('Этап не найден');
    const series=await tx.competitionSeries.findUnique({where:{code:stage.seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true,country:{select:{code:true,name:true,isEnabled:true}}}});
    const ctx={stageId,seasonId:stage.seasonId,seriesCode:stage.seriesCode,hostCountryCode:stage.hostCountryCode};
    const country=series?.country;
    if(!country||!series||!hostMatches(stage,country,series))return {...ctx,eligibleCountry:null,canChange:false,reasonCode:'STAGE_HOST_COUNTRY_UNAPPROVED'};
    const base={...ctx,eligibleCountry:country};
    if(stage.hostCountryCode===country.code)return {...base,canChange:false,reasonCode:'STAGE_HOST_ALREADY_CONFIGURED'};
    if(stageHostChangeUnavailable(stage,country,series))return {...base,canChange:false,reasonCode:'STAGE_HOST_CHANGE_UNAVAILABLE'};
    if(await hasStageHostHistory(tx,stageId))return {...base,canChange:false,reasonCode:'STAGE_HOST_HISTORY_PROTECTED'};
    return {...base,canChange:true,reasonCode:null};
   },{isolationLevel:'RepeatableRead'});
  }

  /** Explicit host-country metadata, not series activation or athlete nationality.
   * For this phase national stages may only use their canonical national country.
   * INT eligibility is draft-only and does not authorize hosting; refuse until an
   * approved host policy exists. No inferred backfill of historic locations. */
  async setStageHostCountry(actor:AdminActor,stageId:unknown,body:unknown){
   assertGlobalAdmin(actor);
   if(!hostStageId(stageId))throw new BadRequestException('Некорректный ID этапа');
   const input=readStageHostInput(body);
   return this.prisma.$transaction(async tx=>{
    const pre=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`;
    if(pre.length!==1||pre[0].id!==actor.sub)throw new ForbiddenException('Управление странами доступно только центральному ADMIN');
    // Same stage -> stage/season rows -> country -> series -> actor order as
    // admission, tariff editing and country/series catalog mutation. Export
    // takes the same stage mutex; registration/tariff references cannot race.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
    const [stage]=await tx.$queryRaw<StageHostRow[]>`SELECT st.id,st."seasonId",COALESCE(se."seriesCode",'RU') AS "seriesCode",st."hostCountryCode",st.status::text AS status,st."isDeleted",st."registrationOpen",st."resultsPublishedAt" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} FOR UPDATE OF st FOR SHARE OF se`;
    if(!stage)throw new NotFoundException('Этап не найден');
    if(stage.seasonId!==input.expectedSeasonId||stage.seriesCode!==input.expectedSeriesCode||stage.hostCountryCode!==input.expectedHostCountryCode)hostConflict('STAGE_HOST_CONTEXT_CHANGED','Контекст этапа изменился. Обновите данные.');
    const [country]=await tx.$queryRaw<{code:string;isEnabled:boolean}[]>`SELECT code,"isEnabled" FROM "Country" WHERE code=${input.hostCountryCode} FOR SHARE`;
    const [series]=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null;isEnabled:boolean}[]>`SELECT code,kind::text AS kind,"countryCode","isEnabled" FROM "CompetitionSeries" WHERE code=${stage.seriesCode} FOR SHARE`;
    await lockGlobalAdmin(tx,actor);
    if(!country||!series||!hostMatches(stage,country,series)||country.code!==input.hostCountryCode)hostConflict('STAGE_HOST_COUNTRY_UNAPPROVED','Страна проведения не соответствует утверждённой национальной серии. Международная политика проведения пока не активирована.');
    const receipt={stageId,seasonId:stage.seasonId,seriesCode:stage.seriesCode,hostCountryCode:country.code};
    // An exact unchanged assertion may read back, but never changes historical rows.
    if(stage.hostCountryCode===country.code)return receipt;
    if(stageHostChangeUnavailable(stage,country,series))hostConflict('STAGE_HOST_CHANGE_UNAVAILABLE','Страну проведения можно задать только для черновика или незатронутого опубликованного этапа России с закрытой регистрацией.');
    if(await hasStageHostHistory(tx,stageId))hostConflict('STAGE_HOST_HISTORY_PROTECTED','У этапа есть связанные регистрации, данные соревнований, тарифы, допуски или заказы. Требуется отдельная сверка.');
    const updated=await tx.stage.updateMany({where:{id:stageId,seasonId:stage.seasonId,hostCountryCode:input.expectedHostCountryCode,isDeleted:false,registrationOpen:false,resultsPublishedAt:null,status:{in:['DRAFT','PUBLISHED']}},data:{hostCountryCode:country.code}});
    if(updated.count!==1)hostConflict('STAGE_HOST_CONTEXT_CHANGED','Контекст этапа изменился. Обновите данные.');
    await tx.auditLog.create({data:{userId:actor.sub,action:'STAGE_HOST_COUNTRY_CONFIGURED',entity:'Stage',entityId:stageId,metadata:{before:{stageId,seasonId:stage.seasonId,seriesCode:stage.seriesCode,hostCountryCode:stage.hostCountryCode},after:receipt}}});
    return receipt;
   },{isolationLevel:'ReadCommitted'});
  }

}
