import {hasDeliveryPreviewConfirmation,requireNoDeliveryPreviewConfirmation} from './market-delivery-preview-choice';
import {getMarketStorefront,marketEventPickups,readMarketEventStage,pickupStageStatus,type MarketStorefront,lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey} from './market-reservation.service';
import type {MarketSandboxPayDto,MarketSandboxPlanDto} from './market-sandbox.dto';
import {makeSandboxQuote,marketSandboxEnabled,sandboxPaymentDecision,type SandboxDestination} from './market-sandbox-policy';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const selectPlan={
 id:true,version:true,method:true,warehouseId:true,eventId:true,destination:true,locationLabel:true,goodsMinor:true,
 feeMinor:true,totalMinor:true,currency:true,
} as const;
const selectEvent={id:true,outcome:true,totalMinor:true,currency:true,createdAt:true} as const;
const selectOrder={id:true,userId:true,state:true,expiresAt:true,totalMinor:true,currency:true,
 warehouse:{select:{id:true,name:true,isActive:true}},checkout:{select:selectPlan},deliveryPreview:{select:{snapshot:true}},
} as const;

export function requireMarketSandbox(){
 if(!marketSandboxEnabled())throw new NotFoundException('Симуляция оплаты недоступна');
}
@Injectable()
export class MarketSandboxService{
 constructor(private readonly db:PrismaService){}

 private async testEvents(tx:Db,storefront:MarketStorefront,warehouseId:string){
  const configured=marketEventPickups(storefront).filter(pickup=>pickup.warehouseId===warehouseId);
  if(configured.length)return (await Promise.all(configured.map(pickup=>readMarketEventStage(tx,pickup.stageId)))).filter(event=>event!==null);
  // Only legacy fixtures without any saved pickup configuration may use the environment fallback.
  const fixtureId=storefront.eventPickups===undefined&&storefront.eventPickup===undefined
    ?process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:undefined;
  const event=fixtureId?await readMarketEventStage(tx,marketKey(fixtureId),true):null;
  return event?[event]:[];
 }

 private async testEvent(tx:Db,storefront:MarketStorefront,warehouseId:string,eventId?:string){
  if(storefront.eventPickups!==undefined&&!eventId)
   throw new ConflictException('Выберите конкретный этап выдачи.');
  const events=await this.testEvents(tx,storefront,warehouseId);
  const event=eventId===undefined?events[0]:events.find(row=>row.id===eventId);
  if(eventId&&!event)throw new ConflictException('Выдача на выбранном этапе недоступна.');
  return event??null;
 }

 async pickupSettingsOptions(){
  const [stages,warehouses]=await Promise.all([
   this.db.stage.findMany({where:{isDeleted:false,status:{in:[...pickupStageStatus]}},
    select:{id:true,name:true,city:true,date:true},orderBy:[{date:'desc'},{id:'desc'}],take:100}),
   this.db.marketWarehouse.findMany({where:{isActive:true},select:{id:true,name:true},orderBy:[{name:'asc'},{id:'asc'}],take:100}),
  ]);
  return {stages,warehouses};
 }

