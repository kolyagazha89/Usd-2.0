import {markingHash,parseLightIndustryMark} from '../market-marking-policy';

const origin='https://api.yookassa.ru/v3';
const reference=/^[A-Za-z0-9._:-]{1,128}$/;
const safeId=/^[A-Za-z0-9_-]{1,128}$/;
const fiscalDocument=/^\d{1,20}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const requestKey=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
export const markedVerificationLocator=/^mcc-[A-Za-z0-9_-]{1,124}$/;
const skewMs=5_000;
export const markedPermissionAgeMs=60_000;
// Local safety limits; not assertions that government permission or KKT approval lasts this long.
export const markedCheckWindowMs=300_000;
export const lightIndustryGroup=1;
const int=(n:unknown,lo:number,hi:number):n is number=>Number.isSafeInteger(n)&&Number(n)>=lo&&Number(n)<=hi;
const is=(s:unknown,p:RegExp):s is string=>typeof s==='string'&&p.test(s);
const object=(o:unknown):Record<string,unknown>=>o!==null&&typeof o==='object'&&!Array.isArray(o)?o as Record<string,unknown>:{};
const money=(minor:number)=>({currency:'RUB',value:Math.floor(minor/100)+'.'+String(minor%100).padStart(2,'0')});
function validEpoch(raw:unknown){return int(raw,1_000_000_000_000,9_999_999_999_999);}
function isoUtc(raw:unknown){
 if(!is(raw,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/))return null;
 const n=Date.parse(raw),canonical=raw.replace(/(\.\d{1,3})?Z$/,(_all,millis:string|undefined)=>(millis??'.0').padEnd(4,'0')+'Z');
 return validEpoch(n)&&new Date(n).toISOString()===canonical?n:null;
}
function isoWithOffset(raw:unknown){
 if(typeof raw!=='string')return null;
 const parts=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)(Z|[+-]\d{2}:\d{2})$/.exec(raw);
 if(!parts)return null;
 const local=isoUtc(parts[1]+'Z'),offset=parts[2];
 if(local===null)return null;if(offset==='Z')return local;
 const h=Number(offset.slice(1,3)),m=Number(offset.slice(4,6));if(h>14||m>59||h===14&&m!==0||offset==='-00:00')return null;
 return local-(offset.startsWith('-')?-1:1)*(h*60+m)*60_000;
}
export function freshPiotObservation(requestTimestampMs:unknown,observedAtMs:unknown,nowMs:number,notBeforeMs:number){
 return validEpoch(requestTimestampMs)&&validEpoch(observedAtMs)&&validEpoch(nowMs)&&validEpoch(notBeforeMs)&&
  requestTimestampMs>=notBeforeMs-skewMs&&requestTimestampMs<=observedAtMs+skewMs&&observedAtMs>=notBeforeMs&&observedAtMs<=nowMs+skewMs&&
  nowMs-requestTimestampMs<=markedPermissionAgeMs&&nowMs-observedAtMs<=markedPermissionAgeMs;
}
export type AtolMarkingPolicy={
 shopId:string;provider:'atol';env:'PRODUCTION';protocol:'USD_ATOL_TS_PIOT_FFD12_V1';policyVersion:string;
 registeredFfd:'1.2';mode:'payment_then_receipt';registerRef:string;piotRef:string;acceptanceRef:string;
 warehouseId:string;sellerInn:string;fiscalStorageNumber:string;taxSystemCode:number;timezone:number;
};
export type MarkVerificationCommand={requestKey:string;policyHash:string;markCode:string;codeHash:string;unitMinor:number;createdAtMs:number;dispatchUntilMs:number};
export type MarkVerificationObservation=
 | {state:'NOT_SENT'}
 | {state:'UNKNOWN';retryable:boolean}
 | {state:'PROHIBITED'|'CANCELED';providerId:string;observedAtMs:number}
 | {state:'ALLOWED';providerId:string;requestId:string;requestTimestampMs:number;observedAtMs:number};
type Allowed=Extract<MarkVerificationObservation,{state:'ALLOWED'}>;
export type MarkedFiscalEvidence=Omit<Allowed,'state'>&{policyHash:string;codeHash:string;unitMinor:number;};
type Config=AtolMarkingPolicy&{secret:string};
type MarkedWireItem=ReturnType<typeof atolMarkedReceiptItem>;
type AtolSettlementRead={policyHash:string;orderId:string;paymentId:string;prepaymentReceiptId:string;receiptId:string;
 prepaymentFiscalDocument:string;merchantSnapshotDigest:string;minimumRegisteredAtMs:number;
 totalMinor:number;items:readonly MarkedWireItem[]};
