import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

// A server-only transport. It is intentionally not registered in MarketModule.
// A future commercial ledger must grant one durable first-dispatch authorization.
// Provider idempotency is limited to 24 h; neither timeout nor absence in a list permits a new POST.
// https://yookassa.ru/developers/using-api/interaction-format
const ORIGIN='https://api.yookassa.ru/v3';
/** The checkout lives inside USD at the canonical apex, never a separate merchant subdomain.
 * The previous app host is recognized ONLY in persisted historical snapshots, to keep their digest unchanged. */
export const LIVE_MARKET_RETURN_ORIGIN='https://usd-russia.ru' as const;
export const LEGACY_MARKET_RETURN_ORIGIN='https://app.usd-russia.ru' as const;
const historicalReturnOrigin=(origin:unknown)=>origin===LIVE_MARKET_RETURN_ORIGIN||origin===LEGACY_MARKET_RETURN_ORIGIN;
const maxAmount=100_100_000; // local bound, in minor RUB units; merchant limits can be stricter
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const providerKey=/^[A-Za-z0-9_-]{1,128}$/;
const shopKey=/^\d{1,20}$/;
const skewMs=5_000;
type NativeFiscalProvider='avanpost'|'yoo_receipt';
export type LiveMerchantPolicy={shopId:string;fiscalProvider:NativeFiscalProvider;taxSystemCode:number;policyVersion:string;returnOrigin:string};
export type LiveMerchantConfig=LiveMerchantPolicy&{secret:string};
export type LiveReceiptLine={kind:'PRODUCT'|'DELIVERY';skuId?:string;description:string;quantity:number;unitMinor:number;vatCode:number;paymentSubject:'commodity'|'service';
 marking:'NOT_REQUIRED'|'REQUIRED'|'UNCLASSIFIED'|'NOT_APPLICABLE'};
export type LiveReceiving={method:'PICKUP';warehouseId:string}|{method:'EVENT';warehouseId:string;stageId:string}|{method:'COURIER';warehouseId:string;deliveryQuoteId:string};
export type LivePaymentInput={version:1;orderId:string;operationId:string;quoteVersion:number;preparedAtMs:number;expiresAtMs:number;
 receiving:LiveReceiving;merchant:LiveMerchantPolicy;customer:{email:string;phone?:string};currency:'RUB';goodsMinor:number;feeMinor:number;totalMinor:number;lines:LiveReceiptLine[]};
type Frozen<T>=T extends object?{readonly [K in keyof T]:Frozen<T[K]>}:T;
export type LivePaymentIntent=Frozen<LivePaymentInput&{digest:string}>;

export type LiveFiscalKind='SETTLEMENT_FULL'|'REFUND_FULL_BEFORE_ISSUE'|'REFUND_PARTIAL_AFTER_ISSUE';
type ReturnLines={skuId:string;quantity:number}[];
type RecordedFiscalProof={registeredAtMs:number;fiscalDocumentNumber:string;fiscalStorageNumber:string;fiscalAttribute:string;reportedTaxSystemCode:number|null};
/** Private durable ledger entry, including previously verified identifiers and fiscal evidence. All amounts are derived again. */
export type LiveRecordedReturn={operationId:string;sourceId:string;sourceAtMs:number;preparedAtMs:number;dispatchUntilMs:number;returnLines:ReturnLines;
 refundDelivery?:true;providerId:string;receiptId:string;receiptProof:RecordedFiscalProof};
/** Inputs are private, trusted ledger proofs, never an operator/customer payload. Source references must be bound in DB under lock. */
export type LiveFiscalOperationInput={version:1;kind:LiveFiscalKind;operationId:string;original:LivePaymentIntent;paymentId:string;prepaymentReceiptId:string;
 sourceId:string;sourceAtMs:number;preparedAtMs:number;dispatchUntilMs:number;settlementReceiptId?:string;returnLines?:ReturnLines;approvedReturnMode?:'full_payment';
 /** The original one delivery fee may be returned once in full, only from an independently approved ledger source. */
 refundDelivery?:true;priorReturns?:LiveRecordedReturn[]};
export type LiveFiscalOperation=Frozen<LiveFiscalOperationInput&{lines:LiveReceiptLine[];amountMinor:number;digest:string}>;
export type LiveFiscalObservation={state:'UNKNOWN'|'REVIEW'|'PENDING'|'CANCELED'|'REGISTERED'|'OBSERVED';providerId:string|null;receiptId:string|null;amountMinor:number;
 /** A resulting receipt without a persisted POST locator can be OBSERVED, not attributed to the lost POST. */
 attribution:'NONE'|'BOUND'|'OBSERVED';registeredAtMs?:number;fiscalDocumentNumber?:string;fiscalStorageNumber?:string;fiscalAttribute?:string;reportedTaxSystemCode?:number|null};

type UnknownReason='NETWORK'|'HTTP'|'EVIDENCE'|'AMBIGUOUS'|'NO_MATCH'|'SCAN_LIMIT';
export type LivePaymentObservation=
 | {state:'UNKNOWN';providerId:string|null;reason:UnknownReason;confirmationUrl:null;observedAtMs:number}
 | {state:'PENDING'|'SUCCEEDED'|'LATE_SUCCESS'|'CANCELED'|'REVIEW';providerId:string;amountMinor:number;refundedMinor:number|null;createdAtMs:number;capturedAtMs:number|null;confirmationUrl:string|null;observedAtMs:number};
export type LiveReceiptObservation=
 | {state:'AWAITING'|'REVIEW';receiptId:null}
 | {state:'REGISTERED';receiptId:string;registeredAtMs:number;fiscalDocumentNumber:string;fiscalStorageNumber:string;fiscalAttribute:string;reportedTaxSystemCode:number|null};
export class LiveYooKassaError extends Error{
 constructor(readonly code:'INVALID_INTENT'|'INVALID_CONFIG'|'NOT_SENT'|'REQUIRES_EXTERNAL_FISCAL_RECONCILIATION'){
  // No raw provider error, credentials, buyer contact, redirect token or request body in exceptions/logs.
  super(code);this.name='LiveYooKassaError';
 }
}
class TransportFailure extends Error{constructor(readonly reason:UnknownReason){super(reason);}}
const invalid=():never=>{throw new LiveYooKassaError('INVALID_INTENT');};
const evidence=():never=>{throw new TransportFailure('EVIDENCE');};
function configInvalid():never{throw new LiveYooKassaError('INVALID_CONFIG');}
function ensure(condition:unknown):asserts condition{if(!condition)invalid();}
function proof(condition:unknown):asserts condition{if(!condition)evidence();}
function record(value:unknown):Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function matches(value:unknown,pattern:RegExp):value is string{return typeof value==='string'&&pattern.test(value);}
function integer(value:unknown,min:number,max:number):value is number{return typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;}
function hasControl(value:string){return [...value].some(char=>{const code=char.codePointAt(0)!;return code<32||code===127;});}
function plainText(value:unknown,max:number):value is string{return typeof value==='string'&&value.length>=1&&value.length<=max&&value.trim()===value&&!hasControl(value);}
function freeze<T>(value:T):Frozen<T>{if(typeof value==='object'&&value!==null){for(const inner of Object.values(value))freeze(inner);Object.freeze(value);}return value as Frozen<T>;}
/** Same exact non-routing merchant policy for independent read evidence. The only
 * tolerated routing change is the former known USD app host to the canonical apex.
 * This does not normalize or replace the original merchant object or authorize a write. */
