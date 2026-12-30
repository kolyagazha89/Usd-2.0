import {russianStageWhere} from '../common/sporting-scope';
import {acceptedCdekForCheckout,CDEK_DESTINATION} from './delivery/accepted-delivery';
import {sandboxPickupEvent} from './market-sandbox-event';
import {providerTestEnabled} from './provider-sandbox/provider-test.policy';
import {getMarketStorefront,pickupStageStatus,lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPilotEnabled,requireMarketPilot} from './market-reservation.service';
import type {MarketSandboxPayDto,MarketSandboxPlanDto} from './market-sandbox.dto';
import {makeSandboxQuote,marketSandboxEnabled,sandboxStageAvailable,sandboxPaymentDecision,type SandboxDestination} from './market-sandbox-policy';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const selectPlan={
 id:true,version:true,method:true,warehouseId:true,eventId:true,destination:true,locationLabel:true,goodsMinor:true,
 feeMinor:true,totalMinor:true,currency:true,
} as const;
const selectEvent={id:true,outcome:true,totalMinor:true,currency:true,createdAt:true} as const;
const selectOrder={id:true,userId:true,state:true,expiresAt:true,totalMinor:true,currency:true,receivingMethod:true,
 warehouse:{select:{id:true,name:true,isActive:true}},checkout:{select:selectPlan},
} as const;

export function requireMarketSandbox(){
 if(!marketSandboxEnabled())throw new NotFoundException('Симуляция оплаты недоступна');
}
@Injectable()
export class MarketSandboxService{
 constructor(private readonly db:PrismaService){}

 async pickupSettingsOptions(){
  const [stages,warehouses]=await Promise.all([
   this.db.stage.findMany({where:{...russianStageWhere(),isDeleted:false,status:{in:[...pickupStageStatus]}},
    select:{id:true,name:true,city:true,date:true},orderBy:[{date:'desc'},{id:'desc'}],take:100}),
   this.db.marketWarehouse.findMany({where:{isActive:true},select:{id:true,name:true},orderBy:[{name:'asc'},{id:'asc'}],take:100}),
  ]);
  // A published stage is a valid CMS choice, not necessarily a sandbox handoff.
  return {stages:stages.map(stage=>({...stage,sandboxEligible:sandboxStageAvailable(stage.id)})),warehouses};
 }

