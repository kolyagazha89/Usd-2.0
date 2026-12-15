import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {BadRequestException,ConflictException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {normalizeMarketBasket,orderPriceSnapshot,reservationCloseState} from './market-stock-policy';

type Actor=AuthenticatedRequest['user'];
type Counts={onHand:number;reserved:number};
const pageSize=20;
const linesSelect={id:true,skuCode:true,title:true,variant:true,priceMinor:true,quantity:true,issuedQuantity:true,subtotalMinor:true} as const;
const orderSelect={id:true,state:true,currency:true,totalMinor:true,createdAt:true,expiresAt:true,closedAt:true,
 commercialPayments:{where:{state:{not:'CANCELED'}},take:1,select:{id:true}},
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
function receipt({sandboxIssue,shipment,checkout,commercialPayments,...order}:Order){
 const event=checkout?.events[0];
 const testPayment=order.state==='TEST_PAID'&&checkout&&event&&
  checkout.goodsMinor===order.totalMinor&&checkout.feeMinor>=0&&checkout.goodsMinor+checkout.feeMinor===checkout.totalMinor&&
  checkout.totalMinor===event.totalMinor&&checkout.currency===event.currency&&checkout.currency===order.currency?{
   method:checkout.method,locationLabel:checkout.locationLabel,goodsMinor:checkout.goodsMinor,feeMinor:checkout.feeMinor,
   totalMinor:event.totalMinor,currency:event.currency,approvedAt:event.createdAt,
  }:null;
 return {...order,issuedAt:sandboxIssue?.issuedAt??null,deliveredAt:shipment?.deliveredAt??null,
  payment:commercialPayments?.length?'REVIEW_REQUIRED' as const:order.state==='TEST_PAID'?'SIMULATED' as const:'TEST_DISABLED' as const,testPayment};
}
type ReserveInput={warehouseId:string;requestKey:string;items:unknown;quotedTotalMinor:number};

@Injectable()
export class MarketReservationService implements OnModuleInit,OnModuleDestroy{
 private readonly logger=new Logger(MarketReservationService.name);
 private timer:ReturnType<typeof setInterval>|null=null;
 private sweeping=false;

 constructor(private readonly db:PrismaService){}

 onModuleInit(){
  if(process.env.NODE_ENV==='test'||process.env.USD_VENUE_LAN_MODE==='true')return;
  this.timer=setInterval(()=>{void this.expireDue().catch(()=>this.logger.warn('Synthetic market expiry will retry'))},60_000);
  this.timer.unref?.();
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}

 async reserve(actor:Actor,input:ReserveInput){
  await requireMarketPilot(this.db);
  const warehouseId=marketKey(input.warehouseId),basket=normalizeMarketBasket(input.items);
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   // Serializes replay for this account, without blocking buyers with different carts/accounts.
   const account=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=TRUE FOR UPDATE`;
   if(!account.length)throw new NotFoundException('Аккаунт недоступен');
   const existing=await tx.marketOrder.findUnique({where:{userId_requestKey:{userId:actor.sub,requestKey:input.requestKey}},select:orderSelect});
   if(existing)return receipt(existing);
   requireMarketStorefrontOpen(storefront);
   const warehouse=await tx.marketWarehouse.findFirst({where:{id:warehouseId,isActive:true},select:{id:true}});
   if(!warehouse)throw new NotFoundException('Точка получения недоступна');
   const inventory=await tx.marketInventory.findMany({where:{warehouseId,skuId:{in:basket.map(item=>item.skuId)}},select:{
    id:true,skuId:true,sku:{select:{id:true,code:true,variant:true,priceMinor:true,currency:true,isActive:true,
     product:{select:{title:true,isActive:true}}}},
   }});
   const bySku=new Map(inventory.map(row=>[row.skuId,row]));
   const snapshot=orderPriceSnapshot(basket,inventory.map(row=>({id:row.skuId,sku:row.sku.code,title:row.sku.product.title,
    variant:row.sku.variant,priceMinor:row.sku.priceMinor,currency:row.sku.currency,active:row.sku.isActive&&row.sku.product.isActive})));
   if(snapshot.totalMinor!==input.quotedTotalMinor)throw new ConflictException('Цена изменилась. Добавьте товар в корзину заново.');
   const {reserveMinutes}=storefront;
   const order=await tx.marketOrder.create({data:{warehouseId,userId:actor.sub,requestKey:input.requestKey,state:'HELD',
    currency:snapshot.currency,totalMinor:snapshot.totalMinor,expiresAt:new Date(Date.now()+reserveMinutes*60_000),
    lines:{create:snapshot.lines.map(({skuId,sku,...fields})=>({...fields,skuCode:sku,inventoryId:bySku.get(skuId)!.id}))},
   },select:{id:true}});
   // normalizeMarketBasket already sorted the SKU IDs; all reservations take
   // row locks in that order. Roll back order, stock and ledger on any error.
   for(const line of snapshot.lines){
    const inventoryId=bySku.get(line.skuId)!.id;
    const updated=await tx.$queryRaw<Counts[]>`
     UPDATE "MarketInventory" inventory SET reserved=inventory.reserved+${line.quantity},"updatedAt"=CURRENT_TIMESTAMP
     WHERE inventory.id=${inventoryId} AND inventory."warehouseId"=${warehouseId}
      AND inventory."onHand"-inventory.reserved>=${line.quantity}
      AND EXISTS(SELECT 1 FROM "MarketSku" sku JOIN "MarketProduct" product ON product.id=sku."productId"
       WHERE sku.id=inventory."skuId" AND sku."isActive"=TRUE AND product."isActive"=TRUE
        AND sku."priceMinor"=${line.priceMinor} AND sku.currency=${snapshot.currency})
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
   await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${id} AND (${actor?.sub??null}::text IS NULL OR "userId"=${actor?.sub??null}) FOR UPDATE`;
   const order=await tx.marketOrder.findFirst({where:{id,...(actor?{userId:actor.sub}:{})},
    select:{state:true,expiresAt:true,commercialPayments:{where:{state:{not:'CANCELED'}},take:1,select:{id:true}},
     lines:{select:{inventoryId:true,quantity:true,inventory:{select:{skuId:true}}},
     orderBy:{inventory:{skuId:'asc'}}}}});
   if(!order){
    if(actor)throw new NotFoundException('Заказ не найден');
    return null;
   }
   if(order.commercialPayments?.length){
    if(actor)throw new ConflictException('По заказу есть платёж на сверке. Не оплачивайте его повторно.');
    return null;
   }
   const now=new Date(),state=reservationCloseState(order.state,order.expiresAt,now,reason);
   if(state){
    const closed=await tx.marketOrder.updateMany({where:{id,state:'HELD',commercialPayments:{none:{state:{not:'CANCELED'}}}},data:{state,closedAt:now}});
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
   const due=await this.db.marketOrder.findMany({where:{state:'HELD',expiresAt:{lte:new Date()},
    commercialPayments:{none:{state:{not:'CANCELED'}}}},
    select:{id:true},orderBy:{expiresAt:'asc'},take:25});
   for(const order of due){
    try{await this.close(order.id,'TIMEOUT')}catch{this.logger.warn('Synthetic reserve needs inventory reconciliation')}
   }
  }finally{this.sweeping=false}
 }
}
