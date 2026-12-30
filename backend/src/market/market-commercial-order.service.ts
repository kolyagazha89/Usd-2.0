import {createHash,randomUUID} from 'node:crypto';
import type {CommercialDeliveryDraftService,CommercialDeliveryClaim} from './delivery/commercial-delivery-draft';
import {LiveYooKassaError,type LivePaymentIntent,type LivePaymentObservation,type LiveYooKassaMerchant} from './provider-live/yookassa-live';
import {buildCommercialPayment,fiscalPolicyDigest,sealCommercialPayment,openCommercialPayment,openCommercialPaymentBound,validateCommercialObservation,assertCommercialSnapshotOrder} from './market-commercial-payment-snapshot';
import {commercialAdmissionAllowed} from './market-commercial-config';
import {commercialFiscalRevision,type CommercialFiscalAdmissionPort} from './market-commercial-fiscal-admission';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPilotEnabled} from './market-reservation.service';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {realStockEnabled} from './market-stock-access';
import {readMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {assertExpectedSkuAttributes,expectedSkuAttributes,frozenSkuVariant,normalizedSkuOption} from './market-sku-attributes';
import {availableUnits,marketCurrency,maxUnitPriceMinor,normalizeMarketBasket,orderPriceSnapshot} from './market-stock-policy';

type Tx=Prisma.TransactionClient;
type Actor=AuthenticatedRequest['user'];
type Counts={id:string;skuId:string;onHand:number;reserved:number};
const trx={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const hidden=()=>new NotFoundException('Заказ не найден.');
const conflict=(message:string)=>new ConflictException(message);
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const ref=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const blockedModes=['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED',
 'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED'];
function onlineCommercial(){
 if(blockedModes.some(key=>!!process.env[key]&&process.env[key]!=='false'))throw hidden();
}
function newSale(){
 onlineCommercial();
 if(!realStockEnabled()||!commercialAdmissionAllowed())throw new ServiceUnavailableException('Коммерческая продажа пока недоступна.');
}
const orderSelect={
 id:true,ownerId:true,warehouseId:true,warehouseLabel:true,receivingMethod:true,stageId:true,deliveryQuoteId:true,deliveryQuoteExpiresAt:true,locationLabel:true,
 requestKey:true,requestDigest:true,state:true,currency:true,goodsMinor:true,feeMinor:true,totalMinor:true,createdAt:true,expiresAt:true,
 paidAt:true,closedAt:true,
 lines:{select:{id:true,inventoryId:true,skuCode:true,title:true,variant:true,color:true,size:true,photoAssetId:true,
  priceMinor:true,quantity:true,subtotalMinor:true,inventory:{select:{skuId:true}},stockLinks:{select:{kind:true,movement:{select:{inventoryId:true,kind:true,reservedDelta:true,onHandDelta:true}}}}},
  orderBy:{inventory:{skuId:'asc' as const}}},
 paymentIntent:true,
} satisfies Prisma.MarketCommercialOrderSelect;
type Order=Prisma.MarketCommercialOrderGetPayload<{select:typeof orderSelect}>;
type LocalReserveInput={
 requestKey:string;warehouseId:string;receivingMethod:'PICKUP'|'EVENT';stageId?:string;
 items:unknown;quotedTotalMinor:number;draftId?:never;quoteId?:never;
};
type CourierReserveInput={
 requestKey:string;receivingMethod:'COURIER';draftId:string;quoteId:string;quotedTotalMinor:number;
 warehouseId?:never;stageId?:never;items?:never;
};
export type CommercialReserveInput=LocalReserveInput|CourierReserveInput;
type MerchantPort=LiveYooKassaMerchant;

// Internal, transactional delivery-draft boundary. Only the server-side persisted CDEK
// draft service implements it. This is not a provider estimate or a buyer-supplied fee.
type CommercialDeliveryDraftPort=Pick<CommercialDeliveryDraftService,'claimForReserve'|'bindReserved'|'requireReservedDelivery'>;
const maxCommercialTotal=100_100_000;
export function commercialBasketDetails(items:unknown){
 const basket=normalizeMarketBasket(items),attributes=expectedSkuAttributes(items);
 const prices=new Map<string,number>(),paired=new Map<string,boolean>();
 for(const line of items as {skuId:string;expectedPriceMinor:unknown;expectedColor?:unknown;expectedSize?:unknown}[]){
  const p=line.expectedPriceMinor,previous=prices.get(line.skuId),pair=line.expectedColor!==undefined||line.expectedSize!==undefined;
  if(typeof p!=='number'||!Number.isSafeInteger(p)||p<1||p>maxUnitPriceMinor||(previous!==undefined&&previous!==p)||
   (paired.has(line.skuId)&&paired.get(line.skuId)!==pair))throw new BadRequestException('Проверьте цены и варианты перед резервом.');
  prices.set(line.skuId,p);paired.set(line.skuId,pair);
 }
 return {basket,prices,attributes};
}
function planned(input:CommercialReserveInput){
 const {requestKey,receivingMethod,quotedTotalMinor}=input;
 if(!uuid(requestKey))throw new BadRequestException('Некорректный номер операции.');
 if(!Number.isSafeInteger(quotedTotalMinor)||quotedTotalMinor<1||quotedTotalMinor>maxCommercialTotal)throw new BadRequestException('Проверьте итог корзины.');
 if(receivingMethod==='COURIER'){
  if(input.warehouseId!==undefined||input.stageId!==undefined||input.items!==undefined)
   throw new BadRequestException('Используйте только принятую котировку доставки.');
  const draftId=marketKey(input.draftId),quoteId=marketKey(input.quoteId);
  const digest=createHash('sha256').update(JSON.stringify([receivingMethod,draftId,quoteId,quotedTotalMinor])).digest('hex');
  return {key:requestKey.toLowerCase(),receivingMethod,draftId,quoteId,quotedTotalMinor,digest};
 }
 if(receivingMethod!=='PICKUP'&&receivingMethod!=='EVENT')
  throw new BadRequestException('Этот способ получения ещё не подключён к коммерческому оформлению.');
 if(input.draftId!==undefined||input.quoteId!==undefined||receivingMethod!=='EVENT'&&input.stageId!==undefined)
  throw new BadRequestException('Выбран другой способ получения.');
 const warehouseId=marketKey(input.warehouseId),stageId=receivingMethod==='EVENT'?marketKey(input.stageId):null;
 if(quotedTotalMinor>100_000_000)throw new BadRequestException('Сумма заказа превышает лимит.');
 const {basket,prices,attributes}=commercialBasketDetails(input.items);
 const digest=createHash('sha256').update(JSON.stringify([warehouseId,receivingMethod,stageId,quotedTotalMinor,
  basket.map(({skuId,quantity})=>[skuId,quantity,prices.get(skuId),attributes.get(skuId)??null])])).digest('hex');
 return {key:requestKey.toLowerCase(),receivingMethod,warehouseId,stageId,basket,prices,attributes,quotedTotalMinor,digest};
}
function checkedClaim(claim:CommercialDeliveryClaim,input:{draftId:string;quoteId:string;quotedTotalMinor:number}){
 if(!claim||claim.draftId!==input.draftId||claim.quoteId!==input.quoteId||!ref(claim.warehouseId)||
  !Number.isSafeInteger(claim.goodsMinor)||claim.goodsMinor<1||claim.goodsMinor>100_000_000||
  !Number.isSafeInteger(claim.feeMinor)||claim.feeMinor<0||claim.feeMinor>maxCommercialTotal||
  claim.totalMinor!==claim.goodsMinor+claim.feeMinor||claim.totalMinor!==input.quotedTotalMinor||
  !(claim.expiresAt instanceof Date)||!Number.isFinite(claim.expiresAt.getTime())||
  typeof claim.locationLabel!=='string'||!claim.locationLabel.trim()||claim.locationLabel.length>500||/[\p{Cc}]/u.test(claim.locationLabel))
  throw conflict('Доставка требует сверки. Подтвердите новый расчёт.');
 return claim;
}

async function activeOwner(tx:Tx,actor:Actor){
 if((actor?.role!=='PARTICIPANT'&&actor?.role!=='ADMIN')||!ref(actor.sub))throw new ForbiddenException();
 // Serialize idempotent retries and recheck the actual stored account, not the JWT role alone.
 const [row]=await tx.$queryRaw<{id:string;email:string}[]>`SELECT id,email FROM "User" WHERE id=${actor.sub} AND "isActive"=true
  AND role::text=${actor.role} AND "emailVerifiedAt" IS NOT NULL FOR UPDATE`;
 if(!row)throw new ForbiddenException('Для заказов нужен активный подтверждённый аккаунт.');
 return row;
}
async function clock(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw new ServiceUnavailableException('Складскому подключению требуется UTC.');
 const [row]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!row||!Number.isFinite(row.now.getTime()))throw new ServiceUnavailableException('Складские часы недоступны.');
 return row.now;
}
async function settings(tx:Tx){
 await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
 if(!await marketPilotEnabled(tx))throw hidden();
 // This internal service is NOT wired to the public shop. It reads the configured
 // pause, not the unconditional legacy preparation-only pause; the legacy gate stays intact.
 const row=await tx.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
 const storefront=readMarketStorefront(row?.market);
 requireMarketStorefrontOpen(storefront);
 if(storefront.paymentProvider!=='YOOKASSA')throw conflict('Коммерческий провайдер не выбран.');
 return storefront;
}
async function receivingScope(tx:Tx,s:Awaited<ReturnType<typeof settings>>,method:CommercialReserveInput['receivingMethod'],id:string,stageId:string|null){
 let stageName:string|null=null;
 if(method==='EVENT'){
  if(!stageId||s.eventPickup?.stageId!==stageId||s.eventPickup.warehouseId!==id)throw conflict('Выдача на этом этапе недоступна.');
  const [stage]=await tx.$queryRaw<{name:string}[]>`SELECT g.name FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId"
   WHERE g.id=${stageId} AND g."isDeleted"=false AND g.status='PUBLISHED'
   AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g`;
  if(!stage)throw conflict('Выдача на этом этапе недоступна.');
  stageName=stage.name;
 }
 const [warehouse]=await tx.$queryRaw<{name:string}[]>`SELECT name FROM "MarketWarehouse" WHERE id=${id} AND "isActive"=true FOR SHARE`;
 if(!warehouse)throw conflict('Точка получения недоступна.');
 return {warehouseLabel:warehouse.name,locationLabel:stageName??warehouse.name};
}
async function ownedOrderLock(tx:Tx,id:string,owner?:string){
 const rows=owner===undefined?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${id} FOR UPDATE`
  :await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${id} AND "ownerId"=${owner} FOR UPDATE`;
 if(!rows.length)throw hidden();
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id},select:orderSelect});
}

