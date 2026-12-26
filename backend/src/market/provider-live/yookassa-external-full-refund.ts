import {isDeepStrictEqual} from 'node:util';
import {LIVE_MARKET_RETURN_ORIGIN,sameLiveMerchantPolicyForEvidence,prepareLivePayment,type LiveMerchantConfig,type LiveMerchantPolicy,type LivePaymentIntent} from './yookassa-live';

const origin='https://api.yookassa.ru/v3';
const localSkew=5000;
const safeId=/^[A-Za-z0-9_-]{1,128}$/;
const decimal=/^\d{1,20}$/;
const storage=/^\d{1,32}$/;
const int=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x);
const match=(x:unknown,p:RegExp):x is string=>typeof x==='string'&&p.test(x);
const numeric=(s:string)=>s.replace(/^0+(?=\d)/,'');
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const empty=(value:unknown)=>value===undefined||value===null;
function timestamp(x:unknown){
 if(typeof x!=='string')return null;
 const fields=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(x);
 if(!fields||fields[1].startsWith('0000-'))return null;
 const [,local,fraction='',offset]=fields,canonical=local+'.'+fraction.padEnd(3,'0')+'Z';
 const n=Date.parse(canonical);
 if(!int(n)||new Date(n).toISOString()!==canonical)return null;
 if(offset==='Z')return n;
 const h=Number(offset.slice(1,3)),m=Number(offset.slice(4,6));if(h>14||m>59||h===14&&m!==0||offset==='-00:00')return null;
 return n-(offset.startsWith('-')?-1:1)*(h*60+m)*60_000;
}
function minor(value:unknown){
 const r=obj(value);if(r.currency!=='RUB'||!match(r.value,/^(?:0|[1-9]\d{0,7})\.\d{2}$/))return null;
 const [ruble,cent]=r.value.split('.');return Number(ruble)*100+Number(cent);
}
type Fiscal= {registeredAtMs:number;fiscalStorageNumber:string;fiscalDocumentNumber:string;fiscalAttribute:string;reportedTaxSystemCode:number|null};
export type ExternalPinnedReceipt=Fiscal&{providerReceiptId:string};
export type ExternalRefundScope={paymentId:string;original:LivePaymentIntent;intakeAtMs:number;localPaidAtMs:number;prepayment:ExternalPinnedReceipt;settlement:ExternalPinnedReceipt};
type EvidencePolicy={protocol:'USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1';reference:string;merchant:LiveMerchantConfig;tender:'cashless'};
type Discrepancy='LOCAL_SCOPE'|'MERCHANT_MISMATCH'|'CHARGE_MISMATCH'|'MONEY_MISMATCH'|'FISCAL_MISMATCH'|'PROVIDER_UNAVAILABLE'|
 'MONEY_NOT_OBSERVED'|'MONEY_PENDING'|'FISCAL_PENDING';
export type ExternalRefundObservation=
 | {state:'PENDING'|'REVIEW'|'UNAVAILABLE';reason:Discrepancy;observedAtMs:number}
 | {state:'EXACT_EXTERNAL_EVIDENCE';observedAtMs:number;refundId:string;receiptId:string;registerAtMs:number;refundCreatedAtMs:number;
    fiscalStorageNumber:string;fiscalDocumentNumber:string;fiscalAttribute:string;amountMinor:number};
