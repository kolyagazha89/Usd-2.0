import {BadRequestException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {PrismaService} from '../prisma/prisma.service';
import {commercialAdmissionAllowed,readLiveMerchantConfig} from './market-commercial-config';
import {LiveYooKassaMerchant,type LiveMerchantConfig} from './provider-live/yookassa-live';
import type {MarketCommercialOrderService,CommercialReserveInput} from './market-commercial-order.service';
import type {MarketCommercialBuyerService} from './market-commercial-buyer.service';
import {commercialCdekContact} from './delivery/commercial-cdek-contact';
import type {CommercialDeliveryDraftService,CommercialDeliveryAcceptance} from './delivery/commercial-delivery-draft';

type Actor=AuthenticatedRequest['user'];type Env=Readonly<Record<string,string|undefined>>;
export interface CommercialLaunchAuthority {
 // Trusted server/operator approval must attest exact seller/fiscal, shipping, marking,
 // real availability and release acceptance. No implementation that returns true by default.
 assertAcceptedForNewSales():Promise<void>;
}
const bad=()=>new BadRequestException('Проверьте данные заказа.');
const paused=()=>new ServiceUnavailableException('Коммерческий магазин пока закрыт.');
const key4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idKey=/^[A-Za-z0-9_-]{1,128}$/;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
const validTotal=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=1&&value<=100_000_000;
const validId=(value:unknown):value is string=>typeof value==='string'&&idKey.test(value);
const validKey=(value:unknown):value is string=>typeof value==='string'&&key4.test(value);
function cartItems(input:unknown){
 // The commercial core performs the comprehensive price, variant, grouping and stock validation again.
 if(!Array.isArray(input)||input.length<1||input.length>60||input.some(item=>!object(item)||!only(item,['skuId','quantity','expectedPriceMinor','expectedColor','expectedSize'])))throw bad();
 return input;
}
export function parseCommercialReserveInput(input:unknown):CommercialReserveInput{
 if(!object(input)||!validKey(input.requestKey)||!validTotal(input.quotedTotalMinor))throw bad();
 if(input.receivingMethod==='COURIER'){
  if(!only(input,['requestKey','receivingMethod','draftId','quoteId','quotedTotalMinor'])||!validId(input.draftId)||!validKey(input.quoteId))throw bad();
  return {requestKey:input.requestKey,receivingMethod:'COURIER',draftId:input.draftId,quoteId:input.quoteId,quotedTotalMinor:input.quotedTotalMinor};
 }
 if(!only(input,['requestKey','receivingMethod','warehouseId','stageId','items','quotedTotalMinor'])||!validId(input.warehouseId)||
  (input.receivingMethod!=='PICKUP'&&input.receivingMethod!=='EVENT')||
  (input.receivingMethod==='EVENT'?!validId(input.stageId):input.stageId!==undefined))throw bad();
 return {requestKey:input.requestKey,warehouseId:input.warehouseId,receivingMethod:input.receivingMethod,
  ...(input.receivingMethod==='EVENT'?{stageId:input.stageId as string}:{}),items:cartItems(input.items),quotedTotalMinor:input.quotedTotalMinor};
}
function paymentKey(input:unknown){
 if(!object(input)||!only(input,['requestKey'])||!validKey(input.requestKey))throw bad();return input.requestKey;
}
function newDraft(input:unknown){
 if(!object(input)||!only(input,['requestKey','warehouseId','items','quotedGoodsMinor'])||!validKey(input.requestKey)||!validId(input.warehouseId)||!validTotal(input.quotedGoodsMinor))throw bad();
 return {requestKey:input.requestKey,warehouseId:input.warehouseId,items:cartItems(input.items),quotedGoodsMinor:input.quotedGoodsMinor};
}
function selection(input:unknown):CommercialDeliveryAcceptance{
 if(!object(input)||!only(input,['draftId','quoteId','quotedTotalMinor','recipient'])||!validId(input.draftId)||!validKey(input.quoteId)||!validTotal(input.quotedTotalMinor))throw bad();
 return {draftId:input.draftId,quoteId:input.quoteId,quotedTotalMinor:input.quotedTotalMinor,recipient:commercialCdekContact(input.recipient)};
}
/** Actual server checkout façade. Intentionally NOT mounted until configured launch authority,
 * full operator/fulfillment/refund/marking acceptance exists. The HTTP controller must pass the
 * authenticated actor; no buyer-provided VAT, merchant credentials, provider IDs or fiscal proof. */
export class MarketCommercialCheckoutService {
 constructor(private readonly db:PrismaService,private readonly core:MarketCommercialOrderService,private readonly buyers:MarketCommercialBuyerService,
  private readonly delivery:CommercialDeliveryDraftService,private readonly authority:CommercialLaunchAuthority,private readonly env:Env=process.env,
  private readonly merchantFactory:(config:LiveMerchantConfig)=>LiveYooKassaMerchant=config=>new LiveYooKassaMerchant(config)){}
 private async requireSales(){
  if(!commercialAdmissionAllowed(this.env)||!readLiveMerchantConfig(this.env))throw paused();
  await this.authority.assertAcceptedForNewSales();
 }
 private merchant(){const config=readLiveMerchantConfig(this.env);if(!config)throw paused();return this.merchantFactory(config);}
 async draft(actor:Actor,input:unknown){await this.requireSales();return this.delivery.create(actor,newDraft(input));}
 async readDraft(actor:Actor,draftId:string){await this.requireSales();return this.delivery.read(actor,draftId);}
 async cities(actor:Actor,draftId:string,q:unknown){await this.requireSales();return this.delivery.cities(actor,draftId,q);}
 async points(actor:Actor,draftId:string,city:unknown,q?:unknown,page?:unknown){await this.requireSales();return this.delivery.points(actor,draftId,city,q,page);}
 async quote(actor:Actor,draftId:string,destination:unknown){await this.requireSales();return this.delivery.quote(actor,draftId,destination);}
 async accept(actor:Actor,input:unknown){await this.requireSales();return this.delivery.accept(actor,selection(input));}
 async reserve(actor:Actor,input:unknown){await this.requireSales();const order=await this.core.reserve(actor,parseCommercialReserveInput(input));return this.buyers.detail(actor,order.id);}
 recover(actor:Actor,requestKey:string){return this.buyers.recover(actor,requestKey);}
 list(actor:Actor,page?:string){return this.buyers.list(actor,page);}
 detail(actor:Actor,id:string){return this.buyers.detail(actor,id);}
 async startPayment(actor:Actor,id:string,input:unknown){
  await this.requireSales();
  // All fiscal classifications and contact information come from the trusted core admission port, not this request.
  const {intent}=await this.core.preparePayment(actor,id,{requestKey:paymentKey(input)}),result=await this.core.dispatchPayment(actor,id,intent.id,this.merchant());
  const order=await this.buyers.detail(actor,id);return {order,confirmationUrl:order.paymentStatus==='CHECKING'?result.confirmationUrl:null};
 }
 async reconcilePayment(actor:Actor,id:string){
  // Existing orders remain reconcilable during maintenance. First enforce the buyer-facing ownership/active session check.
  const current=await this.buyers.detail(actor,id);
  const row=await this.db.marketCommercialOrder.findFirst({where:{id:current.id,ownerId:actor.sub},select:{paymentIntent:{select:{id:true}}}});
  if(!row)throw new NotFoundException('Заказ не найден.');if(!row.paymentIntent)return {order:current,confirmationUrl:null};
  const result=await this.core.reconcilePayment(current.id,row.paymentIntent.id,this.merchant());
  const order=await this.buyers.detail(actor,id);return {order,confirmationUrl:order.paymentStatus==='CHECKING'?result.confirmationUrl:null};
 }
 async cancel(actor:Actor,id:string){await this.core.cancel(actor,id);return this.buyers.detail(actor,id);}
}