function checkReservation(order:Order){
 if(!order.lines.length||order.lines.reduce((sum,line)=>sum+line.subtotalMinor,0)!==order.goodsMinor||
   order.totalMinor!==order.goodsMinor+order.feeMinor||order.currency!==marketCurrency)throw conflict('Снимок заказа требует сверки.');
 for(const line of order.lines){
  const [stock]=line.stockLinks;
  if(!stock||line.stockLinks.length!==1||stock.kind!=='RESERVE'||stock.movement.kind!=='RESERVE'||
   stock.movement.inventoryId!==line.inventoryId||stock.movement.reservedDelta!==line.quantity||stock.movement.onHandDelta!==0||
   line.priceMinor*line.quantity!==line.subtotalMinor)throw conflict('Резерв требует сверки.');
 }
}
async function releaseStock(tx:Tx,order:Order,state:'CANCELLED'|'EXPIRED',now:Date,actorId?:string){
 if(order.state!=='HELD')throw conflict('Этот резерв закрыт.');
 checkReservation(order);
 for(const line of [...order.lines].sort((a,b)=>a.inventory.skuId<b.inventory.skuId?-1:1)){
  const [stock]=await tx.$queryRaw<Counts[]>`UPDATE "MarketInventory" SET reserved=reserved-${line.quantity},
   "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${line.inventoryId}
   AND "warehouseId"=${order.warehouseId} AND reserved>=${line.quantity} AND "onHand">=reserved
   RETURNING id,"skuId","onHand",reserved`;
  if(!stock)throw conflict('Резерв требует сверки. Операция не проведена.');
  const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actorId,kind:'RELEASE',
   reason:(state==='EXPIRED'?'Срок коммерческого резерва истёк: ':'Коммерческий резерв отменён: ')+order.id,
   reservedDelta:-line.quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved},select:{id:true}});
  await tx.marketCommercialStockLink.create({data:{lineId:line.id,kind:'RELEASE',movementId:movement.id}});
 }
 await tx.marketCommercialOrder.update({where:{id:order.id},data:{state,closedAt:now}});
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id},select:orderSelect});
}

