// Test shop, read-only reconciliation. A money operation is never constructed by this path.
import {pairReceiptSummary} from './receipt-summary.mjs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {money,providerId,verifyRead} from './contract.mjs';

const waiting={state:'AWAITING'}, review={state:'REVIEW'},zero={value:'0.00',currency:'RUB'};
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
 const {quote,paymentId:pid,attemptId,targetId,cases,batches,priorSettlements}=input;
 const preflight=input.mode==='REFUND_PREFLIGHT',settling=['SETTLEMENT_PREFLIGHT','SETTLEMENT_OBSERVE'].includes(input.mode);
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
  const page=await get('/v3/receipts?'+filter+'='+id+'&limit=100');
  if(!validPage(page,max)||!unique(page.items))return review;
  const rows=[];
  for(const listed of page.items){
   const r=await get('/v3/receipts/'+providerId(listed.id));
   const state=pairReceiptSummary(listed,r);
   if(state)return {state};
   rows.push(r);
  }
  return {rows};
 }
 const pay=await checkedReceipts('payment_id',pid,50);
 if(!pay.rows)return pay;
 if(pay.rows.length>batches.length+1)return review;
 const accepted=(r,kind,id,q,mode,tender)=>receiptResult([r],kind,id,pid,q,cfg,mode,tender);
 if(pay.rows.some(r=>r.status==='pending'))return waiting;
 const pre=pay.rows.filter(r=>accepted(r,'payment',pid,quote,'full_prepayment','cashless')==='REGISTERED');
 if(pre.length!==1)return pay.rows.length<batches.length+1&&pre.length===0?waiting:review;
 const finals=pay.rows.filter(r=>r.id!==pre[0].id);
 // Exact item/amount comparison induces classes of identical receipts. Reject ambiguous
 // classes instead of fabricating a causal provider-side operation marker.
 const choices=batches.map(b=>finals.filter(r=>accepted(r,'payment',pid,b.quote,'full_payment','prepayment')==='REGISTERED'));
 if(choices.some(c=>c.length>1))return review;
 if(finals.some(r=>choices.filter(c=>c[0]?.id===r.id).length!==1))return review;
 const settlements=batches.flatMap((b,i)=>choices[i].length?[{operationKey:b.operationKey,receiptId:choices[i][0].id,paymentReceiptId:pre[0].id,scopeDigest:createHash('sha256').update(JSON.stringify([b.quote.lines,b.quote.totalMinor])).digest('hex')}]:[]);
 // A previously certified per-operation receipt remains sticky even when other groups are not yet registered.
 if(priorSettlements.some(old=>{const now=settlements.find(s=>s.operationKey===old.operationKey);return now&&!isDeepStrictEqual(now,old);}))return review;
 if(priorSettlements.some(old=>!settlements.some(s=>s.operationKey===old.operationKey)))return waiting;
 if(!settling&&settlements.length!==batches.length)return waiting;
 const settlementReceiptId=settlements.length===1?settlements[0].receiptId:null;
 const receipts=new Set(pay.rows.map(idKey)),receiptRoles=new Map(pay.rows.map(r=>[r.id,{kind:r.id===pre[0].id?'PREPAYMENT':'SETTLEMENT',refundId:null}])),fiscalDocuments=new Set(),documents=new Map();
 function registerFiscal(r){
  const storage=r.fiscal_storage_number,doc=r.fiscal_document_number;
  if(storage===undefined&&doc===undefined)return true; // optional in contract
  if(!validId(storage)||!validId(doc))return false;
  const key=JSON.stringify([storage,doc]);
  if(fiscalDocuments.has(key))return false;
  fiscalDocuments.add(key);documents.set(r.id,{receiptId:r.id,storageNumber:storage,documentNumber:doc});return true;
 }
 if(!pay.rows.every(registerFiscal))return review;
 if(settling){
  if(!batches.some(b=>b.operationKey===targetId)||batches.length<2)return review;
  if(input.mode==='SETTLEMENT_PREFLIGHT'){
   const refunds=await get('/v3/refunds?payment_id='+pid+'&limit=100');
   if(!validPage(refunds,100)||refunds.items.length!==0||p.refunded_amount!==undefined&&!isDeepStrictEqual(p.refunded_amount,zero))return review;
  }
  if(!await lastPayment())return waiting;
  return {state:'CONFIRMED',prepaymentReceiptId:pre[0].id,settlementReceiptId:settlements.find(s=>s.operationKey===targetId)?.receiptId??null,
   settlements,receiptRoles:[...receiptRoles].map(([receiptId,role])=>({receiptId,...role})).sort((a,b)=>a.receiptId<b.receiptId?-1:1),documents:[...documents.values()]};
 }
 const seenCases=new Set(),byCase=new Map(cases.map(c=>[c.id,c]));
 const page=await get('/v3/refunds?payment_id='+pid+'&limit=100');
 // Refuse to certify a payment based on a truncated or unbounded ledger.
 if(!validPage(page,100)||!unique(page.items))return review;
 let sum=0,target=null;const observedRefunds=[];
 for(const listed of page.items){
  const rid=providerId(listed.id);
  const r=await get('/v3/refunds/'+rid);
  const state=paired(listed,r,['payment_id','description','amount']);
  if(state)return {state};
  if(r.payment_id!==pid||typeof r.description!=='string')return review;
  const c=byCase.get(r.description.slice('USD test refund '.length));
  if(!c||r.description!=='USD test refund '+c.id)return review;
  if(r.status==='canceled'){if(preflight)return review;continue;}
  if(!isDeepStrictEqual(r.amount,money(c.creditMinor))||seenCases.has(c.id))return review;
  seenCases.add(c.id);
  if(r.status==='pending')return waiting;
  if(r.status!=='succeeded'||preflight&&!c.prior)return review;
  sum+=c.creditMinor;if(sum>quote.totalMinor)return review;
  const q={...quote,feeMinor:0,totalMinor:c.creditMinor,lines:[{skuId:c.skuId,qty:c.quantity,unitMinor:c.unitMinor}]};
  const refund=await checkedReceipts('refund_id',rid,1);
  if(!refund.rows)return refund;
  if(!refund.rows.length)return waiting;
  const rr=refund.rows[0];
  const result=accepted(rr,'refund',rid,q,'full_payment','cashless');
  if(result!=='REGISTERED')return result==='REVIEW'?review:waiting;
  if(receipts.has(rr.id)||!registerFiscal(rr))return review;
  receipts.add(rr.id);receiptRoles.set(rr.id,{kind:'REFUND',refundId:rid});
  if(c.prior&&(c.prior.refundId!==rid||c.prior.receiptId!==rr.id||c.prior.paymentReceiptId!==pre[0].id||c.prior.settlementReceiptId!==settlementReceiptId))return review;
  observedRefunds.push({caseId:c.id,refundId:rid});
  if(c.id===targetId)target={state:'VERIFIED',refundId:rid,receiptId:rr.id,paymentReceiptId:pre[0].id,settlementReceiptId,settlements};
 }
 if(!await lastPayment())return waiting;
 if(cases.some(c=>c.prior&&!seenCases.has(c.id)))return review;
 // A list may lag the payment balance (or vice versa), even with identical consecutive payment GETs.
 const proof={observedRefunds,documents:[...documents.values()],receiptRoles:[...receiptRoles].map(([receiptId,role])=>({receiptId,...role})).sort((a,b)=>a.receiptId<b.receiptId?-1:1)};
 if(preflight){
  const c=byCase.get(targetId);
  if(!c||c.prior||seenCases.has(targetId)||c.creditMinor<100||quote.totalMinor-sum-c.creditMinor<100||p.refundable!==true)return review;
  if(!isDeepStrictEqual(p.refunded_amount,sum===0?zero:money(sum)))return waiting;
  const latest=await payment();if(!matches(latest)||latest.refundable!==true||!isDeepStrictEqual(p.refunded_amount,latest.refunded_amount))return waiting;
  return {state:'CONFIRMED',prepaymentReceiptId:pre[0].id,settlementReceiptId,refundedMinor:sum,settlements,...proof};
 }
 if(sum===0||!isDeepStrictEqual(p.refunded_amount,money(sum)))return waiting;
 return target?{...target,...proof}:waiting;
}
