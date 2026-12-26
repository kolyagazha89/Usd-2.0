import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {isUUID} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {currentMarkingDecision,markingFacts,markingSkuSelect} from './market-marking-policy';
import {marketKey} from './market-reservation.service';
import {warehouseAdmin} from './market-stock-access';

type Actor=AuthenticatedRequest['user'];type Tx=Prisma.TransactionClient;
export type FiscalApprovalInput={skuId:string;vatCode:number;policyVersion:string;evidenceRef:string;requestKey:string};
const fiscalSkuSelect={...markingSkuSelect,fiscalApprovals:{take:1,orderBy:{revision:'desc' as const},select:{id:true,revision:true,policyVersion:true,vatCode:true,markingApprovalId:true,factsHash:true}}} satisfies Prisma.MarketSkuSelect;
type FiscalSku=Prisma.MarketSkuGetPayload<{select:typeof fiscalSkuSelect}>;
const validPolicy=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const validVat=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=12;
const unavailable=()=>new ConflictException('Для товара не подтверждены актуальные фискальные параметры. Обратитесь к администратору.');
/** The server maps only documentary, versioned classifications; no category-based VAT
 * guesses, no client-provided tax lines and no conversion of REQUIRED into NOT_REQUIRED. */
export function approvedFiscalClassifications(skuIds:readonly string[],rows:readonly FiscalSku[],policyVersion:string){
 if(!validPolicy(policyVersion))throw unavailable();
 const ids=[...new Set(skuIds)].sort();if(!ids.length||rows.length!==ids.length)throw unavailable();
 const byId=new Map(rows.map(row=>[row.id,row]));
 return ids.map(skuId=>{
  const row=byId.get(skuId);if(!row)throw unavailable();
  const marking=currentMarkingDecision(row),fiscal=row.fiscalApprovals[0];
  if(!marking||!fiscal||fiscal.policyVersion!==policyVersion||!validVat(fiscal.vatCode)||fiscal.markingApprovalId!==marking.id||fiscal.factsHash!==markingFacts(row))throw unavailable();
  return {skuId,vatCode:fiscal.vatCode,marking:marking.decision as 'REQUIRED'|'NOT_REQUIRED',fiscalApprovalId:fiscal.id,markingApprovalId:marking.id};
 });
}
/** Caller already holds product/SKU locks in documented sorted order across the
 * commercial reserve/charge transaction. Re-evaluate the exact revision before dispatch. */
export async function loadCommercialFiscalClassifications(tx:Tx,skuIds:readonly string[],policyVersion:string){
 const rows=await tx.marketSku.findMany({where:{id:{in:[...new Set(skuIds)]}},select:fiscalSkuSelect});
 return approvedFiscalClassifications(skuIds,rows,policyVersion);
}
function normalize(input:FiscalApprovalInput,approvedPolicyVersion:string){
 const skuId=marketKey(input.skuId),vatCode=input.vatCode,policyVersion=input.policyVersion,evidenceRef=typeof input.evidenceRef==='string'?input.evidenceRef.trim():'',requestKey=input.requestKey;
 if(!validVat(vatCode)||!validPolicy(policyVersion)||policyVersion!==approvedPolicyVersion||typeof requestKey!=='string'||!isUUID(requestKey,'4')||
  !evidenceRef||evidenceRef.length>200||/[\u0000-\u001f\u007f]/u.test(evidenceRef))throw new BadRequestException('Укажите подтверждённые фискальные реквизиты товара.');
 return {skuId,vatCode,policyVersion,evidenceRef,requestKey:requestKey.toLowerCase()};
}
/** Internal service; the production admin controller must source approvedPolicyVersion
 * from trusted seller configuration, never the incoming JSON body. */
@Injectable()
export class MarketSkuFiscalService {
 constructor(private readonly db:PrismaService){}
 async approve(actor:Actor,input:FiscalApprovalInput,approvedPolicyVersion:string,operatorGuard?:{expectedRevision:number;expectedMarkingApprovalId:string}){
  warehouseAdmin(actor,'stock');const data=normalize(input,approvedPolicyVersion);
  if(operatorGuard&&(!Number.isSafeInteger(operatorGuard.expectedRevision)||operatorGuard.expectedRevision<0||
   typeof operatorGuard.expectedMarkingApprovalId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(operatorGuard.expectedMarkingApprovalId)))
   throw new BadRequestException('Укажите актуальную редакцию классификации.');
  return this.db.$transaction(async tx=>{
   const [admin]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" AND (NOT ${operatorGuard!==undefined} OR "emailVerifiedAt" IS NOT NULL) FOR SHARE`;
   if(!admin)throw new ForbiddenException();
   const initial=await tx.marketSku.findUnique({where:{id:data.skuId},select:{productId:true}});if(!initial)throw new NotFoundException('Вариант не найден.');
   await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id=${initial.productId} FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${data.skuId} FOR UPDATE`;
   const sku=await tx.marketSku.findUniqueOrThrow({where:{id:data.skuId},select:fiscalSkuSelect}),marking=currentMarkingDecision(sku),factsHash=markingFacts(sku);
   if(!marking)throw unavailable();
   const prior=await tx.marketSkuFiscalApproval.findUnique({where:{requestKey:data.requestKey}});
   if(prior){
    if(prior.actorUserId!==actor.sub||prior.factsHash!==factsHash||prior.markingApprovalId!==marking.id||operatorGuard&&
     (prior.revision!==operatorGuard.expectedRevision+1||prior.markingApprovalId!==operatorGuard.expectedMarkingApprovalId)||Object.entries(data).some(([field,value])=>prior[field as keyof typeof prior]!==value))throw new ConflictException('Этот номер относится к другой фискальной классификации.');
    return {id:prior.id,skuId:prior.skuId,revision:prior.revision,vatCode:prior.vatCode};
   }
   const fiscalRevision=sku.fiscalApprovals[0]?.revision??0;
   if(operatorGuard&&(fiscalRevision!==operatorGuard.expectedRevision||marking.id!==operatorGuard.expectedMarkingApprovalId))
    throw new ConflictException('Документарная редакция изменилась. Обновите карточку товара.');
   const next=await tx.marketSkuFiscalApproval.create({data:{...data,actorUserId:actor.sub,markingApprovalId:marking.id,factsHash,revision:fiscalRevision+1},select:{id:true,skuId:true,revision:true,vatCode:true}});
   if(operatorGuard)await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_FISCAL_APPROVAL_POSTED',entity:'MarketSku',entityId:sku.id,
    metadata:{approvalId:next.id,revision:next.revision,vatCode:next.vatCode,markingApprovalId:marking.id}}});
   return next;
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000}).catch(error=>{
   if((error as {code?:string})?.code==='P2002')throw new ConflictException('Номер фискальной классификации уже занят.');
   throw error;
  });
 }
}
