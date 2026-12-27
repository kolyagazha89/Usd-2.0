import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {BadRequestException,ServiceUnavailableException} from '@nestjs/common';
import {LIVE_MARKET_RETURN_ORIGIN,prepareLivePayment,type LivePaymentIntent,type LivePaymentObservation,type LiveMerchantPolicy,type LiveReceiptLine} from './provider-live/yookassa-live';

export type CommercialPaymentAdmission={
 requestKey:string;
 merchant:LiveMerchantPolicy;
 // Trusted service input from approved per-SKU fiscal classification, never a buyer DTO.
 classifications:readonly {skuId:string;vatCode:number;marking:'NOT_REQUIRED'|'REQUIRED'|'UNCLASSIFIED'}[];
 deliveryVatCode?:number;
};
type SnapshotOrder={id:string;warehouseId:string;receivingMethod:'PICKUP'|'EVENT'|'COURIER';stageId:string|null;expiresAt:Date;
 deliveryQuoteId?:string|null;deliveryQuoteExpiresAt?:Date|null;
 goodsMinor:number;feeMinor:number;totalMinor:number;currency:string;
 lines:{inventory:{skuId:string};title:string;variant:string;quantity:number;priceMinor:number}[]};

const unavailable=()=>new ServiceUnavailableException('Снимок коммерческой оплаты требует проверки.');
const invalid=()=>new BadRequestException('Фискальные настройки или состав платежа не подтверждены.');
const ref=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function key(){
 const raw=process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;
 if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(raw))throw unavailable();
 const bytes=Buffer.from(raw,'base64url');
 if(bytes.length!==32||bytes.toString('base64url')!==raw)throw unavailable();
 return bytes;
}
const aad=(orderId:string,intentId:string,digest:string)=>Buffer.from('usd-market-payment-v1\0'+orderId+'\0'+intentId+'\0'+digest);

