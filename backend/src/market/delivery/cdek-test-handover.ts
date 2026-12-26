import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {Prisma} from '../../generated/prisma/client';
import type {PrismaService} from '../../prisma/prisma.service';
import {actionEnabled,type Transport} from './cdek-shipment-actions';
import {lockActiveAdmin,lockOrder,policy,source,recordCarrierObservation} from './cdek-shipment';
import {validUuid} from './cdek-waybill-wire';
import type {ShipmentRequest} from './cdek-shipment-wire';
import {PreviewError} from './order-preview';

type Env=Record<string,string|undefined>;
type Db=Pick<PrismaService,'$transaction'>;
type Reading=Pick<Transport['shipment'],'verify'>;
type Paper=Pick<Transport['paper'],'pdf'>;
type HandoverInput={confirmed:true;version:number;trackingNumber:string;documentId:string;requestKey:string};
export function handoverEnabled(env:Env) {
 return actionEnabled(env)&&env.USD_SYNTHETIC_CANDIDATE==='true'&&env.USD_CDEK_SANDBOX_HANDOVER_ENABLED==='true';
}
const hidden=():never=>{throw new PreviewError('HIDDEN');};
const changed=():never=>{throw new PreviewError('ORDER_CHANGED');};
function admissible(s:{state:string;carrierState:string|null;carrierStatus:string|null;providerId:string|null;trackingNumber:string|null;observedAt:Date|null;handover:unknown;actions:{kind:string;state:string;documentId:string|null}[];order:{state:string;checkout:{version:number}|null}}){
 return s.state==='TRACKING'&&s.carrierState==='REGISTERED'&&s.carrierStatus==='CREATED'&&validUuid(s.providerId)&&
  !!s.trackingNumber&&/^\d{5,24}$/.test(s.trackingNumber)&&!!s.observedAt&&!s.handover&&
  s.order.state==='TEST_PAID'&&!!s.order.checkout&&!s.actions.some(a=>a.kind==='CANCEL')&&
  s.actions.some(a=>a.kind==='WAYBILL'&&a.state==='ACCEPTED'&&validUuid(a.documentId));
}
async function context(tx:Prisma.TransactionClient,admin:string,id:string,env:Env,write:boolean){
 if(!handoverEnabled(env)||!/^[-\w]{1,128}$/.test(id))return hidden();
 await lockActiveAdmin(tx,admin);await policy(tx,id,env,write);await lockOrder(tx,id);
 const s=await tx.marketCdekSandboxShipment.findUnique({where:{orderId:id},include:{
  handover:true,actions:true,order:{select:{state:true,warehouseId:true,checkout:{select:{version:true}}}}
 }});
 if(!s)return hidden();
 return s;
}
type C=Awaited<ReturnType<typeof context>>;
function view(s:C){
 const doc=s.actions.find(a=>a.kind==='WAYBILL');
 return {test:true,orderId:s.orderId,version:s.order.checkout?.version??null,documentId:doc?.documentId??null,
  available:admissible(s),handover:s.handover?{at:s.handover.createdAt,trackingNumber:s.handover.trackingNumber}:null};
}
export function readHandover(db:Db,admin:string,id:string,env:Env=process.env){
 return db.$transaction(async tx=>view(await context(tx,admin,id,env,false)));
}
// A separate opt-in operator acknowledgement, never inferred from a carrier DELIVERED status.
// Only bounded read operations to the existing test carrier adapter; no POST/DELETE or payment client.
export async function registerHandover(db:Db,t:{shipment:Reading;paper:Paper},admin:string,id:string,input:HandoverInput,env:Env=process.env){
 if(input.confirmed!==true||!validUuid(input.requestKey)||!validUuid(input.documentId)||
  !Number.isSafeInteger(input.version)||input.version<1||!/^\d{5,24}$/.test(input.trackingNumber))return hidden();
 return db.$transaction(async tx=>{
  const s=await context(tx,admin,id,env,true);
  if(s.handover){
   const h=s.handover;
   if(h.actorId!==admin||h.requestKey!==input.requestKey||h.documentId!==input.documentId||h.trackingNumber!==input.trackingNumber||h.version!==input.version)return changed();
   return view(s);
  }
  if(!admissible(s)||s.order.checkout?.version!==input.version||s.trackingNumber!==input.trackingNumber||
   !s.actions.some(a=>a.kind==='WAYBILL'&&a.documentId===input.documentId))return changed();
  const paid=await source(tx,id,input.version,s.sellerReference,env,'HANDOVER');
  if(paid.attemptId!==s.paymentAttemptId||paid.quoteId!==s.acceptedQuoteId||!isDeepStrictEqual(paid.request,s.requestBody))return changed();
  // pdf() independently binds the exact provider UUID and tracking number, and retrieves a bounded, valid PDF.
  const document=await t.paper.pdf(input.documentId,s.providerId!,input.trackingNumber);
  // Re-read the carrier *after* obtaining the document; an externally cancelled or advanced order cannot use a formerly ready label.
  const p=await t.shipment.verify(s.requestBody as unknown as ShipmentRequest,s.providerId!);
  if(p.providerId!==s.providerId||p.trackingNumber!==s.trackingNumber||p.carrierState!=='REGISTERED'||p.carrierStatus!=='CREATED'||
    !Number.isFinite(p.observedAt.getTime())||p.observedAt<s.observedAt!||p.observedAt.getTime()>Date.now()+60000)return changed();
  const updated=await recordCarrierObservation(tx,s,s.providerId!,p);
  if(updated.state!=='TRACKING')return changed();
  const lines=await tx.marketOrderLine.findMany({where:{orderId:id},include:{inventory:true},orderBy:{inventoryId:'asc'}});
  for(const l of lines){
   const n=l.quantity;
   if(l.issuedQuantity!==0||l.inventory.warehouseId!==s.order.warehouseId||n<1)return changed();
   const moved=await tx.marketInventory.updateMany({where:{id:l.inventoryId,onHand:{gte:n},reserved:{gte:n}},data:{onHand:{decrement:n},reserved:{decrement:n}}});
   if(moved.count!==1)return changed();
   const after=await tx.marketInventory.findUniqueOrThrow({where:{id:l.inventoryId}});
   await tx.marketStockMovement.create({data:{inventoryId:l.inventoryId,orderId:id,actorUserId:admin,kind:'COURIER_SEND',
    reason:'Тестовая передача перевозчику СДЭК',operationKey:input.requestKey,onHandDelta:-n,reservedDelta:-n,
    onHandAfter:after.onHand,reservedAfter:after.reserved}});
  }
  const h=await tx.marketCdekSandboxHandover.create({data:{shipmentId:s.id,documentId:input.documentId,requestKey:input.requestKey,actorId:admin,version:input.version,
   providerId:s.providerId!,trackingNumber:input.trackingNumber,observedAt:p.observedAt,documentSha256:createHash('sha256').update(document).digest('hex')}});
  s.handover=h;
  return view(s);
 },{timeout:30000});
}