type AtolSettlementObservation={state:'PENDING'|'REVIEW'|'UNAVAILABLE'}|
 {state:'REGISTERED';receiptId:string;registeredAtMs:number;fiscalStorageNumber:string;fiscalDocumentNumber:string;fiscalAttribute:string};
const sameMoney=(value:unknown,expected:ReturnType<typeof money>)=>{
 const actual=object(value);return actual.currency===expected.currency&&actual.value===expected.value;
};
const canonicalNumber=(value:string)=>value.replace(/^0+(?=\d)/,'');
function itemSignature(raw:unknown){
 const o=object(raw),code=object(o.mark_code_info).gs_1m,amount=object(o.amount),tags=o.payment_subject_industry_details;
 if(o.quantity!==1&&o.quantity!=='1.000'||o.measure!=='piece'||o.mark_mode!=='0'||o.payment_subject!=='marked'||o.payment_mode!=='full_payment'||
  !is(o.description,/^[^\x00-\x1f\x7f]{1,128}$/u)||!int(o.vat_code,1,12)||!is(code,/^[A-Za-z0-9+/]+={0,2}$/)||code.length>120||
  amount.currency!=='RUB'||!is(amount.value,/^(?:0|[1-9]\d{0,7})\.\d{2}$/)||Number(amount.value)<=0||
  !Array.isArray(tags)||tags.length!==1)return null;
 const tag=object(tags[0]),encoded=Buffer.from(code,'base64');
 if(encoded.toString('base64')!==code||tag.federal_id!=='030'||tag.document_date!=='2023-11-21'||tag.document_number!=='1944'||
  !is(tag.value,/^UUID=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}&Time=\d{13}$/i)||
  o.mark_quantity!==undefined||o.product_code!==undefined||o.agent_type!==undefined||o.supplier!==undefined)return null;
 try{const parsed=parseLightIndustryMark(encoded.toString('utf8'));if(parsed.full!==encoded.toString('utf8'))return null;
  const [whole,cents]=amount.value.split('.');
  return {codeHash:parsed.codeHash,units:Number(whole)*100+Number(cents),checkedAtMs:Number(tag.value.split('&Time=')[1]),
   fingerprint:markingHash(JSON.stringify([parsed.codeHash,amount.value,o.description,o.vat_code,tag.value]))};
 }catch{return null;}
}
function markedReceiptItems(raw:unknown){
 if(!Array.isArray(raw)||raw.length<1||raw.length>100)return null;
 const items=raw.map(itemSignature);
 if(items.some(item=>!item))return null;
 const exact=items.filter(item=>item!==null);
 return new Set(exact.map(item=>item.codeHash)).size===exact.length?exact:null;
}
function approved(config:Config):AtolMarkingPolicy{
 if(!config||config.provider!=='atol'||config.env!=='PRODUCTION'||config.protocol!=='USD_ATOL_TS_PIOT_FFD12_V1'||
  config.registeredFfd!=='1.2'||config.mode!=='payment_then_receipt'||!is(config.shopId,/^\d{1,20}$/)||!is(config.sellerInn,/^(?:\d{10}|\d{12})$/)||
  !is(config.fiscalStorageNumber,/^\d{16}$/)||![config.policyVersion,config.registerRef,config.piotRef,config.acceptanceRef,config.warehouseId].every(v=>is(v,reference))||
  !int(config.taxSystemCode,1,6)||!int(config.timezone,1,11)||!is(config.secret,/^live_[A-Za-z0-9_-]{8,256}$/))
  throw new Error('MARKING_NOT_CONFIGURED');
 const {shopId,provider,env,protocol,policyVersion,registeredFfd,mode,registerRef,piotRef,acceptanceRef,warehouseId,sellerInn,fiscalStorageNumber,taxSystemCode,timezone}=config;
 return {shopId,provider,env,protocol,policyVersion,registeredFfd,mode,registerRef,piotRef,acceptanceRef,warehouseId,sellerInn,fiscalStorageNumber,taxSystemCode,timezone};
}
class EndpointFailure extends Error{constructor(readonly retryable:boolean){super('MARKING_PROVIDER_FAILURE');}}
async function boundedJson(response:Response){
 if(response.status!==200){
  await response.body?.cancel();
  throw new EndpointFailure([429,500,502,503,504].includes(response.status));
 }
 const reader=response.body?.getReader();if(!reader)throw new EndpointFailure(false);
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;
  if(size>96*1024){await reader.cancel();throw new EndpointFailure(false);}chunks.push(part.value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown;}catch{throw new EndpointFailure(false);}
}
function evidence(payload:unknown,input:MarkVerificationCommand,mark:ReturnType<typeof parseLightIndustryMark>,expected:{gs_1m:string},now:number):MarkVerificationObservation{
 const o=object(payload),created=isoUtc(o.created_at),unknown={state:'UNKNOWN',retryable:false} as const;
 if(!is(o.id,markedVerificationLocator)||created===null||created<input.createdAtMs-skewMs||created>now+skewMs)return unknown;
 const providerId=o.id;
 if(o.status==='canceled'){
  const cause=object(o.cancellation_details);
  return cause.party==='yoo_money'&&['mark_code_verification_expired','general_decline'].includes(String(cause.reason))?
   {state:'CANCELED',providerId,observedAtMs:now}:unknown;
 }
 if(o.status!=='succeeded'||o.cancellation_details!==undefined||!Array.isArray(o.items)||o.items.length!==1)return unknown;
 const item=object(o.items[0]),price=object(item.price),result=object(item.result);
 if(object(item.mark_code_info).gs_1m!==expected.gs_1m||item.product_group!==lightIndustryGroup||price.currency!=='RUB'||price.value!==money(input.unitMinor).value)return unknown;
 if(result.decision==='prohibited')return {state:'PROHIBITED',providerId,observedAtMs:now};
 if(result.decision!=='allowed'||result.error!==undefined)return unknown;
 const details=object(result.verification_details),p=object(result.product_details),blocking=object(p.blocking_details);
 const at=is(details.request_timestamp,/^\d{13}$/)?Number(details.request_timestamp):null;
 if(!is(details.request_id,uuid)||!freshPiotObservation(at,now,now,Math.max(input.createdAtMs,created))||at===null||
  (p.gtin!==undefined&&p.gtin!==mark.gtin)||(p.cis!==undefined&&(!is(p.cis,/^01/)||p.cis.split('\x1d')[0]!==mark.full.split('\x1d')[0]))||
  (p.product_groups!==undefined&&(!Array.isArray(p.product_groups)||!p.product_groups.includes(lightIndustryGroup)))||
  (p.package_type!==undefined&&p.package_type!=='unit')||(p.sale_status!==undefined&&p.sale_status!=='not_sold')||
  (p.blocking_details!==undefined&&blocking.status!=='not_blocked')||p.expired_at!==undefined||
  (p.expires_at!==undefined&&!(Number(isoUtc(p.expires_at))>now)))return unknown;
 return {state:'ALLOWED',providerId,requestId:details.request_id.toLowerCase(),requestTimestampMs:at,observedAtMs:now};
}

