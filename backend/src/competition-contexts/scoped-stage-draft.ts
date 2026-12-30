import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {lockLegacyAuthority,isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {readScopedStageStamp,isCanonicalStageInstant} from './stage-draft-revision';
import {lockStageSeason} from '../stages/stage-final-state';
import {stageCalendarDate} from '../stages/stage-schedule';
import {draftCountryCode} from './draft-catalog-validation';
import {isScopedSeasonLockUnavailable,requireScopedSeasonYearContract} from './scoped-season-draft';

type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
type Input={operationId:string;seasonId:string;expectedSeriesCode:string;expectedSeasonYear:number;hostCountryCode:string;name:string;city:string|null;calendarDate:string};
const gateValue='POST_CONTRACT_ROLLBACK_RETIRED_V1';
// Separate operator-only gate; withdrawing the season draft gate also stops
// stage creation. Neither this command nor either gate publishes a series.
export const scopedStageDraftReleaseEnabled=()=>process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE===gateValue&&process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE===gateValue;
const invalid=()=>new BadRequestException({code:'SCOPED_STAGE_DRAFT_INVALID',message:'Укажите точную серию, сезон, страну, гражданскую дату и название черновика этапа'});
const denied=()=>new ForbiddenException('Черновики этапов доступны только центральному ADMIN');
const conflict=(code:string,message:string)=>new ConflictException({code,message});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const text=(value:unknown,max:number):string=>{
 if(typeof value!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(value))throw invalid();
 const clean=value.trim().normalize('NFC');if(!clean||clean.length>max)throw invalid();return clean;
};
function readInput(value:unknown):Input{
 const keys=['operationId','seasonId','expectedSeriesCode','expectedSeasonYear','hostCountryCode','name','city','calendarDate'];
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const descriptors=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))throw invalid();
 const row=Object.fromEntries(keys.map(k=>[k,descriptors[k].value])) as Record<string,unknown>;
 const {operationId,seasonId,expectedSeriesCode,expectedSeasonYear,calendarDate}=row;
 if(typeof operationId!=='string'||!uuid.test(operationId)||typeof seasonId!=='string'||!idPattern.test(seasonId)||typeof expectedSeriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(expectedSeriesCode)||['RU','INT'].includes(expectedSeriesCode)||typeof expectedSeasonYear!=='number'||!Number.isInteger(expectedSeasonYear)||expectedSeasonYear<2000||expectedSeasonYear>3000||typeof calendarDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(calendarDate)||stageCalendarDate(calendarDate)!==calendarDate||Number(calendarDate.slice(0,4))!==expectedSeasonYear)throw invalid();
 const hostCountryCode=draftCountryCode(row.hostCountryCode);if(hostCountryCode==='RU')throw invalid();
 return {operationId,seasonId,expectedSeriesCode,expectedSeasonYear,hostCountryCode,name:text(row.name,160),city:row.city===null?null:text(row.city,120),calendarDate};
}
const select={id:true,seasonId:true,stageNumber:true,name:true,city:true,hostCountryCode:true,status:true,isDeleted:true,registrationOpen:true,registrationStartsAt:true,registrationEndsAt:true,resultsPublishedAt:true,startTimeMsk:true,eventTimeZone:true,startsAt:true} as const satisfies Prisma.StageSelect;
type Stage=Prisma.StageGetPayload<{select:typeof select}>;
const unchanged=(stage:Stage,input:Input,number:number)=>uuid.test(stage.id)&&stage.seasonId===input.seasonId&&stage.stageNumber===number&&stage.name===input.name&&stage.city===input.city&&stage.hostCountryCode===input.hostCountryCode&&stage.status==='DRAFT'&&stage.isDeleted===false&&stage.registrationOpen===false&&stage.registrationStartsAt===null&&stage.registrationEndsAt===null&&stage.resultsPublishedAt===null&&stage.startTimeMsk===null&&stage.eventTimeZone===null&&stage.startsAt===null;
function receipt(stage:Stage,input:Input,replayed:boolean){return {id:stage.id,seasonId:stage.seasonId,seriesCode:input.expectedSeriesCode,hostCountryCode:stage.hostCountryCode,stageNumber:stage.stageNumber,name:stage.name,city:stage.city,calendarDate:input.calendarDate,status:'DRAFT' as const,isDeleted:false,registrationOpen:false,startTimeMsk:null,eventTimeZone:null,startsAt:null,replayed};}
const jsonRecord=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
function sameInput(value:unknown,input:Input){const row=jsonRecord(value);const keys=Object.keys(input) as (keyof Input)[];return !!row&&Object.keys(row).length===keys.length&&keys.every(key=>Object.hasOwn(row,key)&&row[key]===input[key]);}

