import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {PrismaService} from '../prisma/prisma.service';
import {draftCountryCode} from './draft-catalog-validation';

type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
type StageKind='REGULAR'|'FINAL';
type FinalSlotStatus='FREE'|'DRAFT_FINAL_PRESENT'|'ACTIVE_FINAL_PRESENT'|'REQUIRES_RECONCILIATION';
type Blocker='INTERNATIONAL_DRAFT_NOT_INACTIVE'|'HOST_COUNTRY_DISABLED'|'HOST_COUNTRY_REGISTRY_INVALID'|'FINAL_SLOT_NOT_READY'|'INTERNATIONAL_HOST_APPROVAL_REQUIRED';

const invalid=()=>new BadRequestException('Укажите точный международный сезон, год, страну проведения и тип этапа');
const deny=()=>new ForbiddenException('Проверка страны проведения доступна только центральному ADMIN');
const mismatch=()=>new ConflictException('Международный сезон или его каталог изменились. Обновите данные.');
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const seriesPattern=/^[A-Z][A-Z0-9_-]{1,31}$/;

function readInput(value:unknown){
 const keys=['seasonId','seriesCode','year','hostCountryCode','stageKind'];
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const descriptors=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))throw invalid();
 const row=Object.fromEntries(keys.map(k=>[k,descriptors[k].value])) as Record<string,unknown>;
 const {seasonId,seriesCode,year,stageKind}=row;
 if(typeof seasonId!=='string'||!idPattern.test(seasonId)||typeof seriesCode!=='string'||!seriesPattern.test(seriesCode)||seriesCode==='RU'||typeof year!=='number'||!Number.isInteger(year)||year<2000||year>3000||(stageKind!=='REGULAR'&&stageKind!=='FINAL'))throw invalid();
 return {seasonId,seriesCode,year,stageKind:stageKind as StageKind,hostCountryCode:draftCountryCode(row.hostCountryCode)};
}

