import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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
 return {
  countryCode:row.code,countryName:row.name,currencyCode:row.currencyCode,locales:row.locales,
  countryEnabled:row.isEnabled,seriesCode:canonical?.code??null,seriesName:canonical?.name??null,
  seriesEnabled:canonical?.isEnabled??null,editable:!!canonical&&!row.isEnabled&&!canonical.isEnabled,
 };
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

@Injectable()
export class CompetitionContextsService {
  constructor(private readonly prisma: PrismaService) {}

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
}