 private lock(tx:Db,actor:Actor,id:string){
  return tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${actor.sub} FOR UPDATE`;
 }

 private async order(tx:Db,actor:Actor,id:string){
  const order=await tx.marketOrder.findFirst({where:{id,userId:actor.sub},select:selectOrder});
  if(!order)throw new NotFoundException('Тестовый заказ не найден');
  return order;
 }

 private async hasProviderAttempt(tx:Db,orderId:string){
  return Boolean(await tx.marketCommercialPayment.findFirst({where:{orderId},select:{id:true}}));
 }

 async choices(actor:Actor,orderId:string){
  if(!marketSandboxEnabled())return {enabled:false,options:[],plan:null};
  const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   const order=await this.order(tx,actor,id);
   const storefront=await getMarketStorefront(tx);
   if(storefront.storefrontPaused||hasDeliveryPreviewConfirmation(order.deliveryPreview?.snapshot)||await this.hasProviderAttempt(tx,id))return {enabled:false,options:[],plan:null,state:order.state};
   const held=order.state==='HELD'&&order.warehouse.isActive!==false&&order.expiresAt.getTime()>Date.now();
   const source={goodsMinor:order.totalMinor,warehouse:order.warehouse,event:null};
   const events=held?await this.testEvents(tx,storefront,order.warehouse.id):[];
   const options=held?[
    makeSandboxQuote(source,'PICKUP'),
    ...events.map(event=>makeSandboxQuote({...source,event},'EVENT')),
    ...(['DEMO_CITY','DEMO_REGION'] as SandboxDestination[]).map(destination=>makeSandboxQuote(source,'COURIER',destination)),
   ]:[];
   return {enabled:true,options,plan:order.checkout,state:order.state};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async plan(actor:Actor,orderId:string,input:MarketSandboxPlanDto){
  requireMarketSandbox();const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   requireMarketStorefrontOpen(storefront);
   if(!(await this.lock(tx,actor,id)).length)throw new NotFoundException('Тестовый заказ не найден');
   const order=await this.order(tx,actor,id);
   requireNoDeliveryPreviewConfirmation(order.deliveryPreview?.snapshot);
   if(await this.hasProviderAttempt(tx,id))throw new ConflictException('Для заказа уже использован платёжный провайдер.');
   if(order.state!=='HELD'||order.expiresAt.getTime()<=Date.now()||order.warehouse.isActive===false){
    throw new ConflictException('Тестовый резерв истёк или больше недоступен');
   }
   const quote=makeSandboxQuote({goodsMinor:order.totalMinor,warehouse:order.warehouse,
    event:input.method==='EVENT'?await this.testEvent(tx,storefront,order.warehouse.id,input.expectedEventId):null},input.method,input.destination);
   if(quote.totalMinor!==input.expectedTotalMinor)throw new ConflictException('Тестовая сумма изменилась. Выберите способ получения заново.');
   if(input.expectedEventId!==undefined&&quote.eventId!==input.expectedEventId)
    throw new ConflictException('Этап выдачи изменился. Подтвердите новый способ получения.');
   const old=order.checkout;
   if(old&&old.method===quote.method&&old.destination===quote.destination&&old.totalMinor===quote.totalMinor&&old.eventId===quote.eventId)return old;
   return tx.marketSandboxCheckout.upsert({where:{orderId:id},create:{...quote,orderId:id},
    update:{...quote,version:{increment:1}},select:selectPlan});
  });
 }

 async simulate(actor:Actor,orderId:string,input:MarketSandboxPayDto){
  requireMarketSandbox();const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   if(!(await this.lock(tx,actor,id)).length)throw new NotFoundException('Тестовый заказ не найден');
   const order=await this.order(tx,actor,id);
   requireNoDeliveryPreviewConfirmation(order.deliveryPreview?.snapshot);
   if(await this.hasProviderAttempt(tx,id))throw new ConflictException('Для заказа уже использован платёжный провайдер.');
   const checkout=order.checkout;
   if(!checkout)throw new ConflictException('Сначала подтвердите получение и сумму');
   const eventKey={checkoutId:checkout.id,requestKey:input.requestKey};
   const existing=await tx.marketSandboxPaymentEvent.findUnique({where:{checkoutId_requestKey:eventKey},select:selectEvent});
   if(existing)return {...existing,simulation:true};
   requireMarketStorefrontOpen(storefront);
   if(checkout.version!==input.version||order.warehouse.isActive===false){
    throw new ConflictException('Условия тестового заказа изменились');
   }
   if(checkout.method==='EVENT'){
    if(!checkout.eventId)throw new ConflictException('Выберите этап выдачи заново.');
    await this.testEvent(tx,storefront,order.warehouse.id,checkout.eventId);
   }
   const now=new Date();
   const outcome=sandboxPaymentDecision({state:order.state,expiresAt:order.expiresAt,currency:checkout.currency,totalMinor:checkout.totalMinor},input,now);
   if(outcome==='APPROVED'){
    const update=await tx.marketOrder.updateMany({where:{id,userId:actor.sub,state:'HELD',expiresAt:{gt:now}},data:{state:'TEST_PAID'}});
    if(!update.count)throw new ConflictException('Тестовый резерв уже недоступен');
   }
   const event=await tx.marketSandboxPaymentEvent.create({data:{...eventKey,outcome,totalMinor:checkout.totalMinor,currency:checkout.currency},select:selectEvent});
   return {...event,simulation:true};
  });
 }
}