export function sameLiveMerchantPolicyForEvidence(original:Readonly<LiveMerchantPolicy>,configured:Readonly<LiveMerchantPolicy>){
 try{
  const prior=fiscalPolicy(original),current=fiscalPolicy(configured,'current');
  return prior.shopId===current.shopId&&prior.fiscalProvider===current.fiscalProvider&&
   prior.taxSystemCode===current.taxSystemCode&&prior.policyVersion===current.policyVersion;
 }catch{return false;}
}
function fiscalPolicy(raw:Frozen<LiveMerchantPolicy>,mode:'snapshot'|'current'='snapshot'):LiveMerchantPolicy{
 ensure(raw&&matches(raw.shopId,shopKey)&&['avanpost','yoo_receipt'].includes(raw.fiscalProvider)&&integer(raw.taxSystemCode,1,6)&&matches(raw.policyVersion,providerKey)&&(mode==='current'?raw.returnOrigin===LIVE_MARKET_RETURN_ORIGIN:historicalReturnOrigin(raw.returnOrigin)));
 return {shopId:raw.shopId,fiscalProvider:raw.fiscalProvider,taxSystemCode:raw.taxSystemCode,policyVersion:raw.policyVersion,returnOrigin:raw.returnOrigin};
}
function customerReceipt(raw:Frozen<LivePaymentInput['customer']>):LivePaymentInput['customer']{
 // Native YooKassa receipts require e-mail even if a phone is supplied.
 // https://yookassa.ru/developers/api (Receipt.customer)
 ensure(raw&&matches(raw.email,/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u)&&raw.email.length<=128&&!hasControl(raw.email));
 ensure(raw.phone===undefined||matches(raw.phone,/^\+?[1-9]\d{7,14}$/));
 return {email:raw.email,...(raw.phone===undefined?{}:{phone:raw.phone.replace(/^\+/,'')})};
}
function receivingSnapshot(raw:Frozen<LiveReceiving>):LiveReceiving{
 ensure(raw&&matches(raw.warehouseId,providerKey));
 if(raw.method==='PICKUP'){ensure(!Object.hasOwn(raw,'stageId')&&!Object.hasOwn(raw,'deliveryQuoteId'));return {method:raw.method,warehouseId:raw.warehouseId};}
 if(raw.method==='EVENT'){ensure(matches(raw.stageId,providerKey)&&!Object.hasOwn(raw,'deliveryQuoteId'));return {method:raw.method,warehouseId:raw.warehouseId,stageId:raw.stageId};}
 ensure(raw.method==='COURIER'&&matches(raw.deliveryQuoteId,providerKey)&&!Object.hasOwn(raw,'stageId'));
 return {method:raw.method,warehouseId:raw.warehouseId,deliveryQuoteId:raw.deliveryQuoteId};
}
function fiscalLine(raw:Frozen<LiveReceiptLine>):LiveReceiptLine{
 ensure(raw&&plainText(raw.description,128)&&integer(raw.quantity,1,999)&&integer(raw.unitMinor,1,maxAmount)&&integer(raw.vatCode,1,12));
 // This first native fiscal adapter covers only explicitly classified NON-markable merchandise and delivery.
 // Marked/unknown products must remain unsellable until exact approved marking/receipt protocol exists.
 // Do not infer marking status or VAT from category/name, or silently change payment_subject.
 // https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values
 if(raw.kind==='PRODUCT'){
  ensure(matches(raw.skuId,providerKey)&&raw.marking==='NOT_REQUIRED'&&raw.paymentSubject==='commodity');
  return {kind:'PRODUCT',skuId:raw.skuId,description:raw.description,quantity:raw.quantity,unitMinor:raw.unitMinor,vatCode:raw.vatCode,paymentSubject:raw.paymentSubject,marking:raw.marking};
 }
 ensure(raw.kind==='DELIVERY'&&raw.skuId===undefined&&raw.quantity===1&&raw.marking==='NOT_APPLICABLE'&&raw.paymentSubject==='service');
 return {kind:'DELIVERY',description:raw.description,quantity:1,unitMinor:raw.unitMinor,vatCode:raw.vatCode,paymentSubject:raw.paymentSubject,marking:raw.marking};
}
/** Caller must construct this trusted input from the frozen order, verified receipt contact, and approved merchant policies.
 * It is NOT a checkout DTO. The hash pins the canonical JSON and precise payload after creation. Store it privately before dispatch.
 */