class Review extends Error{constructor(readonly reason:Discrepancy){super(reason);}}
function proof(ok:unknown,reason:Discrepancy):asserts ok {if(!ok)throw new Review(reason);}
function fiscalMismatch(ok:unknown):asserts ok{proof(ok,'FISCAL_MISMATCH');}
function receiptBound(row:Record<string,unknown>,scope:ExternalRefundScope,expectedId:string,refundId?:string){
 return row.id===expectedId&&empty(row.on_behalf_of)&&
  (refundId?row.type==='refund'&&row.refund_id===refundId&&(empty(row.payment_id)||row.payment_id===scope.paymentId):
   row.type==='payment'&&row.payment_id===scope.paymentId&&empty(row.refund_id));
}
type ReceiptMode='full_payment'|'full_prepayment';
function signature(scope:ExternalRefundScope,rows:unknown,mode:ReceiptMode){
 if(!Array.isArray(rows)||rows.length!==scope.original.lines.length)return null;
 const items=rows.map(raw=>{
  const r=obj(raw),amount=minor(r.amount),q=typeof r.quantity==='string'&&/^[1-9]\d{0,2}\.000$/.test(r.quantity)?Number(r.quantity):r.quantity;
  if(!int(q)||q<1||q>999||amount===null||amount<1||r.payment_mode!==mode||r.payment_subject!=='commodity'||
   typeof r.description!=='string'||!int(r.vat_code)||!empty(r.mark_code_info)||!empty(r.product_code)||!empty(r.agent_type)||!empty(r.supplier)||!empty(r.excise))return null;
  return JSON.stringify([r.description,q,amount,r.vat_code]);
 });
 return items.some(v=>v===null)?null:items.sort().join('\0');
}
function expectedLines(scope:ExternalRefundScope){
 return [...scope.original.lines].map(l=>JSON.stringify([l.description,l.quantity,l.unitMinor,l.vatCode])).sort().join('\0');
}
function checkReceipt(scope:ExternalRefundScope,summary:Record<string,unknown>,detail:Record<string,unknown>,mode:ReceiptMode,tender:'cashless'|'prepayment',earliest:number,latest:number,refundId?:string):Fiscal{
 const id=detail.id,at=timestamp(detail.registered_at),tax=detail.tax_system_code,expected=expectedLines(scope);
 proof(match(id,safeId)&&receiptBound(summary,scope,id,refundId)&&receiptBound(detail,scope,id,refundId)&&summary.status==='succeeded'&&detail.status==='succeeded'&&
  signature(scope,summary.items,mode)===expected&&signature(scope,detail.items,mode)===expected&&at!==null&&at>=earliest-localSkew&&at<=latest+localSkew&&
  match(detail.fiscal_storage_number,storage)&&match(detail.fiscal_document_number,decimal)&&match(detail.fiscal_attribute,decimal)&&
  (tax===scope.original.merchant.taxSystemCode||tax===undefined&&!refundId),'FISCAL_MISMATCH');
 const settlements=detail.settlements;
 fiscalMismatch(Array.isArray(settlements)&&settlements.length===1&&obj(settlements[0]).type===tender&&minor(obj(settlements[0]).amount)===scope.original.totalMinor);
 if(summary.settlements!==undefined){
  const list=summary.settlements;
  fiscalMismatch(Array.isArray(list)&&list.length===1&&obj(list[0]).type===tender&&minor(obj(list[0]).amount)===scope.original.totalMinor);
 }
 if(summary.registered_at!==undefined)fiscalMismatch(timestamp(summary.registered_at)===at);
 for(const key of ['fiscal_storage_number','fiscal_document_number','fiscal_attribute','fiscal_provider_id','tax_system_code'])if(summary[key]!==undefined)fiscalMismatch(summary[key]===detail[key]);
 return {registeredAtMs:at,fiscalStorageNumber:numeric(detail.fiscal_storage_number),fiscalDocumentNumber:numeric(detail.fiscal_document_number),
  fiscalAttribute:detail.fiscal_attribute,reportedTaxSystemCode:tax===undefined?null:Number(tax)};
}
function exactFiscal(old:ExternalPinnedReceipt,live:Fiscal){
 return old.registeredAtMs===live.registeredAtMs&&numeric(old.fiscalStorageNumber)===live.fiscalStorageNumber&&numeric(old.fiscalDocumentNumber)===live.fiscalDocumentNumber&&
  old.fiscalAttribute===live.fiscalAttribute&&old.reportedTaxSystemCode===live.reportedTaxSystemCode;
}
function validAnchor(scope:ExternalRefundScope,now:number){
 const refs=[scope.paymentId,scope.prepayment.providerReceiptId,scope.settlement.providerReceiptId];
 proof(refs.every(id=>match(id,safeId))&&new Set(refs).size===refs.length&&int(scope.localPaidAtMs)&&int(scope.intakeAtMs)&&
  scope.localPaidAtMs>=scope.original.preparedAtMs&&scope.intakeAtMs<=now+localSkew&&scope.localPaidAtMs<=scope.intakeAtMs&&
  scope.original.feeMinor===0&&['PICKUP','EVENT'].includes(scope.original.receiving.method)&&scope.original.lines.every(l=>l.kind==='PRODUCT'&&l.marking==='NOT_REQUIRED'),'LOCAL_SCOPE');
 const tax=scope.original.merchant.taxSystemCode,pre=scope.prepayment,set=scope.settlement;
 for(const f of [pre,set])proof(int(f.registeredAtMs)&&match(f.fiscalStorageNumber,storage)&&match(f.fiscalDocumentNumber,decimal)&&
  match(f.fiscalAttribute,decimal)&&(f.reportedTaxSystemCode===null||f.reportedTaxSystemCode===tax),'LOCAL_SCOPE');
 proof(pre.registeredAtMs>=scope.localPaidAtMs-localSkew&&set.registeredAtMs>=pre.registeredAtMs&&set.registeredAtMs<=scope.intakeAtMs,'LOCAL_SCOPE');
}

