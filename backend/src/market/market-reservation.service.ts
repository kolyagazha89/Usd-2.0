import {russianStageWhere} from '../common/sporting-scope';
import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {getMarketStorefront,lockMarketStorefront,pickupStageStatus,requireMarketStorefrontOpen} from './market-storefront-policy';
import {BadRequestException,ConflictException,Injectable,Logger,NotFoundException,ServiceUnavailableException,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {makeSandboxQuote,marketSandboxEnabled,sandboxDestinations,sandboxStageAvailable,type SandboxDestination} from './market-sandbox-policy';
import {receivingIntent,type MarketReceivingMethod} from './market-receiving-intent';
import {assertExpectedSkuAttributes,expectedSkuAttributes,frozenSkuVariant} from './market-sku-attributes';
import {maxUnitPriceMinor,normalizeMarketBasket,orderPriceSnapshot,reservationCloseState} from './market-stock-policy';

type Actor=AuthenticatedRequest['user'];
type Counts={onHand:number;reserved:number};
const pageSize=20;
const expiryBatchSize=25;
type DuePosition={expiresAt:Date;id:string};
const linesSelect={id:true,skuCode:true,title:true,variant:true,priceMinor:true,quantity:true,issuedQuantity:true,subtotalMinor:true} as const;
const orderSelect={providerTestAttempt:{select:{id:true}},paidCancellation:{select:{approval:{select:{totalMinor:true}},createdAt:true}},id:true,state:true,currency:true,totalMinor:true,createdAt:true,expiresAt:true,closedAt:true,receivingMethod:true,receivingStageId:true,
 sandboxIssue:{select:{issuedAt:true}},shipment:{select:{deliveredAt:true}},warehouse:{select:{id:true,name:true,pickupNote:true}},lines:{select:linesSelect,orderBy:{skuCode:'asc' as const}},
 checkout:{select:{method:true,locationLabel:true,goodsMinor:true,feeMinor:true,totalMinor:true,currency:true,
  events:{where:{outcome:'APPROVED'},orderBy:[{createdAt:'asc'},{id:'asc'}],take:1,select:{totalMinor:true,currency:true,createdAt:true}},
 }},
} satisfies Prisma.MarketOrderSelect;
type Order=Prisma.MarketOrderGetPayload<{select:typeof orderSelect}>;

export function marketPilotEnabled(db:Pick<PrismaService,'siteSettings'>){
 return siteFeatureEnabled(db,'marketPilot');
}
export async function requireMarketPilot(db:Pick<PrismaService,'siteSettings'>){
 if(!await marketPilotEnabled(db))throw new NotFoundException('USD Market пока недоступен');
}
export function marketKey(value:unknown){
 if(typeof value!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(value))throw new NotFoundException('Запись магазина недоступна');
 return value;
}
export function marketPage(raw?:string){
 if(raw!==undefined&&(typeof raw!=='string'||!/^(0|[1-9]\d?)$/.test(raw)))throw new BadRequestException('Некорректная страница магазина');
 return Number(raw??0);
}
function receipt({providerTestAttempt,paidCancellation,sandboxIssue,shipment,checkout,receivingMethod,receivingStageId,...order}:Order){
 const intent=receivingIntent(receivingMethod,receivingStageId)??{
  receivingMethod:null,receivingStageId:null,receivingNeedsReview:true as const,
 };
 const event=checkout?.events[0];
 const wasPaid=order.state==='TEST_PAID'||Boolean(paidCancellation);
 const testPayment=wasPaid&&checkout&&event&&
  checkout.goodsMinor===order.totalMinor&&checkout.feeMinor>=0&&checkout.goodsMinor+checkout.feeMinor===checkout.totalMinor&&
  checkout.totalMinor===event.totalMinor&&checkout.currency===event.currency&&checkout.currency===order.currency?{
   method:checkout.method,locationLabel:checkout.locationLabel,goodsMinor:checkout.goodsMinor,feeMinor:checkout.feeMinor,
   totalMinor:event.totalMinor,currency:event.currency,approvedAt:event.createdAt,
  }:null;
 return {...order,...intent,providerAttemptExists:Boolean(providerTestAttempt),issuedAt:sandboxIssue?.issuedAt??null,deliveredAt:shipment?.deliveredAt??null,
  paidCancellation:paidCancellation?{createdAt:paidCancellation.createdAt,totalMinor:paidCancellation.approval.totalMinor}:null,payment:wasPaid?'SIMULATED' as const:'TEST_DISABLED' as const,testPayment};
}
type ReserveInput={warehouseId:string;requestKey:string;items:unknown;quotedTotalMinor:number;receivingMethod?:MarketReceivingMethod;receivingStageId?:string;
 receivingDestination?:SandboxDestination;expectedReceivingTotalMinor?:number};
type ReceivingOption={warehouseId:string;method:MarketReceivingMethod;stageId?:string;label:string};
const reservationDisabled=()=>new NotFoundException({
 statusCode:404,error:'Not Found',code:'MARKET_RESERVATION_DISABLED',message:'USD Market пока недоступен',
});
const receivingUnavailable=(message:string)=>new ConflictException({code:'MARKET_RECEIVING_UNAVAILABLE',message});
const deliveryChanged=()=>new ConflictException({
 statusCode:409,code:'MARKET_DELIVERY_QUOTE_CHANGED',message:'Сумма изменилась. Проверьте цены и выберите доставку заново.',
});
function confirmedDelivery(input:ReserveInput,method:MarketReceivingMethod|null){
 const {receivingDestination:destination,expectedReceivingTotalMinor:total}=input;
 if(destination===undefined&&total===undefined)return null; // Earlier clients still choose a destination after holding goods.
 if(method!=='COURIER'||typeof destination!=='string'||!Object.hasOwn(sandboxDestinations,destination)||
  typeof total!=='number'||!Number.isSafeInteger(total)||total<1||total>100_100_000){
  throw new BadRequestException('Укажите направление и итог тестовой доставки.');
 }
 const prices=new Map<string,number>();
 // The basket has already validated each row and normalized its SKU IDs.
 for(const row of input.items as {skuId:string;expectedPriceMinor?:number}[]){
  const unit=row.expectedPriceMinor,previous=prices.get(row.skuId);
  if(typeof unit!=='number'||!Number.isSafeInteger(unit)||unit<1||unit>maxUnitPriceMinor||(previous!==undefined&&previous!==unit)){
   throw new BadRequestException('Проверьте цены товаров перед тестовой доставкой.');
  }
  prices.set(row.skuId,unit);
 }
 return {destination,total,prices};
}
function requestedBasket(value:unknown){
 if(typeof value!=='string'||value.length>4000)throw new BadRequestException('Проверьте корзину');
 return normalizeMarketBasket(value.split(',').map(line=>{
  const [skuId,quantity,extra]=line.split(':');
  return {skuId,quantity:extra===undefined&&/^[1-9][0-9]?$/.test(quantity)?Number(quantity):NaN};
 }));
}

@Injectable()
export class MarketReservationService implements OnModuleInit,OnModuleDestroy{
 private readonly logger=new Logger(MarketReservationService.name);
 private timer:ReturnType<typeof setInterval>|null=null;
 private sweeping=false;
 private expiryPass:{cutoff:Date;after:DuePosition}|null=null;

 constructor(private readonly db:PrismaService){}

 onModuleInit(){
  if(process.env.NODE_ENV==='test'||process.env.USD_VENUE_LAN_MODE==='true')return;
  this.timer=setInterval(()=>{void this.expireDue().catch(()=>this.logger.warn('Synthetic market expiry will retry'))},60_000);
  this.timer.unref?.();
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}

 async receivingOptions(rawBasket:unknown){
  await requireMarketPilot(this.db);
  const basket=requestedBasket(rawBasket);
  const storefront=await getMarketStorefront(this.db);
  requireMarketStorefrontOpen(storefront);
  const sandbox=marketSandboxEnabled(), event=storefront.eventPickup;
  const [warehouses,stage]=await Promise.all([
   this.db.marketWarehouse.findMany({where:{isActive:true,inventory:{some:{skuId:basket[0].skuId}}},
    orderBy:[{name:'asc'},{id:'asc'}],select:{id:true,name:true,inventory:{
     where:{skuId:{in:basket.map(item=>item.skuId)},sku:{isActive:true,product:{isActive:true}}},
     select:{skuId:true,onHand:true,reserved:true,sku:{select:{priceMinor:true,currency:true}}},
    }}}),
   event&&sandboxStageAvailable(event.stageId)?this.db.stage.findFirst({where:{id:event.stageId,...russianStageWhere(),isDeleted:false,status:{in:[...pickupStageStatus]}},
    select:{id:true,name:true}}):null,
  ]);
  const options:ReceivingOption[]=[];
  let deliveryWarehouse:typeof warehouses[number]|undefined;
  for(const warehouse of warehouses){
   const available=new Map(warehouse.inventory.map(row=>[row.skuId,row.onHand-row.reserved]));
   if(!basket.every(item=>(available.get(item.skuId)??0)>=item.quantity))continue;
   options.push({method:'PICKUP',warehouseId:warehouse.id,label:warehouse.name});
   if(sandbox){
    options.push({method:'COURIER',warehouseId:warehouse.id,label:warehouse.name});
    deliveryWarehouse??=warehouse;
   }
   if(stage&&event?.warehouseId===warehouse.id)options.push({method:'EVENT',warehouseId:warehouse.id,stageId:stage.id,label:stage.name});
  }
  if(!deliveryWarehouse)return {options};
  const snapshot=orderPriceSnapshot(basket,deliveryWarehouse.inventory.map(({skuId,sku})=>({
   id:skuId,sku:skuId,title:'',variant:'',active:true,priceMinor:sku.priceMinor,currency:sku.currency,
  })));
  const source={goodsMinor:snapshot.totalMinor,warehouse:deliveryWarehouse,event:null};
  const choices=(Object.keys(sandboxDestinations) as SandboxDestination[]).map(destination=>{
   const quote=makeSandboxQuote(source,'COURIER',destination);
   return {destination,label:quote.locationLabel,feeMinor:quote.feeMinor,totalMinor:quote.totalMinor};
  });
  return {options,delivery:{warehouseId:deliveryWarehouse.id,currency:snapshot.currency,goodsMinor:snapshot.totalMinor,
   lines:snapshot.lines.map(({skuId,priceMinor})=>({skuId,priceMinor})),choices}};
 }

 async reserve(actor:Actor,input:ReserveInput){
  if(process.env.USD_VENUE_LAN_MODE==='true')throw reservationDisabled();
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   // Read both admin switches under the same settings lock. Unlike a pause,
   // full disable also blocks lookup of a possibly committed earlier attempt.
   if(!await marketPilotEnabled(tx))throw reservationDisabled();
   const warehouseId=marketKey(input.warehouseId),basket=normalizeMarketBasket(input.items);
   // Serializes replay for this account, without blocking buyers with different carts/accounts.
   const account=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=TRUE FOR UPDATE`;
   if(!account.length)throw new NotFoundException('Аккаунт недоступен');
   const existing=await tx.marketOrder.findUnique({where:{userId_requestKey:{userId:actor.sub,requestKey:input.requestKey}},select:orderSelect});
   if(existing)return receipt(existing);
   requireMarketStorefrontOpen(storefront);
   // Some non-UTC pg sessions interpret the adapter's UTC-naive bind as local time.
   // Do not store an already-expired (or overlong) hold. Keep prior idempotency receipts readable.
   if(!await marketConnectionUsesUtc(tx))throw new ServiceUnavailableException({
    code:'MARKET_RESERVATION_CLOCK_UNAVAILABLE',message:'Резерв временно недоступен: подключению склада требуется UTC.',
   });
   const intent=receivingIntent(input.receivingMethod,input.receivingStageId);
   if(!intent)throw new BadRequestException('Проверьте выбранный способ получения. Укажите этап только для получения на соревновании.');
   const {receivingMethod,receivingStageId}=intent;
   const delivery=confirmedDelivery(input,receivingMethod);
   // Settings (advisory lock) → buyer → stage → warehouse → sorted SKU → sorted inventory.
   // Stage and warehouse edits update separate rows; these SHARE locks also
   // serialize non-key changes (cancellation, visibility and activation).
   if(receivingMethod==='EVENT'){
    const pickup=storefront.eventPickup;
    if(!sandboxStageAvailable(receivingStageId)||pickup?.stageId!==receivingStageId||pickup.warehouseId!==warehouseId||
     !(await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId" WHERE g.id=${receivingStageId} AND g."isDeleted"=FALSE AND g.status='PUBLISHED' AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g`).length)
     throw receivingUnavailable('На этом этапе больше нельзя получить заказ. Выберите другой способ получения.');
   }else if(receivingMethod==='COURIER'&&!marketSandboxEnabled()){
    throw receivingUnavailable('Тестовая доставка недоступна. Выберите другой способ получения.');
   }
   const warehouse=await tx.$queryRaw<{id:string;name:string}[]>`SELECT id,name FROM "MarketWarehouse" WHERE id=${warehouseId} AND "isActive"=TRUE FOR SHARE`;
   if(!warehouse.length)throw receivingUnavailable('Эта точка получения больше недоступна. Выберите другую.');
   const expected=expectedSkuAttributes(input.items);
   if(expected.size){
    const ids=basket.filter(item=>expected.has(item.skuId)).map(item=>item.skuId);
    // Serialize exact pair validation with non-key SKU edits before inventory writes.
    const exact=await tx.$queryRaw<{id:string;color:string|null;size:string|null}[]>(Prisma.sql`
     SELECT id,color,size FROM "MarketSku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE
    `);
    const exactById=new Map(exact.map(row=>[row.id,row]));
    for(const [id,pair] of expected)assertExpectedSkuAttributes(exactById.get(id),pair);
   }
   const inventory=await tx.marketInventory.findMany({where:{warehouseId,skuId:{in:basket.map(item=>item.skuId)}},select:{
    id:true,skuId:true,sku:{select:{id:true,code:true,variant:true,color:true,size:true,priceMinor:true,currency:true,isActive:true,
     product:{select:{title:true,isActive:true}}}},
   }});
   const bySku=new Map(inventory.map(row=>[row.skuId,row]));
   const snapshot=orderPriceSnapshot(basket,inventory.map(row=>({id:row.skuId,sku:row.sku.code,title:row.sku.product.title,
    variant:frozenSkuVariant(row.sku),priceMinor:row.sku.priceMinor,currency:row.sku.currency,active:row.sku.isActive&&row.sku.product.isActive})));
   const quote=delivery?makeSandboxQuote({goodsMinor:snapshot.totalMinor,warehouse:warehouse[0],event:null},'COURIER',delivery.destination):null;
   if(delivery&&(quote?.totalMinor!==delivery.total||snapshot.totalMinor!==input.quotedTotalMinor||
    snapshot.lines.some(line=>delivery.prices.get(line.skuId)!==line.priceMinor)))throw deliveryChanged();
   if(snapshot.totalMinor!==input.quotedTotalMinor)throw new ConflictException('Цена изменилась. Добавьте товар в корзину заново.');
   const {reserveMinutes}=storefront;
   const order=await tx.marketOrder.create({data:{warehouseId,userId:actor.sub,requestKey:input.requestKey,state:'HELD',receivingMethod,receivingStageId,
    currency:snapshot.currency,totalMinor:snapshot.totalMinor,expiresAt:new Date(Date.now()+reserveMinutes*60_000),
    ...(quote?{checkout:{create:quote}}:{}),
    lines:{create:snapshot.lines.map(({skuId,sku,...fields})=>({...fields,skuCode:sku,inventoryId:bySku.get(skuId)!.id}))},
   },select:{id:true}});
   // normalizeMarketBasket already sorted the SKU IDs; all reservations take
   // row locks in that order. Roll back order, stock and ledger on any error.
   for(const line of snapshot.lines){
    const {id:inventoryId,sku}=bySku.get(line.skuId)!;
    const updated=await tx.$queryRaw<Counts[]>`
     UPDATE "MarketInventory" inventory SET reserved=inventory.reserved+${line.quantity},"updatedAt"=CURRENT_TIMESTAMP
     WHERE inventory.id=${inventoryId} AND inventory."warehouseId"=${warehouseId}
      AND inventory."onHand"-inventory.reserved>=${line.quantity}
      AND EXISTS(SELECT 1 FROM "MarketSku" sku JOIN "MarketProduct" product ON product.id=sku."productId"
       WHERE sku.id=inventory."skuId" AND sku."isActive"=TRUE AND product."isActive"=TRUE
        AND sku."priceMinor"=${line.priceMinor} AND sku.currency=${snapshot.currency}
        AND sku.color IS NOT DISTINCT FROM ${sku.color??null}::text
        AND sku.size IS NOT DISTINCT FROM ${sku.size??null}::text)
     RETURNING "onHand",reserved
    `;
    const current=updated[0];
    if(!current)throw new ConflictException('Остаток или цена изменились. Обновите корзину.');
    await tx.marketStockMovement.create({data:{inventoryId,orderId:order.id,actorUserId:actor.sub,kind:'RESERVE',reason:'Тестовый резерв',
     reservedDelta:line.quantity,onHandAfter:current.onHand,reservedAfter:current.reserved},select:{id:true}});
   }
   return receipt(await tx.marketOrder.findUniqueOrThrow({where:{id:order.id},select:orderSelect}));
  },{timeout:20_000});
 }

 async list(actor:Actor,page?:string){
  if(!await marketPilotEnabled(this.db))return {enabled:false,items:[],hasMore:false};
  const position=marketPage(page);
  const items=await this.db.marketOrder.findMany({where:{userId:actor.sub},select:orderSelect,
   orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1});
  return {enabled:true,items:items.slice(0,pageSize).map(receipt),hasMore:items.length>pageSize&&position<99};
 }

 async detail(actor:Actor,id:string){
  await requireMarketPilot(this.db);
  const order=await this.db.marketOrder.findFirst({where:{id:marketKey(id),userId:actor.sub},select:orderSelect});
  if(!order)throw new NotFoundException('Заказ не найден');
  return receipt(order);
 }

 async cancel(actor:Actor,id:string){
  await requireMarketPilot(this.db);
  return this.close(marketKey(id),'CANCEL',actor);
 }

 private async close(id:string,reason:'CANCEL'|'TIMEOUT',actor?:Actor){
  return this.db.$transaction(async tx=>{
   // Explicit cancellation and test-provider dispatch share the order lock. A stale UI
   // cannot release the hold between admission and the one authorized provider POST.
   if(actor)await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${actor.sub} FOR UPDATE`;
   else await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`;
   const order=await tx.marketOrder.findFirst({where:{id,...(actor?{userId:actor.sub}:{})},
    select:{state:true,expiresAt:true,providerTestAttempt:{select:{state:true}},lines:{select:{inventoryId:true,quantity:true,inventory:{select:{skuId:true}}},
     orderBy:{inventory:{skuId:'asc'}}}}});
   if(!order){
    if(actor)throw new NotFoundException('Заказ не найден');
    return null;
   }
   if(order.state==='HELD'&&order.providerTestAttempt&&order.providerTestAttempt.state!=='CANCELED'){
    if(actor)throw new ConflictException('Платёж уже начат. Сначала сверьте его статус.');
    return null; // Provider may already have accepted funds; only explicit reconciliation can release.
   }
   const now=new Date(),state=reservationCloseState(order.state,order.expiresAt,now,reason);
   if(state){
    const closed=await tx.marketOrder.updateMany({where:{id,state:'HELD'},data:{state,closedAt:now}});
    if(closed.count>0)for(const line of [...order.lines].sort((a,b)=>a.inventory.skuId<b.inventory.skuId?-1:a.inventory.skuId>b.inventory.skuId?1:0)){
     const rows=await tx.$queryRaw<Counts[]>`
      UPDATE "MarketInventory" SET reserved=reserved-${line.quantity},"updatedAt"=CURRENT_TIMESTAMP
      WHERE id=${line.inventoryId} AND reserved>=${line.quantity}
      RETURNING "onHand",reserved
     `;
     const current=rows[0];
     if(!current)throw new ConflictException('Резерв требует сверки. Операция не проведена.');
     await tx.marketStockMovement.create({data:{inventoryId:line.inventoryId,orderId:id,actorUserId:actor?.sub,
      kind:'RELEASE',reason:state==='EXPIRED'?'Срок тестового резерва истёк':'Тестовый резерв отменён',
      reservedDelta:-line.quantity,onHandAfter:current.onHand,reservedAfter:current.reserved},select:{id:true}});
    }
   }
   return actor?receipt(await tx.marketOrder.findUniqueOrThrow({where:{id},select:orderSelect})):null;
  },{timeout:20_000});
 }

 async expireDue(){
  if(this.sweeping||process.env.USD_VENUE_LAN_MODE==='true')return;
  this.sweeping=true;
  try{
   // Freeze each pass so continuous arrivals cannot postpone retries forever. The keyset
   // doesn't depend on the last row still being HELD. No suspect order is modified here.
   const load=(cutoff:Date,after?:DuePosition)=>this.db.marketOrder.findMany({where:{state:'HELD',expiresAt:{lte:cutoff},
    AND:[{OR:[{providerTestAttempt:{is:null}},{providerTestAttempt:{is:{state:'CANCELED'}}}]},
     ...(after?[{OR:[{expiresAt:{gt:after.expiresAt}},{expiresAt:after.expiresAt,id:{gt:after.id}}]}]:[])]},
    select:{id:true,expiresAt:true},orderBy:[{expiresAt:'asc'},{id:'asc'}],take:expiryBatchSize});
   let cutoff=this.expiryPass?.cutoff??new Date();
   let due=await load(cutoff,this.expiryPass?.after);
   if(!due.length&&this.expiryPass){cutoff=new Date();due=await load(cutoff)}
   // At most one page of per-order transactions per tick, including after a wrap.
   // Failed closes roll back as before and are retried on the next pass.
   this.expiryPass=due.length===expiryBatchSize?{cutoff,after:due[due.length-1]}:null;
   for(const order of due){
    try{await this.close(order.id,'TIMEOUT')}catch{this.logger.warn('Synthetic reserve needs inventory reconciliation')}
   }
  }finally{this.sweeping=false}
 }
}