export function prepareLivePayment(raw:Frozen<LivePaymentInput>):LivePaymentIntent{
 ensure(raw&&raw.version===1&&matches(raw.orderId,providerKey)&&matches(raw.operationId,uuid4)&&integer(raw.quoteVersion,1,2147483647));
 ensure(integer(raw.preparedAtMs,1,8_640_000_000_000_000)&&integer(raw.expiresAtMs,raw.preparedAtMs+1,8_640_000_000_000_000)&&raw.expiresAtMs-raw.preparedAtMs<=3_600_000);
 ensure(raw.currency==='RUB'&&integer(raw.goodsMinor,1,maxAmount)&&integer(raw.feeMinor,0,maxAmount)&&integer(raw.totalMinor,1,maxAmount));
 ensure(Array.isArray(raw.lines)&&raw.lines.length>0&&raw.lines.length<=80);
 const merchant=fiscalPolicy(raw.merchant),customer=customerReceipt(raw.customer),receiving=receivingSnapshot(raw.receiving),lines=raw.lines.map(fiscalLine);
 const goods=lines.filter(line=>line.kind==='PRODUCT'),delivery=lines.filter(line=>line.kind==='DELIVERY');
 ensure(goods.length>0&&new Set(goods.map(l=>l.skuId)).size===goods.length&&goods.reduce((n,l)=>n+l.quantity*l.unitMinor,0)===raw.goodsMinor);
 ensure(delivery.length<2&&(delivery[0]?.unitMinor??0)===raw.feeMinor&&(receiving.method==='COURIER'||raw.feeMinor===0)&&raw.goodsMinor+raw.feeMinor===raw.totalMinor);
 lines.sort((a,b)=>{const aKey=a.skuId??'',bKey=b.skuId??'';return aKey<bKey?-1:aKey>bKey?1:0;});
 const clean:LivePaymentInput={version:1,orderId:raw.orderId,operationId:raw.operationId,quoteVersion:raw.quoteVersion,preparedAtMs:raw.preparedAtMs,expiresAtMs:raw.expiresAtMs,receiving,merchant,customer,currency:raw.currency,goodsMinor:raw.goodsMinor,feeMinor:raw.feeMinor,totalMinor:raw.totalMinor,lines};
 const digest=createHash('sha256').update('usd-market-live-payment-v1\0').update(JSON.stringify(clean),'utf8').digest('hex');
 return freeze({...clean,digest});
}
function verifiedSnapshot(raw:LivePaymentIntent,config:LiveMerchantPolicy,mode:'read'|'write'):LivePaymentIntent{
 const clean=prepareLivePayment(raw);
 // A historical intent remains legitimate after the fiscal policy changes. Only new writes require the
 // whole current policy; reads bind the same merchant plus the intact historical quote/fiscal digest.
 ensure(isDeepStrictEqual(clean,raw)&&clean.merchant.shopId===config.shopId&&(mode==='read'||(clean.merchant.returnOrigin===LIVE_MARKET_RETURN_ORIGIN&&isDeepStrictEqual(clean.merchant,config))));
 return clean;
}
type FiscalWindow=Pick<LiveFiscalOperationInput,'operationId'|'sourceId'|'sourceAtMs'|'preparedAtMs'|'dispatchUntilMs'>;
function fiscalWindow(raw:Frozen<FiscalWindow>,original:LivePaymentIntent):FiscalWindow{
 ensure(raw&&matches(raw.operationId,uuid4)&&raw.operationId!==original.operationId&&matches(raw.sourceId,providerKey));
 ensure(integer(raw.sourceAtMs,original.preparedAtMs,8_640_000_000_000_000)&&integer(raw.preparedAtMs,raw.sourceAtMs,8_640_000_000_000_000)&&integer(raw.dispatchUntilMs,raw.preparedAtMs+1,8_640_000_000_000_000)&&raw.dispatchUntilMs-raw.preparedAtMs<=3_600_000);
 return {operationId:raw.operationId,sourceId:raw.sourceId,sourceAtMs:raw.sourceAtMs,preparedAtMs:raw.preparedAtMs,dispatchUntilMs:raw.dispatchUntilMs};
}
function normalizedReturnLines(raw:Frozen<ReturnLines>|undefined,refundDelivery:true|undefined):ReturnLines{
 ensure((refundDelivery===undefined||refundDelivery===true)&&Array.isArray(raw)&&raw.length<=80&&(raw.length>0||refundDelivery===true));
 const requests=raw.map(r=>{ensure(r&&matches(r.skuId,providerKey)&&integer(r.quantity,1,999));return {skuId:r.skuId,quantity:r.quantity};}).sort((a,b)=>a.skuId<b.skuId?-1:a.skuId>b.skuId?1:0);
 ensure(new Set(requests.map(r=>r.skuId)).size===requests.length);
 return requests;
}
function returnLines(original:LivePaymentIntent,requests:Frozen<ReturnLines>,refundDelivery:true|undefined){
 const lines:LiveReceiptLine[]=requests.map(r=>{const line=original.lines.find(l=>l.kind==='PRODUCT'&&l.skuId===r.skuId);ensure(line&&line.quantity>=r.quantity);return {...line,quantity:r.quantity};});
 if(refundDelivery){const fee=original.lines.find(l=>l.kind==='DELIVERY');ensure(fee&&original.feeMinor===fee.unitMinor);lines.push({...fee});}
 return lines;
}
function totalLines(lines:readonly Frozen<LiveReceiptLine>[]){return lines.reduce((n,l)=>n+l.quantity*l.unitMinor,0);}
function normalizedFiscalProof(raw:Frozen<RecordedFiscalProof>,taxSystemCode:number,earliest:number):RecordedFiscalProof{
 ensure(raw&&integer(raw.registeredAtMs,earliest-skewMs,8_640_000_000_000_000)&&matches(raw.fiscalDocumentNumber,/^\d{1,20}$/)&&matches(raw.fiscalStorageNumber,/^\d{1,32}$/)&&matches(raw.fiscalAttribute,/^\d{1,20}$/)&&(raw.reportedTaxSystemCode===null||raw.reportedTaxSystemCode===taxSystemCode));
 return {registeredAtMs:raw.registeredAtMs,fiscalDocumentNumber:raw.fiscalDocumentNumber,fiscalStorageNumber:raw.fiscalStorageNumber,fiscalAttribute:raw.fiscalAttribute,reportedTaxSystemCode:raw.reportedTaxSystemCode};
}
const fiscalDocKey=(r:Frozen<RecordedFiscalProof>)=>[r.fiscalStorageNumber,r.fiscalDocumentNumber].map(n=>n.replace(/^0+(?=\d)/,'')).join(':');
function composeFiscalSnapshot(raw:Frozen<LiveFiscalOperationInput>,original:LivePaymentIntent,window:FiscalWindow,history:LiveRecordedReturn[],lines:LiveReceiptLine[],requests?:ReturnLines):LiveFiscalOperation{
 const extra=raw.kind==='REFUND_PARTIAL_AFTER_ISSUE'?{settlementReceiptId:raw.settlementReceiptId,returnLines:requests,approvedReturnMode:raw.approvedReturnMode,...(raw.refundDelivery?{refundDelivery:true as const}:{}),...(history.length?{priorReturns:history}:{})}:{};
 // Preserve key order in v1 so existing initial operation snapshots remain valid.
 const value:LiveFiscalOperationInput&{lines:LiveReceiptLine[];amountMinor:number}={version:1,kind:raw.kind,operationId:window.operationId,original,paymentId:raw.paymentId,prepaymentReceiptId:raw.prepaymentReceiptId,sourceId:window.sourceId,sourceAtMs:window.sourceAtMs,preparedAtMs:window.preparedAtMs,dispatchUntilMs:window.dispatchUntilMs,...extra,lines,amountMinor:totalLines(lines)};
 return freeze({...value,digest:createHash('sha256').update('usd-market-live-followup-v1\0').update(JSON.stringify(value),'utf8').digest('hex')});
}
function fromRecordedReturn(o:LiveFiscalOperation,entry:Frozen<LiveRecordedReturn>,earlier:Frozen<LiveRecordedReturn[]>):LiveFiscalOperation{
 const lines=returnLines(o.original,entry.returnLines,entry.refundDelivery),raw={...o,...entry,kind:'REFUND_PARTIAL_AFTER_ISSUE' as const};
 // Use only canonical fields; later operation options never flow into earlier metadata/digest.
 const priorRaw={...raw,refundDelivery:entry.refundDelivery,priorReturns:undefined};
 return composeFiscalSnapshot(priorRaw,o.original,fiscalWindow(entry,o.original),earlier.map(e=>({...e,returnLines:e.returnLines.map(r=>({...r})),receiptProof:{...e.receiptProof}})),lines,entry.returnLines.map(r=>({...r})));
}
/** Derive every line from the persisted live charge and every prior refund; no caller-supplied aggregate or arbitrary amount. */
export function prepareLiveFiscalOperation(raw:Frozen<LiveFiscalOperationInput>):LiveFiscalOperation{
 ensure(raw&&raw.version===1&&matches(raw.paymentId,providerKey)&&matches(raw.prepaymentReceiptId,providerKey)&&raw.paymentId!==raw.prepaymentReceiptId);
 const original=prepareLivePayment(raw.original);ensure(isDeepStrictEqual(original,raw.original));const window=fiscalWindow(raw,original);
 if(raw.kind!=='REFUND_PARTIAL_AFTER_ISSUE'){
  ensure((raw.kind==='SETTLEMENT_FULL'||raw.kind==='REFUND_FULL_BEFORE_ISSUE')&&raw.settlementReceiptId===undefined&&raw.returnLines===undefined&&raw.approvedReturnMode===undefined&&raw.refundDelivery===undefined&&raw.priorReturns===undefined);
  return composeFiscalSnapshot(raw,original,window,[],original.lines.map(l=>({...l})));
 }
 ensure(matches(raw.settlementReceiptId,providerKey)&&raw.settlementReceiptId!==raw.prepaymentReceiptId&&raw.settlementReceiptId!==raw.paymentId&&raw.approvedReturnMode==='full_payment');
 ensure(raw.priorReturns===undefined||(Array.isArray(raw.priorReturns)&&raw.priorReturns.length>0&&raw.priorReturns.length<=30));
 const usedIds=new Set([raw.paymentId,raw.prepaymentReceiptId,raw.settlementReceiptId]),usedOperations=new Set([original.operationId,window.operationId]),usedSources=new Set([window.sourceId]),docs=new Set<string>(),qty=new Map<string,number>(),history:LiveRecordedReturn[]=[];
 let cumulative=0,feeRefunded=false,previousPreparedAt=original.preparedAtMs,previousSourceAt=original.preparedAtMs;
 const addReturn=(requests:ReturnLines,refundDelivery:true|undefined)=>{
  const lines=returnLines(original,requests,refundDelivery),amount=totalLines(lines);
  // A full ORIGINAL-amount after-issue refund would trigger the native prepayment auto receipt.
  // Never simulate a partial by splitting that full physical return. Explicit prior operations only.
  if(amount===original.totalMinor&&cumulative===0)throw new LiveYooKassaError('REQUIRES_EXTERNAL_FISCAL_RECONCILIATION');
  ensure(integer(amount,100,original.totalMinor-100));
  if(refundDelivery){ensure(!feeRefunded);feeRefunded=true;}
  for(const l of lines){if(l.kind==='PRODUCT'){const id=l.skuId!,q=(qty.get(id)??0)+l.quantity;ensure(q<=original.lines.find(i=>i.skuId===id)!.quantity);qty.set(id,q);}}
  cumulative+=amount;ensure(cumulative<=original.totalMinor&&(cumulative===original.totalMinor||cumulative<=original.totalMinor-100));
  return lines;
 };
 for(const h of raw.priorReturns??[]){
  const w=fiscalWindow(h,original),requests=normalizedReturnLines(h.returnLines,h.refundDelivery),receiptProof=normalizedFiscalProof(h.receiptProof,original.merchant.taxSystemCode,w.preparedAtMs);
  ensure(!usedOperations.has(w.operationId)&&!usedSources.has(w.sourceId)&&w.preparedAtMs>=previousPreparedAt&&w.sourceAtMs>=previousSourceAt&&receiptProof.registeredAtMs<=window.preparedAtMs+skewMs);
  ensure(matches(h.providerId,providerKey)&&matches(h.receiptId,providerKey)&&h.providerId!==h.receiptId&&!usedIds.has(h.providerId)&&!usedIds.has(h.receiptId)&&!docs.has(fiscalDocKey(receiptProof)));
  usedIds.add(h.providerId);usedIds.add(h.receiptId);usedOperations.add(w.operationId);usedSources.add(w.sourceId);docs.add(fiscalDocKey(receiptProof));
  addReturn(requests,h.refundDelivery);ensure(cumulative<original.totalMinor);
  history.push({...w,returnLines:requests,...(h.refundDelivery?{refundDelivery:true as const}:{}),providerId:h.providerId,receiptId:h.receiptId,receiptProof});
  previousPreparedAt=receiptProof.registeredAtMs;previousSourceAt=w.sourceAtMs;
 }
 ensure(window.preparedAtMs>=previousPreparedAt&&window.sourceAtMs>=previousSourceAt);
 const requests=normalizedReturnLines(raw.returnLines,raw.refundDelivery),lines=addReturn(requests,raw.refundDelivery);
 return composeFiscalSnapshot(raw,original,window,history,lines,requests);
}
function fiscalOperation(raw:LiveFiscalOperation,config:LiveMerchantPolicy,mode:'read'|'write'){
 const clean=prepareLiveFiscalOperation(raw);ensure(isDeepStrictEqual(raw,clean));verifiedSnapshot(clean.original,config,mode);return clean;
}

