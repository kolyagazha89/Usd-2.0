import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {russianSeasonWhere} from '../common/sporting-scope';

type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
const invalid=()=>new BadRequestException('Укажите точную спортивную серию и страницу');
const deny=()=>new ForbiddenException('Каталог сезонов доступен только центральному ADMIN');
const conflict=()=>new ConflictException('Серия или данные сезона не соответствуют каталогу');
function readInput(value:unknown){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(d);
 if(keys.length!==2||!['seriesCode','page'].every(k=>Object.hasOwn(d,k)&&d[k].enumerable&&Object.hasOwn(d[k],'value')))throw invalid();
 const {value:seriesCode}=d.seriesCode,{value:page}=d.page;
 if(typeof seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(seriesCode)||typeof page!=='number'||!Number.isInteger(page)||page<1||page>100000)throw invalid();
 return {seriesCode,page};
}
export function assertScopedCatalogAdmin(actor:Actor){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.sub))throw deny();
}
export async function assertFreshScopedCatalogAdmin(tx:Prisma.TransactionClient,actor:Actor){
  const admin=await tx.user.findUnique({where:{id:actor.sub},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
  if(admin?.id!==actor.sub||admin.role!=='ADMIN'||admin.sportAuthorityMode!=='LEGACY_RU'||admin.isActive!==true||!admin.emailVerifiedAt)throw deny();
}
export async function readScopedCatalogSeries(tx:Prisma.TransactionClient,seriesCode:string){
  const series=await tx.competitionSeries.findUnique({where:{code:seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true,country:{select:{code:true,isEnabled:true}}}});
  if(!series)throw new NotFoundException('Спортивная серия не найдена');
  if(series.code!==seriesCode||typeof series.isEnabled!=='boolean')throw conflict();
  if(series.kind==='NATIONAL'){
   if(!series.country||series.countryCode!==series.country.code||!/^[A-Z]{2}$/.test(series.country.code)||seriesCode==='INT'||typeof series.country.isEnabled!=='boolean')throw conflict();
  }else if(series.kind==='INTERNATIONAL'){
   if(series.countryCode!==null||series.country!==null||seriesCode==='RU')throw conflict();
  }else throw conflict();
  if(seriesCode==='RU'&&(series.countryCode!=='RU'||!series.isEnabled||!series.country?.isEnabled))throw conflict();
 return series;
}
/** Admin-only, read-only exact-series catalog. No draft grants, no creation,
 * no public scope activation, no participant identities, no year-only alias. */
export async function listScopedSeasons(db:Db,actor:Actor,input:unknown){
 assertScopedCatalogAdmin(actor);
 const {seriesCode,page}=readInput(input),limit=30;
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await assertFreshScopedCatalogAdmin(tx,actor);
  const series=await readScopedCatalogSeries(tx,seriesCode);
  const where=seriesCode==='RU'?russianSeasonWhere():{seriesCode};
  const total=await tx.season.count({where});
  const rows=await tx.season.findMany({where,orderBy:[{year:'desc'},{id:'asc'}],skip:(page-1)*limit,take:limit,select:{id:true,year:true,name:true,status:true,isActive:true,seriesCode:true,_count:{select:{stages:{where:{isDeleted:false}}}}}});
  const items=rows.map(({_count,...row})=>{if((row.seriesCode??'RU')!==seriesCode||!Number.isSafeInteger(_count.stages)||_count.stages<0)throw conflict();return {...row,seriesCode,stageCount:_count.stages}});
  return {version:1,capability:'READ_ONLY_SEASON_CATALOG' as const,readOnly:true as const,series,items,pagination:{page,limit,total,pages:Math.ceil(total/limit)}};
 },{isolationLevel:'RepeatableRead'});
}