export class YooKassaExternalFullRefundReader {
 readonly approvalRef:string;
 private readonly merchant:Readonly<LiveMerchantPolicy>;
 readonly #authorization:string;
 constructor(policy:EvidencePolicy,private readonly http:typeof fetch=fetch,private readonly clock:()=>number=Date.now){
  const m=policy?.merchant;
  if(!policy||policy.protocol!=='USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1'||policy.tender!=='cashless'||!match(policy.reference,safeId)||
   !m||!match(m.shopId,/^\d{1,20}$/)||!match(m.policyVersion,safeId)||!match(m.secret,/^live_[A-Za-z0-9_-]{8,256}$/)||
   !['avanpost','yoo_receipt'].includes(m.fiscalProvider)||!int(m.taxSystemCode)||m.taxSystemCode<1||m.taxSystemCode>6||m.returnOrigin!==LIVE_MARKET_RETURN_ORIGIN)
   throw new Error('EXTERNAL_REFUND_EVIDENCE_NOT_CONFIGURED');
  this.approvalRef=policy.reference;
  this.merchant=Object.freeze({shopId:m.shopId,policyVersion:m.policyVersion,fiscalProvider:m.fiscalProvider,taxSystemCode:m.taxSystemCode,returnOrigin:m.returnOrigin});
  this.#authorization='Basic '+Buffer.from(m.shopId+':'+m.secret,'utf8').toString('base64');
 }
 private async get(path:string,signal:AbortSignal){
  const response=await this.http(origin+path,{method:'GET',headers:{Authorization:this.#authorization,Accept:'application/json'},cache:'no-store',redirect:'error',
   signal:AbortSignal.any([signal,AbortSignal.timeout(9_000)])});
  if(response.status!==200||response.redirected||(response.url&&response.url!==origin+path)){
   await response.body?.cancel();throw new Review('PROVIDER_UNAVAILABLE');
  }
  const r=response.body?.getReader();
  if(!r)throw new Review('PROVIDER_UNAVAILABLE');
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const c=await r.read();if(c.done)break;size+=c.value.byteLength;if(size>512*1024){await r.cancel();throw new Review('PROVIDER_UNAVAILABLE');}chunks.push(c.value);}}
  finally{r.releaseLock();}
  return obj(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))));
 }
 private async list(path:string,filter:Record<string,string>,signal:AbortSignal,reason:Discrepancy){
  const raw=await this.get(path+'?'+new URLSearchParams(filter),signal);
  proof(raw.type==='list'&&Array.isArray(raw.items)&&raw.items.length<=100&&empty(raw.next_cursor),reason);
  const rows=raw.items.map(obj);proof(rows.every(row=>match(row.id,safeId))&&new Set(rows.map(r=>r.id)).size===rows.length,reason);return rows;
 }
 /** Evidence only. Full native refund typically registers a prepayment-mode receipt,
  * which correctly returns REVIEW. No guessed settlement or refund/receipt POST.
  * Credential use is allowed only with a separately accepted external read policy.
  */
 async read(scope:ExternalRefundScope):Promise<ExternalRefundObservation>{
  const pending=(reason:Discrepancy)=>({state:'PENDING',reason,observedAtMs:this.clock()} as const);
  let phase:Discrepancy='LOCAL_SCOPE';
  try{
   validAnchor(scope,this.clock());
   const original=prepareLivePayment(scope.original);
   proof(isDeepStrictEqual(original,scope.original)&&sameLiveMerchantPolicyForEvidence(original.merchant,this.merchant),'LOCAL_SCOPE');
   phase='PROVIDER_UNAVAILABLE';
   const signal=AbortSignal.timeout(45_000),get=(path:string)=>this.get(path,signal);
   const meta=await get('/me');
   proof(meta.account_id===this.merchant.shopId&&meta.test===false&&['enabled','disabled'].includes(String(meta.status))&&
    obj(meta.fiscalization).provider===this.merchant.fiscalProvider,'MERCHANT_MISMATCH');
   const p=await get('/payments/'+encodeURIComponent(scope.paymentId)),m=obj(p.metadata),created=timestamp(p.created_at),captured=timestamp(p.captured_at),
    total=original.totalMinor,refunded=minor(p.refunded_amount);
   proof(p.id===scope.paymentId&&p.test===false&&p.status==='succeeded'&&p.paid===true&&obj(p.recipient).account_id===this.merchant.shopId&&
    minor(p.amount)===total&&m.market_order_id===original.orderId&&m.market_attempt_id===original.operationId&&m.market_quote_digest===original.digest&&
    created!==null&&created>=original.preparedAtMs-localSkew&&captured!==null&&captured>=created&&captured<original.expiresAtMs&&
    captured<=scope.localPaidAtMs+localSkew&&(refunded===0||refunded===total)&&empty(p.transfers)&&empty(p.deal),'CHARGE_MISMATCH');
   const refunds=await this.list('/refunds',{payment_id:scope.paymentId},signal,'MONEY_MISMATCH');
   if(!refunds.length){proof(refunded===0,'MONEY_MISMATCH');return pending('MONEY_NOT_OBSERVED');}
   const [summary]=refunds,id=summary.id;
   proof(refunds.length===1&&match(id,safeId)&&![scope.paymentId,scope.prepayment.providerReceiptId,scope.settlement.providerReceiptId].includes(id),'MONEY_MISMATCH');
   const detail=await get('/refunds/'+encodeURIComponent(id));
   const asBound=(r:Record<string,unknown>)=>{
    const meta=obj(r.metadata);
    // A native USD dispatch would carry these fields; do not adopt it as an externally sourced case.
    return r.id===id&&r.payment_id===scope.paymentId&&minor(r.amount)===total&&
     empty(r.cancellation_details)&&empty(r.deal)&&empty(r.sources)&&(r.test===undefined||r.test===false)&&
     (empty(r.refund_method)||obj(r.refund_method).type==='sbp')&&
     (meta.market_order_id===undefined||meta.market_order_id===original.orderId)&&meta.market_refund_id===undefined&&meta.market_refund_digest===undefined;
   };
   const refundAt=timestamp(detail.created_at);
   proof(asBound(summary)&&asBound(detail)&&refundAt!==null&&timestamp(summary.created_at)===refundAt&&refundAt>=scope.intakeAtMs-localSkew&&
    refundAt>=scope.settlement.registeredAtMs&&refundAt<=this.clock()+localSkew,'MONEY_MISMATCH');
   if(summary.status==='pending'||detail.status==='pending')return pending('MONEY_PENDING');
   proof(summary.status==='succeeded'&&detail.status==='succeeded','MONEY_MISMATCH');
   if(refunded===0)return pending('MONEY_PENDING');
   if(summary.receipt_registration==='pending'||detail.receipt_registration==='pending')return pending('FISCAL_PENDING');
   fiscalMismatch((summary.receipt_registration===undefined||summary.receipt_registration==='succeeded')&&(detail.receipt_registration===undefined||detail.receipt_registration==='succeeded'));
   const payReceipts=await this.list('/receipts',{payment_id:scope.paymentId},signal,'FISCAL_MISMATCH');
   const refundReceipts=await this.list('/receipts',{refund_id:id},signal,'FISCAL_MISMATCH');
   if(!refundReceipts.length)return pending('FISCAL_PENDING');
   const [refundReceipt]=refundReceipts,refundReceiptId=refundReceipt.id;
   proof(refundReceipts.length===1&&match(refundReceiptId,safeId)&&![scope.paymentId,scope.prepayment.providerReceiptId,scope.settlement.providerReceiptId,id].includes(refundReceiptId)&&
    payReceipts.length>=2&&payReceipts.length<=3,'FISCAL_MISMATCH');
   const before=payReceipts.find(row=>receiptBound(row,scope,scope.prepayment.providerReceiptId)),set=payReceipts.find(row=>receiptBound(row,scope,scope.settlement.providerReceiptId));
   const linked=payReceipts.filter(row=>row!==before&&row!==set);
   proof(before&&set&&(linked.length===0||linked.length===1&&receiptBound(linked[0],scope,refundReceiptId,id)),'FISCAL_MISMATCH');
   const [preDetail,setDetail,refundReceiptDetail]=await Promise.all([scope.prepayment.providerReceiptId,scope.settlement.providerReceiptId,refundReceiptId].map(ref=>get('/receipts/'+encodeURIComponent(ref))));
   fiscalMismatch(preDetail.id===scope.prepayment.providerReceiptId&&setDetail.id===scope.settlement.providerReceiptId&&
    refundReceiptDetail.id===refundReceiptId&&receiptBound(refundReceiptDetail,scope,refundReceiptId,id));
   if(refundReceiptDetail.status==='pending'||refundReceipt.status==='pending')return pending('FISCAL_PENDING');
   const registeredPre=checkReceipt(scope,before,preDetail,'full_prepayment','cashless',captured,scope.intakeAtMs);
   const registeredSet=checkReceipt(scope,set,setDetail,'full_payment','prepayment',registeredPre.registeredAtMs,scope.intakeAtMs);
   const observed=checkReceipt(scope,refundReceipt,refundReceiptDetail,'full_payment','cashless',refundAt,this.clock(),id);
   if(linked.length)fiscalMismatch(isDeepStrictEqual(observed,checkReceipt(scope,linked[0],refundReceiptDetail,'full_payment','cashless',refundAt,this.clock(),id)));
   fiscalMismatch(exactFiscal(scope.prepayment,registeredPre)&&exactFiscal(scope.settlement,registeredSet)&&
    new Set([registeredPre,registeredSet,observed].map(f=>f.fiscalStorageNumber+':'+f.fiscalDocumentNumber)).size===3);
   return {state:'EXACT_EXTERNAL_EVIDENCE',observedAtMs:this.clock(),refundId:id,receiptId:refundReceiptId,registerAtMs:observed.registeredAtMs,
    refundCreatedAtMs:refundAt,fiscalStorageNumber:observed.fiscalStorageNumber,fiscalDocumentNumber:observed.fiscalDocumentNumber,fiscalAttribute:observed.fiscalAttribute,amountMinor:total};
  }catch(e){const reason=e instanceof Review?e.reason:phase;return {state:reason==='PROVIDER_UNAVAILABLE'?'UNAVAILABLE':'REVIEW',reason,observedAtMs:this.clock()};}
 }
}