/** A new disabled national draft only. Current DRAFT is not a historical
 * never-published assertion: no provenance row or schedule authorization. */
export async function createScopedStageDraft(db:Db,actor:Actor,body:unknown,ipAddress?:string){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!idPattern.test(actor.sub))throw denied();
 if(!scopedStageDraftReleaseEnabled())throw conflict('FOREIGN_STAGE_DRAFT_WRITES_NOT_ENABLED','Создание черновиков иностранных этапов пока отключено');
 const input=readInput(body);
 const date=new Date(input.calendarDate+'T12:00:00.000Z');
 const dayStart=new Date(input.calendarDate+'T00:00:00.000Z'),dayEnd=new Date(dayStart.getTime()+86400000);
 const auditIp=typeof ipAddress==='string'&&ipAddress.length<=128&&!/[\p{Cc}\p{Bidi_Control}]/u.test(ipAddress)?ipAddress:null;
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3s'`;await lockLegacyAuthority(tx);
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(admin.length!==1||admin[0].id!==actor.sub)throw denied();
  // Reuse postcontract schema/index check under the table lock. The number
  // allocation shares the existing season mutex used by legacy stage creation.
  await requireScopedSeasonYearContract(tx);
  await lockStageSeason(tx,input.seasonId);
  const seasonRows=await tx.$queryRaw<{id:string;seriesCode:string|null;year:number;status:string;isActive:boolean}[]>`SELECT id,"seriesCode",year,status::text AS status,"isActive" FROM public."Season" WHERE id=${input.seasonId} FOR SHARE`;
  if(!seasonRows.length)throw new NotFoundException('Сезон не найден');
  const season=seasonRows[0];if(seasonRows.length!==1||season.id!==input.seasonId||season.seriesCode!==input.expectedSeriesCode||season.year!==input.expectedSeasonYear||season.status!=='DRAFT'||season.isActive!==false)throw conflict('SCOPED_STAGE_SEASON_INVALID','Сезон изменился либо не является отключённым черновиком выбранной серии');
  const countries=await tx.$queryRaw<{code:string;isEnabled:boolean}[]>`SELECT code,"isEnabled" FROM public."Country" WHERE code=${input.hostCountryCode} FOR SHARE`;
  if(countries.length!==1||countries[0].code!==input.hostCountryCode||countries[0].isEnabled!==false)throw conflict('SCOPED_STAGE_HOST_INVALID','Страна проведения не соответствует отключённой стране');
  const seriesRows=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null;isEnabled:boolean}[]>`SELECT code,kind::text AS kind,"countryCode","isEnabled" FROM public."CompetitionSeries" WHERE code=${input.expectedSeriesCode} FOR SHARE`;
  const series=seriesRows[0];if(seriesRows.length!==1||series.code!==input.expectedSeriesCode||series.kind!=='NATIONAL'||series.countryCode!==input.hostCountryCode||series.isEnabled!==false)throw conflict('SCOPED_STAGE_HOST_INVALID','Серия не соответствует отключённой национальной стране; международная политика проведения пока недоступна');
  // An operation UUID is a unique audit key, not the Stage ID. The audit
  // and stage are committed atomically. Exact retry only returns a receipt
  // if still bound to the same actor/request and matching current draft.
  // Audit/user archival is not an everlasting idempotency/provenance journal.
  const previous=await tx.auditLog.findUnique({where:{id:input.operationId},select:{id:true,userId:true,action:true,entity:true,entityId:true,metadata:true}});
  if(previous){
   const meta=jsonRecord(previous.metadata),number=meta?.stageNumber;
   if(previous.id!==input.operationId||previous.userId!==actor.sub||previous.action!=='SCOPED_STAGE_DRAFT_CREATED'||previous.entity!=='Stage'||typeof previous.entityId!=='string'||!uuid.test(previous.entityId)||!sameInput(meta?.request,input)||typeof number!=='number'||!Number.isInteger(number)||number<1||number>999)throw conflict('SCOPED_STAGE_DRAFT_OPERATION_CONFLICT','Идентификатор операции уже занят');
   const saved=await tx.stage.findUnique({where:{id:previous.entityId},select});
   const stamp=saved?await readScopedStageStamp(tx,saved.id):null;
   if(!saved||saved.id!==previous.entityId||!unchanged(saved,input,number)||!stamp||stamp.dateText!==input.calendarDate+'T12:00:00.000Z'||!meta||!isCanonicalStageInstant(meta.stageUpdatedAt)||stamp.updatedAtText!==meta.stageUpdatedAt||await tx.auditLog.count({where:{entity:'Stage',entityId:saved.id,action:'SCOPED_STAGE_DRAFT_EDITED'}})!==0)throw conflict('SCOPED_STAGE_DRAFT_REPLAY_STALE','Исходный черновик изменился или удалён. Обновите каталог.');
   return receipt(saved,input,true);
  }
  // Natural duplicate includes deleted rows and all timestamps for this civil
  // day. Never resurrect or recycle an archived stage or number.
  const duplicate=await tx.stage.findFirst({where:{seasonId:season.id,name:input.name,city:input.city,hostCountryCode:input.hostCountryCode,date:{gte:dayStart,lt:dayEnd}},select:{id:true}});
  if(duplicate)throw conflict('SCOPED_STAGE_DRAFT_DUPLICATE','Этап с таким названием, городом и датой уже существует в сезоне');
  const max=(await tx.stage.aggregate({where:{seasonId:season.id},_max:{stageNumber:true}}))._max.stageNumber;
  if(max!==null&&(!Number.isInteger(max)||max<1||max>=999))throw conflict('SCOPED_STAGE_DRAFT_NUMBER_EXHAUSTED','Следующий номер этапа недоступен');
  const stageNumber=(max??0)+1;
  const saved=await tx.stage.create({data:{seasonId:season.id,stageNumber,name:input.name,city:input.city,date,hostCountryCode:input.hostCountryCode,status:'DRAFT',isDeleted:false,registrationOpen:false,registrationStartsAt:null,registrationEndsAt:null,resultsPublishedAt:null,startTimeMsk:null,eventTimeZone:null,startsAt:null},select});
  if(!unchanged(saved,input,stageNumber))throw conflict('SCOPED_STAGE_DRAFT_CONFLICT','Сохранённый черновик не соответствует операции');
  const stamp=await readScopedStageStamp(tx,saved.id);
  if(!stamp||stamp.dateText!==input.calendarDate+'T12:00:00.000Z')throw conflict('SCOPED_STAGE_DRAFT_CONFLICT','Версия сохранённого черновика не подтверждена');
  await tx.auditLog.create({data:{id:input.operationId,userId:actor.sub,action:'SCOPED_STAGE_DRAFT_CREATED',entity:'Stage',entityId:saved.id,ipAddress:auditIp,metadata:{request:input,stageNumber,stageUpdatedAt:stamp.updatedAtText}}});
  return receipt(saved,input,false);
 },{isolationLevel:'ReadCommitted',maxWait:5000,timeout:15000});}catch(error){
  if(isScopedSeasonLockUnavailable(error)||isLegacyRawLockConflict(error))throw conflict('SCOPED_STAGE_DRAFT_BUSY','Этапы или сезоны изменяются. Обновите каталог и повторите позже.');
  if(isPrismaWriteConflict(error)||(typeof error==='object'&&error!==null&&'code' in error&&error.code==='P2002'))throw conflict('SCOPED_STAGE_DRAFT_CONFLICT','Черновик изменился или занят. Обновите каталог.');
  throw error;
 }
}
