import {isDeepStrictEqual} from 'node:util';
import type {Prisma} from '../../generated/prisma/client';
import {actionEnabled} from './cdek-shipment-actions';
import {dispatchFromEnv,policy,recordCarrierObservation,source} from './cdek-shipment';
import {validUuid} from './cdek-waybill-wire';
import type {ShipmentRequest} from './cdek-shipment-wire';

type Db=Prisma.TransactionClient;
const enabled=()=>actionEnabled(process.env);

/** Advisory only; no external traffic and no new privileges. */
export async function carrierRefundAdmission(tx:Db,id:string,version:number){
 const s=await tx.marketCdekSandboxShipment.findUnique({where:{orderId:id},include:{
  actions:{where:{kind:'CANCEL'},select:{state:true}},acceptedQuote:true,order:{select:{checkout:true,providerTestAttempt:{select:{id:true,quoteVersion:true}},receivingMethod:true,receivingStageId:true}},
 }});
 if(!s)return null;
 try{await policy(tx,id,process.env,false);}catch{return false;}
 const q=s.acceptedQuote,p=s.order.checkout;
 return enabled()&&s.state==='TRACKING'&&s.carrierState==='UNKNOWN'&&s.carrierStatus==='REMOVED'&&
  s.actions.length===1&&s.actions[0].state==='CONFIRMED'&&validUuid(s.providerId)&&
  typeof s.trackingNumber==='string'&&/^\d{5,24}$/.test(s.trackingNumber)&&
  !!s.observedAt&&s.observedAt.getTime()>0&&s.observedAt.getTime()<=Date.now()+60000&&
  s.order.receivingMethod==='COURIER'&&s.order.receivingStageId===null&&
  !!p&&p.method==='COURIER'&&p.destination==='CDEK'&&p.version===version&&
  s.order.providerTestAttempt?.id===s.paymentAttemptId&&s.order.providerTestAttempt.quoteVersion===version&&
  q.orderId===id&&q.checkoutId===p.id&&q.checkoutVersion===version&&q.carrier==='CDEK'&&q.environment==='sandbox'&&
  q.currency===p.currency&&q.goodsMinor===p.goodsMinor&&q.totalMinor===p.totalMinor&&q.feeMinor===p.feeMinor;
}

/**
 * Caller MUST hold order lock and commit a false result (carrier REVIEW is evidence, not a failed SQL operation).
 * Full original binding is rebuilt; current settings, receipt, stock, owner, accepted quote and order all have to match.
 * No 404, stale observation or absent carrier response proves cancellation.
 */
export async function verifyCdekRefundCancellation(tx:Db,id:string,version:number):Promise<boolean>{
 try{
  if(await carrierRefundAdmission(tx,id,version)!==true)return false;
  const s=await tx.marketCdekSandboxShipment.findUniqueOrThrow({where:{orderId:id}});
  if(!s.providerId||!s.observedAt)return false;
  const match=await source(tx,id,version,s.sellerReference,process.env,'REFUND_EVIDENCE');
  if(match.attemptId!==s.paymentAttemptId||match.quoteId!==s.acceptedQuoteId||!isDeepStrictEqual(match.request,s.requestBody))return false;
  const evidence=await dispatchFromEnv().verify(s.requestBody as unknown as ShipmentRequest,s.providerId);
  if(evidence.providerId!==s.providerId||evidence.trackingNumber!==s.trackingNumber||evidence.observedAt<s.observedAt)return false;
  const observed=await recordCarrierObservation(tx,s,s.providerId,evidence);
  return observed.state==='TRACKING'&&observed.carrierStatus==='REMOVED'&&observed.carrierState==='UNKNOWN';
 }catch(e){
  // DB exceptions must abort rather than accidentally committing a partial or conflicted transaction.
  if((e as {code?:string})?.code?.startsWith('P'))throw e;
  return false;
 }
}
