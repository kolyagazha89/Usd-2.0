import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {draftCountryCode} from './draft-catalog-validation';
import {inspectSeasonYearIndexes,readSeasonYearPreflightInput} from './season-year-preflight';

type Actor=AuthenticatedRequest['user'];
type Input={seriesCode:string;year:number;expectedKind:'NATIONAL'|'INTERNATIONAL';expectedCountryCode:string|null;name:string};
// The semantic rollback boundary is independent of index detection. Keep this
// operator-controlled gate absent until the separately released contract and
// the retirement of old year-only runtime/artifact rollback are both approved.
// This does not enable public scopes, eligibility, registrations or payments.
export const scopedSeasonDraftReleaseEnabled=()=>process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE==='POST_CONTRACT_ROLLBACK_RETIRED_V1';
const failInput=()=>new BadRequestException({code:'SPORT_SEASON_DRAFT_INVALID',message:'Укажите точную отключённую серию, страну, год и название черновика'});
const denied=()=>new ForbiddenException('Черновики серий доступны только центральному ADMIN');
const schemaNotReady=()=>new ServiceUnavailableException({code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY',message:'Индекс спортивных сезонов ещё не готов'});
const conflict=(code:string,message:string)=>new ConflictException({code,message});
export function isScopedSeasonLockUnavailable(error:unknown):boolean{
 if(typeof error!=='object'||error===null)return false;
 const exactAdapter=(value:unknown)=>typeof value==='object'&&value!==null&&'cause' in value&&typeof value.cause==='object'&&value.cause!==null&&'originalCode' in value.cause&&value.cause.originalCode==='55P03';
 if('code' in error&&error.code==='P2010'&&'meta' in error&&typeof error.meta==='object'&&error.meta!==null){
  if('code' in error.meta&&error.meta.code==='55P03')return true;
  // Prisma 7 adapter-pg wraps raw SQLSTATE in meta.driverAdapterError.cause.
  if('driverAdapterError' in error.meta&&exactAdapter(error.meta.driverAdapterError))return true;
 }
 return error instanceof Error&&error.name==='DriverAdapterError'&&exactAdapter(error);
}
function assertCentralClaim(actor:Actor|undefined){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.sub))throw denied();
}
function readInput(value:unknown):Input{
 const keys=['seriesCode','year','expectedKind','expectedCountryCode','name'];
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw failInput();
 const descriptors=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))throw failInput();
 const row=Object.fromEntries(keys.map(k=>[k,descriptors[k].value])) as Record<string,unknown>;
 const {seriesCode,year}=readSeasonYearPreflightInput({seriesCode:row.seriesCode,year:row.year});
 if(seriesCode==='RU'||(row.expectedKind!=='NATIONAL'&&row.expectedKind!=='INTERNATIONAL')||typeof row.name!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(row.name))throw failInput();
 const name=row.name.trim().normalize('NFC');
 if(!name||name.length>160)throw failInput();
 let expectedCountryCode:string|null;
 if(row.expectedKind==='NATIONAL'){
  expectedCountryCode=draftCountryCode(row.expectedCountryCode);
  if(expectedCountryCode==='RU'||seriesCode==='INT')throw failInput();
 }else{
  if(row.expectedCountryCode!==null)throw failInput();
  expectedCountryCode=null;
 }
 return {seriesCode,year,expectedKind:row.expectedKind,expectedCountryCode,name};
}

type Db=Pick<PrismaService,'$transaction'>;
export async function requireScopedSeasonYearContract(tx:Prisma.TransactionClient){
 // SHARE ROW EXCLUSIVE conflicts with writes, CREATE INDEX (including
 // CONCURRENTLY) and ACCESS EXCLUSIVE rollback, so the positive catalog
 // evidence cannot be invalidated between the check and Season insertion.
 await tx.$executeRaw`SET LOCAL lock_timeout='3s'`;
 await tx.$executeRaw`LOCK TABLE public."Season" IN SHARE ROW EXCLUSIVE MODE`;
 await inspectScopedSeasonYearWriteContract(tx);
}
/** Catalog proof only: the writer must hold its table lock before calling. */
export async function inspectScopedSeasonYearWriteContract(tx:Pick<Prisma.TransactionClient,'$queryRaw'>){
 // Existing read-only index preflight resolves Season via search_path. Do not
 // let a shadow/temp or alternative schema satisfy that evidence while we
 // hold a lock on the application's canonical public relation.
 const rows=await tx.$queryRaw<{safe:boolean}[]>`
  SELECT pg_catalog.current_schema()='public' AND
    pg_catalog.to_regclass('"Season"')=pg_catalog.to_regclass('public."Season"') AS safe`;
 if(rows.length!==1||rows[0].safe!==true)throw schemaNotReady();
 const indexes=await inspectSeasonYearIndexes(tx);
 if(indexes.globalKey)throw conflict('GLOBAL_YEAR_CONTRACT_REQUIRED','Сначала завершите отдельный переход на ключ серии и года');
 if(!indexes.normalizedKey)throw schemaNotReady();
 // Write authority requires stricter positive evidence than the read-only
 // preflight: exact names of all three uniques, immediate standard uniqueness,
 // and no incoming FK using a now non-unique year or any non-id column.
 const strict=await tx.$queryRaw<{safe:boolean}[]>`
  SELECT count(*) FILTER(WHERE x.indisunique)=3 AND
   count(*) FILTER(WHERE x.indisunique AND i.relname IN ('Season_pkey','Season_legacyId_key','Season_effectiveSeries_year_key'))=3 AND
   COALESCE(bool_and(x.indimmediate AND NOT x.indisexclusion AND NOT x.indnullsnotdistinct) FILTER(WHERE x.indisunique),false) AND
   NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c
    WHERE c.contype='f' AND c.confrelid=pg_catalog.to_regclass('public."Season"')
    AND c.confkey IS DISTINCT FROM ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=c.confrelid AND a.attname='id' AND NOT a.attisdropped AND a.attnotnull)]::smallint[]) AS safe
  FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid
  WHERE x.indrelid=pg_catalog.to_regclass('public."Season"')`;
 if(strict.length!==1||strict[0].safe!==true)throw schemaNotReady();
}

