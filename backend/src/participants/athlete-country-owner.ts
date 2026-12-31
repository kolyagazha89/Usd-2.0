import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException,UnauthorizedException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {consentMatchesPublicationDocument,mayPublish,publicationVersion} from './publication-consent';
import {athleteCountryFeatureEnabled,athleteCountryRepresentationSelect,isAdultOn,ownAthleteCountry,parseAthleteCountryChange,publicAthleteCountry,validCountryLabel} from './athlete-country-representation';

type Db=Pick<PrismaService,'$transaction'>;
const personSelect={
 id:true,birthDate:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,
 publicationConsentVersion:true,publicationRestrictions:true,mergeAsSource:{select:{targetId:true}},
 user:{select:{id:true,isActive:true,emailVerifiedAt:true}},
 athleteCountryRepresentation:{select:athleteCountryRepresentationSelect},
} satisfies Prisma.ParticipantSelect;
type Person=Prisma.ParticipantGetPayload<{select:typeof personSelect}>;
const denied=()=>new ForbiddenException('Только владелец подтверждённого профиля может изменить страну представительства');
const stale=()=>new ConflictException('Данные страны или согласие изменились. Обновите форму.');
const disabled=()=>new ServiceUnavailableException('Настройка страны представительства пока недоступна');
const actorId=(req:AuthenticatedRequest)=>{const id=req.user?.sub;if(typeof id!=='string'||!id||id.length>128)throw denied();return id;};
const canPublish=(person:Person,version:string|null,now=new Date())=>version!==null&&isAdultOn(person.birthDate,now)&&mayPublish(person,'identity',version);
const currentOwned=(person:Person,userId:string)=>person.athleteCountryRepresentation?.userId===userId&&person.athleteCountryRepresentation.participantId===person.id?person.athleteCountryRepresentation:null;

/** Same legal -> canonical claim -> user -> participant lock order as publication
 * consent. Identity is obtained from the authenticated current account, never
 * from request payload, a URL profile ID, country-of-host or a regional role. */
async function withOwner<T>(db:Db,req:AuthenticatedRequest,fn:(tx:Prisma.TransactionClient,person:Person,version:string|null,userId:string)=>Promise<T>){
 const userId=actorId(req);
 const family=req.authenticatedSessionFamilyId,expiry=req.authenticatedAccessExpiresAt;
 if(typeof family!=='string'||!family||family.length>128||!Number.isSafeInteger(expiry)||expiry!<=Date.now())throw new UnauthorizedException('Сеанс недействителен');
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
  await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
  const actor=await tx.user.findUnique({where:{id:userId},select:{isActive:true,emailVerifiedAt:true,participantId:true}});
  if(!actor?.isActive||!actor.emailVerifiedAt||!actor.participantId)throw denied();
  const participantId=actor.participantId;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'participant-claim:'+participantId}))`;
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR SHARE`;
  const fresh=await tx.user.findUnique({where:{id:userId},select:{isActive:true,emailVerifiedAt:true,participantId:true}});
  if(!fresh?.isActive||!fresh.emailVerifiedAt||fresh.participantId!==participantId||!Number.isFinite(fresh.emailVerifiedAt.getTime())||fresh.emailVerifiedAt>new Date())throw denied();
  const sessions=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "RefreshSession" WHERE "userId"=${userId} AND "familyId"=${family} AND "revokedAt" IS NULL AND "expiresAt">now() FOR SHARE NOWAIT`;
  if(sessions.length!==1||expiry!<=Date.now())throw new UnauthorizedException('Сеанс завершён');
  await tx.$queryRaw`SELECT id FROM "Participant" WHERE id=${participantId} FOR UPDATE`;
  const person=await tx.participant.findUnique({where:{id:participantId},select:personSelect});
  if(!person||person.mergeAsSource||person.user?.id!==userId)throw new NotFoundException('Профиль участника не найден');
  const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
  return fn(tx,person,publicationVersion(settings?.legal),userId);
 },{isolationLevel:'ReadCommitted',timeout:10000,maxWait:3000});}catch(error){
  if(isPrismaWriteConflict(error)||isLegacyRawLockConflict(error)||!!error&&typeof error==='object'&&'code' in error&&['P2002','P2003','P2028'].includes(String(error.code)))throw stale();
  throw error;
 }
}
async function ownerView(tx:Prisma.TransactionClient,person:Person,version:string|null,userId:string){
 const row=currentOwned(person,userId);
 // Physical country catalog, including prepared countries, independent of sport activation.
 const countries=(await tx.country.findMany({select:{code:true,name:true},orderBy:{name:'asc'},take:250})).filter(validCountryLabel);
 return {
  enabled:true as const,participantId:person.id,countries,representation:ownAthleteCountry(person,userId),
  revision:row?.revision??null,publicationVersion:version,
  canPublish:canPublish(person,version),
  publish:!!row?.publicConsentAt&&consentMatchesPublicationDocument(row.publicConsentVersion,version),
  publicVisible:publicAthleteCountry(person,version)!==null,
 };
}
export async function readOwnAthleteCountry(db:Db,req:AuthenticatedRequest){
 if(!athleteCountryFeatureEnabled())return {enabled:false as const};
 return withOwner(db,req,ownerView);
}
export async function changeOwnAthleteCountry(db:Db,req:AuthenticatedRequest,value:unknown){
 if(!athleteCountryFeatureEnabled())throw disabled();
 const input=parseAthleteCountryChange(value);
 return withOwner(db,req,async(tx,person,version,userId)=>{
  const prior=currentOwned(person,userId);
  if((prior?.revision??null)!==input.expectedRevision)throw stale();
  if(input.publish&&(input.publicationVersion!==version||!canPublish(person,version)))throw new BadRequestException('Для публикации требуется действующее согласие совершеннолетнего владельца и открытый профиль. Обновите форму.');
  if(input.countryCode===null){
   await tx.athleteCountryRepresentation.deleteMany({where:{participantId:person.id}});
  }else{
   const country=await tx.country.findUnique({where:{code:input.countryCode},select:{code:true,name:true}});
   if(!validCountryLabel(country)||country.code!==input.countryCode)throw new BadRequestException('Эта страна отсутствует в справочнике USD');
   const now=new Date();
   const data={userId,countryCode:country.code,revision:randomUUID(),declaredAt:now,
    publicConsentAt:input.publish?now:null,publicConsentVersion:input.publish?version:null};
   await tx.athleteCountryRepresentation.upsert({where:{participantId:person.id},create:{participantId:person.id,...data},update:data});
  }
  const fresh=await tx.participant.findUnique({where:{id:person.id},select:personSelect});
  if(!fresh||fresh.mergeAsSource||fresh.user?.id!==userId)throw stale();
  return ownerView(tx,fresh,version,userId);
 });
}
