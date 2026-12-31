import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {countryPartnerCalendarErasureSnapshot,type CountryPartnerCalendarErasure} from './country-partner-calendar-erasure';
import {countryPartnerAdminModeSelected} from './country-partner-admin-authority';
export type PartnerEventDraftErasureSnapshot={reviews:{operationId:string;proposalId:string;ownerId:string;reviewerId:string|null;stageId:string|null;generation:number;receiptDigest:string}[];countryAdminAuthorities:{operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string}[];countryStageActs:{operationId:string;stageId:string;actorId:string;generation:number;receiptDigest:string}[];calendar:CountryPartnerCalendarErasure;authorities:{operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string}[];proposals:{id:string;ownerId:string;revision:string;generation:number;receiptDigest:string}[];operations:{operationId:string;proposalId:string;ownerId:string;generation:number;receiptDigest:string}[]};
const invalid=()=>new ConflictException('Не удалось проверить журнал черновиков партнёра. Удаление не выполнено.');
async function countryPartnerJournalPresent(tx:Pick<Prisma.TransactionClient,'$queryRaw'>):Promise<boolean>{
 // This is an expand-only compatibility read for historical pinned schema
 // rehearsals. No missing/partial table is accepted while direct mode is
 // selected. When one table exists, both must exist; absence cannot hide
 // any existing authority or stage command rows.
 const schema=await tx.$queryRaw<{authority:boolean;operations:boolean}[]>`SELECT to_regclass('public."CountryPartnerAdminAuthority"') IS NOT NULL AS authority,to_regclass('public."CountryPartnerStageOperation"') IS NOT NULL AS operations`;
 if(!Array.isArray(schema)||schema.length!==1||!schema[0]||typeof schema[0].authority!=='boolean'||typeof schema[0].operations!=='boolean'||schema[0].authority!==schema[0].operations||countryPartnerAdminModeSelected()&&!schema[0].authority)throw invalid();
 return schema[0].authority;
}

/** Receipt history is immutable: reject before displaying a destructive confirmation. */
export async function assertNoCountryPartnerStageOperations(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,stageId:string):Promise<void>{
 let blocked:boolean;
 try{
  if(!await countryPartnerJournalPresent(tx))return;
  const rows=await tx.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(SELECT 1 FROM public."CountryPartnerStageOperation" WHERE "stageId"=${stageId}) AS blocked`;
  if(!Array.isArray(rows)||rows.length!==1||!rows[0]||typeof rows[0].blocked!=='boolean')throw invalid();
  blocked=rows[0].blocked;
 }catch{
  throw new ConflictException('Не удалось проверить журнал действий регионального администратора. Удаление этапа недоступно.');
 }
 if(blocked)throw new ConflictException('Этап связан с неизменяемым журналом действий регионального администратора. Полное удаление недоступно; сохраните этап в истории.');
}
export async function partnerEventDraftErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<PartnerEventDraftErasureSnapshot>{
 const authorities=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['authorities']>`SELECT "operationId"::text,"userId","actorId",generation,"receiptDigest" FROM "PartnerEventDraftAuthority" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 const proposals=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['proposals']>`SELECT id::text,"ownerId",revision::text,generation,"receiptDigest" FROM "PartnerEventDraftProposal" WHERE "ownerId"=${userId} ORDER BY id LIMIT 129`;
 const operations=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['operations']>`SELECT "operationId"::text,"proposalId"::text,"ownerId",generation,"receiptDigest" FROM "PartnerEventDraftOperation" WHERE "ownerId"=${userId} ORDER BY "operationId" LIMIT 32769`;
 const reviews=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['reviews']>`SELECT "operationId"::text,"proposalId"::text,"ownerId","reviewerId","stageId","proposalGeneration" AS generation,"receiptDigest" FROM "PartnerEventDraftReview" WHERE "ownerId"=${userId} OR "reviewerId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 if(!Array.isArray(reviews)||reviews.length>10000||reviews.some(r=>!r||r.ownerId!==userId&&r.reviewerId!==userId)||!Array.isArray(authorities)||authorities.length>10000||!Array.isArray(proposals)||proposals.length>128||!Array.isArray(operations)||operations.length>32768||authorities.some(r=>!r||r.userId!==userId&&r.actorId!==userId)||proposals.some(r=>!r||r.ownerId!==userId)||operations.some(r=>!r||r.ownerId!==userId)||[...authorities,...proposals,...operations,...reviews].some(r=>!Number.isSafeInteger(r.generation)||r.generation<1||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw invalid();
 const journalPresent=await countryPartnerJournalPresent(tx);
 const countryAdminAuthorities=journalPresent?await tx.$queryRaw<PartnerEventDraftErasureSnapshot['countryAdminAuthorities']>`SELECT "operationId"::text,"userId","actorId",generation,"receiptDigest" FROM "CountryPartnerAdminAuthority" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`:[];
 const countryStageActs=journalPresent?await tx.$queryRaw<PartnerEventDraftErasureSnapshot['countryStageActs']>`SELECT "operationId"::text,"stageId","actorId",generation,"receiptDigest" FROM "CountryPartnerStageOperation" WHERE "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`:[];
 if(!Array.isArray(countryAdminAuthorities)||!Array.isArray(countryStageActs)||countryAdminAuthorities.length>10000||countryStageActs.length>10000||countryAdminAuthorities.some(r=>!r||r.userId!==userId&&r.actorId!==userId)||countryStageActs.some(r=>!r||r.actorId!==userId)||[...countryAdminAuthorities,...countryStageActs].some(r=>!Number.isSafeInteger(r.generation)||r.generation<1||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw invalid();
 const calendar=await countryPartnerCalendarErasureSnapshot(tx,userId);
 return {authorities,proposals,operations,reviews,countryAdminAuthorities,countryStageActs,calendar};
}
