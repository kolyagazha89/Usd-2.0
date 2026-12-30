import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {PrismaService} from '../prisma/prisma.service';
import {russianSeasonWhere} from '../common/sporting-scope';
import {resolveScopedStageSchedule,resolveStageSchedule} from '../stages/stage-schedule';
import {assertScopedCatalogAdmin,assertFreshScopedCatalogAdmin,readScopedCatalogSeries} from './scoped-season-catalog-read';
type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
const invalid=()=>new BadRequestException('Укажите точную спортивную серию, ID сезона и страницу');
const conflict=()=>new ConflictException('Данные этапа не соответствуют выбранному сезону');
function readInput(value:unknown){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(d);
 if(keys.length!==3||!['seriesCode','seasonId','page'].every(k=>Object.hasOwn(d,k)&&d[k].enumerable&&Object.hasOwn(d[k],'value')))throw invalid();
 const {value:seriesCode}=d.seriesCode,{value:seasonId}=d.seasonId,{value:page}=d.page;
 if(typeof seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(seriesCode)||typeof seasonId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(seasonId)||typeof page!=='number'||!Number.isInteger(page)||page<1||page>100000)throw invalid();
 return {seriesCode,seasonId,page};
}
/** Exact series + season identity. Central-admin diagnostic only: no write,
 * no participants, no public activation, no inference of physical host or time. */
export async function listScopedStages(db:Db,actor:Actor,input:unknown){
 assertScopedCatalogAdmin(actor);
 const {seriesCode,seasonId,page}=readInput(input),limit=30;
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await assertFreshScopedCatalogAdmin(tx,actor);
  const series=await readScopedCatalogSeries(tx,seriesCode);
  const season=await tx.season.findFirst({where:{id:seasonId,...(seriesCode==='RU'?russianSeasonWhere():{seriesCode})},select:{id:true,year:true,name:true,status:true,isActive:true,seriesCode:true}});
  if(!season)throw new NotFoundException('Сезон в выбранной серии не найден');
  if(season.id!==seasonId||(season.seriesCode??'RU')!==seriesCode)throw conflict();
  const where={seasonId,isDeleted:false};
  const total=await tx.stage.count({where});
  const rows=await tx.stage.findMany({where,orderBy:[{stageNumber:'asc'},{id:'asc'}],skip:(page-1)*limit,take:limit,select:{id:true,seasonId:true,stageNumber:true,name:true,city:true,date:true,startTimeMsk:true,hostCountryCode:true,eventTimeZone:true,status:true,registrationOpen:true,isDeleted:true,metadata:{select:{kind:true}},activeSeasonFinal:{select:{seasonId:true,stageId:true}}}});
  // PrismaPg normalizes timestamptz returned in a non-UTC session by
  // replacing the offset, not converting it. Read canonical UTC text from
  // the same repeatable-read snapshot and never guess a missing instant.
  const ids=rows.map(row=>row.id);
  const instants=ids.length?await tx.$queryRaw<{id:string;startsAt:string|null}[]>`SELECT id, CASE WHEN "startsAt" IS NULL THEN NULL WHEN isfinite("startsAt") AND "startsAt">='0001-01-01T00:00:00Z'::timestamptz AND "startsAt"<'10000-01-01T00:00:00Z'::timestamptz THEN to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE 'INVALID' END AS "startsAt" FROM "Stage" WHERE "seasonId"=${seasonId} AND "isDeleted"=false AND id=ANY(${ids}::text[])`:[];
  const byId=new Map(instants.map(row=>[row.id,row.startsAt]));
  if(instants.length!==ids.length||byId.size!==ids.length||ids.some(id=>!byId.has(id))||instants.some(row=>row.startsAt!==null&&typeof row.startsAt!=='string'))throw conflict();
  const items=rows.map(row=>{
   const kind=row.metadata?.kind??null,final=row.activeSeasonFinal;
   if(row.seasonId!==seasonId||row.isDeleted!==false||!Number.isSafeInteger(row.stageNumber)||row.stageNumber<1||(kind!==null&&!['OPENING','REGULAR','FINAL','WINTER_CUP'].includes(kind))||(final&&(kind!=='FINAL'||final.seasonId!==seasonId||final.stageId!==row.id||!['PUBLISHED','COMPLETED'].includes(row.status))))throw conflict();
   return {id:row.id,seasonId,seriesCode,stageNumber:row.stageNumber,name:row.name,city:row.city,date:row.date.toISOString(),hostCountryCode:row.hostCountryCode,status:row.status,registrationOpen:row.registrationOpen,kind,isActiveFinal:!!final,schedule:(seriesCode==='RU'?resolveStageSchedule:resolveScopedStageSchedule)({...row,startsAt:byId.get(row.id),season:{seriesCode}})};
  });
  return {version:1,capability:'READ_ONLY_STAGE_CATALOG' as const,readOnly:true as const,series,season:{...season,seriesCode},items,pagination:{page,limit,total,pages:Math.ceil(total/limit)}};
 },{isolationLevel:'RepeatableRead'});
}
