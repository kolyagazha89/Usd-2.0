import {ForbiddenException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {canUseSportAuthority,canonicalSportSeries,type SportAuthorityOperation} from './sport-authority';
import {russianSeasonWhere,russianStageWhere,russianRegistrationWhere,russianRegistrationClassWhere,russianResultWhere} from './sporting-scope';

/** A service must pass its actual transaction client for writes, after taking
 * the operation's locks. Reads can use PrismaService. This resolver owns no
 * transaction, grant cache, credential data or route/request-dependent policy. */
export type SportAuthorityDb=Pick<Prisma.TransactionClient,'user'|'season'|'stage'|'registration'|'registrationClass'|'result'>;
export type RussianSeriesTarget={seriesCode:'RU'};
export type RussianStageTarget=RussianSeriesTarget&{stageId:string};

// Closed per-entity catalogue. A stage ID must not replace the authoritative
// registration/class/result ID for a mutation of that entity. Series-wide
// operations cannot be inferred from a stage grant. New entity creation is
// authorized using the reviewed existing parent (e.g. result -> class).
const seasonOperations=['seasons.view','seasons.update','stages.list','stages.create','records.view','statistics.seriesView'] as const satisfies readonly SportAuthorityOperation[];
const stageOperations=['stages.view','stages.update','stages.delete','registrations.view','registrations.create','registrations.availableCars','inspections.view','inspections.update','results.view','results.importBassRace','statistics.stageView','disqualifications.stageView'] as const satisfies readonly SportAuthorityOperation[];
const registrationOperations=['registrations.view','registrations.update','registrations.cancel','inspections.view','inspections.create','inspections.update','inspections.delete','results.view'] as const satisfies readonly SportAuthorityOperation[];
const classOperations=['inspections.view','inspections.create','inspections.update','inspections.delete','results.view','results.create'] as const satisfies readonly SportAuthorityOperation[];
const resultOperations=['results.view','results.update','results.delete'] as const satisfies readonly SportAuthorityOperation[];
export type SportSeasonOperation=typeof seasonOperations[number];
export type SportStageOperation=typeof stageOperations[number];
export type SportRegistrationOperation=typeof registrationOperations[number];
export type SportRegistrationClassOperation=typeof classOperations[number];
export type SportResultOperation=typeof resultOperations[number];

const seasonSelect={id:true,seriesCode:true} as const satisfies Prisma.SeasonSelect;
const stageSelect={id:true,seasonId:true,season:{select:seasonSelect}} as const satisfies Prisma.StageSelect;
const registrationSelect={id:true,stageId:true,stage:{select:stageSelect}} as const satisfies Prisma.RegistrationSelect;
const classSelect={id:true,classId:true,class:{select:{id:true}},registrationId:true,registration:{select:registrationSelect},numberId:true,number:{select:{id:true,registrationId:true,stageId:true}}} as const satisfies Prisma.RegistrationClassSelect;
const resultSelect={id:true,registrationId:true,registration:{select:registrationSelect},registrationClassId:true,registrationClass:{select:classSelect}} as const satisfies Prisma.ResultSelect;
type SeasonRow=Prisma.SeasonGetPayload<{select:typeof seasonSelect}>;
type StageRow=Prisma.StageGetPayload<{select:typeof stageSelect}>;
type RegistrationRow=Prisma.RegistrationGetPayload<{select:typeof registrationSelect}>;
type ClassRow=Prisma.RegistrationClassGetPayload<{select:typeof classSelect}>;
type ResultRow=Prisma.ResultGetPayload<{select:typeof resultSelect}>;

const validId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const forbidden=()=>new ForbiddenException({code:'SPORT_AUTHORITY_DENIED',message:'Недостаточно спортивных полномочий'});
const unavailable=()=>new NotFoundException({code:'SPORT_SCOPE_UNAVAILABLE',message:'Спортивный объект недоступен'});
function validateRequest(actorId:unknown,entityId:unknown,operation:unknown,allowed:readonly SportAuthorityOperation[]):void{
  if(!validId(actorId)||typeof operation!=='string'||!allowed.some(key=>key===operation))throw forbidden();
  if(!validId(entityId))throw unavailable();
}
function fromSeason(row:SeasonRow|null|undefined,expectedId:string):RussianSeriesTarget{
  // Only a loaded row's explicit legacy null can normalize to RU. A missing
  // field, KZ/INT or unknown code never falls back to the default series.
  if(!row||!validId(expectedId)||row.id!==expectedId||canonicalSportSeries(row.seriesCode)!=='RU')throw unavailable();
  return {seriesCode:'RU'};
}
function fromStage(row:StageRow|null|undefined,expectedId:string):RussianStageTarget{
  if(!row||!validId(expectedId)||row.id!==expectedId||!validId(row.seasonId))throw unavailable();
  return {...fromSeason(row.season,row.seasonId),stageId:row.id};
}
function fromRegistration(row:RegistrationRow|null|undefined,expectedId:string):RussianStageTarget{
  if(!row||!validId(expectedId)||row.id!==expectedId||!validId(row.stageId))throw unavailable();
  return fromStage(row.stage,row.stageId);
}
function fromClass(row:ClassRow|null|undefined,expectedId:string):RussianStageTarget{
  if(!row||!validId(expectedId)||row.id!==expectedId||!validId(row.registrationId)||!validId(row.classId)||row.class?.id!==row.classId||!validId(row.numberId)||row.number?.id!==row.numberId)throw unavailable();
  const target=fromRegistration(row.registration,row.registrationId);
  // FKs individually existing is insufficient: the sticker must belong to
  // THIS registration AND its actual stage, not another same-series entry.
  if(row.number.registrationId!==row.registrationId||row.number.stageId!==target.stageId)throw unavailable();
  return target;
}
function fromResult(row:ResultRow|null|undefined,expectedId:string):RussianStageTarget{
  if(!row||!validId(expectedId)||row.id!==expectedId||!validId(row.registrationId)||!validId(row.registrationClassId))throw unavailable();
  if(row.registrationClass?.registrationId!==row.registrationId)throw unavailable();
  const own=fromRegistration(row.registration,row.registrationId);
  const throughClass=fromClass(row.registrationClass,row.registrationClassId);
  if(throughClass.stageId!==own.stageId||throughClass.seriesCode!==own.seriesCode)throw unavailable();
  return own;
}

/** Never export a generic caller-supplied target authorizer. Public helpers
 * below construct the canonical target only from the scoped DB entity. */
async function authorize<T extends RussianSeriesTarget|RussianStageTarget>(db:SportAuthorityDb,actorId:string,target:T,operation:SportAuthorityOperation):Promise<T>{
  const stageId='stageId' in target?target.stageId:undefined;
  const actor=await db.user.findUnique({
    where:{id:actorId},
    select:{
      id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true,
      customRoleId:true,customRole:{select:{id:true,permissions:true}},
      seriesRoleGrants:{where:{seriesCode:target.seriesCode},select:{userId:true,seriesCode:true,roleId:true,role:{select:{id:true,permissions:true}}}},
      // Do not fetch a whole roster or any stage grants for series-wide operations.
      stageRoleGrants:stageId?{
        where:{stageId,stage:russianStageWhere()},
        select:{userId:true,stageId:true,roleId:true,role:{select:{id:true,permissions:true}},stage:{select:{id:true,season:{select:{seriesCode:true}}}}},
      }:false,
    },
  });
  // Fresh role/grant JSON is used on every decision. The actor identity must
  // match the lookup, independent of any upstream claims or mock projections.
  if(!actor||actor.id!==actorId||!canUseSportAuthority(actor,target,operation))throw forbidden();
  return target;
}

export async function requireSportSeasonAuthority(db:SportAuthorityDb,actorId:string,seasonId:string,operation:SportSeasonOperation):Promise<RussianSeriesTarget>{
  validateRequest(actorId,seasonId,operation,seasonOperations);
  const row=await db.season.findUnique({where:{id:seasonId,AND:[russianSeasonWhere()]},select:seasonSelect});
  return authorize(db,actorId,fromSeason(row,seasonId),operation);
}
export async function requireSportStageAuthority(db:SportAuthorityDb,actorId:string,stageId:string,operation:SportStageOperation):Promise<RussianStageTarget>{
  validateRequest(actorId,stageId,operation,stageOperations);
  const row=await db.stage.findUnique({where:{id:stageId,AND:[russianStageWhere()]},select:stageSelect});
  return authorize(db,actorId,fromStage(row,stageId),operation);
}
export async function requireSportRegistrationAuthority(db:SportAuthorityDb,actorId:string,registrationId:string,operation:SportRegistrationOperation):Promise<RussianStageTarget>{
  validateRequest(actorId,registrationId,operation,registrationOperations);
  const row=await db.registration.findUnique({where:{id:registrationId,AND:[russianRegistrationWhere()]},select:registrationSelect});
  return authorize(db,actorId,fromRegistration(row,registrationId),operation);
}
export async function requireSportRegistrationClassAuthority(db:SportAuthorityDb,actorId:string,registrationClassId:string,operation:SportRegistrationClassOperation):Promise<RussianStageTarget>{
  validateRequest(actorId,registrationClassId,operation,classOperations);
  const row=await db.registrationClass.findUnique({where:{id:registrationClassId,AND:[russianRegistrationClassWhere()]},select:classSelect});
  return authorize(db,actorId,fromClass(row,registrationClassId),operation);
}
export async function requireSportResultAuthority(db:SportAuthorityDb,actorId:string,resultId:string,operation:SportResultOperation):Promise<RussianStageTarget>{
  validateRequest(actorId,resultId,operation,resultOperations);
  const row=await db.result.findUnique({where:{id:resultId,AND:[russianResultWhere()]},select:resultSelect});
  return authorize(db,actorId,fromResult(row,resultId),operation);
}
