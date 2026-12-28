import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits} from '../market-marking-policy';
import { marketConnectionUsesUtc } from '../market-connection-clock';
import { openCommercialPayment, assertCommercialSnapshotOrder } from '../market-commercial-payment-snapshot';
import { realStockEnabled } from '../market-stock-access';
import { CommercialDeliveryDraftService } from './commercial-delivery-draft';
import { commercialCdekContract,commercialCdekReturnTariff } from './commercial-cdek-contact';
import {
 commercialShipmentFingerprint, createLiveShipmentService,
 type CommercialShipmentBinding, type CommercialShipmentRecord, type CommercialShipmentPort,
 type CommercialShipmentParcel, type CommercialCdekReturnEvidence, type DocumentKind, type ShipmentOperation, type ShipmentReturnOperation,
} from './cdek-live-shipment';
import {
 commercialCarrierCustody, commercialCarrierTerminal, commercialCdekInclude,
 requireCdekBuyerDelivery, requireCdekDispatchLedger,
 type CdekCustody,
} from './commercial-cdek-custody';
import { DeliveryError, integer } from './delivery-contract';

type Tx=Prisma.TransactionClient;
type Actor=AuthenticatedRequest['user'];
type Env=Readonly<Record<string,string|undefined>>;
type Packed={lineId:string;quantity:number;netWeightGrams:number};
const ids=/^[A-Za-z0-9_-]{1,128}$/;
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const digits=/^\d{5,24}$/;
const txOpts={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const hidden=()=>new NotFoundException('Отправление не найдено.');
const unavailable=()=>new ServiceUnavailableException('Коммерческая доставка СДЭК сейчас недоступна.');
const conflict=(message='Доставка СДЭК требует сверки.')=>new ConflictException(message);
const invalid=()=>new BadRequestException('Проверьте параметры отправления.');
const ref=(v:unknown):v is string=>typeof v==='string'&&ids.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sort=(a:string,b:string)=>a<b?-1:a>b?1:0;
const off=(v:string|undefined)=>v===undefined||v===''||v==='false';
const workerIdentity='usd-cdek-tracking-worker';
const blocked=['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_CDEK_ORDER_PREVIEW'];

const orderInclude={
 lines:{include:{inventory:true,stockLinks:{include:{movement:true}}}},
 paymentIntent:true,fulfillment:{include:{prepaymentReceipt:true}},
 handovers:{select:{id:true,issuedAt:true,fiscalState:true}},refundIntents:{select:{id:true,kind:true}},
 cdekShipment:{include:commercialCdekInclude},
} satisfies Prisma.MarketCommercialOrderInclude;
type Order=Prisma.MarketCommercialOrderGetPayload<{include:typeof orderInclude}>;

export type CdekReceivedEvidence=CommercialCdekReturnEvidence & Readonly<{
 orderId:string;warehouseId:string;directProviderId:string;bindingDigest:string;
 lines:readonly {lineId:string;quantity:number}[];
}>;
function prepayment(o:Order){
 const intent=o.paymentIntent,f=o.fulfillment,r=f?.prepaymentReceipt;
 if(o.receivingMethod!=='COURIER'||o.stageId!==null||!o.deliveryQuoteId||!o.paidAt||
   !['FUNDS_CONFIRMED','REFUNDED'].includes(o.state)||!intent||intent.state!=='VERIFIED_PAID'||
   intent.dispatchState!=='CLAIMED'||intent.lastOutcome!=='SUCCEEDED'||intent.reviewAt||
   !ref(intent.providerId)||!r||f.prepaymentState!=='REGISTERED'||r.kind!=='PREPAYMENT'||
   r.orderId!==o.id||r.paymentId!==intent.providerId||r.shopId!==intent.shopId||
   r.snapshotDigest!==intent.snapshotDigest||r.amountMinor!==o.totalMinor||
   r.providerReceiptId===intent.providerId||!intent.claimedAt||r.registeredAt.getTime()<intent.claimedAt.getTime()-5000)
  throw conflict('Подтвердите оплату и чек предоплаты.');
 const snapshot=openCommercialPayment(intent);
 assertCommercialSnapshotOrder(snapshot,o);
 if(snapshot.lines.some(l=>l.kind==='PRODUCT'&&l.marking!=='NOT_REQUIRED'))throw conflict('Для маркированного товара требуется подтверждённая отгрузка по коду.');
 return {snapshot,receipt:r};
}

function reserved(o:Order){
 if(!o.lines.length||o.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==o.goodsMinor||o.totalMinor!==o.goodsMinor+o.feeMinor)throw conflict();
 for(const l of o.lines){
  const [link]=l.stockLinks,m=link?.movement;
  if(l.quantity<1||l.subtotalMinor!==l.quantity*l.priceMinor||l.inventory.warehouseId!==o.warehouseId||
    l.stockLinks.length!==1||!m||link.kind!=='RESERVE'||m.kind!=='RESERVE'||m.inventoryId!==l.inventoryId||
    m.reservedDelta!==l.quantity||m.onHandDelta!==0||m.quarantineDelta!==0||
    l.inventory.reserved<l.quantity||l.inventory.onHand<l.inventory.reserved)throw conflict('Резерв склада требует сверки.');
 }
}

async function ordinaryGoods(tx:Tx,o:Order){
 const skuIds=o.lines.map(l=>l.inventory.skuId).sort();
 if(!skuIds.length)throw conflict();
 const products=await tx.marketSku.findMany({where:{id:{in:skuIds}},select:{productId:true}});
 const productIds=[...new Set(products.map(s=>s.productId))].sort();
 if(products.length!==skuIds.length||!productIds.length)throw conflict();
 await tx.$queryRaw(Prisma.sql`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(productIds)}) ORDER BY id FOR SHARE`);
 await tx.$queryRaw(Prisma.sql`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(skuIds)}) ORDER BY id FOR SHARE`);
 await assertCommercialMarkingEligibility(tx,skuIds);
 await assertOrdinaryStockHasNoMarkedUnits(tx,skuIds);
}

function boundKey(env:Env){
 const raw=env.USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY;
 if(!raw||!/^[A-Za-z0-9_-]{43}$/.test(raw))throw unavailable();
 const key=Buffer.from(raw,'base64url');
 if(key.length!==32||key.toString('base64url')!==raw)throw unavailable();
 return key;
}
function merchantDigest(env:Env){
 const id=env.USD_CDEK_LIVE_CLIENT_ID;
 if(!id||id.length>256||id.trim()!==id||/[\p{Cc}\p{Cf}]/u.test(id))throw unavailable();
 return hash(['USD-CDEK-LIVE-MERCHANT-1',id]);
}
function associated(orderId:string,merchant:string,digest:string){
 return Buffer.from(JSON.stringify(['USD-CDEK-SHIPMENT-BINDING-1',orderId,merchant,digest]));
}
function seal(env:Env,binding:CommercialShipmentBinding,merchant:string,digest:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',boundKey(env),iv);
 cipher.setAAD(associated(binding.orderId,merchant,digest));
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(binding),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
function unseal(env:Env,row:CdekCustody):CommercialShipmentBinding{
 try{
  if(row.merchantDigest!==merchantDigest(env)||row.bindingCipher.length>160_000)throw conflict();
  const [version,iv,tag,body,...extra]=row.bindingCipher.split('.');
  if(version!=='v1'||extra.length||Buffer.from(iv,'base64url').length!==12||Buffer.from(tag,'base64url').length!==16)throw conflict();
  const d=createDecipheriv('aes-256-gcm',boundKey(env),Buffer.from(iv,'base64url'));
  d.setAAD(associated(row.orderId,row.merchantDigest,row.bindingDigest));d.setAuthTag(Buffer.from(tag,'base64url'));
  const b=JSON.parse(Buffer.concat([d.update(Buffer.from(body,'base64url')),d.final()]).toString('utf8')) as CommercialShipmentBinding;
  if(b.orderId!==row.orderId||b.sellerReference!==row.sellerReference||commercialShipmentFingerprint(b)!==row.bindingDigest)throw conflict();
  return b;
 }catch{throw unavailable();}
}
function claims(row:CdekCustody):ShipmentOperation[]{
 return [
  ...(row.createClaimedAt?['CREATE' as const]:[]),...(row.cancelClaimedAt?['CANCEL' as const]:[]),
  ...(row.waybillClaimedAt?['WAYBILL' as const]:[]),...(row.barcodeClaimedAt?['BARCODE' as const]:[]),
  ...row.returnRequests.map(r=>r.kind as ShipmentReturnOperation),
 ];
}
function recordView(env:Env,row:CdekCustody):CommercialShipmentRecord{
 return {binding:unseal(env,row),claims:claims(row),providerId:row.providerId??undefined,
  tracking:row.trackingNumber??undefined,observedAt:row.carrierStatusAt?.getTime(),carrierStatus:row.carrierStatus??undefined,
  documents:{waybill:row.waybillId??undefined,barcode:row.barcodeId??undefined},
  handoverConfirmed:row.dispatchedAt!==null,cancelClaimedAt:row.cancelClaimedAt?.getTime(),
  clientReturnTariff:row.returnRequests.find(r=>r.kind==='CLIENT_RETURN')?.tariffCode??undefined};
}
function assertWritable(o:Order){
 if(o.state!=='FUNDS_CONFIRMED'||o.handovers.length||o.refundIntents.length)throw conflict('У заказа уже начато другое исполнение или возврат.');
 prepayment(o);
}
async function account(tx:Tx,actor:Actor){
 if(actor?.role!=='ADMIN'||!ref(actor.sub))throw new ForbiddenException();
 const [a]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role::text='ADMIN' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(!a)throw new ForbiddenException();
}
async function locked(tx:Tx,orderId:string){
 if(!ref(orderId))throw hidden();
 const [r]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${orderId} AND "receivingMethod"::text='COURIER' FOR UPDATE`;
 if(!r)throw hidden();
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:orderId},include:orderInclude});
}
async function now(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw unavailable();
 const [r]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!r||!Number.isFinite(r.now.getTime()))throw unavailable();return r.now;
}
function packedLines(input:unknown):Packed[]{
 if(!Array.isArray(input)||!input.length||input.length>30||input.some(l=>!exact(l,['lineId','quantity','netWeightGrams'])||
  !ref(l.lineId)||!integer(l.quantity,1,25)||!integer(l.netWeightGrams,1,2_000_000))||
  new Set(input.map(l=>l.lineId)).size!==input.length)throw invalid();
 return (input as Packed[]).map(({lineId,quantity,netWeightGrams})=>({lineId,quantity,netWeightGrams})).sort((a,b)=>sort(a.lineId,b.lineId));
}
const stockBySku=(a:Order['lines'][number],b:Order['lines'][number])=>sort(a.inventory.skuId,b.inventory.skuId);
function needSamePacked(o:Order,p:Packed[]){
 const byLine=new Map(p.map(l=>[l.lineId,l]));
 if(p.length!==o.lines.length||o.lines.some(l=>byLine.get(l.id)?.quantity!==l.quantity))throw conflict('Укажите вес нетто и полное количество каждой позиции.');
 return byLine;
}

function returnOffer(o:Order,s:CdekCustody,op:ShipmentReturnOperation,env:Env){
 if(o.state!=='FUNDS_CONFIRMED'||!s.dispatchedAt||s.cancelClaimedAt||o.refundIntents.length||claims(s).includes(op)||
    env.USD_MARKET_COMMERCIAL_REFUND_ENABLED!=='true'||!s.carrierStatusAt||!s.carrierCheckedAt)return false;
 try{
  const {snapshot}=prepayment(o);requireCdekDispatchLedger(o.id,o.lines,s);
  if(op==='REFUSAL')return !o.handovers.length&&['IN_TRANSIT','AT_PICKUP'].includes(s.carrierState??'')&&
   env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION===snapshot.merchant.policyVersion;
  // This documented endpoint requests the full reverse parcel. Do not incur it
  // if our current fiscal protocol cannot settle all goods (e.g. zero delivery fee).
  requireCdekBuyerDelivery(o.id,o.lines,s);
  return o.handovers.length===1&&o.handovers[0].fiscalState==='REGISTERED'&&
   o.goodsMinor>=100&&o.feeMinor>=100&&commercialCdekReturnTariff(env)!==null&&
   env.USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION===snapshot.merchant.policyVersion&&
   env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION===snapshot.merchant.policyVersion;
 }catch(e){if(e instanceof ConflictException||e instanceof ServiceUnavailableException)return false;throw e;}
}

export function commercialCdekSummary(s:CdekCustody|null){
 if(!s)return null;
 const state=s.carrierState==='REMOVED'?'CANCELLED':s.cancelClaimedAt?'CANCELLATION_CHECK':
  s.reviewCode?'REVIEW':s.carrierState==='DELIVERED'?(s.dispatchedAt?'DELIVERED':'CARRIER_DELIVERY_REVIEW'):
  s.carrierState==='NOT_DELIVERED'?'NOT_DELIVERED':s.dispatchedAt?'DISPATCHED':
  s.carrierState==='REGISTERED'?'REGISTERED':s.carrierState?'CARRIER_CUSTODY_REVIEW':
  s.createClaimedAt?'REGISTERING':'PACKED';
 const trackingAllowed=!!s.trackingNumber&&digits.test(s.trackingNumber)&&!s.cancelClaimedAt;
 return {state,reviewCode:s.reviewCode,tracking:trackingAllowed?s.trackingNumber:null,
  carrierState:s.carrierState,carrierStatusAt:s.carrierStatusAt,carrierCheckedAt:s.carrierCheckedAt,
  dispatchedAt:s.dispatchedAt,confirmedRemoval:s.carrierState==='REMOVED',
  refusalRequested:s.returnRequests.some(r=>r.kind==='REFUSAL'),
  clientReturnRequested:s.returnRequests.some(r=>r.kind==='CLIENT_RETURN'),
  waybill:s.waybillId?'READY_TO_CHECK':s.waybillClaimedAt?'CHECK_REQUIRED':'NOT_REQUESTED',
  barcode:s.barcodeId?'READY_TO_CHECK':s.barcodeClaimedAt?'CHECK_REQUIRED':'NOT_REQUESTED'};
}

/**
 * Commercial, persisted CDEK port. External mutations run only after committed
 * local claims; carrier observations never confer payment or physical transfer.
 */
export class MarketCommercialCdekService{
 constructor(private readonly db:PrismaService,private readonly drafts:CommercialDeliveryDraftService,
  private readonly env:Env=process.env,private readonly http:typeof fetch=fetch){}
 private readBoundary(){
  if(this.env.NODE_ENV!=='production'||!blocked.every(k=>off(this.env[k])))throw unavailable();
 }
 private require(write=false){
  if(this.env.NODE_ENV!=='production'||!realStockEnabled(this.env)||this.env.USD_CDEK_LIVE_ENABLED!=='true'||
   (write&&(this.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED!=='true'||this.env.USD_CDEK_LIVE_SHIPMENTS_ENABLED!=='true'))||
   !blocked.every(k=>off(this.env[k])))throw unavailable();
 }
 private transport(actor:Actor|null){
  this.require();
  const service=createLiveShipmentService(this.port(actor),this.env,this.http);
  if(!service)throw unavailable();return service;
 }
 private async operatorTransport(actor:Actor){
  this.readBoundary();
  await this.db.$transaction(tx=>account(tx,actor),txOpts);
  return this.transport(actor);
 }
 private async operate<T>(fn:()=>Promise<T>){
  try{return await fn();}
  catch(e){if(e instanceof DeliveryError){if(e.reason==='INPUT')throw invalid();if(e.reason==='BINDING')throw conflict();throw unavailable();}throw e;}
 }
 async summary(actor:Actor,orderId:string){
  this.readBoundary();return this.db.$transaction(async tx=>{await account(tx,actor);const o=await locked(tx,orderId);return commercialCdekSummary(o.cdekShipment);},txOpts);
 }
 async operatorView(actor:Actor,orderId:string){
  this.readBoundary();return this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),s=o.cdekShipment;
   let reader=false,writer=false,paid=false,policyVersion:string|undefined;
   try{this.transport(actor);reader=true;}catch{/* closed */}
   try{this.require(true);writer=reader;}catch{/* closed */}
   try{assertWritable(o);paid=true;policyVersion=prepayment(o).snapshot.merchant.policyVersion;}catch(e){if(!(e instanceof ConflictException||e instanceof ServiceUnavailableException))throw e;}
   const canWrite=writer&&paid,tracked=!!s?.trackingNumber,created=!!s?.createClaimedAt,
    open=!s?.cancelClaimedAt,stable=!!s?.carrierState&&!s.reviewCode,active=!!s?.carrierState&&['REGISTERED','IN_TRANSIT','AT_PICKUP'].includes(s.carrierState);
   const canReceive=reader&&this.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true'&&
    o.state==='FUNDS_CONFIRMED'&&!!s?.dispatchedAt&&open&&stable;
   let stockCanPack=false;
   if(canWrite&&!s){
    try{reserved(o);await ordinaryGoods(tx,o);stockCanPack=true;}catch(e){
     if(!(e instanceof ConflictException||e instanceof ServiceUnavailableException))throw e;
    }
   }
   return {shipment:commercialCdekSummary(s),actions:{
    assemble:canWrite&&!s&&commercialCdekContract(this.env)!==null&&stockCanPack,
    submit:canWrite&&!!s&&!created&&open, reconcile:reader&&created,
    cancel:canWrite&&tracked&&open&&stable&&s?.carrierState==='REGISTERED'&&!s.dispatchedAt,
    dispatch:canWrite&&tracked&&open&&!!s&&!s.dispatchedAt&&
      !!s.carrierState&&commercialCarrierCustody.has(s.carrierState),
    requestWaybill:canWrite&&tracked&&stable&&active&&open&&!s?.waybillClaimedAt,
    downloadWaybill:reader&&open&&!!s?.waybillId,
    requestBarcode:canWrite&&tracked&&stable&&active&&open&&!s?.barcodeClaimedAt,
    downloadBarcode:reader&&open&&!!s?.barcodeId,
    returnIntake:canReceive&&s?.carrierState==='DELIVERED'&&o.handovers.length===1&&o.handovers[0].fiscalState==='REGISTERED',
    returnRefusal:canReceive&&s?.carrierState==='NOT_DELIVERED'&&o.handovers.length===0&&!o.refundIntents.length&&
      !!policyVersion&&this.env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION===policyVersion,
    requestRefusal:writer&&!!s&&returnOffer(o,s,'REFUSAL',this.env),
    requestFullCustomerReturn:writer&&!!s&&returnOffer(o,s,'CLIENT_RETURN',this.env),
   }};
  },txOpts);
 }
 async dispatchReadback(actor:Actor,orderId:string,requestKey:string){
  this.readBoundary();if(typeof requestKey!=='string'||!uuid4.test(requestKey))throw invalid();
  return this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),s=o.cdekShipment;
   if(s?.dispatchRequestKey!==requestKey.toLowerCase()||s.dispatchedById!==actor.sub||!s.dispatchedAt)
    return {result:'NOT_OBSERVED' as const};
   requireCdekDispatchLedger(orderId,o.lines,s);return {result:'RECORDED' as const};
  },txOpts);
 }
 async assemble(actor:Actor,orderId:string,input:unknown){
  this.require(true);
  if(!exact(input,['warehouseId','lines'])||!ref(input.warehouseId))throw invalid();
  const packed=packedLines(input.lines);
  return this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),at=await now(tx);
   if(o.warehouseId!==input.warehouseId)throw hidden();
   const packByLine=needSamePacked(o,packed);
   if(o.cdekShipment){
    const b=unseal(this.env,o.cdekShipment);
    const previous=o.lines.map(l=>({lineId:l.id,quantity:l.quantity,netWeightGrams:b.parcels.find(p=>p.items[0]?.sku===skuAlias(l.inventory.skuId))?.items[0]?.netGrams}));
    if(hash(packed)!==hash(previous.sort((a,b)=>sort(a.lineId,b.lineId))))throw conflict('Состав отправления уже зафиксирован.');
    return commercialCdekSummary(o.cdekShipment);
   }
   assertWritable(o);await ordinaryGoods(tx,o);reserved(o);
   const p=prepayment(o),contract=commercialCdekContract(this.env);
   if(!contract)throw unavailable();
   const q=await this.drafts.requirePaidShipmentQuote(tx,orderId), origin=q.details.origin;
   // A registered order is not a courier call. This flow accepts seller drop-off only.
   if(origin.dispatchMode!=='DROP_OFF'||!origin.pointCode)throw conflict('Для этого отправления требуется согласованный пункт приёма СДЭК.');
   const [source]=await tx.$queryRaw<{revision:number;cityCode:number;pointCode:string}[]>`SELECT revision,"cityCode","pointCode"
    FROM "MarketWarehouseShippingOrigin" WHERE "warehouseId"=${o.warehouseId} AND carrier='CDEK' AND "dispatchMode"='DROP_OFF' FOR SHARE`;
   const [warehouse]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketWarehouse" WHERE id=${o.warehouseId} AND "isActive"=true FOR SHARE`;
   if(!warehouse||source?.revision!==origin.revision||source.cityCode!==origin.cityCode||source.pointCode!==origin.pointCode)throw conflict('Место отправки изменилось после оформления заказа.');
   const parcels:CommercialShipmentParcel[]=[];
   const skuAliases=new Set<string>();
   for(const line of [...o.lines].sort(stockBySku)){
    const dimensions=q.details.packages.find(s=>s.skuId===line.inventory.skuId)?.parcel,pack=packByLine.get(line.id)!;
    const alias=skuAlias(line.inventory.skuId);
    if(!dimensions||skuAliases.has(alias)||pack.netWeightGrams>dimensions.grams)throw conflict('Вес товара не совпадает с закрытой упаковкой.');
    skuAliases.add(alias);
    for(let i=0;i<pack.quantity;i++)parcels.push({...dimensions,number:'USD'+String(parcels.length+1),items:[{
     sku:alias,title:(line.title+' · '+line.variant).slice(0,250).replace(/[\uD800-\uDBFF]$/u,'').trim(),
     quantity:1,unitPriceMinor:line.priceMinor,netGrams:pack.netWeightGrams,
    }]});
   }
   const tariffCode=q.estimate.quote.binding.tariffCode,merchant=merchantDigest(this.env);
   if(merchant!==q.details.merchantFingerprint)throw conflict('Сменился договор СДЭК.');
   const binding:CommercialShipmentBinding={
    environment:'live',orderId,revision:hash(['usd-cdek-paid-order-v1',orderId,o.deliveryQuoteId,p.snapshot.digest]),
    sellerReference:'USDL-'+orderId.toLowerCase().replace(/-/g,''),
    payment:{state:'PAID_RECEIPT_VERIFIED',receiptId:p.receipt.providerReceiptId,goodsMinor:o.goodsMinor,deliveryMinor:o.feeMinor,totalMinor:o.totalMinor,currency:'RUB'},
    origin:{city:origin.cityCode,pointCode:origin.pointCode},tariffCode,destination:q.estimate.quote.binding.destination,
    sender:contract.sender,recipient:q.recipient,carrierEstimateMinor:q.estimate.deliveryMinor,
    packingPolicy:{mode:'CONTRACT_LIMITS_CHECKED',revision:contract.revision,tariffCode,divisorCm3PerKg:contract.divisorCm3PerKg,maxChargeableGrams:contract.maxChargeableGrams},parcels,
   };
   let digest:string;
   try{digest=commercialShipmentFingerprint(binding);}catch{throw conflict('Закрытые упаковки не проходят ограничения тарифа.');}
   const stored=await tx.marketCommercialCdekShipment.create({data:{orderId,sellerReference:binding.sellerReference,merchantDigest:merchant,
    createdAt:at,bindingDigest:digest,bindingCipher:seal(this.env,binding,merchant,digest)},include:commercialCdekInclude});
   await tx.marketCommercialFulfillment.update({where:{orderId},data:{assembledAt:at,assembledById:actor.sub}});
   return commercialCdekSummary(stored);
  },txOpts);
 }
 async submit(actor:Actor,orderId:string){
  this.require(true);const t=await this.operatorTransport(actor);await this.operate(()=>t.submit(actor.sub,orderId));
  return this.summary(actor,orderId);
 }
 async reconcile(actor:Actor,orderId:string){
  const t=await this.operatorTransport(actor);const checked=await this.operate(()=>t.reconcile(actor.sub,orderId));
  if(this.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true'&&checked.state==='TRACKING'&&checked.carrierState==='DELIVERED')await this.finishDelivered(actor,orderId);
  return this.summary(actor,orderId);
 }
 /** Internal worker only. Claim a bounded refresh window across replicas and run
  * external GETs after committing it. A timeout/logout never re-arms a mutation.
  * The carrier can project an already physically verified buyer handover, not a payment or fiscal POST. */
 async reconcileDue(limit=10){
  if(!integer(limit,1,25))throw invalid();
  if(this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true')return {checked:0,review:0};
  const transport=this.transport(null);
  const due=await this.db.$transaction(async tx=>{
   const at=await now(tx);
   const rows=await tx.$queryRaw<{orderId:string}[]>`SELECT s."orderId" FROM "MarketCommercialCdekShipment" s
    JOIN "MarketCommercialOrder" o ON o.id=s."orderId"
    WHERE s."createClaimedAt" IS NOT NULL AND o."receivingMethod"::text='COURIER' AND o.state::text='FUNDS_CONFIRMED'
      AND (s."workerAttemptedAt" IS NULL OR s."workerAttemptedAt"<${at}::timestamptz-INTERVAL '2 minutes')
      AND (s."carrierState" IS DISTINCT FROM 'REMOVED' AND s."carrierState" IS DISTINCT FROM 'NOT_DELIVERED')
      AND (s."carrierState" IS DISTINCT FROM 'DELIVERED' OR
        (s."dispatchedAt" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "MarketCommercialHandover" h WHERE h."orderId"=o.id)))
    ORDER BY s."workerAttemptedAt" ASC NULLS FIRST,s."orderId"
    LIMIT ${limit} FOR UPDATE OF o SKIP LOCKED`;
   if(rows.length)await tx.marketCommercialCdekShipment.updateMany({where:{orderId:{in:rows.map(r=>r.orderId)}},data:{workerAttemptedAt:at}});
   return rows;
  },txOpts);
  let checked=0,review=0;
  for(const {orderId} of due){
   if(this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true')break;
   try{
    const observed=await this.operate(()=>transport.reconcile(workerIdentity,orderId));
    if(observed.state==='REVIEW')review++;
    else if(this.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true'&&
       observed.state==='TRACKING'&&observed.carrierState==='DELIVERED')await this.finishDelivered(null,orderId);
   }catch{review++;}
   checked++;
  }
  return {checked,review};
 }
 async cancel(actor:Actor,orderId:string){
  this.require(true);const t=await this.operatorTransport(actor);await this.operate(()=>t.cancel(actor.sub,orderId));
  return this.summary(actor,orderId);
 }
 async requestRefusal(actor:Actor,orderId:string){
  return this.initiateReturn(actor,orderId,'REFUSAL');
 }
 async requestFullCustomerReturn(actor:Actor,orderId:string){
  return this.initiateReturn(actor,orderId,'CLIENT_RETURN');
 }
 private async initiateReturn(actor:Actor,orderId:string,kind:ShipmentReturnOperation){
  this.require(true);const t=await this.operatorTransport(actor);await this.operate(()=>t.initiateReturn(actor.sub,orderId,kind));
  return this.summary(actor,orderId);
 }
 async requestDocument(actor:Actor,orderId:string,kind:DocumentKind){
  this.require(true);const t=await this.operatorTransport(actor);await this.operate(()=>t.requestDocument(actor.sub,orderId,kind));
  return this.summary(actor,orderId);
 }
 async document(actor:Actor,orderId:string,kind:DocumentKind){
  const t=await this.operatorTransport(actor);return this.operate(()=>t.document(actor.sub,orderId,kind));
 }
 /** Internal evidence port; operator must record physical receipt separately,
  * in the same transaction that posts the quarantine/refund intake. */
 async verifyPhysicalReturn(actor:Actor,orderId:string,tracking:string):Promise<CdekReceivedEvidence>{
  if(typeof tracking!=='string'||!digits.test(tracking))throw invalid();
  const t=await this.operatorTransport(actor);const evidence=await this.operate(()=>t.verifyReturn(actor.sub,orderId,tracking));
  return this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),s=requireCdekDispatchLedger(orderId,o.lines,o.cdekShipment),at=await now(tx);
   if(o.state!=='FUNDS_CONFIRMED'||!s.providerId||evidence.checkedAt>at.getTime()+5000||
      at.getTime()-evidence.checkedAt>60_000||evidence.deliveredAt>at.getTime()||
      s.reviewCode||(evidence.kind==='CUSTOMER_RETURN'
       ?s.carrierState!=='DELIVERED'||o.handovers.length!==1
       :s.carrierState!=='NOT_DELIVERED'||o.handovers.length!==0))throw conflict();
   const byAlias=new Map(o.lines.map(l=>[skuAlias(l.inventory.skuId),l]));
   const lines=evidence.quantities.map(q=>{
    const row=byAlias.get(q.sku);
    if(!row||!integer(q.quantity,1,row.quantity))throw conflict();
    return {lineId:row.id,quantity:q.quantity};
   }).sort((a,b)=>sort(a.lineId,b.lineId));
   if(!lines.length||new Set(lines.map(l=>l.lineId)).size!==lines.length)throw conflict();
   return {...evidence,orderId,warehouseId:o.warehouseId,directProviderId:s.providerId,bindingDigest:s.bindingDigest,lines};
  },txOpts);
 }
 async confirmDispatch(actor:Actor,orderId:string,input:unknown){
  this.require(true);
  if(!exact(input,['warehouseId','tracking','physicalTransferred','requestKey'])||!ref(input.warehouseId)||
   typeof input.tracking!=='string'||!digits.test(input.tracking)||input.physicalTransferred!==true||
   typeof input.requestKey!=='string'||!uuid4.test(input.requestKey))throw invalid();
  const requestKey=input.requestKey.toLowerCase(),tracking=input.tracking;
  const check=await this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),s=o.cdekShipment;
   if(!s||o.warehouseId!==input.warehouseId||s.trackingNumber!==tracking)throw hidden();
   if(s.dispatchedAt){if(s.dispatchRequestKey!==requestKey||s.dispatchedById!==actor.sub)throw conflict('Передача уже проведена.');requireCdekDispatchLedger(orderId,o.lines,s);return commercialCdekSummary(s);}
   assertWritable(o);if(s.cancelClaimedAt)throw conflict('Нельзя передать отменяемое отправление.');
   return null;
  },txOpts);
  if(check)return check;
  const observation=await this.operate(()=>this.transport(actor).reconcile(actor.sub,orderId));
  if(observation.state!=='TRACKING'||observation.tracking!==tracking||!commercialCarrierCustody.has(observation.carrierState))
   throw conflict('СДЭК ещё не подтвердил приём отправления. Остатки не списаны.');
  return this.db.$transaction(async tx=>{
   await account(tx,actor);const o=await locked(tx,orderId),s=o.cdekShipment,at=await now(tx);
   if(!s||o.warehouseId!==input.warehouseId||s.trackingNumber!==tracking)throw hidden();
   if(s.dispatchedAt){if(s.dispatchRequestKey!==requestKey||s.dispatchedById!==actor.sub)throw conflict('Передача уже проведена.');requireCdekDispatchLedger(orderId,o.lines,s);return commercialCdekSummary(s);}
   assertWritable(o);await ordinaryGoods(tx,o);reserved(o);
   if(s.cancelClaimedAt||s.reviewCode||!s.createClaimedAt||!s.carrierCheckedAt||
    s.carrierCheckedAt.getTime()<at.getTime()-60_000||s.providerId!==observation.providerId||
    s.carrierStatusAt?.getTime()!==observation.observedAt||s.carrierState!==observation.carrierState)throw conflict();
   for(const l of [...o.lines].sort(stockBySku)){
    const [stock]=await tx.$queryRaw<{id:string;onHand:number;reserved:number}[]>`UPDATE "MarketInventory" SET "onHand"="onHand"-${l.quantity},reserved=reserved-${l.quantity},
     "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${l.inventoryId} AND "warehouseId"=${o.warehouseId}
     AND reserved>=${l.quantity} AND "onHand">=reserved RETURNING id,"onHand",reserved`;
    if(!stock)throw conflict('Резерв требует сверки. Передача не записана.');
    const m=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'COURIER_SEND',
     reason:'Передача в СДЭК: '+orderId,operationKey:orderId,onHandDelta:-l.quantity,reservedDelta:-l.quantity,
     onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:at},select:{id:true}});
    await tx.marketCommercialCdekShipmentLine.create({data:{orderId,orderLineId:l.id,quantity:l.quantity,movementId:m.id}});
   }
   const saved=await tx.marketCommercialCdekShipment.update({where:{orderId},data:{dispatchedAt:at,dispatchedById:actor.sub,dispatchRequestKey:requestKey},include:commercialCdekInclude});
   if(saved.carrierState==='DELIVERED')await this.projectDelivery(tx,o,saved,at);
   return commercialCdekSummary(saved);
  },txOpts);
 }
 private async finishDelivered(actor:Actor|null,orderId:string){
  return this.db.$transaction(async tx=>{
   if(actor)await account(tx,actor);
   else if(this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true')throw unavailable();
   const o=await locked(tx,orderId);
   if(o.handovers.length||!o.cdekShipment?.dispatchedAt)return;
   await this.projectDelivery(tx,o,o.cdekShipment,await now(tx));
  },txOpts);
 }
 private async projectDelivery(tx:Tx,o:Order,shipment:CdekCustody,at:Date){
  assertWritable(o);
  const s=requireCdekBuyerDelivery(o.id,o.lines,shipment),p=prepayment(o),issuedAt=s.carrierStatusAt!;
  if(s.reviewCode||issuedAt>at||issuedAt<p.receipt.registeredAt||issuedAt<o.paidAt!||issuedAt<s.createClaimedAt!)
   throw conflict('Время подтверждённой выдачи СДЭК требует сверки.');
  // The stock was consumed at carrier handoff. This new row represents the
  // separate buyer handover and reuses, rather than duplicates, its movements.
  await tx.marketCommercialHandover.create({data:{orderId:o.id,requestKey:s.dispatchRequestKey!,requestDigest:hash(['CDEK-DELIVERED',s.bindingDigest,s.providerId,issuedAt]),
   operatorId:null,issuedAt,amountMinor:o.totalMinor,fiscalOperationId:randomUUID(),
   lines:{create:s.lines.map(l=>({orderLineId:l.orderLineId,quantity:l.quantity,movementId:l.movementId}))}}});
 }
 private port(actor:Actor|null):CommercialShipmentPort{
  const actorMatches=(a:string)=>{if(a!==(actor?.sub??workerIdentity))throw new ForbiddenException();};
  const checkAccount=async(tx:Tx)=>{
   if(actor)await account(tx,actor);
   else if(this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true')throw unavailable();
  };
  return {
   requireAccess:async()=>{
    this.require();
    if(!actor&&this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true')throw unavailable();
   },
   read:(a,orderId)=>this.db.$transaction(async tx=>{
    actorMatches(a);await checkAccount(tx);const o=await locked(tx,orderId);
    return o.cdekShipment?recordView(this.env,o.cdekShipment):null;
   },txOpts),
   claim:(a,orderId,digest,op)=>this.db.$transaction(async tx=>{
    if(!actor)return false;
    this.require(true);actorMatches(a);await checkAccount(tx);const o=await locked(tx,orderId),s=o.cdekShipment,at=await now(tx);
    if(!s||s.bindingDigest!==digest||claims(s).includes(op)||s.cancelClaimedAt)return false;
    if(op==='REFUSAL'||op==='CLIENT_RETURN'){
     if(!returnOffer(o,s,op,this.env)||!s.carrierCheckedAt||at.getTime()-s.carrierCheckedAt.getTime()>60_000)return false;
     const tariffCode=op==='CLIENT_RETURN'?commercialCdekReturnTariff(this.env):null;
     if(op==='CLIENT_RETURN'&&tariffCode===null)return false;
     await tx.marketCommercialCdekReturnRequest.create({data:{orderId,kind:op,actorUserId:actor.sub,claimedAt:at,tariffCode}});
     return true;
    }
    assertWritable(o);
    if(op==='CREATE'){
     const b=unseal(this.env,s),contract=commercialCdekContract(this.env);
     if(!contract||b.packingPolicy.revision!==contract.revision||
      b.packingPolicy.divisorCm3PerKg!==contract.divisorCm3PerKg||b.packingPolicy.maxChargeableGrams!==contract.maxChargeableGrams||
      hash(b.sender)!==hash(contract.sender))return false;
     const quote=await this.drafts.requirePaidShipmentQuote(tx,orderId);
     const origin=quote.details.origin;
     const [currentOrigin]=await tx.$queryRaw<{revision:number;cityCode:number;pointCode:string}[]>`SELECT revision,"cityCode","pointCode"
       FROM "MarketWarehouseShippingOrigin" WHERE "warehouseId"=${o.warehouseId} AND carrier='CDEK' AND "dispatchMode"='DROP_OFF' FOR SHARE`;
     if(!currentOrigin||origin.revision!==currentOrigin.revision||b.origin.city!==currentOrigin.cityCode||
       b.origin.pointCode!==currentOrigin.pointCode)return false;
     await ordinaryGoods(tx,o);reserved(o);
     if(s.providerId||s.trackingNumber)return false;
    }else{
     if(!s.createClaimedAt||!s.providerId||!s.carrierState||!s.carrierCheckedAt||
      at.getTime()-s.carrierCheckedAt.getTime()>60_000)return false;
     if(op==='CANCEL'&&(s.carrierState!=='REGISTERED'||s.dispatchedAt||!s.carrierStatusAt||at<=s.carrierStatusAt))return false;
     if(op!=='CANCEL'&&!['REGISTERED','IN_TRANSIT','AT_PICKUP'].includes(s.carrierState))return false;
    }
    const field=op==='CREATE'?'createClaimedAt':op==='CANCEL'?'cancelClaimedAt':op==='WAYBILL'?'waybillClaimedAt':'barcodeClaimedAt';
    await tx.marketCommercialCdekShipment.update({where:{orderId},data:{[field]:at,reviewCode:null}});return true;
   },txOpts),
   record:(a,orderId,digest,e)=>this.db.$transaction(async tx=>{
    actorMatches(a);await checkAccount(tx);const o=await locked(tx,orderId),s=o.cdekShipment,at=await now(tx);
    if(!s||s.bindingDigest!==digest||!actor&&!['VERIFIED','REVIEW'].includes(e.kind))return false;
    const update=(data:Prisma.MarketCommercialCdekShipmentUpdateInput)=>tx.marketCommercialCdekShipment.update({where:{orderId},data});
    if(e.kind==='REVIEW'){
     // No later failed read may erase a confirmed terminal status. Review is an
     // advisory flag for unresolved live custody, not permission to retry POST.
     if(!commercialCarrierTerminal.has(s.carrierState??''))await update({reviewCode:e.reason});
     return true;
    }
    if(!s.createClaimedAt)return false;
    if(e.kind==='DOCUMENT_ACK'){
     const field=e.document==='waybill'?'waybillId':'barcodeId';
     if(!(e.document==='waybill'?s.waybillClaimedAt:s.barcodeClaimedAt)||(s[field]&&s[field]!==e.documentId))return false;
     await update({[field]:e.documentId});return true;
    }
    if(s.providerId&&s.providerId!==e.providerId)return false;
    if(e.kind==='CANCEL_ACK')return !!s.cancelClaimedAt&&s.providerId===e.providerId;
    if(e.kind==='ACK'){if(s.cancelClaimedAt)return false;await update({providerId:e.providerId});return true;}
    const sourceAt=new Date(e.observedAt);
    if(sourceAt.getTime()<s.createClaimedAt.getTime()-60_000||sourceAt.getTime()>at.getTime()+60_000||
     s.trackingNumber&&s.trackingNumber!==e.tracking||s.carrierStatusAt&&
     (sourceAt<s.carrierStatusAt||sourceAt.getTime()===s.carrierStatusAt.getTime()&&s.carrierStatus!==e.carrierStatus)||
     commercialCarrierTerminal.has(s.carrierState??'')&&(s.carrierState!==e.carrierState||s.carrierStatusAt?.getTime()!==sourceAt.getTime())||
     s.carrierState&&s.carrierState!=='REGISTERED'&&e.carrierState==='REGISTERED'||
     e.carrierState==='REMOVED'&&(!s.cancelClaimedAt||sourceAt<=s.cancelClaimedAt||s.dispatchedAt))
     return false;
    await update({providerId:e.providerId,trackingNumber:e.tracking,carrierStatus:e.carrierStatus,carrierState:e.carrierState,
     carrierStatusAt:sourceAt,carrierCheckedAt:at,reviewCode:null});
    return true;
   },txOpts),
  };
 }
}
function skuAlias(skuId:string){return 'U'+hash(['USD-CDEK-SKU-1',skuId]).slice(0,19);}