/** Central admin only, inserts one exact disabled foreign/INT season and its
 * audit atomically. No upsert, no year-only lookup, no public scope activation. */
export async function createScopedSeasonDraft(db:Db,actor:Actor,body:unknown,ipAddress?:string){
 assertCentralClaim(actor);
 if(!scopedSeasonDraftReleaseEnabled())throw conflict('FOREIGN_SEASON_DRAFT_WRITES_NOT_ENABLED','Создание черновиков иностранных серий пока отключено');
 const input=readInput(body);
 const auditIp=typeof ipAddress==='string'&&ipAddress.length<=128&&!/[\p{Cc}\p{Bidi_Control}]/u.test(ipAddress)?ipAddress:null;
 try{return await db.$transaction(async tx=>{
  // Fresh DB identity, not token role alone. Hold throughout the operation.
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(admin.length!==1||admin[0].id!==actor.sub)throw denied();
  await requireScopedSeasonYearContract(tx);
  // Use the explicitly asserted expected country to preserve canonical lock
  // order (country, then series), never deriving authority from labels or codes
  // that happen to match. FOR SHARE excludes changes/enabling until commit.
  if(input.expectedCountryCode!==null){
   const countries=await tx.$queryRaw<{code:string;isEnabled:boolean}[]>`SELECT code,"isEnabled" FROM public."Country" WHERE code=${input.expectedCountryCode} FOR SHARE`;
   if(countries.length!==1||countries[0].code!==input.expectedCountryCode||countries[0].isEnabled!==false)throw conflict('SPORT_SEASON_SERIES_INVALID','Страна отсутствует, активирована или изменилась');
  }
  const seriesRows=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null;isEnabled:boolean}[]>`SELECT code,kind::text AS kind,"countryCode","isEnabled" FROM public."CompetitionSeries" WHERE code=${input.seriesCode} FOR SHARE`;
  if(!seriesRows.length)throw new NotFoundException('Спортивная серия не найдена');
  const series=seriesRows[0];
  if(seriesRows.length!==1||series.code!==input.seriesCode||series.kind!==input.expectedKind||series.countryCode!==input.expectedCountryCode||series.isEnabled!==false)throw conflict('SPORT_SEASON_SERIES_INVALID','Серия не соответствует отключённому черновику каталога');
  const existing=await tx.season.findFirst({where:{seriesCode:series.code,year:input.year},select:{id:true}});
  if(existing)throw conflict('SPORT_SEASON_SCOPE_YEAR_CONFLICT','Сезон этой спортивной серии уже существует');
  const season=await tx.season.create({data:{seriesCode:series.code,year:input.year,name:input.name,status:'DRAFT',isActive:false},select:{id:true,seriesCode:true,year:true,name:true,status:true,isActive:true}});
  if(typeof season.id!=='string'||!season.id||season.seriesCode!==series.code||season.year!==input.year||season.name!==input.name||season.status!=='DRAFT'||season.isActive!==false)throw conflict('SPORT_SEASON_DRAFT_CONFLICT','Сохранённый черновик не соответствует операции');
  await tx.auditLog.create({data:{userId:actor.sub,action:'SCOPED_SEASON_DRAFT_CREATED',entity:'Season',entityId:season.id,ipAddress:auditIp,metadata:{seriesCode:series.code,seriesKind:series.kind,countryCode:series.countryCode,year:season.year,name:season.name,status:'DRAFT',isActive:false}}});
  return season;
 },{isolationLevel:'ReadCommitted',maxWait:5000,timeout:15000});}catch(error){
  if(isScopedSeasonLockUnavailable(error))throw conflict('SPORT_SEASON_DRAFT_BUSY','Сезоны изменяются. Обновите каталог и повторите позже.');
  if(isPrismaWriteConflict(error)||(typeof error==='object'&&error!==null&&'code' in error&&error.code==='P2002'))throw conflict('SPORT_SEASON_DRAFT_CONFLICT','Черновик изменился или занят. Обновите каталог.');
  throw error;
 }
}
