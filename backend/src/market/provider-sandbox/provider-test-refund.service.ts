import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {PrismaService} from '../../prisma/prisma.service';
import type {MarketProviderTestAttempt,MarketProviderTestRefund,Prisma} from '../../generated/prisma/client';
import {marketKey} from '../market-reservation.service';
import {activeCancellationAdmin,assessCancellation,cancellationOrder,MarketPaidCancellationService} from '../market-paid-cancellation.service';
import {carrierRefundAdmission,verifyCdekRefundCancellation} from '../delivery/cdek-refund-proof';
import {providerTestEnabled,testReturnOrigin} from './provider-test.policy';
import {providerId,requestFor,verifyRead,type Quote} from './contract.mjs';
import {testShop,type TestConfig} from './sandbox-provider.mjs';

type Actor=AuthenticatedRequest['user'];
type Input={confirmed:boolean;reason:string;requestKey:string;expectedTotalMinor:number;version:number};
type Attempt=MarketProviderTestAttempt;
type Refund=MarketProviderTestRefund;
const hidden=()=>new NotFoundException('Тестовый возврат недоступен');
const changed=()=>new ConflictException('Состав заказа, платёж или подтверждение изменились. Возврат остановлен.');
const unavailable=()=>new ServiceUnavailableException('Ответ тестового магазина не подтверждён. Новую операцию не создавайте; повторите сверку.');
const selection={...cancellationOrder,checkout:{include:{events:{where:{outcome:'APPROVED' as const},take:2}}},
 providerTestAttempt:{include:{refund:true,fulfillment:{include:{event:true}}}},
 lines:{orderBy:{inventory:{skuId:'asc' as const}},select:{inventoryId:true,quantity:true,issuedQuantity:true,priceMinor:true,subtotalMinor:true,inventory:{select:{skuId:true,warehouseId:true,reserved:true,onHand:true}}}}} satisfies Prisma.MarketOrderSelect;