 private lock(tx:Db,actor:Actor,id:string){
  return tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${actor.sub} FOR UPDATE`;
 }

 private async order(tx:Db,actor:Actor,id:string){
  const order=await tx.marketOrder.findFirst({where:{id,userId:actor.sub},select:selectOrder});
  if(!order)throw new NotFoundException('Тестовый заказ не найден');
  return order;
 }

 async choices(actor:Actor,orderId:string){
  if(!marketSandboxEnabled())return {enabled:false,options:[],plan:null};
  const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   if(!await marketPilotEnabled(tx))return {enabled:false,options:[],plan:null};
   const order=await this.order(tx,actor,id);
   const storefront=await getMarketStorefront(tx);
   const providerCapability=providerTestEnabled()?{providerTest:true as const}:{};
   const cdekEnabled=process.env.USD_CDEK_ORDER_PREVIEW==='true';
   const carrierCapability=cdekEnabled&&order.receivingMethod==='COURIER'?{deliveryTest:true as const}:{};
   if(storefront.storefrontPaused)return {enabled:false,options:[],plan:null,state:order.state,...providerCapability,...carrierCapability};
   const event=await sandboxPickupEvent(tx,storefront,order.warehouse.id,'simulation');
   const source={goodsMinor:order.totalMinor,warehouse:order.warehouse,event};
   const accepted=cdekEnabled&&order.checkout?.destination===CDEK_DESTINATION?await acceptedCdekForCheckout(tx,actor.sub,id,order.checkout):null;
   const options=order.state==='HELD'&&order.warehouse.isActive!==false&&order.expiresAt.getTime()>Date.now()?[
    makeSandboxQuote(source,'PICKUP'),
    ...(event?[makeSandboxQuote(source,'EVENT')]:[]),
    ...(cdekEnabled?(accepted?[accepted.plan]:[]):(['DEMO_CITY','DEMO_REGION'] as SandboxDestination[]).map(destination=>makeSandboxQuote(source,'COURIER',destination))),
   ]:[];
   return {enabled:true,options,plan:order.checkout,state:order.state,...providerCapability,...carrierCapability,...(accepted?{acceptedDelivery:accepted}:{})};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async plan(actor:Actor,orderId:string,input:MarketSandboxPlanDto){
  requireMarketSandbox();const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   await requireMarketPilot(tx);
   requireMarketStorefrontOpen(storefront);
   // An EVENT plan can be attached to a warehouse-only order. Identify the
   // buyer's warehouse, lock the actual stage before the order (as pickup
   // scope writers do), then re-read the buyer/order before persisting.
   const preflight=input.method==='EVENT'?await this.order(tx,actor,id):null;
   const event=preflight?await sandboxPickupEvent(tx,storefront,preflight.warehouse.id,'simulation-write'):null;
   if(!(await this.lock(tx,actor,id)).length)throw new NotFoundException('Тестовый заказ не найден');
   const order=await this.order(tx,actor,id);
   if(preflight&&order.warehouse.id!==preflight.warehouse.id)throw new ConflictException('Точка выдачи изменилась. Выберите способ получения заново.');
   if(order.state!=='HELD'||order.expiresAt.getTime()<=Date.now()||order.warehouse.isActive===false){
    throw new ConflictException('Тестовый резерв истёк или больше недоступен');
   }
   if(input.method==='COURIER'&&process.env.USD_CDEK_ORDER_PREVIEW==='true')throw new ConflictException('Сначала подтвердите актуальный расчёт СДЭК.');
   const quote=makeSandboxQuote({goodsMinor:order.totalMinor,warehouse:order.warehouse,
    event},input.method,input.destination);
   if(quote.totalMinor!==input.expectedTotalMinor)throw new ConflictException('Тестовая сумма изменилась. Выберите способ получения заново.');
   if(input.expectedEventId!==undefined&&quote.eventId!==input.expectedEventId)
    throw new ConflictException('Этап выдачи изменился. Подтвердите новый способ получения.');
   const old=order.checkout;
   if(old&&old.method===quote.method&&old.destination===quote.destination&&old.totalMinor===quote.totalMinor&&old.eventId===quote.eventId)return old;
   if(await tx.marketProviderTestAttempt.findUnique({where:{orderId:id},select:{id:true}}))throw new ConflictException('Уже начата оплата. Условия этого заказа зафиксированы.');
   return tx.marketSandboxCheckout.upsert({where:{orderId:id},create:{...quote,orderId:id},
    update:{...quote,version:{increment:1}},select:selectPlan});
  });
 }

 async simulate(actor:Actor,orderId:string,input:MarketSandboxPayDto){
  requireMarketSandbox();const id=marketKey(orderId);
  return this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);
   await requireMarketPilot(tx);
   if(!(await this.lock(tx,actor,id)).length)throw new NotFoundException('Тестовый заказ не найден');
   const order=await this.order(tx,actor,id);
   const checkout=order.checkout;
   if(!checkout)throw new ConflictException('Сначала подтвердите получение и сумму');
   const eventKey={checkoutId:checkout.id,requestKey:input.requestKey};
   const existing=await tx.marketSandboxPaymentEvent.findUnique({where:{checkoutId_requestKey:eventKey},select:selectEvent});
   if(existing)return {...existing,simulation:true};
   requireMarketStorefrontOpen(storefront);
   if(checkout.method==='COURIER'&&(checkout.destination===CDEK_DESTINATION||process.env.USD_CDEK_ORDER_PREVIEW==='true'))throw new ConflictException('Расчёт СДЭК нельзя оплатить внутренней симуляцией.');
   if(checkout.version!==input.version||order.warehouse.isActive===false){
    throw new ConflictException('Условия тестового заказа изменились');
   }
   if(checkout.method==='EVENT'&&(await sandboxPickupEvent(tx,storefront,order.warehouse.id,'simulation'))?.id!==checkout.eventId){
    throw new ConflictException('Тестовая выдача на этапе недоступна. Выберите другой способ.');
   }
   const now=new Date();
   if(await tx.marketProviderTestAttempt.findUnique({where:{orderId:id},select:{id:true}}))throw new ConflictException('Уже начата оплата. Симуляция для этого заказа недоступна.');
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