function money(minor:number){return {value:Math.floor(minor/100)+'.'+String(minor%100).padStart(2,'0'),currency:'RUB'};}
function parseMoney(value:unknown):number|null{
 const r=record(value);if(r.currency!=='RUB'||!matches(r.value,/^(?:0|[1-9]\d{0,7})\.\d{2}$/))return null;
 const [whole,fraction]=r.value.split('.');const n=Number(whole)*100+Number(fraction);return integer(n,0,maxAmount)?n:null;
}
function metadata(i:LivePaymentIntent){return {market_order_id:i.orderId,market_attempt_id:i.operationId,market_quote_digest:i.digest};}
type ReceiptMode='full_prepayment'|'full_payment';
function fiscalWireItems(lines:readonly Frozen<LiveReceiptLine>[],mode:ReceiptMode){return lines.map(l=>({description:l.description,quantity:l.quantity.toFixed(3),amount:money(l.unitMinor),vat_code:l.vatCode,payment_subject:l.paymentSubject,payment_mode:mode}));}
function wireItems(i:LivePaymentIntent){return fiscalWireItems(i.lines,'full_prepayment');}
function paymentBody(i:LivePaymentIntent){
 ensure(i.merchant.returnOrigin===LIVE_MARKET_RETURN_ORIGIN);
 // Native receipts ignore tax_system_code; don't transmit it as if it were the active tax regime.
 // Keep the approved regime in the immutable policy and check the returned value if it exists.
 // https://yookassa.ru/developers/api (Receipt.tax_system_code)
 return {amount:money(i.totalMinor),capture:true,confirmation:{type:'redirect',return_url:LIVE_MARKET_RETURN_ORIGIN+'/market/orders/'+encodeURIComponent(i.orderId)},
  description:'Заказ USD '+i.orderId.slice(0,116),metadata:metadata(i),receipt:{customer:i.customer,items:wireItems(i)}};
}
function sameMetadata(raw:unknown,i:LivePaymentIntent){const m=record(raw);return Object.entries(metadata(i)).every(([k,v])=>m[k]===v);}
function boundPayment(value:unknown,i:LivePaymentIntent,providerId?:string){
 const p=record(value);proof(matches(p.id,providerKey)&&(providerId===undefined||p.id===providerId)&&p.test===false&&record(p.recipient).account_id===i.merchant.shopId&&parseMoney(p.amount)===i.totalMinor&&sameMetadata(p.metadata,i));
 return {p,id:p.id};
}
function isoTime(raw:unknown):number|null{
 if(typeof raw!=='string')return null;
 // Provider `registered_at` uses ISO 8601 and may include a numeric UTC offset, not just Z.
 // Validate the calendar and clock before offset arithmetic; Date.parse alone normalizes invalid dates.
 const parts=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(raw);
 if(!parts||parts[1].startsWith('0000-'))return null;
 const [,local,fraction='',offset]=parts,canonical=local+'.'+fraction.padEnd(3,'0')+'Z';
 const localMs=Date.parse(canonical);
 if(!Number.isFinite(localMs)||new Date(localMs).toISOString()!==canonical)return null;
 if(offset==='Z')return localMs;
 const hours=Number(offset.slice(1,3)),minutes=Number(offset.slice(4,6));
 // This contract accepts actual civil-zone offsets (±14:00), not impossible hours,
 // sub-millisecond precision or an explicitly unknown offset (-00:00).
 if(hours>14||minutes>59||(hours===14&&minutes!==0)||offset==='-00:00')return null;
 const instant=localMs-(offset.startsWith('-')?-1:1)*(hours*60+minutes)*60_000;
 if(!Number.isSafeInteger(instant)||!/^\d{4}-/.test(new Date(instant).toISOString())||new Date(instant).getUTCFullYear()<1)return null;
 return instant;
}
function confirmation(raw:unknown):string|null{
 const r=record(raw);if(r.type!=='redirect'||typeof r.confirmation_url!=='string'||r.confirmation_url.length>4096||(hasControl(r.confirmation_url)||/\s/u.test(r.confirmation_url)))return null;
 try{const u=new URL(r.confirmation_url);if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!['yoomoney.ru','yookassa.ru'].includes(u.hostname))return null;return u.href;}
 catch{return null;}
}
function unknown(providerId:string|null,reason:UnknownReason,observedAtMs:number):LivePaymentObservation{return {state:'UNKNOWN',providerId,reason,confirmationUrl:null,observedAtMs};}
function observePayment(raw:unknown,i:LivePaymentIntent,boundId:string,now:number):LivePaymentObservation{
 const {p,id}=boundPayment(raw,i,boundId);const createdAtMs=isoTime(p.created_at);
 proof(createdAtMs!==null&&createdAtMs>=i.preparedAtMs-skewMs&&createdAtMs<=now+skewMs);
 let state:'PENDING'|'SUCCEEDED'|'LATE_SUCCESS'|'CANCELED'|'REVIEW'='REVIEW',link:string|null=null;
 const capturedAtMs=isoTime(p.captured_at),refundedMinor=parseMoney(p.refunded_amount);
 if(p.status==='succeeded'){
  proof(p.paid===true);
  // Paid, but possibly late, refunded or ambiguous. REVIEW is not an unpaid state.
  if(refundedMinor===0&&capturedAtMs!==null&&capturedAtMs>=createdAtMs&&capturedAtMs<=now+skewMs){
   state=capturedAtMs>=i.expiresAtMs?'LATE_SUCCESS':'SUCCEEDED';
  }
 }else if(p.status==='pending'){
  proof(p.paid===false);
  if((p.refunded_amount===undefined||refundedMinor===0)&&p.captured_at===undefined){
   link=confirmation(p.confirmation);state=link?'PENDING':'REVIEW';
  }
 }else if(p.status==='canceled'){
  proof(p.paid===false);
  if((p.refunded_amount===undefined||refundedMinor===0)&&p.captured_at===undefined)state='CANCELED';
 }
 // An unexpected provider status (e.g. waiting_for_capture in one-stage checkout) requires review, never release.
 return {state,providerId:id,amountMinor:i.totalMinor,refundedMinor,createdAtMs,capturedAtMs,confirmationUrl:link,observedAtMs:now};
}
function failureReason(error:unknown):UnknownReason{return error instanceof TransportFailure?error.reason:'EVIDENCE';}
function receiptIdentity(raw:unknown,paymentId:string,id?:string){const r=record(raw);proof(matches(r.id,providerKey)&&(id===undefined||r.id===id)&&r.type==='payment'&&r.payment_id===paymentId&&(r.refund_id===undefined||r.refund_id===null)&&(r.on_behalf_of===undefined||r.on_behalf_of===null));return {r,id:r.id};}
function quantity(value:unknown):number|null{
 if(typeof value==='number')return integer(value,1,999)?value:null;
 if(!matches(value,/^[1-9]\d{0,2}(?:\.0+)?$/))return null;
 return Number(value);
}
function receiptItemFingerprint(value:unknown,mode:ReceiptMode){
 const r=record(value),qty=quantity(r.quantity),unit=parseMoney(r.amount);
 proof(plainText(r.description,128)&&qty!==null&&unit!==null&&integer(r.vat_code,1,12)&&r.payment_mode===mode&&['commodity','service'].includes(String(r.payment_subject)));
 return JSON.stringify([r.description,qty,unit,r.vat_code,r.payment_subject,r.payment_mode]);
}
function receiptItems(values:unknown,mode:ReceiptMode='full_prepayment'){proof(Array.isArray(values)&&values.length>0&&values.length<=80);return values.map(v=>receiptItemFingerprint(v,mode)).sort();}
function fiscalFields(r:Record<string,unknown>){return matches(r.fiscal_document_number,/^\d{1,20}$/)&&matches(r.fiscal_storage_number,/^\d{1,32}$/)&&matches(r.fiscal_attribute,/^\d{1,20}$/);}