// This function never consumes approval from query parameters, country flags,
// SeasonEligibleCountry or current final state. A future host authorization
// must come from an independently trusted, revocable and exact-bound source.
// The current schema contains no such proof, so even a clean diagnostic HOLDs.
export async function preflightInternationalHost(db:Db,actor:Actor,input:unknown){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!idPattern.test(actor.sub))throw deny();
 const {seasonId,seriesCode,year,stageKind,hostCountryCode}=readInput(input);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const admin=await tx.user.findUnique({where:{id:actor.sub},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
  if(admin?.id!==actor.sub||admin.role!=='ADMIN'||admin.sportAuthorityMode!=='LEGACY_RU'||admin.isActive!==true||!admin.emailVerifiedAt)throw deny();
  const season=await tx.season.findUnique({where:{id:seasonId},select:{id:true,seriesCode:true,year:true,status:true,isActive:true}});
  if(!season)throw new NotFoundException('Сезон не найден');
  if(season.id!==seasonId||season.seriesCode!==seriesCode||season.year!==year||typeof season.isActive!=='boolean'||!['DRAFT','ACTIVE','ARCHIVED'].includes(season.status))throw mismatch();
  const series=await tx.competitionSeries.findUnique({where:{code:seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true}});
  if(!series||series.code!==seriesCode||series.kind!=='INTERNATIONAL'||series.countryCode!==null||typeof series.isEnabled!=='boolean')throw mismatch();
  const country=await tx.country.findUnique({where:{code:hostCountryCode},select:{code:true,name:true,isEnabled:true,nationalSeries:{select:{code:true,kind:true,countryCode:true,isEnabled:true}}}});
  if(!country)throw new NotFoundException('Страна проведения не найдена');
  if(country.code!==hostCountryCode||typeof country.isEnabled!=='boolean'||typeof country.name!=='string'||!country.name||country.name.length>120||/[\p{Cc}\p{Bidi_Control}]/u.test(country.name))throw mismatch();
  const national=country.nationalSeries;
  const validNational=!!national&&national.kind==='NATIONAL'&&national.countryCode===country.code&&seriesPattern.test(national.code)&&national.code!=='INT'&&typeof national.isEnabled==='boolean'&&(country.code==='RU'?national.code==='RU':national.code!=='RU');
  const eligible=await tx.seasonEligibleCountry.findMany({where:{seasonId},orderBy:{countryCode:'asc'},take:250,select:{countryCode:true,country:{select:{code:true,isEnabled:true}}}});
  if(eligible.length>249)throw mismatch();
  const countryCodes=new Set<string>();
  const configuredCountries=eligible.map(row=>{
   if(row.country?.code!==row.countryCode||typeof row.country?.isEnabled!=='boolean'||countryCodes.has(row.countryCode))throw mismatch();
   try{draftCountryCode(row.countryCode)}catch{throw mismatch()}
   if(row.countryCode===hostCountryCode&&row.country.isEnabled!==country.isEnabled)throw mismatch();
   countryCodes.add(row.countryCode);
   return {code:row.countryCode,isEnabled:row.country.isEnabled};
  });
  const blockers:Blocker[]=[];
  if(series.isEnabled||season.status!=='DRAFT'||season.isActive)blockers.push('INTERNATIONAL_DRAFT_NOT_INACTIVE');
  if(!country.isEnabled)blockers.push('HOST_COUNTRY_DISABLED');
  if(!validNational)blockers.push('HOST_COUNTRY_REGISTRY_INVALID');

  let finalSlot:null|{status:FinalSlotStatus;activeFinalCount:number;draftFinalCount:number}=null;
  if(stageKind==='FINAL'){
   const ptr=await tx.seasonActiveFinal.findUnique({where:{seasonId},select:{stageId:true,stage:{select:{id:true,seasonId:true,status:true,isDeleted:true,metadata:{select:{kind:true}}}}}});
   const activeFinalCount=await tx.stage.count({where:{seasonId,isDeleted:false,status:{in:['PUBLISHED','COMPLETED']},metadata:{is:{kind:'FINAL'}}}});
   const draftFinalCount=await tx.stage.count({where:{seasonId,isDeleted:false,status:'DRAFT',metadata:{is:{kind:'FINAL'}}}});
   if(!Number.isSafeInteger(activeFinalCount)||activeFinalCount<0||!Number.isSafeInteger(draftFinalCount)||draftFinalCount<0)throw mismatch();
   const pointerMatches=!!ptr&&ptr.stageId===ptr.stage?.id&&ptr.stage.seasonId===seasonId&&ptr.stage.isDeleted===false&&['PUBLISHED','COMPLETED'].includes(ptr.stage.status)&&ptr.stage.metadata?.kind==='FINAL';
   let status:FinalSlotStatus='FREE';
   // An inconsistent or stale pointer is not reclaimed by a probe, and no
   // stage identity from a mismatched series can enter the response.
   if((!!ptr&&!pointerMatches)||activeFinalCount>1||(pointerMatches&&activeFinalCount!==1)||(!ptr&&activeFinalCount!==0))status='REQUIRES_RECONCILIATION';
   else if(activeFinalCount===1)status='ACTIVE_FINAL_PRESENT';
   else if(draftFinalCount>0)status='DRAFT_FINAL_PRESENT';
   if(status!=='FREE')blockers.push('FINAL_SLOT_NOT_READY');
   finalSlot={status,activeFinalCount,draftFinalCount};
  }
  blockers.push('INTERNATIONAL_HOST_APPROVAL_REQUIRED');
  return {
   version:1,capability:'READ_ONLY_INTERNATIONAL_HOST_PREFLIGHT' as const,readOnly:true as const,createAuthorized:false as const,publishAuthorized:false as const,
   season:{id:season.id,seriesCode:series.code,year:season.year,status:season.status,isActive:season.isActive,seriesEnabled:series.isEnabled},
   hostCountry:{code:country.code,name:country.name,isEnabled:country.isEnabled,nationalSeriesCode:validNational?national.code:null},
   stageKind,participation:{configuredCountries,hostListedForParticipation:countryCodes.has(hostCountryCode),authorizesHosting:false as const},
   hostApproval:{status:'TRUSTED_PROOF_MISSING' as const},finalSlot,blockingReasons:blockers,
  };
 },{isolationLevel:'RepeatableRead',maxWait:5000,timeout:10000});
}
