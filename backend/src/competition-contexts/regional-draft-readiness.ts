import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {PrismaService} from '../prisma/prisma.service';
import {inspectScopedSeasonYearWriteContract,scopedSeasonDraftReleaseEnabled} from './scoped-season-draft';
import {scopedStageDraftReleaseEnabled} from './scoped-stage-draft';
import {readSeasonYearPreflightInput} from './season-year-preflight';

type Actor=AuthenticatedRequest['user'];
type Input={kind:'SEASON';seriesCode:string;year:number}|{kind:'STAGE';seriesCode:string;year:number;seasonId:string};
type Blocker='SEASON_DRAFT_GATE_CLOSED'|'STAGE_DRAFT_GATE_CLOSED'|'GLOBAL_YEAR_CONTRACT_REQUIRED'|'SEASON_INDEX_CONTRACT_NOT_PROVEN'|'EXISTING_RUSSIAN_EDITOR_REQUIRED'|'SERIES_ENABLED'|'COUNTRY_ENABLED'|'SERIES_REGISTRY_INVALID'|'SEASON_ALREADY_EXISTS'|'STAGE_PARENT_UNAVAILABLE'|'INTERNATIONAL_STAGE_POLICY_UNAVAILABLE'|'STAGE_NUMBER_EXHAUSTED';
const invalid=()=>new BadRequestException('Укажите точную серию, год и при необходимости ID сезона');
const denied=()=>new ForbiddenException('Диагностика черновиков доступна только центральному ADMIN');
function readInput(value:unknown):Input{
 if(value===null||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const descriptors=Object.getOwnPropertyDescriptors(value),kind=descriptors.kind?.value;
 if(kind!=='SEASON'&&kind!=='STAGE')throw invalid();
 const keys=kind==='SEASON'?['kind','seriesCode','year']:['kind','seriesCode','year','seasonId'];
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))throw invalid();
 const row=Object.setPrototypeOf(Object.fromEntries(keys.map(k=>[k,descriptors[k].value])),null) as Record<string,unknown>;
 const exact=readSeasonYearPreflightInput({seriesCode:row.seriesCode,year:row.year});
 if(kind==='SEASON')return {kind,...exact};
 if(typeof row.seasonId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.seasonId))throw invalid();
 return {kind,...exact,seasonId:row.seasonId};
}
/** Positive snapshot evidence is not permission: each guarded POST repeats all
 * checks under its locks. This endpoint cannot enable any release gate. */
export async function regionalDraftReadiness(db:Pick<PrismaService,'$transaction'>,actor:Actor,body:unknown){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.sub))throw denied();
 const input=readInput(body);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const admin=await tx.user.findUnique({where:{id:actor.sub},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
  if(admin?.id!==actor.sub||admin.role!=='ADMIN'||admin.sportAuthorityMode!=='LEGACY_RU'||!admin.isActive||!admin.emailVerifiedAt)throw denied();
  const series=await tx.competitionSeries.findUnique({where:{code:input.seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true,country:{select:{code:true,isEnabled:true}}}});
  if(!series||series.code!==input.seriesCode)throw new NotFoundException('Спортивная серия не найдена');
  const blockers:Blocker[]=[];
  if(!scopedSeasonDraftReleaseEnabled())blockers.push('SEASON_DRAFT_GATE_CLOSED');
  if(input.kind==='STAGE'&&!scopedStageDraftReleaseEnabled())blockers.push('STAGE_DRAFT_GATE_CLOSED');
  try{await inspectScopedSeasonYearWriteContract(tx)}catch(error){
   if(error instanceof ConflictException&&typeof error.getResponse()==='object'&&(error.getResponse() as {code?:unknown}).code==='GLOBAL_YEAR_CONTRACT_REQUIRED')blockers.push('GLOBAL_YEAR_CONTRACT_REQUIRED');
   else if(error instanceof ServiceUnavailableException&&typeof error.getResponse()==='object'&&(error.getResponse() as {code?:unknown}).code==='SPORT_SEASON_YEAR_SCHEMA_NOT_READY')blockers.push('SEASON_INDEX_CONTRACT_NOT_PROVEN');
   else throw error;
  }
  if(series.code==='RU'||series.countryCode==='RU')blockers.push('EXISTING_RUSSIAN_EDITOR_REQUIRED');
  if(series.isEnabled!==false)blockers.push('SERIES_ENABLED');
  if(series.kind==='NATIONAL'){
   if(!series.country||series.countryCode!==series.country.code||!/^[A-Z]{2}$/.test(series.country.code)||series.code==='INT')blockers.push('SERIES_REGISTRY_INVALID');
   else if(series.country.isEnabled!==false)blockers.push('COUNTRY_ENABLED');
  }else if(series.kind!=='INTERNATIONAL'||series.country!==null||series.countryCode!==null)blockers.push('SERIES_REGISTRY_INVALID');
  if(input.kind==='SEASON'){
   if(await tx.season.findFirst({where:{seriesCode:series.code,year:input.year},select:{id:true}}))blockers.push('SEASON_ALREADY_EXISTS');
  }else{
   if(series.kind!=='NATIONAL')blockers.push('INTERNATIONAL_STAGE_POLICY_UNAVAILABLE');
   const parent=await tx.season.findUnique({where:{id:input.seasonId},select:{id:true,year:true,seriesCode:true,status:true,isActive:true}});
   if(!parent||parent.id!==input.seasonId||parent.year!==input.year||parent.seriesCode!==series.code||parent.status!=='DRAFT'||parent.isActive!==false)blockers.push('STAGE_PARENT_UNAVAILABLE');
   else{
    const max=(await tx.stage.aggregate({where:{seasonId:parent.id},_max:{stageNumber:true}}))._max.stageNumber;
    if(max!==null&&(!Number.isInteger(max)||max<1||max>=999))blockers.push('STAGE_NUMBER_EXHAUSTED');
   }
  }
  return {version:1,capability:'DRAFT_CREATION_READINESS_V1' as const,...input,seasonId:input.kind==='STAGE'?input.seasonId:null,seriesKind:series.kind,countryCode:series.countryCode,readOnly:true as const,createAuthorized:false as const,writePreflightReady:blockers.length===0,blockers};
 },{isolationLevel:'RepeatableRead'});
}