function operationResult(o:LiveFiscalOperation,state:LiveFiscalObservation['state'],providerId:string|null=null,attribution:LiveFiscalObservation['attribution']='NONE'):LiveFiscalObservation{return {state,providerId,receiptId:null,amountMinor:o.amountMinor,attribution};}
function refundMetadata(o:LiveFiscalOperation){return {market_order_id:o.original.orderId,market_refund_id:o.operationId,market_refund_digest:o.digest};}
function operationBody(o:LiveFiscalOperation):Record<string,unknown>{
 if(o.kind==='SETTLEMENT_FULL')return {type:'payment',payment_id:o.paymentId,send:true,customer:o.original.customer,items:fiscalWireItems(o.lines,'full_payment'),settlements:[{type:'prepayment',amount:money(o.amountMinor)}]};
 // Native full refund generates the receipt from the original payment; do not send a substitute receipt.
 // Since 21 November 2025 Refund.metadata is documented and echoed, pin the exact local operation/digest there.
 return {payment_id:o.paymentId,amount:money(o.amountMinor),metadata:refundMetadata(o),...(o.kind==='REFUND_PARTIAL_AFTER_ISSUE'?{receipt:{customer:o.original.customer,items:fiscalWireItems(o.lines,'full_payment')}}:{})};
}
function boundRefund(raw:unknown,o:LiveFiscalOperation,now:number,boundId?:string){
 const r=record(raw),m=record(r.metadata),createdAt=isoTime(r.created_at);
 proof(matches(r.id,providerKey)&&(boundId===undefined||r.id===boundId)&&r.payment_id===o.paymentId&&parseMoney(r.amount)===o.amountMinor&&Object.entries(refundMetadata(o)).every(([k,v])=>m[k]===v)&&createdAt!==null&&createdAt>=o.preparedAtMs-skewMs&&createdAt<=now+skewMs&&['pending','succeeded','canceled'].includes(String(r.status)));
 return {r,id:r.id,createdAt};
}
function followupReceiptIdentity(raw:unknown,o:LiveFiscalOperation,id:string,refundId?:string){
 if(refundId===undefined)return receiptIdentity(raw,o.paymentId,id).r;
 const r=record(raw);proof(matches(r.id,providerKey)&&r.id===id&&r.type==='refund'&&r.refund_id===refundId&&(r.payment_id===undefined||r.payment_id===null||r.payment_id===o.paymentId)&&(r.on_behalf_of===undefined||r.on_behalf_of===null));return r;
}
function registeredReceipt(summary:Record<string,unknown>,detail:Record<string,unknown>,o:LiveFiscalOperation,lines:readonly Frozen<LiveReceiptLine>[],mode:ReceiptMode,tender:'cashless'|'prepayment',amountMinor:number,earliest:number,now:number){
 proof(summary.status==='succeeded'&&detail.status==='succeeded');const expected=receiptItems(fiscalWireItems(lines,mode),mode);
 proof(isDeepStrictEqual(receiptItems(summary.items,mode),expected)&&isDeepStrictEqual(receiptItems(detail.items,mode),expected));
 const registeredAtMs=isoTime(detail.registered_at);proof(registeredAtMs!==null&&registeredAtMs>=earliest-skewMs&&registeredAtMs<=now+skewMs&&fiscalFields(detail));
 const settlements=detail.settlements;proof(Array.isArray(settlements)&&settlements.length===1&&record(settlements[0]).type===tender&&parseMoney(record(settlements[0]).amount)===amountMinor);
 const tax=detail.tax_system_code;proof(tax===undefined||tax===o.original.merchant.taxSystemCode);
 if(Object.hasOwn(summary,'registered_at'))proof(isoTime(summary.registered_at)===registeredAtMs);
 for(const field of ['settlements','tax_system_code','fiscal_storage_number','fiscal_document_number','fiscal_attribute','fiscal_provider_id'])if(Object.hasOwn(summary,field))proof(isDeepStrictEqual(summary[field],detail[field]));
 return {registeredAtMs,fiscalDocumentNumber:String(detail.fiscal_document_number),fiscalStorageNumber:String(detail.fiscal_storage_number),fiscalAttribute:String(detail.fiscal_attribute),reportedTaxSystemCode:tax===undefined?null:Number(tax)};
}

type FiscalProof=ReturnType<typeof registeredReceipt>;
function distinctFiscalIdentity(a:FiscalProof,b:FiscalProof){
 // The fiscal storage + fiscal document number uniquely identifies the underlying fiscal document;
 // a differing or re-formatted attribute cannot authorize the same document twice.
 const canonical=(n:string)=>n.replace(/^0+(?=\d)/,'');
 proof(canonical(a.fiscalStorageNumber)!==canonical(b.fiscalStorageNumber)||canonical(a.fiscalDocumentNumber)!==canonical(b.fiscalDocumentNumber));
}

/** A bounded native-fiscal transport. No DTO, DB mutation, scheduler, webhook, sandbox fallback or endpoint override.
 * `dispatch()` must be called only after persisting the exact intent plus atomic first-dispatch claim. Never use a retry path to call it again after UNKNOWN.
 * `readPayment()` consumes only a locally stored provider locator; callback/redirect payloads are not evidence.
 * `recoverPayment()` never POSTs; absence, ambiguous or incomplete scan means UNKNOWN. Ledger owns authorization and retention.
 */
