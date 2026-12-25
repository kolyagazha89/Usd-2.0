// Test shop, read-only reconciliation. A money operation is never constructed by this path.
import {isDeepStrictEqual} from 'node:util';
import {money,providerId,verifyRead} from './contract.mjs';

const waiting={state:'AWAITING'}, review={state:'REVIEW'};
function validId(id){try{return providerId(id);}catch{return null;}}
function validPage(page,limit){return page?.type==='list'&&Array.isArray(page.items)&&page.items.length<=limit&&!page.next_cursor;}
const idKey=x=>x?.id;
function unique(rows){const ids=rows.map(idKey);return ids.every(validId)&&new Set(ids).size===ids.length;}
function sameIdentity(a,b,fields){return fields.every(k=>isDeepStrictEqual(a[k],b[k]));}
// All GETs are outside the DB transaction. A transition in flight is retried and never recorded as contrary evidence.
function paired(a,b,fields){
 if(!b||a.id!==b.id||!sameIdentity(a,b,fields))return 'REVIEW';
 if(a.status!==b.status)return 'AWAITING';
 return null;
}
export async function readPostIssueLedger(get,input,cfg,receiptResult){
 const {quote,paymentId:pid,attemptId,targetId,cases}=input;
 providerId(pid);
 const payment=()=>get('/v3/payments/'+pid);
 const p=await payment();
 const matches=object=>{
  try{return verifyRead({kind:'payment',provider_id:pid,key:attemptId},quote,cfg.shopId,object)==='SUCCEEDED';}
  catch{return false;}
 };
 if(!matches(p))return review;
 const lastPayment=async()=>{
  const latest=await payment();
  return matches(latest)&&isDeepStrictEqual(p.refunded_amount,latest.refunded_amount);
 };
 async function checkedReceipts(filter,id,max){
  const page=await get('/v3/receipts?'+filter+'='+id);
  if(!validPage(page,max)||!unique(page.items))return review;
  const rows=[];
  for(const listed of page.items){
   const r=await get('/v3/receipts/'+providerId(listed.id));
   const state=paired(listed,r,['type','payment_id','refund_id']);
   if(state)return {state};
   if(!sameIdentity(listed,r,['items','settlements','tax_system_code']))return review;
   rows.push(r);
  }
  return {rows};
 }
 const pay=await checkedReceipts('payment_id',pid,2);
 if(!pay.rows)return pay;
 if(pay.rows.length<2)return waiting;
 const accepted=(r,kind,id,q,mode,tender)=>receiptResult([r],kind,id,pid,q,cfg,mode,tender);
 if(pay.rows.some(r=>r.status==='pending'))return waiting;
 const pre=pay.rows.filter(r=>accepted(r,'payment',pid,quote,'full_prepayment','cashless')==='REGISTERED');
 const end=pay.rows.filter(r=>accepted(r,'payment',pid,quote,'full_payment','prepayment')==='REGISTERED');
 if(pre.length!==1||end.length!==1||pre[0].id===end[0].id)return review;
 const receipts=new Set(pay.rows.map(idKey)),seenCases=new Set(),byCase=new Map(cases.map(c=>[c.id,c]));
 const page=await get('/v3/refunds?payment_id='+pid+'&limit=100');
 // Refuse to certify a payment based on a truncated or unbounded ledger.
 if(!validPage(page,100)||!unique(page.items))return review;
 let sum=0,target=null;
 for(const listed of page.items){
  const rid=providerId(listed.id);
  const r=await get('/v3/refunds/'+rid);
  const state=paired(listed,r,['payment_id','description','amount']);
  if(state)return {state};
  if(r.payment_id!==pid||typeof r.description!=='string')return review;
  const c=byCase.get(r.description.slice('USD test refund '.length));
  if(!c||r.description!=='USD test refund '+c.id)return review;
  if(r.status==='canceled')continue;
  if(!isDeepStrictEqual(r.amount,money(c.creditMinor))||seenCases.has(c.id))return review;
  seenCases.add(c.id);
  if(r.status==='pending')return waiting;
  if(r.status!=='succeeded')return review;
  sum+=c.creditMinor;if(sum>quote.totalMinor)return review;
  const q={...quote,feeMinor:0,totalMinor:c.creditMinor,lines:[{skuId:c.skuId,qty:c.quantity,unitMinor:c.unitMinor}]};
  const refund=await checkedReceipts('refund_id',rid,1);
  if(!refund.rows)return refund;
  if(!refund.rows.length)return waiting;
  const rr=refund.rows[0];
  const result=accepted(rr,'refund',rid,q,'full_payment','cashless');
  if(result!=='REGISTERED')return result==='REVIEW'?review:waiting;
  if(receipts.has(rr.id))return review;
  receipts.add(rr.id);
  if(c.prior&&(c.prior.refundId!==rid||c.prior.receiptId!==rr.id||c.prior.paymentReceiptId!==pre[0].id||c.prior.settlementReceiptId!==end[0].id))return review;
  if(c.id===targetId)target={state:'VERIFIED',refundId:rid,receiptId:rr.id,paymentReceiptId:pre[0].id,settlementReceiptId:end[0].id};
 }
 if(!await lastPayment())return waiting;
 if(cases.some(c=>c.prior&&!seenCases.has(c.id)))return review;
 // A list may lag the payment balance (or vice versa), even with identical consecutive payment GETs.
 if(sum===0||!isDeepStrictEqual(p.refunded_amount,money(sum)))return waiting;
 return target??waiting;
}