/** Canonical order amount, quantities and receipt contact are derived by the backend, not supplied by the buyer. */
export function buildCommercialPayment(order:SnapshotOrder,operationId:string,preparedAtMs:number,email:string,input:CommercialPaymentAdmission){
 try{
  if(input.merchant?.returnOrigin!==LIVE_MARKET_RETURN_ORIGIN||order.currency!=='RUB'||(order.receivingMethod!=='COURIER'&&order.feeMinor!==0)||!Array.isArray(input.classifications)||input.classifications.length!==order.lines.length)throw invalid();
  const classifications=new Map(input.classifications.map(row=>[row.skuId,row]));
  if(classifications.size!==order.lines.length)throw invalid();
  const lines=order.lines.map(line=>{
   const classification=classifications.get(line.inventory.skuId);
   if(!classification)throw invalid();
   const description=(line.title+' · '+line.variant).slice(0,128).replace(/[\uD800-\uDBFF]$/u,'').trim();
   const result:LiveReceiptLine={kind:'PRODUCT',skuId:line.inventory.skuId,description,quantity:line.quantity,unitMinor:line.priceMinor,
    vatCode:classification.vatCode,paymentSubject:'commodity',marking:classification.marking};
   return result;
  });
  if(order.receivingMethod==='COURIER'){
   if(!order.deliveryQuoteId||!order.deliveryQuoteExpiresAt||order.expiresAt>order.deliveryQuoteExpiresAt||order.stageId!==null)throw invalid();
  }else if(order.deliveryQuoteId!=null||order.deliveryQuoteExpiresAt!=null)throw invalid();
  if(order.feeMinor>0){
   if(typeof input.deliveryVatCode!=='number'||!Number.isSafeInteger(input.deliveryVatCode)||input.deliveryVatCode<1||input.deliveryVatCode>12)throw invalid();
   lines.push({kind:'DELIVERY',description:'Доставка заказа',quantity:1,unitMinor:order.feeMinor,vatCode:input.deliveryVatCode,
    paymentSubject:'service',marking:'NOT_APPLICABLE'});
  }else if(input.deliveryVatCode!==undefined)throw invalid();
  const receiving=order.receivingMethod==='EVENT'
   ?{method:'EVENT' as const,warehouseId:order.warehouseId,stageId:order.stageId!}
   :order.receivingMethod==='COURIER'?{method:'COURIER' as const,warehouseId:order.warehouseId,deliveryQuoteId:order.deliveryQuoteId!}
    :{method:'PICKUP' as const,warehouseId:order.warehouseId};
  return prepareLivePayment({version:1,orderId:order.id,operationId,quoteVersion:1,preparedAtMs,expiresAtMs:order.expiresAt.getTime(),
   receiving,merchant:input.merchant,customer:{email},currency:'RUB',goodsMinor:order.goodsMinor,feeMinor:order.feeMinor,totalMinor:order.totalMinor,lines});
 }catch{throw invalid()}
}
const revisionHash=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function fiscalPolicyDigest(i:LivePaymentIntent,approvalRevision?:string){
 const fields:unknown[]=[i.merchant,i.lines.map(l=>[l.skuId,l.vatCode,l.paymentSubject,l.marking])];
 if(approvalRevision!==undefined){if(!revisionHash(approvalRevision))throw unavailable();fields.push(approvalRevision);}
 return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
export function sealCommercialPayment(i:LivePaymentIntent,approvalRevision?:string){
 if(approvalRevision!==undefined&&!revisionHash(approvalRevision))throw unavailable();
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 cipher.setAAD(aad(i.orderId,i.operationId,i.digest));
 const payload=approvalRevision===undefined?i:{intent:i,approvalRevision};
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);
 return [approvalRevision===undefined?'v1':'v2',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
type CommercialSnapshotRow={orderId:string;id:string;snapshotDigest:string;snapshotCipher:string;shopId:string;amountMinor:number;currency:string;fiscalPolicyHash:string};
export function openCommercialPaymentBound(row:CommercialSnapshotRow){
 try{
  if(row.snapshotCipher.length>100_000)throw unavailable();
  const [v,iv,tag,body,...extra]=row.snapshotCipher.split('.');
  if((v!=='v1'&&v!=='v2')||extra.length||Buffer.from(iv,'base64url').length!==12||Buffer.from(tag,'base64url').length!==16)throw unavailable();
  const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url'));
  decipher.setAAD(aad(row.orderId,row.id,row.snapshotDigest));decipher.setAuthTag(Buffer.from(tag,'base64url'));
  const envelope=JSON.parse(Buffer.concat([decipher.update(Buffer.from(body,'base64url')),decipher.final()]).toString('utf8'));
  const approvalRevision=v==='v2'?envelope.approvalRevision:undefined;
  if(v==='v2'&&(!revisionHash(approvalRevision)||!isDeepStrictEqual(Object.keys(envelope).sort(),['approvalRevision','intent'])))throw unavailable();
  const raw=v==='v2'?envelope.intent:envelope,i=prepareLivePayment(raw);
  if(!isDeepStrictEqual(raw,i)||i.orderId!==row.orderId||i.operationId!==row.id||i.digest!==row.snapshotDigest||
   i.merchant.shopId!==row.shopId||i.totalMinor!==row.amountMinor||i.currency!==row.currency||fiscalPolicyDigest(i,approvalRevision)!==row.fiscalPolicyHash)throw unavailable();
  return {intent:i,approvalRevision};
 }catch{throw unavailable()}
}
// Historical read/reconciliation compatible with v1. New dispatch requires v2 approval binding.
export function openCommercialPayment(row:CommercialSnapshotRow){return openCommercialPaymentBound(row).intent;}

export function assertCommercialSnapshotOrder(i:LivePaymentIntent,order:SnapshotOrder){
 if(i.orderId!==order.id||i.receiving.warehouseId!==order.warehouseId||i.receiving.method!==order.receivingMethod||
  (i.receiving.method==='EVENT'?i.receiving.stageId!==order.stageId:order.stageId!==null)||
  (i.receiving.method==='COURIER'?(i.receiving.deliveryQuoteId!==order.deliveryQuoteId||!order.deliveryQuoteExpiresAt||order.expiresAt>order.deliveryQuoteExpiresAt):
   (order.deliveryQuoteId!=null||order.deliveryQuoteExpiresAt!=null))||
  i.expiresAtMs!==order.expiresAt.getTime()||i.goodsMinor!==order.goodsMinor||i.feeMinor!==order.feeMinor||i.totalMinor!==order.totalMinor||i.currency!==order.currency||
  i.lines.length!==order.lines.length+(order.feeMinor>0?1:0))throw unavailable();
 const delivery=i.lines.filter(line=>line.kind==='DELIVERY');
 if(delivery.length!==(order.feeMinor>0?1:0)||(delivery[0]&&(delivery[0].unitMinor!==order.feeMinor||delivery[0].quantity!==1)))throw unavailable();
 const bySku=new Map(i.lines.filter(line=>line.kind==='PRODUCT').map(line=>[line.skuId,line]));
 if(order.lines.some(line=>{
  const fiscal=bySku.get(line.inventory.skuId);
  return fiscal?.kind!=='PRODUCT'||fiscal.quantity!==line.quantity||fiscal.unitMinor!==line.priceMinor;
 }))throw unavailable();
}

/** Defense in depth on the typed output of a trusted live adapter call for this exact frozen intent.
 * No webhook or raw provider callback may enter the projection.
 */
export function validateCommercialObservation(i:LivePaymentIntent,o:LivePaymentObservation,now:number){
 const safeInt=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
 if(!o||!safeInt(o.observedAtMs)||o.observedAtMs<i.preparedAtMs-5000||o.observedAtMs>now+5000)throw unavailable();
 if(o.state==='UNKNOWN'){
  if(o.providerId!==null&&!ref(o.providerId))throw unavailable();
  if(!['NETWORK','HTTP','EVIDENCE','AMBIGUOUS','NO_MATCH','SCAN_LIMIT'].includes(o.reason)||o.confirmationUrl!==null)throw unavailable();
  return;
 }
 if(!['PENDING','SUCCEEDED','LATE_SUCCESS','CANCELED','REVIEW'].includes(o.state)||!ref(o.providerId)||o.amountMinor!==i.totalMinor||
  !safeInt(o.createdAtMs)||o.createdAtMs<i.preparedAtMs-5000||o.createdAtMs>o.observedAtMs+5000||
  (o.refundedMinor!==null&&(!safeInt(o.refundedMinor)||o.refundedMinor>i.totalMinor)))throw unavailable();
 if(o.state==='SUCCEEDED'||o.state==='LATE_SUCCESS'){
  if(o.refundedMinor!==0||!safeInt(o.capturedAtMs)||o.capturedAtMs<o.createdAtMs||o.capturedAtMs>o.observedAtMs+5000||
   ((o.capturedAtMs>=i.expiresAtMs)!==(o.state==='LATE_SUCCESS')))throw unavailable();
 }
 if((o.state==='CANCELED'||o.state==='PENDING')&&(o.capturedAtMs!==null||(o.refundedMinor!==null&&o.refundedMinor!==0)))throw unavailable();
}