type Order=Prisma.MarketOrderGetPayload<{select:typeof selection}>;
function scope(actor:Actor){
 if(!providerTestEnabled()||process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED!=='true'||process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED!=='true')throw hidden();
 if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
}
export function verifiedRefundConfig(a:Attempt):TestConfig{
 const cfg={shopId:process.env.USD_YK_TEST_SHOP_ID??'',key:process.env.USD_YK_TEST_SECRET??'',tax:Number(process.env.USD_YK_TEST_TAX_SYSTEM),
  vat:Number(process.env.USD_YK_TEST_VAT),email:process.env.USD_YK_TEST_RECEIPT_EMAIL??'',returnOrigin:testReturnOrigin()??undefined};
 if(cfg.shopId!==a.shopId||!cfg.returnOrigin||!isDeepStrictEqual(a.fiscalPolicy,{wire:1,returnOrigin:cfg.returnOrigin,tax:cfg.tax,vat:cfg.vat,email:cfg.email}))throw changed();
 return cfg;
}
function exact(order:Order,version:number,total:number,admit:boolean,carrierConfirmed=false){
 const a=order.providerTestAttempt,plan=order.checkout,e=a?.fulfillment?.event;
 if(!a||!plan||!e||a.state!=='SUCCEEDED'||a.fiscalState!=='REGISTERED'||!a.providerId||a.ownerId!==order.userId||
  a.orderId!==order.id||!order.id||a.checkoutId!==plan.id||a.quoteVersion!==version||plan.version!==version||
  e.requestKey!==a.id||e.checkoutId!==plan.id||e.outcome!=='APPROVED'||e.currency!=='RUB'||e.totalMinor!==total||
  plan.totalMinor!==total||plan.currency!=='RUB')throw changed();
 const quote=a.quote as unknown as Quote;
 if(quote.orderId!==order.id||quote.warehouseId!==order.warehouseId||quote.version!==version||quote.totalMinor!==total||
   quote.currency!==plan.currency||quote.feeMinor!==plan.feeMinor||
   !isDeepStrictEqual(quote.lines,order.lines.map(l=>({skuId:l.inventory.skuId,qty:l.quantity,unitMinor:l.priceMinor})).sort((x,y)=>x.skuId<y.skuId?-1:1)))throw changed();
 if(admit){const q=assessCancellation(order,carrierConfirmed);if('blocked' in q||q.approvalId!==e.id||
   order.lines.some(l=>l.inventory.warehouseId!==order.warehouseId||l.inventory.reserved<l.quantity||l.inventory.reserved>l.inventory.onHand))throw changed();}
 return {a,quote,paymentId:a.providerId};
}
/** Read-only operator hint; exact eligibility is checked again inside start under the order lock. */
export async function providerRefundCapability(tx:Prisma.TransactionClient,actor:Actor,id:string){
 try{scope(actor);}catch{return null;}
 const order=await tx.marketOrder.findUnique({where:{id},select:selection});
 const a=order?.providerTestAttempt,plan=order?.checkout;
 if(!order||!a||!plan)return null;
 const carrier=order.cdekSandboxShipment?await carrierRefundAdmission(tx,id,plan.version):null;
 const shape={version:plan.version,totalMinor:plan.totalMinor,...(carrier===null?{}:{carrierCancellation:carrier?'CONFIRMED' as const:'BLOCKED' as const})};
 if(a.refund)return {...shape,available:false,existing:true};
 try{const proof=exact(order,plan.version,plan.totalMinor,true,carrier===true);testShop(verifiedRefundConfig(proof.a));}
 catch{return {...shape,available:false,existing:false};}
 return {...shape,available:true,existing:false};
}
function view(r:Refund,applied=false){return {test:true,state:r.state,fiscalState:r.fiscalState,totalMinor:r.totalMinor,currency:'RUB',applied};}
function replay(r:Refund,actor:Actor,i:Input){if(r.actorId!==actor.sub||r.requestKey!==i.requestKey||r.reason!==i.reason||r.totalMinor!==i.expectedTotalMinor)throw new ConflictException('Для этого заказа уже зарегистрирован другой запрос возврата.');}
async function verifiedMerchant(a:Attempt,quote:Quote,paymentId:string,newRefund:boolean){
 const cfg=verifiedRefundConfig(a);try{
  const shop=testShop(cfg);await shop.attest();
  const wire={key:a.id,kind:'payment' as const,provider_id:paymentId};
  const p=await shop.exchange({method:'GET',path:'/v3/payments/'+providerId(paymentId)}) as {refundable?:boolean;refunded_amount?:{value?:string,currency?:string}};
  if(verifyRead(wire,quote,cfg.shopId,p)!=='SUCCEEDED'||await shop.receipts('payment',paymentId,paymentId,quote)!=='REGISTERED')throw changed();
  if(newRefund&&(p.refundable!==true||(p.refunded_amount!==undefined&&(p.refunded_amount.currency!=='RUB'||p.refunded_amount.value!=='0.00'))))throw changed();
  return shop;
 }catch(e){if(e instanceof ConflictException)throw e;throw unavailable();}
}
@Injectable()
export class MarketProviderTestRefundService {
 constructor(private readonly db:PrismaService,private readonly cancellations:MarketPaidCancellationService){}
 private async order(tx:Prisma.TransactionClient,actor:Actor,id:string,lock=false){
  await activeCancellationAdmin(tx,actor);
  if(lock)await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`;
  const order=await tx.marketOrder.findUnique({where:{id},select:selection});if(!order?.providerTestAttempt)throw hidden();
  return order;
 }
 async read(actor:Actor,orderId:string){scope(actor);const id=marketKey(orderId);const o=await this.db.$transaction(tx=>this.order(tx,actor,id));
  const r=o.providerTestAttempt!.refund;if(!r)throw hidden();return view(r,!!o.paidCancellation);
 }
 async start(actor:Actor,orderId:string,i:Input){
  scope(actor);const id=marketKey(orderId);i={...i,reason:i.reason.trim(),requestKey:i.requestKey.toLowerCase()};
  if(!i.confirmed||i.reason.length<3||i.reason.length>240||/[\u0000-\u001f]/.test(i.reason))throw new BadRequestException('Укажите причину и подтвердите полный тестовый возврат.');
  const pre=await this.db.$transaction(async tx=>{const o=await this.order(tx,actor,id);return {o,carrier:o.cdekSandboxShipment?await carrierRefundAdmission(tx,id,i.version):null};});
  if(pre.o.providerTestAttempt!.refund){if(i.version!==pre.o.providerTestAttempt!.quoteVersion)throw changed();replay(pre.o.providerTestAttempt!.refund,actor,i);return view(pre.o.providerTestAttempt!.refund,!!pre.o.paidCancellation);}
  const v=exact(pre.o,i.version,i.expectedTotalMinor,true,pre.carrier===true),shop=await verifiedMerchant(v.a,v.quote,v.paymentId,true);
  // Admission and fulfillment share the same order lock; only the writer of the new durable intent dispatches.
  const slot=await this.db.$transaction(async tx=>{
   scope(actor);const o=await this.order(tx,actor,id,true),old=o.providerTestAttempt!.refund;
   if(old){replay(old,actor,i);return {r:old,dispatch:false};}
   const carrier=o.cdekSandboxShipment?await verifyCdekRefundCancellation(tx,id,i.version):null;
   if(carrier===false)return null;
   const w=exact(o,i.version,i.expectedTotalMinor,true,carrier===true);if(w.a.id!==v.a.id||w.paymentId!==v.paymentId)throw changed();verifiedRefundConfig(w.a);
   const r=await tx.marketProviderTestRefund.create({data:{id:randomUUID(),attemptId:w.a.id,actorId:actor.sub,requestKey:i.requestKey,
    reason:i.reason,totalMinor:i.expectedTotalMinor,shopId:w.a.shopId,paymentId:w.paymentId}});return {r,dispatch:true,carrier:carrier===true};
  },{timeout:30000}).catch((e:unknown)=>{if((e as {code?:string})?.code==='P2002')throw new ConflictException('Ключ возврата уже используется.');throw e;});
  if(!slot)throw changed();
  if(!slot.dispatch)return view(slot.r);
  const post=async()=>providerId((await shop.forQuote(v.quote).exchange(requestFor({kind:'refund',key:slot.r.id},v.quote,v.paymentId))).id);
  let hint:string|null;
  try{
   if(slot.carrier){
    // A concurrent carrier read can persist contradictory evidence after refund intent commit.
    // Recheck under the order lock before the sole POST; never resend an existing intent.
    hint=await this.db.$transaction(async tx=>{
     scope(actor);const o=await this.order(tx,actor,id,true),r=o.providerTestAttempt!.refund;
     if(!r||r.id!==slot.r.id||r.state!=='SUBMITTED'||r.providerId)return null;
     if(!await verifyCdekRefundCancellation(tx,id,i.version))return null;
     const w=exact(o,i.version,i.expectedTotalMinor,true,true);if(w.a.id!==v.a.id||w.paymentId!==v.paymentId)throw changed();verifiedRefundConfig(w.a);
     try{return await post();}catch{return null;}
    },{timeout:30000});
   }else hint=await post();
  }catch{return view(slot.r);}
  if(!hint)return view(slot.r); // Response lost: no automatic repeat, recover via list+GET.
  return this.observe(actor,id,slot.r,v,shop,hint);
 }
 async reconcile(actor:Actor,orderId:string){
  scope(actor);const id=marketKey(orderId),o=await this.db.$transaction(tx=>this.order(tx,actor,id)),a=o.providerTestAttempt!,r=a.refund;if(!r)throw hidden();
  const v=exact(o,a.quoteVersion,r.totalMinor,false),shop=await verifiedMerchant(a,v.quote,v.paymentId,false);
  let hint=r.providerId;try{if(!hint)hint=await shop.findRefund(v.paymentId,r.id);}catch{throw unavailable();}
  return hint?this.observe(actor,id,r,v,shop,hint):view(r,!!o.paidCancellation);
 }
 private async observe(actor:Actor,id:string,r:Refund,v:ReturnType<typeof exact>,shop:Awaited<ReturnType<typeof verifiedMerchant>>,hint:string){
  let object;try{object=await shop.exchange({method:'GET',path:'/v3/refunds/'+providerId(hint)});}catch{throw unavailable();}
  let state:string,receiptId:string|null=null,fiscal='UNVERIFIED';
  try{state=verifyRead({key:r.id,kind:'refund',provider_id:hint},v.quote,r.shopId,object,r.paymentId);}catch{state='REVIEW';}
  if(state==='SUCCEEDED')try{const proof=await shop.receiptEvidence('refund',hint,r.paymentId,v.quote);fiscal=proof.state;receiptId=proof.id;}catch{fiscal='AWAITING';}
  return this.db.$transaction(async tx=>{
   const o=await this.order(tx,actor,id,true),a=o.providerTestAttempt!,old=a.refund;
   exact(o,a.quoteVersion,r.totalMinor,false);if(!old||old.id!==r.id||old.paymentId!==v.paymentId||old.shopId!==a.shopId)throw changed();
   if(old.providerId&&old.providerId!==hint)throw changed();
   if(['SUCCEEDED','CANCELED','REVIEW'].includes(old.state)&&state==='PENDING')return view(old,!!o.paidCancellation);
   if(old.state==='REVIEW'||['SUCCEEDED','CANCELED'].includes(old.state)&&old.state!==state)state='REVIEW';
   if(old.fiscalState==='REVIEW'||old.receiptId&&receiptId&&old.receiptId!==receiptId)fiscal='REVIEW';
   else if(old.fiscalState==='REGISTERED'&&['UNVERIFIED','AWAITING'].includes(fiscal))fiscal='REGISTERED';
   const providerIdentity=state==='REVIEW'&&!old.providerId?null:hint;
   // A previous contradictory refund without an authoritative ID remains under manual review.
   // Even a later good GET may not attach a new fiscal receipt to that unresolved refund.
   if(!providerIdentity&&state==='REVIEW')fiscal='REVIEW';
   const next=await tx.marketProviderTestRefund.update({where:{id:old.id},data:{state,fiscalState:fiscal,
    receiptId:providerIdentity?(old.receiptId??receiptId):old.receiptId,providerId:providerIdentity}});return view(next,!!o.paidCancellation);
  }).catch((e:unknown)=>{
   const err=e as {code?:string;meta?:{code?:string;driverAdapterError?:{cause?:{originalCode?:string}}}};
   if(err?.code==='P2002'||err?.meta?.driverAdapterError?.cause?.originalCode==='23505'||err?.meta?.code==='23505')throw changed();
   if(['P2034','P2028'].includes(err?.code??''))throw unavailable();throw e;
  });
 }
 async apply(actor:Actor,orderId:string,confirmed:boolean){
  scope(actor);if(confirmed!==true)throw new BadRequestException();const id=marketKey(orderId);
  const o=await this.db.$transaction(tx=>this.order(tx,actor,id)),a=o.providerTestAttempt!,r=a.refund;if(!r)throw hidden();
  verifiedRefundConfig(a);exact(o,a.quoteVersion,r.totalMinor,!o.paidCancellation,!!o.cdekSandboxShipment);
  await this.cancellations.cancel(actor,id,{reason:r.reason,requestKey:r.id,confirmed:true,expectedTotalMinor:r.totalMinor},r.id);
  return view(r,true);
 }
}