export class LiveYooKassaMerchant{
 private readonly policy:LiveMerchantPolicy;
 readonly #auth:string;
 constructor(config:LiveMerchantConfig,private readonly http:typeof fetch=fetch,private readonly clock:()=>number=Date.now){
  try{this.policy=freeze(fiscalPolicy(config,'current'));}catch{configInvalid();}
  // Use exclusively a merchant-generated live key. The authoritative distinction is also checked with GET /me (test:false).
  if(!matches(config.secret,/^live_[A-Za-z0-9_-]{8,256}$/))configInvalid();
  this.#auth='Basic '+Buffer.from(config.shopId+':'+config.secret,'utf8').toString('base64');
 }
 private async json(path:string,signal:AbortSignal,body?:Record<string,unknown>,key?:string,maxBytes=512*1024):Promise<unknown>{
  try{
   const headers:Record<string,string>={Accept:'application/json',Authorization:this.#auth};
   if(body){proof(matches(key,uuid4));headers['Content-Type']='application/json';headers['Idempotence-Key']=key;}
   const res=await this.http(ORIGIN+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
   if(res.status!==200){await res.body?.cancel();throw new TransportFailure('HTTP');}
   const reader=res.body?.getReader();proof(reader);const chunks:Uint8Array[]=[];let total=0;
   try{for(;;){const chunk=await reader.read();if(chunk.done)break;total+=chunk.value.byteLength;if(total>maxBytes){await reader.cancel();evidence();}chunks.push(chunk.value);}}
   finally{reader.releaseLock();}
   try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{evidence();}
  }catch(e){if(e instanceof TransportFailure)throw e;throw new TransportFailure('NETWORK');}
 }
 private async attest(signal:AbortSignal,mode:'read'|'write'){
  // Official /me response: account_id/status/test/fiscalization.enabled/provider.
  // The documented settings method is scoped to marketplace, partner OAuth or payout gateway.
  // Ordinary merchant Basic access is NOT guaranteed: fail closed until the signed-in merchant confirms this capability.
  // https://yookassa.ru/developers/api (Settings, GET /me)
  const r=record(await this.json('/me',signal)),f=record(r.fiscalization);
  proof(r.account_id===this.policy.shopId&&r.test===false&&(r.status==='enabled'||mode==='read'&&r.status==='disabled'));
  // Existing charged money and historical receipts must remain observable during a fiscal outage or
  // a policy change. Only first dispatch requires the current write-ready fiscal settings.
  if(mode==='write')proof(f.enabled===true&&f.provider===this.policy.fiscalProvider&&
    (!Object.hasOwn(r,'fiscalization_enabled')||r.fiscalization_enabled===true));
 }
 private async getPayment(i:LivePaymentIntent,id:string,signal:AbortSignal){
  try{proof(matches(id,providerKey));const p=await this.json('/payments/'+encodeURIComponent(id),signal);return observePayment(p,i,id,this.clock());}
  catch(e){return unknown(id,failureReason(e),this.clock());}
 }
 async dispatch(raw:LivePaymentIntent):Promise<LivePaymentObservation>{
  const signal=AbortSignal.timeout(30_000);let i:LivePaymentIntent;
  try{i=verifiedSnapshot(raw,this.policy,'write');const now=this.clock();ensure(integer(now,i.preparedAtMs,i.expiresAtMs-1));await this.attest(signal,'write');ensure(integer(this.clock(),i.preparedAtMs,i.expiresAtMs-1));}
  catch{throw new LiveYooKassaError('NOT_SENT');}
  // No retry: a success response is just a bound locator until the following GET.
  let id:string|null=null;
  try{id=boundPayment(await this.json('/payments',signal,paymentBody(i),i.operationId),i).id;return await this.getPayment(i,id,signal);}
  catch(e){return unknown(id,failureReason(e),this.clock());}
 }
 async readPayment(raw:LivePaymentIntent,boundId:string):Promise<LivePaymentObservation>{
  const signal=AbortSignal.timeout(30_000);try{const i=verifiedSnapshot(raw,this.policy,'read');proof(matches(boundId,providerKey));
   await this.attest(signal,'read');return await this.getPayment(i,boundId,signal);
  }catch(e){return unknown(matches(boundId,providerKey)?boundId:null,failureReason(e),this.clock());}
 }
 async recoverPayment(raw:LivePaymentIntent):Promise<LivePaymentObservation>{
  const signal=AbortSignal.timeout(30_000);try{const i=verifiedSnapshot(raw,this.policy,'read');await this.attest(signal,'read');
   const upper=this.clock()+skewMs;proof(integer(upper,i.preparedAtMs,8_640_000_000_000_000));
   const query=new URLSearchParams({'created_at.gte':new Date(i.preparedAtMs-skewMs).toISOString(),'created_at.lte':new Date(upper).toISOString(),limit:'100'});
   let candidate:string|null=null;const cursors=new Set<string>();
   for(let page=0;page<5;page++){
    const list=record(await this.json('/payments?'+query.toString(),signal,undefined,undefined,2*1024*1024));proof(list.type==='list'&&Array.isArray(list.items)&&list.items.length<=100);
    for(const entry of list.items){const p=record(entry),m=record(p.metadata);if(m.market_attempt_id!==i.operationId&&m.market_quote_digest!==i.digest)continue;
     // A second candidate, even an identical repeated row, means the limited observed scan is not unambiguous.
     if(candidate)return unknown(null,'AMBIGUOUS',this.clock());candidate=boundPayment(p,i).id;
    }
    if(list.next_cursor===undefined||list.next_cursor===null){return candidate?await this.getPayment(i,candidate,signal):unknown(null,'NO_MATCH',this.clock());}
    proof(matches(list.next_cursor,/^[A-Za-z0-9_-]{1,256}$/)&&!cursors.has(list.next_cursor));cursors.add(list.next_cursor);query.set('cursor',list.next_cursor);
   }
   return unknown(null,'SCAN_LIMIT',this.clock());
  }catch(e){return unknown(null,failureReason(e),this.clock());}
 }
 async readPrepaymentReceipt(raw:LivePaymentIntent,boundId:string,forHandover=false):Promise<LiveReceiptObservation>{
  const signal=AbortSignal.timeout(30_000);const awaiting:LiveReceiptObservation={state:'AWAITING',receiptId:null},review:LiveReceiptObservation={state:'REVIEW',receiptId:null};
  try{
   const mode=forHandover?'write':'read';
   const i=verifiedSnapshot(raw,this.policy,mode);proof(matches(boundId,providerKey));await this.attest(signal,mode);
   const p=await this.getPayment(i,boundId,signal);if(p.state==='UNKNOWN'||p.state==='PENDING')return awaiting;
   if(p.state!=='SUCCEEDED'&&(forHandover||p.state!=='LATE_SUCCESS'))return review;
   // Physical release requires that the exact merchant can register the handover receipt and has no competing
   // provider refund, including pending refunds not yet shown by the charge's refunded_amount. GET only.
   if(forHandover&&((await this.completeList('/refunds?'+new URLSearchParams({payment_id:boundId}),signal)).length!==0))return review;
   const list=record(await this.json('/receipts?'+new URLSearchParams({payment_id:boundId}),signal));
   proof(list.type==='list'&&Array.isArray(list.items)&&(list.next_cursor===undefined||list.next_cursor===null));if(!list.items.length)return awaiting;
   // This is the INITIAL prepayment receipt before fulfillment (not a general post-issue ledger).
   if(list.items.length!==1)return review;
   const summary=receiptIdentity(list.items[0],boundId),detail=receiptIdentity(await this.json('/receipts/'+encodeURIComponent(summary.id),signal),boundId,summary.id).r;
   if(summary.r.status!==detail.status)return summary.r.status==='pending'||detail.status==='pending'?awaiting:review;
   if(detail.status==='pending')return awaiting;if(detail.status!=='succeeded')return review;
   const actual=receiptItems(detail.items),expected=receiptItems(wireItems(i));
   proof(isDeepStrictEqual(actual,expected)&&isDeepStrictEqual(receiptItems(summary.r.items),actual));
   const registeredAtMs=isoTime(detail.registered_at);
   proof(registeredAtMs!==null&&registeredAtMs>=p.createdAtMs-skewMs&&registeredAtMs<=this.clock()+skewMs&&fiscalFields(detail));
   // `settlements` is optional in the provider Receipt schema. Absence cannot establish the exact tender proof required here.
   // Production acceptance must confirm native merchant detail provides the independent evidence; never infer it from our request.
   const settlements=detail.settlements;proof(Array.isArray(settlements)&&settlements.length===1&&record(settlements[0]).type==='cashless'&&parseMoney(record(settlements[0]).amount)===i.totalMinor);
   const tax=detail.tax_system_code;proof(tax===undefined||tax===i.merchant.taxSystemCode);
   // Any explicit contradictory summary field triggers review; optional omission cannot manufacture proof.
   // List and detail may spell the same instant with different valid offsets. Compare the normalized time only.
   if(Object.hasOwn(summary.r,'registered_at')&&isoTime(summary.r.registered_at)!==registeredAtMs)return review;
   for(const k of ['settlements','tax_system_code','fiscal_storage_number','fiscal_document_number','fiscal_attribute','fiscal_provider_id']){
    if(Object.hasOwn(summary.r,k)&&!isDeepStrictEqual(summary.r[k],detail[k]))return review;
   }
   return {state:'REGISTERED',receiptId:summary.id,registeredAtMs,fiscalDocumentNumber:String(detail.fiscal_document_number),fiscalStorageNumber:String(detail.fiscal_storage_number),fiscalAttribute:String(detail.fiscal_attribute),reportedTaxSystemCode:tax===undefined?null:Number(tax)};
  }catch(e){return e instanceof TransportFailure&&(e.reason==='HTTP'||e.reason==='NETWORK')?awaiting:review;}
 }
 // Follow-up methods are deliberately private-transport only. The caller must persist a unique first-dispatch claim,
 // an exclusive FULL issue or authorized return source, exact quantities and all immutable receipt ownership associations.
 // No method authorizes releasing stock or changing a physical issue; financial evidence is separate.
 private async completeList(path:string,signal:AbortSignal){const l=record(await this.json(path,signal,undefined,undefined,2*1024*1024));proof(l.type==='list'&&Array.isArray(l.items)&&l.items.length<=100&&(l.next_cursor===undefined||l.next_cursor===null));return l.items.map(record);}
 private refundList(o:LiveFiscalOperation,signal:AbortSignal){return this.completeList('/refunds?'+new URLSearchParams({payment_id:o.paymentId}),signal);}
 private async originalCharge(o:LiveFiscalOperation,signal:AbortSignal){
  const raw=await this.json('/payments/'+encodeURIComponent(o.paymentId),signal),{p}=boundPayment(raw,o.original,o.paymentId),view=observePayment(raw,o.original,o.paymentId,this.clock());
  proof(view.state!=='UNKNOWN'&&p.status==='succeeded'&&p.paid===true&&view.capturedAtMs!==null&&view.capturedAtMs>=view.createdAtMs&&view.capturedAtMs<=this.clock()+skewMs&&view.capturedAtMs<=o.sourceAtMs+skewMs&&view.refundedMinor!==null&&view.refundedMinor<=o.original.totalMinor);
  return {p,view,capturedAtMs:view.capturedAtMs,refundedMinor:view.refundedMinor};
 }
 private async paymentReceipts(o:LiveFiscalOperation,signal:AbortSignal,settlement:'NONE'|'KNOWN'|'DISCOVER',settlementId?:string,refundId?:string){
  const rows=await this.completeList('/receipts?'+new URLSearchParams({payment_id:o.paymentId}),signal);
  const paymentRows=rows.filter(r=>r.type==='payment'),other=rows.filter(r=>r.type!=='payment'),prior=o.priorReturns??[];
  proof(other.length<=prior.length+(refundId?1:0)&&new Set(rows.map(r=>r.id)).size===rows.length);
  let extraRefundId:string|null=null; const listedRefunds=new Map<string,Record<string,unknown>>();
  for(const r of other){
   const h=prior.find(p=>p.providerId===r.refund_id);
   if(h){proof(r.id===h.receiptId);followupReceiptIdentity(r,o,h.receiptId,h.providerId);listedRefunds.set(h.receiptId,r);}
   else{proof(refundId&&matches(r.id,providerKey)&&extraRefundId===null);followupReceiptIdentity(r,o,r.id,refundId);extraRefundId=r.id;listedRefunds.set(r.id,r);}
  }
  proof(paymentRows.length>=1&&paymentRows.length<=(settlement==='NONE'?1:2));
  const pre=paymentRows.filter(r=>r.id===o.prepaymentReceiptId);proof(pre.length===1);
  const preSummary=followupReceiptIdentity(pre[0],o,o.prepaymentReceiptId),preDetail=followupReceiptIdentity(await this.json('/receipts/'+encodeURIComponent(o.prepaymentReceiptId),signal),o,o.prepaymentReceiptId);
  const preProof=registeredReceipt(preSummary,preDetail,o,o.original.lines,'full_prepayment','cashless',o.original.totalMinor,o.original.preparedAtMs,this.clock());
  if(o.kind!=='REFUND_FULL_BEFORE_ISSUE')proof(preProof.registeredAtMs<=o.sourceAtMs+skewMs);
  const finals=paymentRows.filter(r=>r.id!==o.prepaymentReceiptId);
  if(settlement==='NONE')return {final:null,extraRefundId,preProof,listedRefunds};
  if(!finals.length){proof(settlement==='DISCOVER');return {final:null,extraRefundId,preProof,listedRefunds};}
  const summary=finals[0];proof(matches(summary.id,providerKey)&&(settlement!=='KNOWN'||summary.id===settlementId));
  const id=summary.id,detail=followupReceiptIdentity(await this.json('/receipts/'+encodeURIComponent(id),signal),o,id);
  followupReceiptIdentity(summary,o,id);
  return {final:{id,summary,detail},extraRefundId,preProof,listedRefunds};
 }
 private async verifyRecordedSettlement(o:LiveFiscalOperation,signal:AbortSignal,refundId?:string){
  const result=await this.paymentReceipts(o,signal,'KNOWN',o.settlementReceiptId,refundId);proof(result.final);
  const settlementProof=registeredReceipt(result.final.summary,result.final.detail,o,o.original.lines,'full_payment','prepayment',o.original.totalMinor,result.preProof.registeredAtMs,this.clock());
  proof(settlementProof.registeredAtMs<=o.sourceAtMs+skewMs);distinctFiscalIdentity(result.preProof,settlementProof);
  return {extraRefundId:result.extraRefundId,preProof:result.preProof,settlementProof,listedRefunds:result.listedRefunds};
 }
 /** Complete independent revalidation of each previous durable operation; no accepted total from the caller. */
 private async verifiedPriorReturns(o:LiveFiscalOperation,signal:AbortSignal,rows:Record<string,unknown>[],currentId?:string){
  const history=o.priorReturns??[];proof(history.length>0&&rows.length===history.length+(currentId?1:0)&&new Set(rows.map(r=>r.id)).size===rows.length);
  const ledger=await this.verifyRecordedSettlement(o,signal,currentId);
  const fiscalDocs:FiscalProof[]=[ledger.preProof,ledger.settlementProof];let amountMinor=0;
  let latestFiscal=ledger.settlementProof.registeredAtMs;
  for(let n=0;n<history.length;n++){
   const h=history[n],prior=fromRecordedReturn(o,h,history.slice(0,n)),raw=rows.find(r=>r.id===h.providerId);
   proof(raw&&h.sourceAtMs>=ledger.settlementProof.registeredAtMs-skewMs&&h.preparedAtMs>=latestFiscal-skewMs);
   const summary=boundRefund(raw,prior,this.clock(),h.providerId),detail=boundRefund(await this.json('/refunds/'+encodeURIComponent(h.providerId),signal),prior,this.clock(),h.providerId);
   proof(summary.r.status==='succeeded'&&detail.r.status==='succeeded'&&summary.createdAt===detail.createdAt&&summary.createdAt>=latestFiscal-skewMs);
   proof((summary.r.receipt_registration===undefined||summary.r.receipt_registration==='succeeded')&&(detail.r.receipt_registration===undefined||detail.r.receipt_registration==='succeeded'));
   const receipts=await this.completeList('/receipts?'+new URLSearchParams({refund_id:h.providerId}),signal);proof(receipts.length===1&&receipts[0].id===h.receiptId);
   const rs=followupReceiptIdentity(receipts[0],prior,h.receiptId,h.providerId),rd=followupReceiptIdentity(await this.json('/receipts/'+encodeURIComponent(h.receiptId),signal),prior,h.receiptId,h.providerId);
   const fiscal=registeredReceipt(rs,rd,prior,prior.lines,'full_payment','cashless',prior.amountMinor,detail.createdAt,this.clock());
   proof(isDeepStrictEqual(fiscal,h.receiptProof));const listed=ledger.listedRefunds.get(h.receiptId);if(listed)proof(isDeepStrictEqual(registeredReceipt(listed,rd,prior,prior.lines,'full_payment','cashless',prior.amountMinor,detail.createdAt,this.clock()),fiscal));for(const earlier of fiscalDocs)distinctFiscalIdentity(earlier,fiscal);
   fiscalDocs.push(fiscal);amountMinor+=prior.amountMinor;latestFiscal=fiscal.registeredAtMs;
  }
  proof(o.preparedAtMs>=latestFiscal-skewMs);return {amountMinor,fiscalDocs,latestFiscal,extraRefundId:ledger.extraRefundId,listedRefunds:ledger.listedRefunds};
 }
 private async beforeFollowup(o:LiveFiscalOperation,signal:AbortSignal){
  const charge=await this.originalCharge(o,signal);
  if(o.priorReturns?.length){
   proof(o.kind==='REFUND_PARTIAL_AFTER_ISSUE'&&charge.capturedAtMs<o.original.expiresAtMs&&charge.p.refundable===true);
   const history=await this.verifiedPriorReturns(o,signal,await this.refundList(o,signal));
   proof(charge.refundedMinor===history.amountMinor&&history.amountMinor+o.amountMinor<=o.original.totalMinor);return;
  }
  proof(charge.refundedMinor===0&&(o.kind==='REFUND_FULL_BEFORE_ISSUE'||charge.view.state==='SUCCEEDED'));
  if(o.kind!=='SETTLEMENT_FULL')proof(charge.p.refundable===true);
  proof((await this.refundList(o,signal)).length===0);
  if(o.kind==='REFUND_PARTIAL_AFTER_ISSUE')await this.verifyRecordedSettlement(o,signal);
  else await this.paymentReceipts(o,signal,'NONE');
 }
 private async observeFiscalOperation(o:LiveFiscalOperation,signal:AbortSignal,boundId?:string):Promise<LiveFiscalObservation>{
  let candidate=boundId??null;const attribution:LiveFiscalObservation['attribution']=boundId?'BOUND':'NONE';
  try{
   const charge=await this.originalCharge(o,signal),refundRows=await this.refundList(o,signal);
   if(o.kind==='SETTLEMENT_FULL'){
    // Settlement has no echoed operation metadata. Even one exact discovered receipt is observed evidence, not proof our POST authored it.
    proof(charge.view.state==='SUCCEEDED'&&charge.refundedMinor===0&&refundRows.length===0);
    const {final,preProof}=await this.paymentReceipts(o,signal,'DISCOVER');if(!final)return operationResult(o,'UNKNOWN',candidate,attribution);
    proof(!boundId||final.id===boundId);candidate=final.id;
    if(final.detail.status==='canceled'&&final.summary.status==='canceled')return operationResult(o,'CANCELED',candidate,boundId?'BOUND':'OBSERVED');
    if(final.detail.status==='pending'||final.summary.status==='pending')return operationResult(o,'PENDING',candidate,boundId?'BOUND':'OBSERVED');
    const fiscal=registeredReceipt(final.summary,final.detail,o,o.lines,'full_payment','prepayment',o.amountMinor,o.sourceAtMs,this.clock());distinctFiscalIdentity(preProof,fiscal);
    return {...operationResult(o,boundId?'REGISTERED':'OBSERVED',candidate,boundId?'BOUND':'OBSERVED'),receiptId:final.id,...fiscal};
   }
   if(o.priorReturns?.length){
    // By the time the next return is prepared, every preceding operation has been persisted and registered.
    // Unknown, pending, additional or altered historical evidence blocks future financial and stock effects.
    proof(o.kind==='REFUND_PARTIAL_AFTER_ISSUE'&&charge.capturedAtMs<o.original.expiresAtMs);
    const newRows=refundRows.filter(r=>!o.priorReturns!.some(h=>h.providerId===r.id));proof(newRows.length<=1);
    const newSummary=newRows.length?boundRefund(newRows[0],o,this.clock(),boundId??undefined):null;
    const history=await this.verifiedPriorReturns(o,signal,refundRows,newSummary?.id);
    if(!newSummary){proof(charge.refundedMinor===history.amountMinor);return operationResult(o,'UNKNOWN',candidate,attribution);}
    const historicIds=new Set(o.priorReturns.flatMap(h=>[h.providerId,h.receiptId]));proof(!historicIds.has(newSummary.id)&&newSummary.id!==o.paymentId&&newSummary.id!==o.prepaymentReceiptId&&newSummary.id!==o.settlementReceiptId);
    candidate=newSummary.id;
    const detail=boundRefund(await this.json('/refunds/'+encodeURIComponent(candidate),signal),o,this.clock(),candidate);
    proof(detail.createdAt===newSummary.createdAt&&detail.createdAt>=history.latestFiscal-skewMs);
    const before=history.amountMinor,after=before+o.amountMinor;
    proof(charge.refundedMinor===before||charge.refundedMinor===after);
    if(detail.r.status==='pending'||newSummary.r.status==='pending')return operationResult(o,'PENDING',candidate,'BOUND');
    proof(detail.r.status===newSummary.r.status);
    if(detail.r.status==='canceled'){proof(charge.refundedMinor===before);return operationResult(o,'CANCELED',candidate,'BOUND');}
    proof(detail.r.status==='succeeded');
    if(charge.refundedMinor===before)return operationResult(o,'PENDING',candidate,'BOUND');
    const receipts=await this.completeList('/receipts?'+new URLSearchParams({refund_id:candidate}),signal);
    if(!receipts.length)return operationResult(o,'PENDING',candidate,'BOUND');
    proof(receipts.length===1&&matches(receipts[0].id,providerKey)&&(!history.extraRefundId||receipts[0].id===history.extraRefundId));
    const id=receipts[0].id;proof(!historicIds.has(id)&&id!==o.prepaymentReceiptId&&id!==o.settlementReceiptId&&id!==o.paymentId&&id!==candidate);
    const rs=followupReceiptIdentity(receipts[0],o,id,candidate),rd=followupReceiptIdentity(await this.json('/receipts/'+encodeURIComponent(id),signal),o,id,candidate);
    if(rd.status==='pending'||rs.status==='pending')return operationResult(o,'PENDING',candidate,'BOUND');
    proof((newSummary.r.receipt_registration===undefined||newSummary.r.receipt_registration==='succeeded')&&(detail.r.receipt_registration===undefined||detail.r.receipt_registration==='succeeded'));
    const fiscal=registeredReceipt(rs,rd,o,o.lines,'full_payment','cashless',o.amountMinor,detail.createdAt,this.clock());
    const listed=history.listedRefunds.get(id);if(listed)proof(isDeepStrictEqual(registeredReceipt(listed,rd,o,o.lines,'full_payment','cashless',o.amountMinor,detail.createdAt,this.clock()),fiscal));
    for(const earlier of history.fiscalDocs)distinctFiscalIdentity(earlier,fiscal);
    return {...operationResult(o,'REGISTERED',candidate,'BOUND'),receiptId:id,...fiscal};
   }
   if(o.kind==='REFUND_PARTIAL_AFTER_ISSUE')proof(charge.capturedAtMs<o.original.expiresAtMs);
   if(!refundRows.length)return operationResult(o,'UNKNOWN',candidate,attribution);
   proof(refundRows.length===1);const summary=boundRefund(refundRows[0],o,this.clock(),boundId??undefined);
   candidate=summary.id;
   const detail=boundRefund(await this.json('/refunds/'+encodeURIComponent(candidate),signal),o,this.clock(),candidate);
   proof(detail.createdAt===summary.createdAt);
   if(detail.r.status==='pending'||summary.r.status==='pending')return operationResult(o,'PENDING',candidate,'BOUND');
   proof(detail.r.status===summary.r.status);
   if(detail.r.status==='canceled'){proof(charge.refundedMinor===0);return operationResult(o,'CANCELED',candidate,'BOUND');}
   proof(detail.r.status==='succeeded');
   if(charge.refundedMinor===0)return operationResult(o,'PENDING',candidate,'BOUND'); // provider read lag; verify both later
   proof(charge.refundedMinor===o.amountMinor);
   const ledger=o.kind==='REFUND_PARTIAL_AFTER_ISSUE'?await this.verifyRecordedSettlement(o,signal,candidate):{...await this.paymentReceipts(o,signal,'NONE',undefined,candidate),settlementProof:null};const extraId=ledger.extraRefundId;
   const receipts=await this.completeList('/receipts?'+new URLSearchParams({refund_id:candidate}),signal);
   if(!receipts.length)return operationResult(o,'PENDING',candidate,'BOUND');
   proof(receipts.length===1&&matches(receipts[0].id,providerKey)&&(!extraId||receipts[0].id===extraId));
   const id=receipts[0].id;proof(id!==o.prepaymentReceiptId&&id!==o.settlementReceiptId&&id!==o.paymentId&&id!==candidate);
   const rs=followupReceiptIdentity(receipts[0],o,id,candidate),rd=followupReceiptIdentity(await this.json('/receipts/'+encodeURIComponent(id),signal),o,id,candidate);
   if(rd.status==='pending'||rs.status==='pending')return operationResult(o,'PENDING',candidate,'BOUND');
   proof((summary.r.receipt_registration===undefined||summary.r.receipt_registration==='succeeded')&&(detail.r.receipt_registration===undefined||detail.r.receipt_registration==='succeeded'));
   const fiscal=registeredReceipt(rs,rd,o,o.lines,o.kind==='REFUND_PARTIAL_AFTER_ISSUE'?'full_payment':'full_prepayment','cashless',o.amountMinor,detail.createdAt,this.clock());const listed=ledger.listedRefunds.get(id);if(listed)proof(isDeepStrictEqual(registeredReceipt(listed,rd,o,o.lines,o.kind==='REFUND_PARTIAL_AFTER_ISSUE'?'full_payment':'full_prepayment','cashless',o.amountMinor,detail.createdAt,this.clock()),fiscal));distinctFiscalIdentity(ledger.preProof,fiscal);if(ledger.settlementProof)distinctFiscalIdentity(ledger.settlementProof,fiscal);
   return {...operationResult(o,'REGISTERED',candidate,'BOUND'),receiptId:id,...fiscal};
  }catch(e){return operationResult(o,e instanceof TransportFailure&&(e.reason==='HTTP'||e.reason==='NETWORK')?'UNKNOWN':'REVIEW',candidate,attribution);}
 }
 async dispatchFiscalOperation(raw:LiveFiscalOperation):Promise<LiveFiscalObservation>{
  const signal=AbortSignal.timeout(45_000);let o:LiveFiscalOperation;
  try{o=fiscalOperation(raw,this.policy,'write');ensure(integer(this.clock(),o.preparedAtMs,o.dispatchUntilMs-1));await this.attest(signal,'write');await this.beforeFollowup(o,signal);ensure(integer(this.clock(),o.preparedAtMs,o.dispatchUntilMs-1));}
  catch{throw new LiveYooKassaError('NOT_SENT');}
  let candidate:string|null=null;
  try{
   const value=await this.json(o.kind==='SETTLEMENT_FULL'?'/receipts':'/refunds',signal,operationBody(o),o.operationId);
   candidate=o.kind==='SETTLEMENT_FULL'?receiptIdentity(value,o.paymentId).id:boundRefund(value,o,this.clock()).id;
   proof(candidate!==o.prepaymentReceiptId&&candidate!==o.settlementReceiptId&&candidate!==o.paymentId&&!(o.priorReturns??[]).some(h=>h.providerId===candidate||h.receiptId===candidate));
   return this.observeFiscalOperation(o,signal,candidate);
  }catch{return operationResult(o,'UNKNOWN',null);}
 }
 async readFiscalOperation(raw:LiveFiscalOperation,boundId:string):Promise<LiveFiscalObservation>{
  const signal=AbortSignal.timeout(45_000);try{const o=fiscalOperation(raw,this.policy,'read');proof(matches(boundId,providerKey)&&boundId!==o.prepaymentReceiptId&&boundId!==o.settlementReceiptId&&boundId!==o.paymentId&&!(o.priorReturns??[]).some(h=>h.providerId===boundId||h.receiptId===boundId));await this.attest(signal,'read');return this.observeFiscalOperation(o,signal,boundId);}
  catch{return operationResult(raw,'UNKNOWN',matches(boundId,providerKey)?boundId:null);}
 }
 async recoverFiscalOperation(raw:LiveFiscalOperation):Promise<LiveFiscalObservation>{
  const signal=AbortSignal.timeout(45_000);try{const o=fiscalOperation(raw,this.policy,'read');await this.attest(signal,'read');return this.observeFiscalOperation(o,signal);}
  catch{return operationResult(raw,'UNKNOWN');}
 }

}
