import {acceptedCdekForCheckout} from '../delivery/accepted-delivery';
import {sandboxPickupEvent} from '../market-sandbox-event';
import {ConflictException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../../prisma/prisma.service';
import {Prisma,type MarketProviderTestAttempt} from '../../generated/prisma/client';
import {marketPilotEnabled,requireMarketPilot} from '../market-reservation.service';
import {providerTestEnabled,providerTestReceivingMatches,testReturnOrigin} from './provider-test.policy';
import {getMarketStorefront,lockMarketStorefront,requireMarketStorefrontOpen} from '../market-storefront-policy';
import {snapshot,requestFor,verifyRead,providerId,type Quote} from './contract.mjs';
import {testShop,fiscalLines,confirmationLink,type TestConfig} from './sandbox-provider.mjs';

type Attempt=MarketProviderTestAttempt;
const quoteSource={id:true,state:true,currency:true,totalMinor:true,warehouseId:true,receivingMethod:true,receivingStageId:true,warehouse:{select:{isActive:true}},checkout:{include:{events:{select:{id:true},take:1}}},lines:{select:{quantity:true,priceMinor:true,subtotalMinor:true,inventory:{select:{skuId:true}}}}} as const;
function orderQuote(order:Prisma.MarketOrderGetPayload<{select:typeof quoteSource}>,expiryMs:bigint){
 if(order.lines.some(l=>l.priceMinor*l.quantity!==l.subtotalMinor)||!order.checkout)throw conflict('Состав заказа изменился');
 return snapshot({...order,expiresAt:Number(expiryMs),lines:order.lines.map(l=>({skuId:l.inventory.skuId,qty:l.quantity,unitMinor:l.priceMinor}))},order.checkout);
}
const hidden=()=>new NotFoundException('Тестовая оплата не найдена');
const conflict=(message:string)=>new ConflictException(message);
function guard(){if(!providerTestEnabled())throw hidden();}
function config():TestConfig{const returnOrigin=testReturnOrigin();if(!returnOrigin)throw new ServiceUnavailableException('Адрес возврата тестового магазина не настроен');return {returnOrigin,shopId:process.env.USD_YK_TEST_SHOP_ID??'',key:process.env.USD_YK_TEST_SECRET??'',tax:Number(process.env.USD_YK_TEST_TAX_SYSTEM),vat:Number(process.env.USD_YK_TEST_VAT),email:process.env.USD_YK_TEST_RECEIPT_EMAIL??''};}
const policy=(cfg:TestConfig)=>({tax:cfg.tax,vat:cfg.vat,email:cfg.email,returnOrigin:cfg.returnOrigin,wire:1});
function samePolicy(a:Attempt,cfg:TestConfig){const p=a.fiscalPolicy as ReturnType<typeof policy>;return a.shopId===cfg.shopId&&p?.wire===1&&p.tax===cfg.tax&&p.vat===cfg.vat&&p.email===cfg.email&&p.returnOrigin===cfg.returnOrigin;}
function view(a:Attempt,url:string|null=null){return {test:true,orderId:a.orderId,version:a.quoteVersion,state:a.state,fiscalState:a.fiscalState,...(process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED==='true'&&a.state==='SUCCEEDED'&&a.fiscalState==='REGISTERED'?{fulfillmentAvailable:true}:{}),...(a.state==='PENDING'&&url?{confirmationUrl:url}:{})};}
async function attested(cfg:TestConfig){try{const shop=testShop(cfg);await shop.attest();return shop;}catch{throw new ServiceUnavailableException('Тестовый магазин или касса недоступны');}}
@Injectable()
export class MarketProviderTestService{
 constructor(private readonly db:PrismaService){}
 private async owned(ownerId:string,orderId:string){const a=await this.db.marketProviderTestAttempt.findFirst({where:{orderId,ownerId,order:{userId:ownerId}}});if(!a)throw hidden();return a;}
 async availability(ownerId:string,orderId:string){
  guard();return this.db.$transaction(async tx=>{
   const o=await tx.marketOrder.findFirst({where:{id:orderId,userId:ownerId},select:{...quoteSource,providerTestAttempt:{select:{ownerId:true}}}});
   if(!o)throw hidden();if(o.providerTestAttempt?.ownerId===ownerId)return {available:false,existing:true};
   const no={available:false,existing:false};if(!o.checkout||!providerTestReceivingMatches(o,o.checkout)||o.checkout.events.length||o.state!=='HELD'||!o.warehouse.isActive||!await marketPilotEnabled(tx))return no;
   const storefront=await getMarketStorefront(tx);if(storefront.storefrontPaused||storefront.paymentProvider!=='YOOKASSA')return no;
   const [c]=await tx.$queryRaw<{eligible:boolean;expiryMs:bigint}[]>`SELECT "expiresAt">clock_timestamp() AS eligible,(extract(epoch from "expiresAt")*1000)::bigint AS "expiryMs" FROM "MarketOrder" WHERE id=${orderId}`;
   if(!c?.eligible)return no;
   if(o.checkout.method==='EVENT'&&(await sandboxPickupEvent(tx,storefront,o.warehouseId,'provider-preview'))?.id!==o.checkout.eventId)return no;
   const requiresCdek=o.checkout.method==='COURIER'&&(o.checkout.destination==='CDEK'||process.env.USD_CDEK_ORDER_PREVIEW==='true');
   const accepted=requiresCdek?await acceptedCdekForCheckout(tx,ownerId,orderId,o.checkout):null;
   if(requiresCdek&&!accepted)return no;
   const expiry=accepted?BigInt(Math.min(Number(c.expiryMs),Date.parse(accepted.expiresAt))):c.expiryMs;
   try{const cfg=config();testShop(cfg);fiscalLines(orderQuote(o,expiry),cfg);}catch{return no;} // Local shape only. Never make a bank request on render.
   return {available:true,existing:false};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async status(ownerId:string,orderId:string){guard();return view(await this.owned(ownerId,orderId));}
 async start(ownerId:string,orderId:string,version:number,requestKey:string){
  guard();const cfg=config();
  // Don't talk to the provider when the requested order isn't the caller's. New requests are revalidated under the order lock.
  const pre=await this.db.marketOrder.findFirst({where:{id:orderId,userId:ownerId},select:{id:true,receivingMethod:true,receivingStageId:true,checkout:{select:{method:true,eventId:true}}}});if(!pre)throw hidden();
  const prior=await this.db.marketProviderTestAttempt.findUnique({where:{orderId}});if(prior){if(prior.ownerId!==ownerId)throw hidden();if(prior.requestKey!==requestKey||prior.quoteVersion!==version)throw conflict('Для заказа уже есть попытка оплаты');return view(prior);}
  if(!providerTestReceivingMatches(pre,pre.checkout))throw conflict('Способ получения не соответствует резерву. Выберите его заново.');
  if(pre.checkout?.method==='EVENT'||pre.checkout?.method==='COURIER'){
   const check=await this.availability(ownerId,orderId);
   if(!check.available&&!check.existing)throw conflict('Способ получения недоступен. Проверьте этап или расчёт доставки.');
  }
  const shop=await attested(cfg);
  const prepared=await this.db.$transaction(async tx=>{
   const storefront=await lockMarketStorefront(tx);await requireMarketPilot(tx);requireMarketStorefrontOpen(storefront);
   if(storefront.paymentProvider!=='YOOKASSA')throw conflict('Тестовый провайдер не выбран');
   await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${orderId} AND "userId"=${ownerId} FOR UPDATE`;
   const order=await tx.marketOrder.findFirst({where:{id:orderId,userId:ownerId},select:quoteSource});
   if(!order)throw hidden();const old=await tx.marketProviderTestAttempt.findUnique({where:{orderId}});
   if(old){if(old.requestKey!==requestKey||old.quoteVersion!==version||old.ownerId!==ownerId)throw conflict('Для заказа уже есть попытка оплаты');return {a:old,dispatch:false};}
   const plan=order.checkout;if(!plan||plan.version!==version||plan.events.length||order.state!=='HELD'||!order.warehouse.isActive)throw conflict('Подтвердите действующий неоплаченный резерв и способ получения');
   if(!providerTestReceivingMatches(order,plan))throw conflict('Способ получения не соответствует резерву. Выберите его заново.');
   if(plan.method==='EVENT'&&(await sandboxPickupEvent(tx,storefront,order.warehouseId,'provider-write'))?.id!==plan.eventId)throw conflict('Тестовая выдача на этапе недоступна. Выберите другой способ.');
   const requiresCdek=plan.method==='COURIER'&&(plan.destination==='CDEK'||process.env.USD_CDEK_ORDER_PREVIEW==='true');
   const accepted=requiresCdek?await acceptedCdekForCheckout(tx,ownerId,orderId,plan,process.env,true):null;
   if(requiresCdek&&!accepted)throw conflict('Сначала подтвердите актуальный расчёт СДЭК.');
   const [clock]=await tx.$queryRaw<{expiryMs:bigint;nowMs:bigint}[]>`SELECT (extract(epoch from "expiresAt")*1000)::bigint AS "expiryMs",(extract(epoch from clock_timestamp())*1000)::bigint AS "nowMs" FROM "MarketOrder" WHERE id=${orderId}`;
   if(!clock||clock.expiryMs<=clock.nowMs)throw conflict('Срок резерва истёк');
   const expiry=accepted?BigInt(Math.min(Number(clock.expiryMs),Date.parse(accepted.expiresAt))):clock.expiryMs;
   if(expiry<=clock.nowMs)throw conflict('Расчёт доставки истёк');
   const q=orderQuote(order,expiry);
   shop.forQuote(q); // validate all receipt items before recording a dispatch.
   try{const a=await tx.marketProviderTestAttempt.create({data:{id:randomUUID(),orderId,ownerId,requestKey,checkoutId:plan.id,quoteVersion:version,shopId:cfg.shopId,quote:q as unknown as Prisma.InputJsonValue,fiscalPolicy:policy(cfg)}});return {a,dispatch:true};}
   catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw conflict('Ключ уже использован для другого заказа');throw e;}
  });
  const {a}=prepared;if(!prepared.dispatch)return view(a);
  // Only the transaction that created the immutable attempt may dispatch. A crash or uncertain reply switches to GET-only recovery.
  let hint:string;try{const q=a.quote as unknown as Quote;const response=await shop.forQuote(q).exchange(requestFor({kind:'payment',key:a.id},q));hint=providerId(response?.id);}catch{return view(a);}
  return this.observe(a,cfg,shop,hint);
 }
 async reconcile(ownerId:string,orderId:string){guard();const a=await this.owned(ownerId,orderId),cfg=config();if(!samePolicy(a,cfg))throw conflict('Настройки тестового магазина изменились');const shop=await attested(cfg);
  let hint=a.providerId;if(!hint){try{const [c]=await this.db.$queryRaw<{ms:bigint}[]>`SELECT (extract(epoch from "createdAt")*1000)::bigint AS ms FROM "MarketProviderTestAttempt" WHERE id=${a.id}`;hint=await shop.findPayment(a.orderId,a.id,Number(c.ms));}catch{throw new ServiceUnavailableException('Не удалось однозначно сверить попытку оплаты');}}if(!hint)return view(a);
  return this.observe(a,cfg,shop,hint);
 }
 private async observe(a:Attempt,cfg:TestConfig,shop:Awaited<ReturnType<typeof attested>>,id:string){
  const q=a.quote as unknown as Quote;let state:string,url:string|null=null,fiscal:string='UNVERIFIED';
  try{const object=await shop.exchange({method:'GET',path:'/v3/payments/'+providerId(id)});state=verifyRead({key:a.id,kind:'payment',provider_id:id},q,a.shopId,object);url=confirmationLink(object);}
  catch{throw new ServiceUnavailableException('Платёж не подтверждён проверкой провайдера');}
  let projectedFiscal='UNVERIFIED';
  if(state==='SUCCEEDED')try{
   const views=await shop.paymentFiscalViews(id,q);fiscal=views.initial;projectedFiscal=views.projected;
  }catch{fiscal=projectedFiscal='AWAITING';}
  const updated=await this.db.$transaction(async tx=>{
   const [clock]=await tx.$queryRaw<{expiryMs:bigint;nowMs:bigint}[]>`SELECT (extract(epoch from "expiresAt")*1000)::bigint AS "expiryMs",(extract(epoch from clock_timestamp())*1000)::bigint AS "nowMs" FROM "MarketOrder" WHERE id=${a.orderId} FOR UPDATE`;
   await tx.$queryRaw`SELECT id FROM "MarketProviderTestAttempt" WHERE id=${a.id} FOR UPDATE`;
   const fresh=await tx.marketProviderTestAttempt.findUniqueOrThrow({where:{id:a.id},include:{fulfillment:{select:{event:{select:{id:true,requestKey:true,checkoutId:true,outcome:true,totalMinor:true,currency:true}}}},refund:true,order:{select:{state:true,userId:true,expiresAt:true,paidCancellation:{select:{approvalId:true,requestKey:true}},checkout:{select:{id:true,version:true}}}}}});
   if(fresh.providerId&&fresh.providerId!==id)throw conflict('Идентификатор платёжной операции отличается');
   const o=fresh.order;if(o.userId!==a.ownerId)throw hidden();
   const settled=['SUCCEEDED','LATE_SUCCESS','CANCELED','REVIEW'].includes(fresh.state);
   if(settled&&state==='PENDING')return fresh; // A delayed earlier GET must not move terminal evidence backwards.
   if(fresh.state==='REVIEW'||settled&&((fresh.state==='CANCELED')!==(state==='CANCELED')))state='REVIEW';
   else if(state==='SUCCEEDED'){
    const event=fresh.fulfillment?.event;
    const refund=fresh.refund,cancel=o.paidCancellation;
    const refunded=o.state==='CANCELLED'&&cancel&&refund&&event&&cancel.approvalId===event.id&&cancel.requestKey===refund.id&&refund.state==='SUCCEEDED'&&refund.fiscalState==='REGISTERED'&&!!refund.providerId&&!!refund.receiptId&&refund.shopId===fresh.shopId&&refund.paymentId===fresh.providerId&&refund.totalMinor===q.totalMinor;
    const projected=(o.state==='TEST_PAID'||refunded)&&event?.requestKey===fresh.id&&event.checkoutId===fresh.checkoutId&&event.outcome==='APPROVED'&&event.totalMinor===q.totalMinor&&event.currency===q.currency;
    // The fulfillment and issue can commit while the provider request is in flight.
    // Once projected, re-verify the prepayment on its own, not the number of handover receipts.
    if(projected&&fresh.fiscalState==='REGISTERED')fiscal=projectedFiscal;
    if(o.checkout?.id!==fresh.checkoutId||o.checkout.version!==fresh.quoteVersion||o.state!=='HELD'&&!projected)state='REVIEW';
    else if(fresh.state==='LATE_SUCCESS'||fresh.state!=='SUCCEEDED'&&Math.min(Number(clock.expiryMs),q.expiresAt)<=Number(clock.nowMs))state='LATE_SUCCESS';
   }
   if(fresh.fiscalState==='REVIEW'||fresh.fiscalState==='REGISTERED'&&['UNVERIFIED','AWAITING'].includes(fiscal))fiscal=fresh.fiscalState;
   return tx.marketProviderTestAttempt.update({where:{id:a.id},data:{state,fiscalState:fiscal,providerId:id}});
  });
  return view(updated,url);
 }
}
