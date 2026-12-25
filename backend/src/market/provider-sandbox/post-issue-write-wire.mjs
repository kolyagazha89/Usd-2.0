// Fixed YooKassa test-shop wire. Call only using independently attested server transport.
// Official receipt contract: see scripts/market-provider-rehearsal/REFUNDS.md.
import {pairReceiptSummary} from './receipt-summary.mjs';
import {isDeepStrictEqual} from 'node:util';
import {money,providerId,verifyRead} from './contract.mjs';
const awaitProof={state:'AWAITING'},conflict={state:'REVIEW'};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validId=x=>{try{return providerId(x);}catch{return null;}};
const exactPage=(p,cap)=>p?.type==='list'&&Array.isArray(p.items)&&p.items.length<=cap&&!p.next_cursor&&
 p.items.every(x=>validId(x?.id))&&new Set(p.items.map(x=>x.id)).size===p.items.length;
export function postIssueRequest(spec,cfg,fiscalLines){
 const {kind,key,paymentId,quote,returnId,originalTotalMinor}=spec;
 if(!uuid.test(key)||quote.feeMinor!==0||!Number.isSafeInteger(originalTotalMinor)||originalTotalMinor<100||originalTotalMinor>100000000)throw Error('invalid post-issue intent');
 const items=fiscalLines(quote,cfg).map(i=>({...i,payment_mode:'full_payment'}));
 const customer={email:cfg.email},tax_system_code=cfg.tax;
 const amount=money(quote.totalMinor);
 if(kind==='SETTLEMENT'&&returnId===null&&(!spec.splitSettlement?quote.totalMinor===originalTotalMinor:quote.totalMinor>=100&&quote.totalMinor<originalTotalMinor))return {path:'/v3/receipts',idempotence:key,
  body:{payment_id:providerId(paymentId),type:'payment',customer,tax_system_code,send:true,items,settlements:[{type:'prepayment',amount}]}};
 if(kind==='PARTIAL_REFUND'&&uuid.test(returnId)&&quote.totalMinor>=100&&originalTotalMinor-quote.totalMinor>=100)return {path:'/v3/refunds',idempotence:key,body:{
  payment_id:providerId(paymentId),amount,description:'USD test refund '+returnId,receipt:{customer,tax_system_code,items}
 }};
 throw Error('unsupported post-issue intent');
}
export async function readSingleIssue(get,input,cfg,receiptResult){
 const {quote,paymentId:pid,attemptId,mode}=input;providerId(pid);
 const payment=()=>get('/v3/payments/'+pid);
 const p=await payment();
 const matches=object=>{
  try{return verifyRead({kind:'payment',provider_id:pid,key:attemptId},quote,cfg.shopId,object)==='SUCCEEDED';}
  catch{return false;}
 };
 if(!matches(p))return conflict;
 const page=await get('/v3/receipts?payment_id='+pid+'&limit=100');
 if(!exactPage(page,2))return conflict;
 const rows=[];
 for(const a of page.items){
  const b=await get('/v3/receipts/'+a.id);
  const compared=pairReceiptSummary(a,b);
  if(compared)return compared==='AWAITING'?awaitProof:conflict;
  if(b.status==='pending')return awaitProof;rows.push(b);
 }
 const registered=(r,method,tender)=>receiptResult([r],'payment',pid,pid,quote,cfg,method,tender)==='REGISTERED';
 const pre=rows.filter(r=>registered(r,'full_prepayment','cashless'));
 const final=rows.filter(r=>registered(r,'full_payment','prepayment'));
 if(pre.length!==1||pre.length+final.length!==rows.length||final.length>1)return rows.length===0?awaitProof:conflict;
 if(final.length&&pre[0].id===final[0].id)return conflict;
 const documents=[],fiscalKeys=new Set();
 for(const r of rows){
  const storageNumber=r.fiscal_storage_number,documentNumber=r.fiscal_document_number;
  if(storageNumber===undefined&&documentNumber===undefined)continue;
  if(!validId(storageNumber)||!validId(documentNumber))return conflict;
  const key=JSON.stringify([storageNumber,documentNumber]);if(fiscalKeys.has(key))return conflict;fiscalKeys.add(key);
  documents.push({receiptId:r.id,storageNumber,documentNumber});
 }
 if(mode!=='OBSERVE'){
  // First partial refund only; neither an uncertain previous refund nor another external operation is admitted.
  const refunds=await get('/v3/refunds?payment_id='+pid+'&limit=100');
  if(!exactPage(refunds,100)||refunds.items.length!==0)return conflict;
  if(p.refunded_amount!==undefined&&(p.refunded_amount.currency!=='RUB'||p.refunded_amount.value!=='0.00'))return conflict;
  if(mode==='REFUND'&&(p.refundable!==true||final.length!==1))return final.length===0?awaitProof:conflict;
 }
 const latest=await payment();
 if(!matches(latest)||!isDeepStrictEqual(p.refunded_amount,latest.refunded_amount)||
   mode==='REFUND'&&latest.refundable!==true)return awaitProof;
 return {state:'CONFIRMED',prepaymentReceiptId:pre[0].id,settlementReceiptId:final[0]?.id??null,documents};
}
