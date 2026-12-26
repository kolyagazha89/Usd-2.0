// Server/operator only. This module has no production mode, configurable network origin or unsigned callback consumer.
import {pairReceiptSummary} from './receipt-summary.mjs';
import {money, providerId} from './contract.mjs';
import {readSingleIssue,postIssueRequest} from './post-issue-write-wire.mjs';
import {readPostIssueLedger} from './post-issue-ledger.mjs';
const origin='https://api.yookassa.ru';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const check=(condition,message)=>{if(!condition)throw Error(message);};
// Synthetic goods only, deliberately not a legal VAT classifier for the real catalog.
export function fiscalLines(quote,config){
 check(Array.isArray(quote.lines)&&quote.lines.length>0&&quote.lines.length+(quote.feeMinor>0?1:0)<=80,'receipt line limit');
 const item=(description,qty,unit,subject)=>({description,quantity:qty.toFixed(3),amount:money(unit),vat_code:config.vat,payment_subject:subject,payment_mode:'full_prepayment'});
 const lines=quote.lines.map(r=>{providerId(r.skuId);check(Number.isSafeInteger(r.qty)&&r.qty>=1&&r.qty<=999,'quantity');return item(`USD тест ${r.skuId}`.slice(0,128),r.qty,r.unitMinor,'commodity');});
 check(Number.isSafeInteger(quote.feeMinor)&&quote.feeMinor>=0&&quote.lines.reduce((a,r)=>a+r.qty*r.unitMinor,quote.feeMinor)===quote.totalMinor,'receipt total mismatch');
 if(quote.feeMinor)lines.push(item('USD тест доставки',1,quote.feeMinor,'service'));
 return lines;
}
function receiptKey(i){
 const q=i.quantity,qty=typeof q==='number'?String(q):q;
 check(typeof qty==='string'&&/^\d{1,3}(?:\.0+)?$/.test(qty)&&Number(qty)>0,'quantity');
 return JSON.stringify([i.description,Number(qty),i.amount.value,i.amount.currency,i.vat_code,i.payment_mode,i.payment_subject]);
}
export function receiptResult(records,kind,id,paymentId,quote,config,mode='full_prepayment',tenderType='cashless'){
 if(!Array.isArray(records)||records.length>1)return 'REVIEW';
 if(!records.length)return 'AWAITING';
 const r=records[0];
 try{
  providerId(r.id);check(r.type===kind,'type');
  if(kind==='payment')check(r.payment_id===id&&!r.refund_id,'payment');
  else check(kind==='refund'&&r.refund_id===id&&(!r.payment_id||r.payment_id===paymentId),'refund');
  if(r.status==='pending')return 'AWAITING';
  check(r.status==='succeeded'&&r.tax_system_code===config.tax,'registration');
  // The initial payment and pre-delivery refund have ONE non-cash tender, not a prepayment-offset tender.
  const tender=r.settlements,amount=money(quote.totalMinor);
  check(Array.isArray(tender)&&tender.length===1&&tender[0]?.type===tenderType&&tender[0]?.amount?.value===amount.value&&tender[0]?.amount?.currency===amount.currency,'fiscal settlement');
  const expected=fiscalLines(quote,config).map(i=>receiptKey({...i,payment_mode:mode})).sort();
  const actual=r.items.map(receiptKey).sort();return expected.length===actual.length&&expected.every((v,i)=>actual[i]===v)?'REGISTERED':'REVIEW';
 }catch{return 'REVIEW';}
}
export function testShop(input,fetchImpl=globalThis.fetch){
 const {shopId,key,vat,tax,email,returnOrigin}=input;
 check(typeof shopId==='string'&&/^\d{1,20}$/.test(shopId)&&typeof key==='string'&&/^test_[A-Za-z0-9_-]{8,256}$/.test(key),'test shop credentials required');
 check(Number.isSafeInteger(vat)&&vat>=1&&vat<=12&&Number.isSafeInteger(tax)&&tax>=1&&tax<=6,'test fiscal settings required');
 check(typeof email==='string'&&email.length<=128&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email),'test receipt mailbox required');
 let attested=false;
 const auth='Basic '+Buffer.from(`${shopId}:${key}`,'utf8').toString('base64');
 async function request(method,path,body,idempotence,budget){
  const headers={Accept:'application/json',Authorization:auth};
  if(body){headers['Content-Type']='application/json';headers['Idempotence-Key']=idempotence;}
  // Refuse redirects even on GET: credentials must never leave the provider origin.
  let res;try{res=await fetchImpl(origin+path,{method,headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:budget?AbortSignal.any([AbortSignal.timeout(10000),budget]):AbortSignal.timeout(10000)});}catch{throw Error('provider connection uncertain; keep journal and reconcile');}
  if(!res.ok){await res.body?.cancel();throw Error(`provider HTTP ${res.status}; keep journal and reconcile`);}
  try{return await res.json();}catch{throw Error('invalid provider response; keep journal and reconcile');}
 }
 async function attest(){
  attested=false;const me=await request('GET','/v3/me');
  // The old boolean is optional and deprecated; it cannot distinguish native YooKassa
  // receipts from a third-party cash register or another merchant's fiscal mode.
  check(me?.test===true&&me.account_id===shopId&&me.status==='enabled'&&me.fiscalization?.enabled===true&&
   ['avanpost','yoo_receipt'].includes(me.fiscalization.provider)&&
   (!Object.hasOwn(me,'fiscalization_enabled')||me.fiscalization_enabled===true),
   'enabled matching test shop with native YooKassa fiscalization required');attested=true;
 }
 function gate(){check(attested,'test shop attestation required');}
 async function exchange(r){gate();check(r.method==='GET'&&/^\/v3\/(?:payments|refunds)\/[a-zA-Z0-9_-]{1,128}$/.test(r.path),'blocked provider route');return request('GET',r.path);}
 function forQuote(q){
  gate();const receipt={customer:{email},tax_system_code:tax,items:fiscalLines(q,{vat})};
  return {exchange:async r=>{
   gate();if(r.method==='GET')return exchange(r);
   const pay=r.path==='/v3/payments';check(r.method==='POST'&&(pay||r.path==='/v3/refunds'),'blocked provider route');
   const idem=r.headers?.['Idempotence-Key'];check(typeof idem==='string'&&uuid.test(idem),'invalid operation key');
   const amount=money(q.totalMinor);check(r.body?.amount?.value===amount.value&&r.body.amount.currency===amount.currency,'unverified amount');
   // Rebuild using known fields, never proxy caller-supplied charges, transfers or receipt options.
   const body=pay?{amount,capture:true,confirmation:{type:'redirect',return_url:returnOrigin?returnOrigin+'/market/orders/'+encodeURIComponent(q.orderId):'https://example.org/'},metadata:r.body.metadata,receipt}:
    {amount,payment_id:providerId(r.body.payment_id),description:r.body.description}; // full pre-fulfillment refund: provider derives the receipt from the original payment
   if(pay)check(r.body.metadata?.market_order_id===q.orderId&&r.body.metadata?.market_attempt_id===idem,'payment binding');
   else check(r.body.description===`USD test refund ${idem}`,'refund binding');
   return request('POST',r.path,body,idem);
  }};
 }
 async function completeReceiptRows(rows){
  const completed=[];
  for(const listed of rows){
   if(listed?.status==='succeeded'&&(!Object.hasOwn(listed,'settlements')||!Object.hasOwn(listed,'tax_system_code'))){
    let id;try{id=providerId(listed.id);}catch{return {state:'REVIEW'};}
    const detail=await request('GET','/v3/receipts/'+id);
    const state=pairReceiptSummary(listed,detail);if(state)return {state};
    completed.push(detail);
   }else completed.push(listed);
  }
  return {rows:completed};
 }
 async function receiptEvidence(kind,id,paymentId,q){
  gate();providerId(id);providerId(paymentId);check(['payment','refund'].includes(kind),'operation kind');
  const list=await request('GET',`/v3/receipts?${kind}_id=${encodeURIComponent(id)}`);
  // This single synthetic full prepayment/refund expects exactly one receipt. Never select a convenient first page.
  if(list?.type!=='list'||list.next_cursor)return {state:'REVIEW',id:null};
  if(!Array.isArray(list.items)||list.items.length>1)return {state:'REVIEW',id:null};
  const proof=await completeReceiptRows(list.items);
  if(!proof.rows)return {state:proof.state,id:null};
  const state=receiptResult(proof.rows,kind,id,paymentId,q,{vat,tax});
  return {state,id:state==='REGISTERED'?providerId(proof.rows[0].id):null};
 }
 async function receipts(kind,id,paymentId,q){return (await receiptEvidence(kind,id,paymentId,q)).state;}
 async function findRefund(paymentId,key){
  gate();providerId(paymentId);check(uuid.test(key),'invalid lookup');
  const query=new URLSearchParams({payment_id:paymentId,limit:'100'});const found=new Set();
  for(let i=0;i<5;i++){
   const page=await request('GET','/v3/refunds?'+query);check(page?.type==='list'&&Array.isArray(page.items),'invalid provider list');
   for(const r of page.items)if(r?.payment_id===paymentId&&r.description==='USD test refund '+key)found.add(providerId(r.id));
   check(found.size<=1,'multiple matching refunds');if(!page.next_cursor)return [...found][0]??null;
   check(typeof page.next_cursor==='string'&&page.next_cursor.length<=256,'invalid provider cursor');query.set('cursor',page.next_cursor);
  }throw Error('refund lookup requires manual reconciliation');
 }
 async function findPayment(orderId,key,date){
  gate();providerId(orderId);check(uuid.test(key)&&Number.isSafeInteger(date),'invalid lookup');
  const query=new URLSearchParams({'created_at.gte':new Date(date-300000).toISOString(),'created_at.lte':new Date(date+3600000).toISOString(),limit:'100'});
  const found=new Set();for(let i=0;i<5;i++){
   const page=await request('GET','/v3/payments?'+query);check(page?.type==='list'&&Array.isArray(page.items),'invalid provider list');
   for(const p of page.items)if(p?.test===true&&p.recipient?.account_id===shopId&&p.metadata?.market_order_id===orderId&&p.metadata?.market_attempt_id===key)found.add(providerId(p.id));
   check(found.size<=1,'multiple matching provider operations');if(!page.next_cursor)return [...found][0]??null;
   check(typeof page.next_cursor==='string'&&page.next_cursor.length<=256,'invalid provider cursor');query.set('cursor',page.next_cursor);
  }throw Error('provider result requires manual reconciliation');
 }
 function issuedLedger(input) {
  gate();
  const budget=AbortSignal.timeout(20000);
  return readPostIssueLedger(path=>request('GET',path,undefined,undefined,budget), input, {shopId,vat,tax}, receiptResult);
 }
 // The original, registered prepayment remains a separate object from any receipts for handover.
 // Return both projections for the SAME GET. The caller chooses one under the locked order state.
 async function paymentFiscalViews(id,quote){
  gate();providerId(id);
  const page=await request('GET','/v3/receipts?payment_id='+id);
  if(page?.type!=='list'||!Array.isArray(page.items))return {initial:'REVIEW',projected:'REVIEW'};
  if(page.next_cursor||page.items.length>100)return {initial:'REVIEW',projected:'AWAITING'};
  const rows=page.items;
  if(rows.length<=1){
   const proof=await completeReceiptRows(rows),initial=proof.rows?receiptResult(proof.rows,'payment',id,id,quote,{vat,tax}):proof.state;
   return {initial,projected:initial};
  }
  const initial='REVIEW';
  const known=new Set(),orig=[];
  for(const r of rows){
   try{providerId(r.id);}catch{return {initial,projected:'REVIEW'};}
   if(known.has(r.id)||r.type!=='payment'||r.payment_id!==id||r.refund_id)return {initial,projected:'REVIEW'};
   known.add(r.id);
   // Final settlement may represent only part of the order. The buyer's payment status
   // neither certifies this receipt nor replaces the independently checked original payment.
   if(Array.isArray(r.items)&&r.items.length&&r.items.every(i=>i?.payment_mode==='full_payment'))continue;
   if(r.status==='pending'&&(!r.items||r.items.length===0))return {initial,projected:'AWAITING'};
   orig.push(r);
  }
  const proof=await completeReceiptRows(orig);return {initial,projected:proof.rows?receiptResult(proof.rows,'payment',id,id,quote,{vat,tax}):proof.state};
 }
 async function singleIssue(input){
  gate();const budget=AbortSignal.timeout(20000);
  return readSingleIssue(path=>request('GET',path,undefined,undefined,budget),input,{shopId,vat,tax},receiptResult);
 }
 async function dispatchPostIssue(spec){
  gate();
  check(process.env.NODE_ENV!=='production'&&process.env.USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED==='true'&&
   process.env.USD_SYNTHETIC_CANDIDATE==='true'&&process.env.USD_MARKET_PILOT_ENABLED==='true'&&process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED==='true'&&
   process.env.USD_MARKET_YOOKASSA_TEST_ENABLED==='true'&&process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED==='true'&&
   process.env.USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED==='true'&&process.env.USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED==='true'&&
   (spec.kind!=='PARTIAL_REFUND'||process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED==='true')&&
   (!spec.additional||process.env.USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED==='true')&&
   (!spec.splitSettlement||process.env.USD_MARKET_PROVIDER_TEST_SPLIT_SETTLEMENT_ENABLED==='true')&&
   (!spec.splitRefund||spec.kind==='PARTIAL_REFUND'&&process.env.USD_MARKET_PROVIDER_TEST_SPLIT_REFUNDS_ENABLED==='true')&&process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED!=='true'&&process.env.USD_VENUE_LAN_MODE!=='true',
   'isolated post-issue dispatch required');
  const wire=postIssueRequest(spec,{email,vat,tax},fiscalLines);
  return request('POST',wire.path,wire.body,wire.idempotence);
 }
 return {attest,exchange,forQuote,receipts,receiptEvidence,findPayment,findRefund,issuedLedger,refundPreflight:input=>issuedLedger({...input,mode:'REFUND_PREFLIGHT'}),splitSettlement:input=>issuedLedger(input),paymentFiscalViews,singleIssue,dispatchPostIssue};
}
export function confirmationLink(object){
 if(object?.status!=='pending'||object.confirmation?.type!=='redirect')return null;
 try{const u=new URL(object.confirmation.confirmation_url);if(u.protocol==='https:'&&['yoomoney.ru','yookassa.ru'].includes(u.hostname)&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith('/checkout/'))return u.href;}catch{}
 return null;
}