/**
 * This registration/installation policy comes from an independently accepted server-side
 * merchant, never a browser request or bare feature flag. GET /me checks provider/account,
 * not certification of the KKT or installed TS PiOT. Real merchant acceptance is separate.
 *
 * YooKassa OpenAPI documents a POST-only mark_code_verifications operation. On an uncertain
 * 500, the caller may claim a bounded repeat with the identical payload and idempotence key.
 * This transport never loops, guesses a GET or interprets a missing response as permission.
 */
export class AtolMarkedCashRegister {
 readonly policy:Readonly<AtolMarkingPolicy>;
 readonly policyHash:string;
 readonly #auth:string;
 constructor(config:Config,private readonly http:typeof fetch=fetch,private readonly clock:()=>number=Date.now){
  this.policy=Object.freeze(approved(config));
  this.policyHash=markingHash('usd-market-atol-ts-piot-v1\0'+JSON.stringify(this.policy));
  this.#auth='Basic '+Buffer.from(this.policy.shopId+':'+config.secret,'utf8').toString('base64');
 }
 private async request(path:string,post?:{body:unknown;key:string}){
  const signal=AbortSignal.timeout(post?34_000:6_000);
  const headers:Record<string,string>={Accept:'application/json',Authorization:this.#auth};
  if(post){headers['Content-Type']='application/json';headers['Idempotence-Key']=post.key;}
  const result=await this.http(origin+path,{method:post?'POST':'GET',headers,body:post?JSON.stringify(post.body):undefined,
   redirect:'error',cache:'no-store',signal});
  if(result.redirected||(result.url&&result.url!==origin+path))throw new EndpointFailure(false);
  return boundedJson(result);
 }
 /**
  * Read-only evidence for an independently and durably recorded ATOL receipt locator.
  * A POST that loses its locator is not auto-adopted from an ambiguous list. This method
  * does not submit a receipt or allow physical release, and returns no mark/fiscal wire.
  */
 async readMarkedSettlement(input:AtolSettlementRead):Promise<AtolSettlementObservation>{
  const review={state:'REVIEW'} as const,now=this.clock();
  if(!input||input.policyHash!==this.policyHash||!is(input.orderId,safeId)||!is(input.paymentId,safeId)||
   !is(input.prepaymentReceiptId,safeId)||!is(input.receiptId,safeId)||new Set([input.paymentId,input.prepaymentReceiptId,input.receiptId]).size!==3||
   !is(input.merchantSnapshotDigest,digest)||!is(input.prepaymentFiscalDocument,fiscalDocument)||
   !int(input.totalMinor,1,100_100_000)||!validEpoch(input.minimumRegisteredAtMs)||input.minimumRegisteredAtMs>now+skewMs)return review;
  const expected=markedReceiptItems(input.items);
  if(!expected||expected.reduce((total,row)=>total+row.units,0)!==input.totalMinor)return review;
  const fingerprints=expected.map(row=>row.fingerprint).sort().join(':');
  const matchesLines=(raw:unknown)=>markedReceiptItems(raw)?.map(row=>row.fingerprint).sort().join(':')===fingerprints;
  const boundReceipt=(x:Record<string,unknown>,id:string)=>x.id===id&&x.type==='payment'&&x.payment_id===input.paymentId&&
   (x.refund_id===undefined||x.refund_id===null)&&(x.on_behalf_of===undefined||x.on_behalf_of===null);
  try{
   const shop=object(await this.request('/me')),fiscal=object(shop.fiscalization);
   if(shop.account_id!==this.policy.shopId||shop.itn!==this.policy.sellerInn||shop.test!==false||!['enabled','disabled'].includes(String(shop.status))||fiscal.provider!=='atol')return review;
   const payment=object(await this.request('/payments/'+encodeURIComponent(input.paymentId))),metadata=object(payment.metadata);
   if(payment.id!==input.paymentId||payment.status!=='succeeded'||payment.paid!==true||payment.test!==false||object(payment.recipient).account_id!==this.policy.shopId||
    metadata.market_order_id!==input.orderId||metadata.market_quote_digest!==input.merchantSnapshotDigest||!sameMoney(payment.amount,money(input.totalMinor))||
    !sameMoney(payment.refunded_amount,money(0)))return review;
   const list=object(await this.request('/receipts?'+new URLSearchParams({payment_id:input.paymentId})));
   if(list.type!=='list'||!Array.isArray(list.items)||list.items.length!==2||(list.next_cursor!==undefined&&list.next_cursor!==null))return review;
   const rows=list.items.map(object),pre=rows.find(row=>boundReceipt(row,input.prepaymentReceiptId)),summary=rows.find(row=>boundReceipt(row,input.receiptId));
   if(!pre||!summary||pre.status!=='succeeded'||pre.fiscal_storage_number!==this.policy.fiscalStorageNumber||
    !is(pre.fiscal_document_number,fiscalDocument)||canonicalNumber(pre.fiscal_document_number)!==canonicalNumber(input.prepaymentFiscalDocument))return review;
   const actual=object(await this.request('/receipts/'+encodeURIComponent(input.receiptId)));
   if(!boundReceipt(actual,input.receiptId))return review;
   if(actual.status==='pending'||summary.status==='pending')return {state:'PENDING'};
   const at=isoWithOffset(actual.registered_at),tax=this.policy.taxSystemCode;
   const payments=actual.settlements,reg=object(object(actual.fiscalization_process_options).mark_code_verification_options);
   if(actual.status!=='succeeded'||summary.status!=='succeeded'||actual.fiscal_storage_number!==this.policy.fiscalStorageNumber||
    !is(actual.fiscal_document_number,fiscalDocument)||canonicalNumber(actual.fiscal_document_number)===canonicalNumber(input.prepaymentFiscalDocument)||
    !is(actual.fiscal_attribute,fiscalDocument)||!is(actual.fiscal_provider_id,safeId)||actual.tax_system_code!==tax||actual.timezone!==this.policy.timezone||
    actual.internet!==true||reg.mode!=='preliminary_verification'||at===null||at<input.minimumRegisteredAtMs-skewMs||at>this.clock()+skewMs||
    expected.some(entry=>entry.checkedAtMs>at+skewMs||at-entry.checkedAtMs>markedPermissionAgeMs)||!matchesLines(actual.items)||!matchesLines(summary.items)||
    !Array.isArray(payments)||payments.length!==1||object(payments[0]).type!=='prepayment'||!sameMoney(object(payments[0]).amount,money(input.totalMinor)))return review;
   if(summary.registered_at!==undefined&&isoWithOffset(summary.registered_at)!==at)return review;
   for(const k of ['fiscal_storage_number','fiscal_document_number','fiscal_attribute','fiscal_provider_id','tax_system_code','timezone','internet']){
    if(summary[k]!==undefined&&summary[k]!==actual[k])return review;
   }
   if(summary.settlements!==undefined&&(!Array.isArray(summary.settlements)||summary.settlements.length!==1||
    object(summary.settlements[0]).type!=='prepayment'||!sameMoney(object(summary.settlements[0]).amount,money(input.totalMinor))))return review;
   return {state:'REGISTERED',receiptId:input.receiptId,registeredAtMs:at,fiscalStorageNumber:this.policy.fiscalStorageNumber,
    fiscalDocumentNumber:canonicalNumber(actual.fiscal_document_number),fiscalAttribute:actual.fiscal_attribute};
  }catch(error){return error instanceof EndpointFailure&&!error.retryable?review:{state:'UNAVAILABLE'};}
 }
 async verify(command:MarkVerificationCommand):Promise<MarkVerificationObservation>{
  const inWindow=()=>validEpoch(command.createdAtMs)&&int(command.dispatchUntilMs,command.createdAtMs+1,command.createdAtMs+markedCheckWindowMs)&&
   int(this.clock(),command.createdAtMs-skewMs,command.dispatchUntilMs-1);
  let mark:ReturnType<typeof parseLightIndustryMark>;
  try{
   if(command.policyHash!==this.policyHash||!is(command.requestKey,requestKey)||!int(command.unitMinor,1,100_100_000)||!inWindow())return {state:'NOT_SENT'};
   mark=parseLightIndustryMark(command.markCode);
   if(mark.codeHash!==command.codeHash)return {state:'NOT_SENT'};
   const shop=object(await this.request('/me')),fiscal=object(shop.fiscalization);
   if(shop.account_id!==this.policy.shopId||shop.itn!==this.policy.sellerInn||shop.test!==false||shop.status!=='enabled'||fiscal.enabled!==true||fiscal.provider!=='atol'||
    (shop.fiscalization_enabled!==undefined&&shop.fiscalization_enabled!==true)||!inWindow())return {state:'NOT_SENT'};
  }catch{return {state:'NOT_SENT'};}
  const wire={gs_1m:Buffer.from(mark.full,'ascii').toString('base64')};
  try{
   const payload=await this.request('/mark_code_verifications',{key:command.requestKey,body:{items:[{mark_code_info:wire,product_group:lightIndustryGroup,price:money(command.unitMinor)}]}});
   return evidence(payload,command,mark,wire,this.clock());
  }catch(error){return {state:'UNKNOWN',retryable:error instanceof EndpointFailure?error.retryable:true};}
 }
}

/** Server-only, transient fiscal wire data; must not appear in UI, logs or plaintext storage.
 * Does not authorize the POST or report a fiscal receipt. Exact line admission and one
 * durable settlement claim are the caller's responsibility.
 */
export function atolMarkedReceiptItem(line:{markCode:string;unitMinor:number;description:string;vatCode:number},proof:MarkedFiscalEvidence,policyHash:string,now:number){
 const invalid=()=>new Error('MARKING_INVALID_EVIDENCE');
 let mark:ReturnType<typeof parseLightIndustryMark>;
 try{mark=parseLightIndustryMark(line.markCode);}catch{throw invalid();}
 if(!is(policyHash,digest)||proof.policyHash!==policyHash||proof.codeHash!==mark.codeHash||!is(proof.providerId,markedVerificationLocator)||
  !is(proof.requestId,uuid)||!freshPiotObservation(proof.requestTimestampMs,proof.observedAtMs,now,proof.observedAtMs-markedPermissionAgeMs)||
  !int(line.unitMinor,1,100_100_000)||proof.unitMinor!==line.unitMinor||!int(line.vatCode,1,12)||
  !is(line.description,/^[^\x00-\x1f\x7f]{1,128}$/u)||line.description.trim()!==line.description)throw invalid();
 return {description:line.description,quantity:1,amount:money(line.unitMinor),vat_code:line.vatCode,
  payment_subject:'marked',payment_mode:'full_payment',measure:'piece',mark_mode:'0',mark_code_info:{gs_1m:Buffer.from(mark.full,'ascii').toString('base64')},
  payment_subject_industry_details:[{federal_id:'030',document_number:'1944',document_date:'2023-11-21',value:'UUID='+proof.requestId+'&Time='+proof.requestTimestampMs}]} as const;
}