async function lockCommercialSkus(tx:Tx,skuIds:readonly string[]){
 const ids=[...new Set(skuIds)].sort();
 if(!ids.length)throw conflict('В заказе нет товара.');
 const sources=await tx.marketSku.findMany({where:{id:{in:ids}},select:{id:true,productId:true}});
 if(sources.length!==ids.length)throw conflict('Один из вариантов больше недоступен. Обновите корзину.');
 const productIds=[...new Set(sources.map(sku=>sku.productId))].sort();
 const products=await tx.$queryRaw<{id:string}[]>(Prisma.sql`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(productIds)}) ORDER BY id FOR SHARE`);
 const skus=await tx.$queryRaw<{id:string}[]>(Prisma.sql`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`);
 if(products.length!==productIds.length||skus.length!==ids.length)throw conflict('Один из вариантов больше недоступен. Обновите корзину.');
 return ids;
}
async function assertStockBeforeCharge(tx:Tx,order:Order){
 checkReservation(order);
 const stocks=await tx.$queryRaw<Counts[]>(Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory"
  WHERE id IN (${Prisma.join(order.lines.map(line=>line.inventoryId))}) AND "warehouseId"=${order.warehouseId} ORDER BY "skuId" FOR SHARE`);
 const byId=new Map(stocks.map(row=>[row.id,row]));
 if(order.lines.some(line=>{const stock=byId.get(line.inventoryId);return !stock||stock.reserved<line.quantity||stock.onHand<stock.reserved;}))
  throw conflict('Резерв требует сверки. Оплата не начата.');
}
async function closeProvenNotSent(tx:Tx,order:Order,now:Date,reason:string,actorId?:string){
 const a=order.paymentIntent;
 if(!a||a.state!=='AWAITING_EVIDENCE'||a.providerId||a.observedAt)throw conflict('Оплата требует сверки.');
 await releaseStock(tx,order,order.expiresAt<=now?'EXPIRED':'CANCELLED',now,actorId);
 await tx.marketCommercialPaymentIntent.update({where:{id:a.id},data:{state:'NOT_SENT',dispatchState:'NOT_SENT',notSentAt:now,lastOutcome:'NOT_SENT',lastReason:reason}});
 await tx.auditLog.create({data:{userId:actorId,action:'MARKET_COMMERCIAL_PAYMENT_NOT_SENT',entity:'MarketCommercialPaymentIntent',entityId:a.id,
  metadata:{orderId:order.id,reason}}});
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id},select:orderSelect});
}

/**
 * Dormant commercial stock/payment core. Intentionally NOT registered in MarketModule
 * or exposed through a controller before the real provider/fiscal/delivery coordinator
 * and release admission are implemented. Only explicit internal calls may pass a request to the reviewed provider adapter.
 */
@Injectable()
export class MarketCommercialOrderService{
 private expiryPass:{cutoff:Date;after:{id:string;expiresAt:Date}}|null=null;
 private sweeping=false;
 constructor(private readonly db:PrismaService,private readonly delivery?:CommercialDeliveryDraftPort,
  private readonly fiscal?:CommercialFiscalAdmissionPort){}
 private async fiscalAdmission(tx:Tx,ids:readonly string[],feeMinor:number){
  if(!this.fiscal)throw new ServiceUnavailableException('Коммерческие фискальные настройки не подтверждены.');
  const input=await this.fiscal.load(tx,ids,feeMinor),revision=commercialFiscalRevision(input,ids,feeMinor);
  return {input,revision};
 }
 private async orderFiscalAdmission(tx:Tx,order:Order){
  const ids=await lockCommercialSkus(tx,order.lines.map(line=>line.inventory.skuId));
  return this.fiscalAdmission(tx,ids,order.feeMinor);
 }

 private deliveryPort(){if(!this.delivery)throw new ServiceUnavailableException('Подтверждённая доставка недоступна.');return this.delivery;}
 private async paymentReceivingScope(tx:Tx,actor:Actor,storefront:Awaited<ReturnType<typeof settings>>,order:Order){
  if(order.receivingMethod==='COURIER'){
   if(!order.deliveryQuoteId||!order.deliveryQuoteExpiresAt||order.expiresAt>order.deliveryQuoteExpiresAt)throw conflict('Подтвердите действующую доставку.');
   await this.deliveryPort().requireReservedDelivery(tx,actor,order.id);
  }
  await receivingScope(tx,storefront,order.receivingMethod,order.warehouseId,order.stageId);
 }
 async reserve(actor:Actor,input:CommercialReserveInput){
  newSale();
  const request=planned(input);
  return this.db.$transaction(async tx=>{
   // Same order as delivery/warehouse/catalog writers: settings → buyer → draft
   // → stage/warehouse → sorted product → sorted SKU/shipping → sorted inventory.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   await activeOwner(tx,actor);
   const prior=await tx.marketCommercialOrder.findUnique({where:{ownerId_requestKey:{ownerId:actor.sub,requestKey:request.key}},select:orderSelect});
   if(prior){
    if(prior.requestDigest!==request.digest)throw conflict('Этот номер уже использован для другой корзины.');
    return prior;
   }
   const storefront=await settings(tx);
   const claim=request.receivingMethod==='COURIER'
    ?checkedClaim(await this.deliveryPort().claimForReserve(tx,actor,{draftId:request.draftId,quoteId:request.quoteId,quotedTotalMinor:request.quotedTotalMinor}),request)
    :null;
   const intent=request.receivingMethod==='COURIER'
    ?{...request,warehouseId:claim!.warehouseId,stageId:null,...commercialBasketDetails(claim!.items)}
    :request;
   const scope=await receivingScope(tx,storefront,intent.receivingMethod,intent.warehouseId,intent.stageId);
   const location={...scope,...(claim?{locationLabel:claim.locationLabel}:{})};
   const ids=await lockCommercialSkus(tx,intent.basket.map(line=>line.skuId));
   const fresh=await tx.marketSku.findMany({where:{id:{in:ids}},select:{id:true,code:true,variant:true,color:true,size:true,priceMinor:true,
    currency:true,isActive:true,product:{select:{title:true,isActive:true,coverUpload:{select:{targetId:true}},
     colorMedia:{select:{colorKey:true,photoUpload:{select:{targetId:true}}}}}}}});
   const bySku=new Map(fresh.map(row=>[row.id,row]));
   for(const id of ids){
    const row=bySku.get(id),pair=intent.attributes.get(id);
    if(!row||row.priceMinor!==intent.prices.get(id)||((row.color!==null||row.size!==null)&&!pair))
     throw conflict('Цена или вариант изменились. Обновите корзину.');
    if(pair)assertExpectedSkuAttributes(row,pair);
   }
   const snapshot=orderPriceSnapshot(intent.basket,fresh.map(row=>({id:row.id,sku:row.code,title:row.product.title,
    variant:frozenSkuVariant(row),priceMinor:row.priceMinor,currency:row.currency,active:row.isActive&&row.product.isActive})));
   const fee=claim?.feeMinor??0,total=snapshot.totalMinor+fee;
   if(total!==request.quotedTotalMinor||(claim&&(snapshot.totalMinor!==claim.goodsMinor||total!==claim.totalMinor)))
    throw conflict('Цена или доставка изменились. Обновите корзину.');
   // Approval is checked while holding the same product/SKU locks used by
   // documentary marking/VAT writers, before any quantity ledger mutation.
   await this.fiscalAdmission(tx,ids,fee);
   const stocks=await tx.$queryRaw<Counts[]>(Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory"
    WHERE "warehouseId"=${intent.warehouseId} AND "skuId" IN (${Prisma.join(ids)}) ORDER BY "skuId" FOR UPDATE`);
   const byStock=new Map(stocks.map(row=>[row.skuId,row]));
   if(intent.basket.some(line=>!byStock.has(line.skuId)||availableUnits(byStock.get(line.skuId)!)<line.quantity))
    throw conflict('Доступного остатка не хватает. Обновите корзину.');
   const now=await clock(tx),expiry=new Date(Math.min(now.getTime()+storefront.reserveMinutes*60_000,claim?.expiresAt.getTime()??Number.POSITIVE_INFINITY));
   if(expiry<=now)throw conflict('Срок расчёта доставки истёк. Подтвердите новый расчёт.');
   const order=await tx.marketCommercialOrder.create({data:{ownerId:actor.sub,warehouseId:intent.warehouseId,...location,
    receivingMethod:intent.receivingMethod,stageId:intent.stageId,requestKey:intent.key,requestDigest:intent.digest,
    currency:marketCurrency,goodsMinor:snapshot.totalMinor,feeMinor:fee,totalMinor:total,
    deliveryQuoteId:claim?.quoteId??null,deliveryQuoteExpiresAt:claim?.expiresAt??null,
    createdAt:now,expiresAt:expiry,
    lines:{create:snapshot.lines.map(({skuId,sku,...fields})=>{
     const row=bySku.get(skuId)!,photo=row.color?row.product.colorMedia.find(m=>m.colorKey===normalizedSkuOption(row.color!))?.photoUpload?.targetId:undefined;
     return {...fields,skuCode:sku,inventoryId:byStock.get(skuId)!.id,color:row.color,size:row.size,photoAssetId:photo??row.product.coverUpload?.targetId??null};
    })}},select:orderSelect});
   for(const line of order.lines){
    const [stock]=await tx.$queryRaw<Counts[]>`UPDATE "MarketInventory" SET reserved=reserved+${line.quantity},
     "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${line.inventoryId}
     AND "warehouseId"=${order.warehouseId} AND "onHand"-reserved>=${line.quantity}
     RETURNING id,"skuId","onHand",reserved`;
    if(!stock)throw conflict('Доступного остатка не хватает. Обновите корзину.');
    const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'RESERVE',
     reason:'Коммерческий резерв: '+order.id,reservedDelta:line.quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved},select:{id:true}});
    await tx.marketCommercialStockLink.create({data:{lineId:line.id,kind:'RESERVE',movementId:movement.id}});
   }
   if(claim)await this.deliveryPort().bindReserved(tx,actor,claim,order.id);
   return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id},select:orderSelect});
  },trx);
 }
 // PREPARED is provably untouched. No POST permission leaves this method.
 async preparePayment(actor:Actor,orderId:string,input:{requestKey:string}){
  onlineCommercial();
  if(!input||!Object.hasOwn(input,'requestKey')||!uuid(input.requestKey)||Object.keys(input).length!==1)throw new BadRequestException('Некорректное намерение платежа.');
  const requestKey=input.requestKey.toLowerCase();
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   const owner=await activeOwner(tx,actor);
   const order=await ownedOrderLock(tx,marketKey(orderId),actor.sub),previous=order.paymentIntent;
   if(previous&&previous.requestKey!==requestKey)throw conflict('У заказа уже есть другое намерение оплаты.');
   // A historic retry after the sole claim or terminal close is a read, not
   // permission for another charge. Do not apply today's tax regime to it.
   if(previous&&previous.dispatchState!=='PREPARED'){
    openCommercialPayment(previous);
    return {prepared:false,order,intent:previous};
   }
   newSale();
   const storefront=await settings(tx);
   if(storefront.paymentProvider!=='YOOKASSA')throw conflict('Коммерческий провайдер не выбран.');
   await this.paymentReceivingScope(tx,actor,storefront,order);
   if(order.state!=='HELD')throw conflict('Срок резерва истёк.');
   const {input:approved,revision}=await this.orderFiscalAdmission(tx,order);
   await assertStockBeforeCharge(tx,order);
   const now=await clock(tx);
   if(order.expiresAt<=now)throw conflict('Срок резерва истёк.');
   if(previous){
    const saved=openCommercialPaymentBound(previous);
    const replay=buildCommercialPayment(order,previous.id,saved.intent.preparedAtMs,owner.email,{...approved,requestKey});
    if(saved.approvalRevision!==revision||saved.intent.digest!==replay.digest)
     throw conflict('Фискальные параметры или контакт изменились. Отмените резерв и оформите заказ заново.');
    return {prepared:false,order,intent:previous};
   }
   const operationId=randomUUID(),snapshot=buildCommercialPayment(order,operationId,now.getTime(),owner.email,{...approved,requestKey});
   const intent=await tx.marketCommercialPaymentIntent.create({data:{id:operationId,orderId:order.id,requestKey,
    shopId:snapshot.merchant.shopId,fiscalPolicyHash:fiscalPolicyDigest(snapshot,revision),snapshotDigest:snapshot.digest,snapshotCipher:sealCommercialPayment(snapshot,revision),
    amountMinor:order.totalMinor,currency:order.currency,createdAt:now}});
   return {prepared:true,order:{...order,paymentIntent:intent},intent};
  },trx);
 }
 // Owns the sole durable claim and the actual adapter call, outside the DB transaction.
 // A second call NEVER POSTs. Previously claimed intentions use reconciliation only.
 async dispatchPayment(actor:Actor,orderId:string,intentId:string,merchant:MerchantPort){
  onlineCommercial();
  const claimed=await this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   const owner=await activeOwner(tx,actor);
   const order=await ownedOrderLock(tx,marketKey(orderId),actor.sub),a=order.paymentIntent;
   if(!a||a.id!==intentId)throw hidden();
   if(a.dispatchState!=='PREPARED')return {dispatch:false as const,order};
   newSale();
   const storefront=await settings(tx);
   if(storefront.paymentProvider!=='YOOKASSA')throw conflict('Коммерческий провайдер не выбран.');
   await this.paymentReceivingScope(tx,actor,storefront,order);
   if(order.state!=='HELD')throw conflict('Срок резерва истёк.');
   const {input:approved,revision}=await this.orderFiscalAdmission(tx,order);
   await assertStockBeforeCharge(tx,order);
   const bound=openCommercialPaymentBound(a),snapshot=bound.intent,now=await clock(tx);
   assertCommercialSnapshotOrder(snapshot,order);
   if(order.expiresAt<=now)throw conflict('Срок резерва истёк.');
   const replay=buildCommercialPayment(order,a.id,snapshot.preparedAtMs,owner.email,{...approved,requestKey:a.requestKey});
   if(bound.approvalRevision!==revision||snapshot.digest!==replay.digest)
    throw conflict('Фискальные параметры или контакт изменились. Отмените резерв и оформите заказ заново.');
   const claimId=randomUUID();
   await tx.marketCommercialPaymentIntent.update({where:{id:a.id},data:{dispatchState:'CLAIMED',dispatchClaimId:claimId,claimedAt:now}});
   return {dispatch:true as const,snapshot,claimId};
  },trx);
  if(!claimed.dispatch)return {dispatched:false,order:claimed.order,confirmationUrl:null};
  let observation:LivePaymentObservation;
  try{observation=await merchant.dispatch(claimed.snapshot)}
  catch(error){
   if(error instanceof LiveYooKassaError&&error.code==='NOT_SENT'){
    // Current reviewed adapter throws NOT_SENT only before entering the POST path,
    // from this exact invocation. No other error, timeout, empty lookup or expired hold qualifies.
    const order=await this.db.$transaction(async tx=>{
     const fresh=await ownedOrderLock(tx,orderId),a=fresh.paymentIntent;
     if(!a||a.dispatchClaimId!==claimed.claimId||a.snapshotDigest!==claimed.snapshot.digest||a.dispatchState!=='CLAIMED')throw conflict('Оплата требует сверки.');
     return closeProvenNotSent(tx,fresh,await clock(tx),'ADAPTER_PRE_POST_NOT_SENT',actor.sub);
    },trx);
    return {dispatched:false,order,confirmationUrl:null};
   }
   // Unexpected transport/runtime error remains claimed. No second POST, no synthetic proof.
   observation={state:'UNKNOWN',providerId:null,reason:'NETWORK',confirmationUrl:null,observedAtMs:Date.now()};
  }
  const order=await this.applyAdapterObservation(claimed.snapshot,observation);
  return {dispatched:true,order,confirmationUrl:observation.state==='PENDING'&&!order.paymentIntent?.reviewAt?observation.confirmationUrl:null};
 }
 // Back-office worker, not a buyer-controlled provider locator. Reconcile only the exact frozen intent.
 async reconcilePayment(orderId:string,intentId:string,merchant:MerchantPort){
  onlineCommercial();
  const initial=await this.db.marketCommercialOrder.findUnique({where:{id:marketKey(orderId)},select:orderSelect});
  const a=initial?.paymentIntent;
  if(!initial||!a||a.id!==intentId)throw hidden();
  if(a.dispatchState!=='CLAIMED')return {order:initial,confirmationUrl:null};
  // Give the bounded first dispatch time to return its definitive pre-POST
  // NOT_SENT or locator. A crashed claim remains visible and becomes GET-only.
  const now=await this.db.$transaction(clock,trx);
  if(!a.observedAt&&a.claimedAt&&a.claimedAt.getTime()+60_000>now.getTime())return {order:initial,confirmationUrl:null};
  const snapshot=openCommercialPayment(a);assertCommercialSnapshotOrder(snapshot,initial);
  const observation=a.providerId?await merchant.readPayment(snapshot,a.providerId):await merchant.recoverPayment(snapshot);
  const order=await this.applyAdapterObservation(snapshot,observation);
  return {order,confirmationUrl:observation.state==='PENDING'&&!order.paymentIntent?.reviewAt?observation.confirmationUrl:null};
 }
 // Only direct return values from the reviewed live adapter enter this private projection.
 private async applyAdapterObservation(snapshot:LivePaymentIntent,observation:LivePaymentObservation){
  try{return await this.db.$transaction(async tx=>{
   const order=await ownedOrderLock(tx,snapshot.orderId),intent=order.paymentIntent;
   if(!intent||intent.id!==snapshot.operationId||intent.snapshotDigest!==snapshot.digest||intent.shopId!==snapshot.merchant.shopId||
    intent.amountMinor!==snapshot.totalMinor||intent.currency!==snapshot.currency||intent.dispatchState!=='CLAIMED')throw hidden();
   assertCommercialSnapshotOrder(snapshot,order);
   const now=await clock(tx);validateCommercialObservation(snapshot,observation,now.getTime());
   const review=async(reason:string,paid=false)=>{
    // Never overwrite the original terminal evidence with a contradictory terminal claim.
    const a=await tx.marketCommercialPaymentIntent.update({where:{id:intent.id},data:{reviewAt:intent.reviewAt??now,reviewReason:reason,
     ...(intent.state==='AWAITING_EVIDENCE'&&paid&&observation.providerId?{state:'VERIFIED_PAID',providerId:intent.providerId??observation.providerId,
      observedAt:new Date(observation.observedAtMs)}:{}),
     ...(!intent.providerId&&observation.providerId?{providerId:observation.providerId,observedAt:new Date(observation.observedAtMs)}:{}),
     lastOutcome:observation.state}});
    return {...order,paymentIntent:a};
   };
   if(intent.providerId&&observation.providerId&&intent.providerId!==observation.providerId)return review('PROVIDER_BINDING_CONFLICT');
   const projected=observation.state==='SUCCEEDED'||observation.state==='LATE_SUCCESS'?'VERIFIED_PAID':observation.state==='CANCELED'?'VERIFIED_UNPAID':'AWAITING_EVIDENCE';
   if(intent.reviewAt){
    if(intent.state==='AWAITING_EVIDENCE'&&projected==='VERIFIED_PAID')return review(intent.reviewReason??'PROVIDER_REVIEW',true);
    return order;
   }
   if(intent.state!=='AWAITING_EVIDENCE'){
    if(observation.state==='REVIEW'||observation.state==='LATE_SUCCESS'||(projected!=='AWAITING_EVIDENCE'&&projected!==intent.state))return review('CONTRADICTORY_TERMINAL_READ');
    return order; // stale nonterminal read cannot reverse the committed final state
   }
   if(order.state!=='HELD')return review('ORDER_NOT_HELD',projected==='VERIFIED_PAID');
   if(observation.state==='REVIEW'||observation.state==='LATE_SUCCESS'){
    // Review (including a genuine late capture) keeps the reserve. Never treats money as ready-to-issue.
    return review(observation.state==='LATE_SUCCESS'?'LATE_SUCCESS':'PROVIDER_REVIEW',projected==='VERIFIED_PAID');
   }
   if(intent.observedAt&&intent.observedAt.getTime()>observation.observedAtMs&&projected==='AWAITING_EVIDENCE')return order;
   if(projected==='VERIFIED_UNPAID')await releaseStock(tx,order,'CANCELLED',now);
   else if(projected==='VERIFIED_PAID'){
    try{checkReservation(order)}catch(error){
     if(!(error instanceof ConflictException))throw error;
     return review('PAID_STOCK_REVIEW',true);
    }
    await tx.marketCommercialOrder.update({where:{id:order.id},data:{state:'FUNDS_CONFIRMED',paidAt:now}});
   }
   await tx.marketCommercialPaymentIntent.update({where:{id:intent.id},data:{providerId:observation.providerId??intent.providerId,
    state:projected,observedAt:new Date(observation.observedAtMs),lastOutcome:observation.state,
    lastReason:observation.state==='UNKNOWN'?observation.reason:null}});
   return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id},select:orderSelect});
  },trx)}catch(error){
   // A global provider id collision rolls back all stock and terminal changes.
   if((error as {code?:string})?.code==='P2002')throw conflict('Идентификатор платежа уже связан с другим заказом. Требуется сверка.');
   throw error;
  }
 }
 // Bounded internal query for reconciliation and visible unresolved holds. No POST authority is granted here.
 async unresolvedPayments(limit=25,afterId?:string){
  onlineCommercial();
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new BadRequestException('Некорректный размер проверки.');
  const rows=await this.db.marketCommercialPaymentIntent.findMany({where:{dispatchState:'CLAIMED',
   OR:[{state:'AWAITING_EVIDENCE'},{reviewAt:{not:null}}],
   ...(afterId?{id:{gt:marketKey(afterId)}}:{})},orderBy:{id:'asc'},take:limit,
   select:{id:true,orderId:true,claimedAt:true,providerId:true,lastOutcome:true,lastReason:true,reviewAt:true,reviewReason:true,order:{select:{expiresAt:true}}}});
  return {items:rows,next:rows.length===limit?rows[rows.length-1].id:null};
 }
 async cancel(actor:Actor,orderId:string){
  onlineCommercial();
  return this.db.$transaction(async tx=>{
   await activeOwner(tx,actor);
   const order=await ownedOrderLock(tx,marketKey(orderId),actor.sub);
   if(order.state!=='HELD')return order;
   if(order.paymentIntent&&order.paymentIntent.dispatchState!=='PREPARED')throw conflict('Начата оплата. Сначала подтвердите её состояние.');
   const now=await clock(tx);
   if(order.paymentIntent)return closeProvenNotSent(tx,order,now,'UNCLAIMED_CANCEL',actor.sub);
   return releaseStock(tx,order,order.expiresAt<=now?'EXPIRED':'CANCELLED',now,actor.sub);
  },trx);
 }
 async expireDue(limit=25){
  onlineCommercial();
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new BadRequestException('Некорректный размер проверки.');
  const result={released:0,skipped:0,needsReview:[] as string[]};
  if(this.sweeping)return result;
  this.sweeping=true;
  try{
   // Freeze and page each pass. A broken oldest reserve cannot starve the
   // expiry of every later order; it will be retried on the next pass.
   const load=(cutoff:Date,after?:{id:string;expiresAt:Date})=>this.db.$queryRaw<{id:string;expiresAt:Date}[]>(Prisma.sql`
    SELECT o.id,o."expiresAt" FROM "MarketCommercialOrder" o WHERE o.state='HELD'
    AND o."expiresAt"<=${cutoff} AND NOT EXISTS(SELECT 1 FROM "MarketCommercialPaymentIntent" i WHERE i."orderId"=o.id AND i."dispatchState"<>'PREPARED')
    ${after?Prisma.sql`AND (o."expiresAt",o.id)>(${after.expiresAt},${after.id})`:Prisma.empty}
    ORDER BY o."expiresAt",o.id LIMIT ${limit}`);
   let cutoff=this.expiryPass?.cutoff??await this.db.$transaction(clock,trx);
   let due=await load(cutoff,this.expiryPass?.after);
   if(!due.length&&this.expiryPass){cutoff=await this.db.$transaction(clock,trx);due=await load(cutoff);}
   this.expiryPass=due.length===limit?{cutoff,after:due[due.length-1]}:null;
   for(const {id} of due){
    try{
     const expired=await this.db.$transaction(async tx=>{
      const order=await ownedOrderLock(tx,id),now=await clock(tx);
      if(order.state!=='HELD'||order.expiresAt>now||(order.paymentIntent&&order.paymentIntent.dispatchState!=='PREPARED'))return false;
      if(order.paymentIntent)await closeProvenNotSent(tx,order,now,'UNCLAIMED_EXPIRY');
      else await releaseStock(tx,order,'EXPIRED',now);
      return true;
     },trx);
     if(expired)result.released++;else result.skipped++;
    }catch{result.needsReview.push(id)}
   }
   return result;
  }finally{this.sweeping=false}
 }
}
