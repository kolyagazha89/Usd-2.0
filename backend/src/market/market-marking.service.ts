import {randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {isUUID} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey} from './market-reservation.service';
import {warehouseAdmin} from './market-stock-access';
import {currentMarkingDecision,decryptMarkCode,encryptMarkCode,markingFacts,markingSkuSelect,parseLightIndustryMark,validMarkGtin} from './market-marking-policy';

type Actor=AuthenticatedRequest['user'];type Tx=Prisma.TransactionClient;
type Decision='ALLOWED'|'PROHIBITED'|'UNKNOWN';
type ExternalState='IN_CIRCULATION'|'SOLD'|'BLOCKED'|'NOT_FOUND'|'NOT_INTRODUCED'|'UNKNOWN';
export type MarkingApprovalInput={skuId:string;decision:'REQUIRED'|'NOT_REQUIRED';tnVed?:string;okpd2?:string;gtin?:string;evidenceRef:string;requestKey:string};
export type MarkingVerificationEvidence={identityHash:string;codeHash:string;decision:Decision;externalState:ExternalState;reference:string;observedAt:Date};
export interface MarketMarkingVerificationPort {
 // Trusted server boundary, not a controller DTO. Production adapter must verify the exact external result
 // and discriminate account/environment. No implementation or credentials are registered in this milestone.
 readonly source:'CHZ'|'YOOKASSA';readonly environment:'FIXTURE'|'PRODUCTION';
 verify(input:{markCode:string;requestKey:string}):Promise<MarkingVerificationEvidence>;
}
type Options={encryptionKey?:Buffer;verification?:MarketMarkingVerificationPort};
const transaction={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const receiptSelect={id:true,approvalId:true,lotId:true,inventoryId:true,createdAt:true} as const;
const verificationSelect={id:true,unitId:true,sequence:true,source:true,environment:true,decision:true,externalState:true,observedAt:true,createdAt:true} as const;
const claimSelect={unitId:true,lineId:true,verificationId:true,createdAt:true} as const;
const APPROVAL_MAX_CODES=500;
const MAX_CHECK_AGE_MS=60_000;
const reference=/^[A-Za-z0-9._:-]{1,128}$/;
const bad=()=>new BadRequestException('Проверьте документ классификации маркировки.');
const conflict=(message:string)=>new ConflictException(message);
function requestKey(value:string){if(!isUUID(value,'4'))throw bad();return value.toLowerCase();}
async function activeAdmin(tx:Tx,actor:Actor,requireVerified=false){
 warehouseAdmin(actor,'stock');
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" AND (NOT ${requireVerified} OR "emailVerifiedAt" IS NOT NULL) FOR SHARE`;
 if(!rows.length)throw new ForbiddenException();
}
function approvalInput(input:MarkingApprovalInput){
 const skuId=marketKey(input.skuId),key=requestKey(input.requestKey);
 const tnVed=input.tnVed??null,okpd2=input.okpd2??null,gtin=input.gtin??null;
 const evidenceRef=typeof input.evidenceRef==='string'?input.evidenceRef.trim():'';
 if((input.decision!=='REQUIRED'&&input.decision!=='NOT_REQUIRED')||(!tnVed&&!okpd2)||
  (tnVed!==null&&(typeof tnVed!=='string'||!/^\d{10}$/.test(tnVed)))||(okpd2!==null&&(typeof okpd2!=='string'||!/^\d{2}\.\d{2}\.\d{2}(?:\.\d{3})?$/.test(okpd2)))||
  !evidenceRef||evidenceRef.length>200||[...evidenceRef].some(ch=>{const code=ch.codePointAt(0)!;return code<32||code===127})||
  (input.decision==='REQUIRED'?!validMarkGtin(gtin):gtin!==null))throw bad();
 // Confirmed 6109 is in mandatory light-industry group; no automatic negative approval for it.
 // Exceptional legal exclusions are a separate supervised path, not a checkbox bypass.
 if(input.decision==='NOT_REQUIRED'&&(tnVed?.startsWith('6109')||okpd2?.startsWith('14.14.30')))
  throw conflict('Классификация товара требует обязательной маркировки или отдельной документальной проверки исключения.');
 return {skuId,requestKey:key,decision:input.decision,tnVed,okpd2,gtin,evidenceRef};
}
const aad=(row:{id:string;identityHash:string;approvalId:string;lotId:string;inventoryId:string})=>JSON.stringify([row.id,row.identityHash,row.approvalId,row.lotId,row.inventoryId]);
function evidenceView(result:unknown,expected:ReturnType<typeof parseLightIndustryMark>,now:Date,started:Date){
 const fallback={decision:'UNKNOWN',externalState:null,providerReference:null,observedAt:now};
 if(!result||typeof result!=='object')return fallback;
 const v=result as Partial<MarkingVerificationEvidence>;
 if(v.identityHash!==expected.identityHash||v.codeHash!==expected.codeHash||!v.reference||!reference.test(v.reference)||
  !(v.observedAt instanceof Date)||!Number.isFinite(v.observedAt.getTime())||v.observedAt.getTime()>now.getTime()+1000||v.observedAt<started||now.getTime()-v.observedAt.getTime()>MAX_CHECK_AGE_MS||
  !v.externalState||!['IN_CIRCULATION','SOLD','BLOCKED','NOT_FOUND','NOT_INTRODUCED','UNKNOWN'].includes(v.externalState)||
  !v.decision||!['ALLOWED','PROHIBITED','UNKNOWN'].includes(v.decision))return fallback;
 // A forbidden lifecycle state cannot be promoted by an inconsistent permissive field.
 const decision=v.decision==='ALLOWED'&&v.externalState!=='IN_CIRCULATION'?'UNKNOWN':v.decision;
 return {decision,externalState:v.externalState,providerReference:v.reference,observedAt:v.observedAt};
}

/** Internal only. No Nest module/controller wiring or real provider transport. */
export class MarketMarkingService {
 constructor(private readonly db:PrismaService,private readonly options:Options={}){}

 async approve(actor:Actor,input:MarkingApprovalInput,operatorGuard?:{expectedRevision:number}){
  const data=approvalInput(input);
  if(operatorGuard&&(!Number.isSafeInteger(operatorGuard.expectedRevision)||operatorGuard.expectedRevision<0))throw bad();
  try{return await this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor,operatorGuard!==undefined);
   const target=await tx.marketSku.findUnique({where:{id:data.skuId},select:{productId:true}});
   if(!target)throw new NotFoundException('Вариант не найден.');
   await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id=${target.productId} FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${data.skuId} FOR UPDATE`;
   const sku=await tx.marketSku.findUniqueOrThrow({where:{id:data.skuId},select:markingSkuSelect});
   const factsHash=markingFacts(sku),prior=await tx.marketSkuMarkingApproval.findUnique({where:{requestKey:data.requestKey}});
   if(prior){
    if(prior.actorUserId!==actor.sub||prior.factsHash!==factsHash||operatorGuard&&prior.revision!==operatorGuard.expectedRevision+1||Object.entries(data).some(([field,value])=>prior[field as keyof typeof data]!==value))throw conflict('Номер уже относится к другой классификации.');
    return {id:prior.id,skuId:prior.skuId,decision:prior.decision,revision:prior.revision};
   }
   const current=sku.markingApprovals[0];
   if(operatorGuard&&(current?.revision??0)!==operatorGuard.expectedRevision)throw conflict('Классификация изменилась. Обновите карточку товара.');
   const binding=await tx.marketMarkingGtinBinding.findUnique({where:{skuId:sku.id}});
   if(binding&&binding.gtin!==data.gtin)throw conflict('Связь SKU с GTIN уже установлена. Нужна отдельная сверка.');
   if(data.gtin&&!binding)await tx.marketMarkingGtinBinding.create({data:{skuId:sku.id,gtin:data.gtin}});
   if(current&&(current.factsHash!==factsHash||current.decision!==data.decision||current.gtin!==data.gtin)){
    const count=await tx.marketMarkedUnit.count({where:{approval:{skuId:sku.id}}});
    if(count)throw conflict('У товара есть учтённые марки. Нужна отдельная сверка классификации.');
   }
   const next=await tx.marketSkuMarkingApproval.create({data:{...data,revision:(current?.revision??0)+1,factsHash,actorUserId:actor.sub},select:{id:true,skuId:true,decision:true,revision:true}});
   if(operatorGuard)await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_MARKING_APPROVAL_POSTED',entity:'MarketSku',entityId:sku.id,
    metadata:{approvalId:next.id,revision:next.revision,decision:next.decision}}});
   return next;
  },transaction)}catch(e){if((e as {code?:string})?.code==='P2002')throw conflict('GTIN или номер классификации уже занят.');throw e;}
 }

 async receive(actor:Actor,lotId:string,codes:unknown){
  // Deprecated isolated fixture attachment. It cannot grant an accepted ownership receipt.
  if(this.options.verification?.environment!=='FIXTURE')throw new NotFoundException('Используйте поштучную накладную с подтверждением принятия.');
  lotId=marketKey(lotId);
  if(!Array.isArray(codes)||!codes.length||codes.length>APPROVAL_MAX_CODES)throw new BadRequestException('Укажите полный набор кодов одной партии (до 500).');
  const scanned=codes.map(parseLightIndustryMark);
  if(new Set(scanned.map(row=>row.identityHash)).size!==scanned.length)throw conflict('Один код нельзя принять дважды.');
  try{return await this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const reference=await tx.marketReceivingLot.findUnique({where:{id:lotId},select:{skuId:true,warehouseId:true}});
   if(!reference)throw new NotFoundException('Партия не найдена.');
   const target=await tx.marketSku.findUniqueOrThrow({where:{id:reference.skuId},select:{productId:true}});
   await tx.$queryRaw`SELECT id FROM "MarketWarehouse" WHERE id=${reference.warehouseId} AND "isActive" FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id=${target.productId} FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${reference.skuId} FOR SHARE`;
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketReceivingLot" WHERE id=${lotId} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Партия не найдена.');
   const lot=await tx.marketReceivingLot.findUniqueOrThrow({where:{id:lotId},select:{skuId:true,warehouseId:true,supplierId:true,batchCode:true,receivedOn:true,quantity:true,
    warehouse:{select:{isActive:true}},receiptLine:{select:{document:{select:{warehouseId:true,supplierId:true,batchCode:true,receivedOn:true}}}},movement:{select:{id:true,inventoryId:true,kind:true,onHandDelta:true,reservedDelta:true,quarantineDelta:true,createdAt:true}}}});
   const sku=await tx.marketSku.findUniqueOrThrow({where:{id:lot.skuId},select:markingSkuSelect}),approval=currentMarkingDecision(sku);
   const movement=lot.movement;
   if(!approval||approval.decision!=='REQUIRED'||!approval.gtin||scanned.some(code=>code.gtin!==approval.gtin))
    throw conflict('Коды не соответствуют утверждённому маркированному SKU.');
   const document=lot.receiptLine?.document;
   if(scanned.length!==lot.quantity||!document||document.warehouseId!==lot.warehouseId||document.supplierId!==lot.supplierId||document.batchCode!==lot.batchCode||document.receivedOn!==lot.receivedOn||!movement||movement.kind!=='LOT_RECEIVE'||movement.onHandDelta!==lot.quantity||movement.reservedDelta!==0||movement.quarantineDelta!==0)
    throw conflict('Количество кодов и приходная накладная должны совпадать.');
   const old=await tx.marketMarkedUnit.findMany({where:{lotId},select:{...receiptSelect,identityHash:true,encryptedCode:true},orderBy:{id:'asc'}});
   if(old.length){
    const exact=new Map(scanned.map(code=>[code.identityHash,code.full]));
    if(old.length!==scanned.length||old.some(unit=>exact.get(unit.identityHash)!==decryptMarkCode(unit.encryptedCode,this.options.encryptionKey,aad(unit))))
     throw conflict('Партия уже связана с другим набором марок.');
    return old.map(({identityHash:_hash,encryptedCode:_cipher,...unit})=>unit);
   }
   const [stock]=await tx.$queryRaw<{id:string;onHand:number;reserved:number}[]>`SELECT id,"onHand",reserved FROM "MarketInventory"
    WHERE id=${movement.inventoryId} AND "skuId"=${lot.skuId} AND "warehouseId"=${lot.warehouseId} FOR UPDATE`;
   if(!stock||!lot.warehouse.isActive||stock.onHand-stock.reserved<lot.quantity||await tx.marketStockMovement.findFirst({where:{inventoryId:stock.id,id:{not:movement.id},createdAt:{gte:movement.createdAt}},select:{id:true}}))
    throw conflict('После прихода остаток изменился. Нужна поштучная сверка.');
   // The whole lot is bound in one transaction. SHA-256 identity excludes the crypto tail,
   // so replacing cryptographic characters cannot create another physical unit.
   const units=[];
   for(const code of [...scanned].sort((a,b)=>a.identityHash.localeCompare(b.identityHash))){
    const identity={id:randomUUID(),identityHash:code.identityHash,approvalId:approval.id,lotId,inventoryId:stock.id};
    const unit=await tx.marketMarkedUnit.create({data:{...identity,encryptedCode:encryptMarkCode(code.full,this.options.encryptionKey,aad(identity)),actorUserId:actor.sub,position:{create:{inventoryId:stock.id,revision:0}}},select:receiptSelect});
    units.push(unit);
   }
   return units.sort((a,b)=>a.id.localeCompare(b.id));
  },transaction)}catch(e){if((e as {code?:string})?.code==='P2002')throw conflict('Код уже связан с другой единицей товара.');throw e;}
 }

 async lookup(actor:Actor,rawCode:unknown){
  const code=parseLightIndustryMark(rawCode);
  return this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const unit=await tx.marketMarkedUnit.findUnique({where:{identityHash:code.identityHash},select:{...receiptSelect,identityHash:true,encryptedCode:true,
    receiptProof:{select:{environment:true,source:true}},position:{select:{inventoryId:true,transitLineId:true,revision:true}},
    verifications:{take:1,orderBy:{sequence:'desc'},select:verificationSelect},claim:{select:claimSelect}}});
   if(!unit||decryptMarkCode(unit.encryptedCode,this.options.encryptionKey,aad(unit))!==code.full)return null;
   const {identityHash:_hash,encryptedCode:_cipher,...view}=unit;return view;
  },transaction);
 }

 async verify(actor:Actor,unitId:string,key:string){
  unitId=marketKey(unitId);key=requestKey(key);
  const port=this.options.verification;
  if(!port)throw new ServiceUnavailableException('Проверка маркировки не подключена.');
  const attempt=await this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketMarkedUnit" WHERE id=${unitId} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Марка не найдена.');
   const row=await tx.marketMarkedUnit.findUniqueOrThrow({where:{id:unitId},select:{...receiptSelect,identityHash:true,encryptedCode:true,
    receiptProof:{select:{environment:true}},verifications:{take:1,orderBy:{sequence:'desc'},select:{sequence:true}}}});
   if(!row.receiptProof||row.receiptProof.environment!==port.environment)throw conflict('Нет принятой накладной в соответствующем окружении.');
   const previous=await tx.marketMarkedVerification.findUnique({where:{requestKey:key},select:{...verificationSelect,actorUserId:true}});
   if(previous){
    if(previous.unitId!==unitId||previous.actorUserId!==actor.sub||previous.source!==port.source||previous.environment!==port.environment)throw conflict('Номер проверки уже используется.');
    const {actorUserId:_actor,...evidence}=previous;return {dispatch:false as const,evidence};
   }
   const evidence=await tx.marketMarkedVerification.create({data:{unitId,sequence:(row.verifications[0]?.sequence??0)+1,requestKey:key,
    source:port.source,environment:port.environment,decision:'PENDING',actorUserId:actor.sub},select:verificationSelect});
   return {dispatch:true as const,evidence,row};
  },transaction);
  if(!attempt.dispatch)return attempt.evidence;
  let result:unknown,expected:ReturnType<typeof parseLightIndustryMark>|undefined;
  try{expected=parseLightIndustryMark(decryptMarkCode(attempt.row.encryptedCode,this.options.encryptionKey,aad(attempt.row)));
   if(expected.identityHash===attempt.row.identityHash)result=await port.verify({markCode:expected.full,requestKey:key});
  }catch{/* transport or encryption error; never log raw marks or provider bodies */}
  const now=new Date(),observed=expected?evidenceView(result,expected,now,attempt.evidence.createdAt):{decision:'UNKNOWN',externalState:null,providerReference:null,observedAt:now};
  return this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   await tx.marketMarkedVerification.updateMany({where:{id:attempt.evidence.id,decision:'PENDING'},data:observed});
   return tx.marketMarkedVerification.findUniqueOrThrow({where:{id:attempt.evidence.id},select:verificationSelect});
  },transaction);
 }

 async claim(actor:Actor,unitId:string,lineId:string){
  unitId=marketKey(unitId);lineId=marketKey(lineId);
  const port=this.options.verification;
  if(!port)throw new ServiceUnavailableException('Проверка маркировки не подключена.');
  return this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const route=await tx.marketCommercialOrderLine.findUnique({where:{id:lineId},select:{orderId:true,inventoryId:true,inventory:{select:{skuId:true,sku:{select:{productId:true}}}}}});
   if(!route)throw new NotFoundException('Позиция заказа не найдена.');
   await tx.$queryRaw`SELECT id FROM "MarketCommercialOrder" WHERE id=${route.orderId} FOR UPDATE`;
   await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id=${route.inventory.sku.productId} FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${route.inventory.skuId} FOR SHARE`;
   const line=await tx.marketCommercialOrderLine.findUniqueOrThrow({where:{id:lineId},select:{id:true,inventoryId:true,quantity:true,
    order:{select:{state:true,warehouseId:true,totalMinor:true,currency:true,paymentIntent:{select:{state:true,amountMinor:true,currency:true,providerId:true,observedAt:true,reviewAt:true}}}},stockLinks:{select:{kind:true,movement:{select:{inventoryId:true,kind:true,reservedDelta:true,onHandDelta:true}}}}}});
   const stock=await tx.$queryRaw<{id:string;skuId:string;onHand:number;reserved:number;warehouseId:string}[]>`SELECT id,"skuId","onHand",reserved,"warehouseId" FROM "MarketInventory" WHERE id=${line.inventoryId} FOR UPDATE`;
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketMarkedUnit" WHERE id=${unitId} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Марка не найдена.');
   const unit=await tx.marketMarkedUnit.findUniqueOrThrow({where:{id:unitId},select:{inventoryId:true,approval:{select:{skuId:true,gtin:true}},lot:{select:{skuId:true,receiptLine:{select:{documentId:true}},movement:{select:{id:true}}}},
    receiptProof:{select:{documentId:true,environment:true}},position:{select:{inventoryId:true,transitLineId:true,revision:true}},
    claim:{select:{...claimSelect,verification:{select:{source:true,environment:true}}}},verifications:{take:1,orderBy:{sequence:'desc'},select:verificationSelect}}});
   if(unit.claim){
    if(unit.claim.lineId!==line.id||unit.claim.verification.source!==port.source||unit.claim.verification.environment!==port.environment)throw conflict('Марка уже закреплена за другой операцией.');
    const {verification:_verification,...receipt}=unit.claim;return receipt;
   }
   const balance=stock[0],reserved=line.stockLinks[0],mark=unit.verifications[0],payment=line.order.paymentIntent;
   const origin=unit.lot.movement;
   if(!origin||!unit.receiptProof||unit.receiptProof.environment!==port.environment||unit.receiptProof.documentId!==unit.lot.receiptLine?.documentId||unit.lot.skuId!==unit.approval.skuId||
    !payment||payment.state!=='VERIFIED_PAID'||!payment.providerId||!payment.observedAt||payment.reviewAt||payment.amountMinor!==line.order.totalMinor||payment.currency!==line.order.currency)
    throw conflict('Оплата или первоначальная партия требуют сверки.');
   if(!balance||balance.warehouseId!==line.order.warehouseId||balance.skuId!==unit.approval.skuId||!unit.position||unit.position.inventoryId!==line.inventoryId||unit.position.transitLineId!==null||line.order.state!=='FUNDS_CONFIRMED'||
    !reserved||line.stockLinks.length!==1||reserved.kind!=='RESERVE'||reserved.movement.inventoryId!==line.inventoryId||reserved.movement.kind!=='RESERVE'||reserved.movement.reservedDelta!==line.quantity||reserved.movement.onHandDelta!==0||
    balance.reserved<line.quantity||balance.onHand<balance.reserved)throw conflict('Марка не соответствует оплаченной складской позиции.');
   // Current position follows the per-unit transfer ledger, not the immutable original lot.
   if(await tx.marketMarkedUnitPosition.count({where:{inventoryId:line.inventoryId,transitLineId:null}})!==balance.onHand)
    throw conflict('Поштучные и количественные остатки требуют сверки.');
   const current=await tx.marketSku.findUniqueOrThrow({where:{id:unit.approval.skuId},select:markingSkuSelect});
   if(currentMarkingDecision(current)?.decision!=='REQUIRED'||currentMarkingDecision(current)?.gtin!==unit.approval.gtin)
    throw conflict('Классификация маркированного товара изменилась.');
   if(!mark||mark.source!==port.source||mark.environment!==port.environment||mark.decision!=='ALLOWED'||mark.externalState!=='IN_CIRCULATION'||!mark.observedAt||
    Date.now()-mark.observedAt.getTime()>MAX_CHECK_AGE_MS||mark.observedAt.getTime()>Date.now()+1000)throw conflict('Нужна новая подтверждённая проверка марки.');
   if(await tx.marketMarkedUnitClaim.count({where:{lineId}})>=line.quantity)throw conflict('Все единицы этой позиции уже закреплены.');
   return tx.marketMarkedUnitClaim.create({data:{unitId,lineId,verificationId:mark.id,actorUserId:actor.sub},select:claimSelect});
  },transaction);
 }
}
