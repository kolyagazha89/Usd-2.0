import {russianStageWhere} from '../common/sporting-scope';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {assertCommercialSnapshotOrder,openCommercialPayment} from './market-commercial-payment-snapshot';
import {commercialCdekInclude,requireCdekBuyerDelivery,exactCdekMovement} from './delivery/commercial-cdek-custody';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {commercialHistoryAllowed} from './market-commercial-config';
import {realStockEnabled} from './market-stock-access';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {partialIssueAllocation} from './market-partial-issue-plan';
import {LiveYooKassaError,prepareLiveFiscalOperation,type LiveFiscalObservation,type LiveFiscalOperation,
 type LiveYooKassaMerchant} from './provider-live/yookassa-live';

type Tx=Prisma.TransactionClient;
type Actor=AuthenticatedRequest['user'];
type DeskScope={warehouseId:string;stageId:string|null};
type PackedLine={lineId:string;quantity:number};
type IssueRequest={requestKey:string;proof:string;sportsToken?:string;lines:PackedLine[];physicalHandoverConfirmed:true};
type PickupProof=DeskScope&{ownerId:string;digest:string;createdAt:Date;expiresAt:Date};
type Stock={id:string;skuId:string;onHand:number;reserved:number};
const trx={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const ref=/^[A-Za-z0-9_-]{1,128}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hidden=()=>new NotFoundException('Заказ не найден.');
const conflict=(message='Выдача требует сверки.')=>new ConflictException(message);
const unavailable=()=>new ServiceUnavailableException('Коммерческая выдача недоступна.');
const byRef=(a:string,b:string)=>a<b?-1:a>b?1:0;
const digest=(label:string,data:string)=>createHash('sha256').update(label+'\0').update(data).digest('hex');
const isRef=(value:unknown):value is string=>typeof value==='string'&&ref.test(value);
const id=(value:unknown)=>{if(!isRef(value))throw hidden();return value;};
const proofDigest=(proof:string)=>digest('usd-live-pickup-claim-v2',proof);
const canonicalFiscalNumber=(value:string)=>value.replace(/^0+(?=\d)/,'');
const prepLifetimeMs=60_000,personalProofMs=120_000;

export function commercialPickupProofEnabled(){
 return commercialHistoryAllowed()&&realStockEnabled()&&process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true';
}
function liveBoundary(){
 if(!commercialPickupProofEnabled())throw unavailable();
}
function quantities(rows:PackedLine[]){
 if(!Array.isArray(rows)||rows.length<1||rows.length>80||rows.some(l=>!l||!isRef(l.lineId)||
  !Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>999)||new Set(rows.map(l=>l.lineId)).size!==rows.length)
  throw new BadRequestException('Проверьте состав выдачи.');
 return rows.map(({lineId,quantity})=>({lineId,quantity})).sort((a,b)=>byRef(a.lineId,b.lineId));
}
const handoverInclude={lines:{include:{movement:true}},fiscalReceipt:true} satisfies Prisma.MarketCommercialHandoverInclude;
const orderInclude={
 lines:{include:{inventory:true,stockLinks:{include:{movement:true}}}},
 paymentIntent:true,fulfillment:{include:{prepaymentReceipt:true}},handovers:{include:handoverInclude},
 cdekShipment:{include:commercialCdekInclude},
} satisfies Prisma.MarketCommercialOrderInclude;
type Order=Prisma.MarketCommercialOrderGetPayload<{include:typeof orderInclude}>;
type Handover=Prisma.MarketCommercialHandoverGetPayload<{include:typeof handoverInclude}>;
type Receipt=NonNullable<Order['fulfillment']>['prepaymentReceipt'];
type FiscalFields={receiptId:string;registeredAtMs:number;fiscalStorageNumber:string;fiscalDocumentNumber:string;fiscalAttribute:string;reportedTaxSystemCode:number|null};
async function clock(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw unavailable();
 const [row]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!row||!Number.isFinite(row.now.getTime()))throw unavailable();
 return row.now;
}
async function lockOrder(tx:Tx,orderId:string){
 const [row]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${orderId} FOR UPDATE`;
 if(!row)throw hidden();
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:orderId},include:orderInclude});
}
async function account(tx:Tx,actor:Actor,admin=false,buyer?:string){
 if(!actor||!isRef(actor.sub)||!['PARTICIPANT','ADMIN'].includes(actor.role)||(admin&&actor.role!=='ADMIN'))throw new ForbiddenException();
 const refs=buyer&&buyer!==actor.sub?[actor.sub,buyer]:[actor.sub];
 const users=await tx.$queryRaw<{id:string;role:string}[]>(Prisma.sql`SELECT id,role::text AS role FROM "User"
  WHERE id IN (${Prisma.join(refs)}) AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL
  AND role::text IN ('PARTICIPANT','ADMIN') ORDER BY id FOR SHARE`);
 if(users.find(u=>u.id===actor.sub)?.role!==actor.role||buyer&&!users.some(u=>u.id===buyer))throw new ForbiddenException();
}
function scopeValid(scope:DeskScope){
 if(!scope||!isRef(scope.warehouseId)||(scope.stageId!==null&&!isRef(scope.stageId)))throw hidden();
}
function sameScope(a:DeskScope,b:DeskScope){return a.warehouseId===b.warehouseId&&a.stageId===b.stageId;}
async function scopeLocation(tx:Tx,scope:DeskScope){
 scopeValid(scope);
 // A paid order stays pinned to its original location even when future checkout offers a different event.
 if(scope.stageId){
  const [stage]=await tx.$queryRaw<{id:string}[]>`SELECT g.id FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId" WHERE g.id=${scope.stageId}
   AND g."isDeleted"=false AND g.status='PUBLISHED'
   AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g`;
  if(!stage)throw conflict('Этап выдачи недоступен.');
 }
 const [warehouse]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketWarehouse" WHERE id=${scope.warehouseId} AND "isActive"=true FOR SHARE`;
 if(!warehouse)throw conflict('Точка выдачи недоступна.');
}
async function desk(tx:Tx,order:Order,scope:DeskScope){
 scopeValid(scope);
 if(!sameScope(order,scope)||order.receivingMethod!==(scope.stageId?'EVENT':'PICKUP'))throw hidden();
 await scopeLocation(tx,scope);
}
// Called after the order lock, which cancellation/refund admission also uses. Even a NOT_SENT
// pre-issue refund is unresolved commercial cancellation; no silent return to physical delivery.
async function assertNoPreIssueRefund(tx:Tx,orderId:string){
 const started=await tx.marketCommercialRefundIntent.findFirst({where:{orderId,kind:'PRE_ISSUE_FULL'},select:{id:true}});
 if(started)throw conflict('По заказу оформляется отмена. Выдача недоступна.');
}
async function requireSportsIdentity(tx:Tx,ownerId:string,sportsToken?:string){
 if(sportsToken===undefined)return; // A viewer may not have a sports profile.
 if(typeof sportsToken!=='string'||!/^[a-f0-9]{48}$/.test(sportsToken))throw hidden();
 const [identity]=await tx.$queryRaw<{id:string}[]>`SELECT p.id FROM "User" u JOIN "Participant" p ON p.id=u."participantId"
  WHERE u.id=${ownerId} AND p."usdIdToken"=${sportsToken}
  AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id) FOR SHARE OF p`;
 if(!identity)throw hidden();
}
async function lockedProof(tx:Tx,ownerId:string,digest:string){
 // Hold the claim through issuance to prevent concurrent rotation. Other orders can still acquire SHARE.
 const [claim]=await tx.$queryRaw<PickupProof[]>`SELECT "ownerId","warehouseId","stageId",digest,"createdAt","expiresAt"
  FROM "MarketCommercialPickupProof" WHERE "ownerId"=${ownerId} AND digest=${digest} FOR SHARE`;
 return claim??null;
}
function checkFull(order:Order,lines:PackedLine[]){
 const all=new Map(order.lines.map(l=>[l.id,l.quantity]));
 if(!all.size||all.size!==lines.length||lines.some(l=>all.get(l.lineId)!==l.quantity))
  throw conflict('Пока доступна только выдача всего заказа.');
}
function reserved(order:Order){
 if(!order.lines.length||order.lines.reduce((sum,l)=>sum+l.subtotalMinor,0)!==order.goodsMinor||
  order.receivingMethod!=='COURIER'&&order.feeMinor!==0||order.totalMinor!==order.goodsMinor+order.feeMinor)throw conflict();
 for(const l of order.lines){
  const [link]=l.stockLinks;
  if(l.inventory.warehouseId!==order.warehouseId||l.quantity<1||l.priceMinor*l.quantity!==l.subtotalMinor||
   !link||l.stockLinks.length!==1||link.kind!=='RESERVE'||link.movement.kind!=='RESERVE'||
   link.movement.inventoryId!==l.inventoryId||link.movement.reservedDelta!==l.quantity||link.movement.onHandDelta!==0)throw conflict();
 }
}
function payment(order:Order){
 const intent=order.paymentIntent;
 if(order.state!=='FUNDS_CONFIRMED'||!order.paidAt||!intent||intent.state!=='VERIFIED_PAID'||intent.lastOutcome!=='SUCCEEDED'||
  intent.dispatchState!=='CLAIMED'||intent.reviewAt||!isRef(intent.providerId))throw conflict('Оплата требует сверки.');
 const snapshot=openCommercialPayment(intent);
 assertCommercialSnapshotOrder(snapshot,{...order,receivingMethod:order.receivingMethod});
 reserved(order);
 return {snapshot,paymentId:intent.providerId};
}
type Payment=ReturnType<typeof payment>;
function fiscalData(orderId:string,p:Payment,kind:'PREPAYMENT'|'SETTLEMENT',o:Partial<FiscalFields>,earliest:number,now:Date){
 if(!isRef(o.receiptId)||o.receiptId===p.paymentId||typeof o.registeredAtMs!=='number'||!Number.isSafeInteger(o.registeredAtMs)||
  o.registeredAtMs<earliest-5000||o.registeredAtMs>now.getTime()+5000||
  typeof o.fiscalStorageNumber!=='string'||!/^\d{1,32}$/.test(o.fiscalStorageNumber)||
  typeof o.fiscalDocumentNumber!=='string'||!/^\d{1,20}$/.test(o.fiscalDocumentNumber)||
  typeof o.fiscalAttribute!=='string'||!/^\d{1,20}$/.test(o.fiscalAttribute)||
  (o.reportedTaxSystemCode!==null&&o.reportedTaxSystemCode!==p.snapshot.merchant.taxSystemCode))return null;
 return {orderId,kind,shopId:p.snapshot.merchant.shopId,paymentId:p.paymentId,providerReceiptId:o.receiptId,
  snapshotDigest:p.snapshot.digest,amountMinor:p.snapshot.totalMinor,registeredAt:new Date(o.registeredAtMs),
  fiscalStorageNumber:canonicalFiscalNumber(o.fiscalStorageNumber),fiscalDocumentNumber:canonicalFiscalNumber(o.fiscalDocumentNumber),fiscalAttribute:o.fiscalAttribute,
  reportedTaxSystemCode:o.reportedTaxSystemCode};
}
type FiscalData=NonNullable<ReturnType<typeof fiscalData>>;
function exactReceipt(row:Receipt,data:FiscalData){
 return !!row&&Object.entries(data).every(([key,v])=>{
  const got=row[key as keyof FiscalData];
  return v instanceof Date?got instanceof Date&&v.getTime()===got.getTime():v===got;
 });
}
async function saveReceipt(tx:Tx,data:FiscalData){
 await tx.marketCommercialFiscalReceipt.createMany({data:[data],skipDuplicates:true});
 const row=await tx.marketCommercialFiscalReceipt.findUnique({where:{shopId_providerReceiptId:{shopId:data.shopId,providerReceiptId:data.providerReceiptId}}});
 return row&&exactReceipt(row,data)?row:null;
}
function prepayment(order:Order,p:Payment){
 const f=order.fulfillment,r=f?.prepaymentReceipt;
 if(f?.prepaymentState!=='REGISTERED'||!r||r.kind!=='PREPAYMENT'||r.orderId!==order.id||r.paymentId!==p.paymentId||
  r.shopId!==p.snapshot.merchant.shopId||r.snapshotDigest!==p.snapshot.digest||r.amountMinor!==p.snapshot.totalMinor)
  throw conflict('Чек предоплаты не подтверждён.');
 return r;
}
async function eligibleOrders(tx:Tx,ownerId:string,scope:DeskScope,at:Date){
 const filter={ownerId,warehouseId:scope.warehouseId,stageId:scope.stageId,receivingMethod:scope.stageId?'EVENT':'PICKUP',
  state:'FUNDS_CONFIRMED',handovers:{none:{}},refundIntents:{none:{kind:'PRE_ISSUE_FULL'}},
  fulfillment:{is:{assembledAt:{lte:at},prepaymentState:'REGISTERED'}}} satisfies Prisma.MarketCommercialOrderWhereInput;
 const ids=(await tx.marketCommercialOrder.findMany({where:filter,select:{id:true}})).map(o=>o.id);
 if(!ids.length)return [];
 // Refund/physical issue both take FOR UPDATE on the order. Re-read eligibility after the locks.
 await tx.$queryRaw(Prisma.sql`SELECT id FROM "MarketCommercialOrder"
  WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`);
 const candidates=await tx.marketCommercialOrder.findMany({where:{...filter,id:{in:ids}},
  orderBy:[{createdAt:'asc'},{id:'asc'}],include:orderInclude});
 return candidates.filter(order=>{
  try{prepayment(order,payment(order));return true;}
  catch(e){if(e instanceof ConflictException||e instanceof ServiceUnavailableException)return false;throw e;}
 });
}
function operation(order:Order,h:Handover,p:Payment,receipt:NonNullable<Receipt>,at:Date,until:Date){
 // Every monetary row remains bound to its inventory movement, never to a requested or merely prepared package.
 if(h.orderId!==order.id||h.amountMinor!==order.totalMinor)throw conflict();
 checkFull(order,h.lines.map(l=>({lineId:l.orderLineId,quantity:l.quantity})));
 const byId=new Map(order.lines.map(l=>[l.id,l]));
 const courier=order.receivingMethod==='COURIER'?requireCdekBuyerDelivery(order.id,order.lines,order.cdekShipment):null;
 if(courier&&(courier.carrierStatusAt?.getTime()!==h.issuedAt.getTime()||courier.dispatchRequestKey!==h.requestKey))throw conflict();
 for(const l of h.lines){
  const original=byId.get(l.orderLineId),m=l.movement;
  if(!original)throw conflict();
  if(courier){
   if(!exactCdekMovement(order.id,original,m)||!courier.lines.some(row=>row.orderLineId===l.orderLineId&&row.movementId===m.id))
    throw conflict();
  }else if(m.inventoryId!==original.inventoryId||m.kind!=='ISSUE'||m.operationKey!==h.id||
   m.onHandDelta!==-l.quantity||m.reservedDelta!==-l.quantity||m.quarantineDelta!==0)throw conflict();
 }
 return prepareLiveFiscalOperation({version:1,kind:'SETTLEMENT_FULL',operationId:h.fiscalOperationId,original:p.snapshot,
  paymentId:p.paymentId,prepaymentReceiptId:receipt.providerReceiptId,sourceId:h.id,sourceAtMs:h.issuedAt.getTime(),
  preparedAtMs:at.getTime(),dispatchUntilMs:until.getTime()});
}
function handoverResult(h:{id:string;issuedAt:Date;fiscalState:string}){
 return {handoverId:h.id,issuedAt:h.issuedAt,fiscalState:h.fiscalState};
}

/** Internal commercial ledger only. Do not mount until merchant timing, desk authorization and worker recovery are accepted. */
@Injectable()
export class MarketCommercialFulfillmentService {
 constructor(private readonly db:PrismaService){}

 async refreshPrepayment(rawId:string,merchant:LiveYooKassaMerchant){
  liveBoundary();const orderId=id(rawId);
  const initial=await this.db.$transaction(async tx=>{
   const order=await lockOrder(tx,orderId);if(order.handovers.length)throw conflict('Выдача уже проведена.');
   await assertNoPreIssueRefund(tx,orderId);
   return {p:payment(order),start:await clock(tx)};
  },trx);
  const observed=await merchant.readPrepaymentReceipt(initial.p.snapshot,initial.p.paymentId);
  return this.db.$transaction(async tx=>{
   const order=await lockOrder(tx,orderId);if(order.handovers.length)throw conflict('Выдача уже проведена.');
   await assertNoPreIssueRefund(tx,orderId);
   const p=payment(order),now=await clock(tx);
   if(p.snapshot.digest!==initial.p.snapshot.digest||p.paymentId!==initial.p.paymentId||
    now.getTime()-initial.start.getTime()>prepLifetimeMs||order.fulfillment&&order.fulfillment.checkedAt>initial.start)return {state:'STALE' as const};
   const actual=observed.state==='REGISTERED'?fiscalData(orderId,p,'PREPAYMENT',observed,p.snapshot.preparedAtMs,now):null;
   const known=order.fulfillment?.prepaymentReceipt;
   const receipt=actual&&(!known||exactReceipt(known,actual))?await saveReceipt(tx,actual):null;
   const state=receipt?'REGISTERED':observed.state==='AWAITING'?'AWAITING':'REVIEW';
   const data={prepaymentState:state,checkedAt:now,...(receipt?{prepaymentReceiptId:receipt.id}:{})};
   await tx.marketCommercialFulfillment.upsert({where:{orderId},create:{orderId,...data},update:data});
   return {state};
  },trx);
 }

 async assemble(actor:Actor,rawId:string,scope:DeskScope,rawLines:PackedLine[]){
  liveBoundary();const orderId=id(rawId),lines=quantities(rawLines);
  return this.db.$transaction(async tx=>{
   await account(tx,actor,true);
   const order=await lockOrder(tx,orderId);await desk(tx,order,scope);checkFull(order,lines);
   if(order.handovers.length)throw conflict('Выдача уже проведена.');
   await assertNoPreIssueRefund(tx,orderId);
   prepayment(order,payment(order));
   if(order.fulfillment?.assembledAt)return {assembledAt:order.fulfillment.assembledAt};
   const stocks=await tx.$queryRaw<Stock[]>(Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory"
    WHERE id IN (${Prisma.join(order.lines.map(l=>l.inventoryId))}) ORDER BY "skuId" FOR SHARE`);
   const byId=new Map(stocks.map(s=>[s.id,s]));
   if(order.lines.some(l=>{const s=byId.get(l.inventoryId);return !s||s.reserved<l.quantity||s.onHand<s.reserved;}))throw conflict();
   const now=await clock(tx);
   await tx.marketCommercialFulfillment.update({where:{orderId},data:{assembledAt:now,assembledById:actor.sub}});
   return {assembledAt:now};
  },trx);
 }

 /** Discover collection scopes only for this account, without creating or refreshing a secret.
  * Past orders keep their paid warehouse/stage during storefront maintenance. */
 async pickupScopes(actor:Actor){
  if(!commercialPickupProofEnabled())return {enabled:false,scopes:[]};
  return this.db.$transaction(async tx=>{
   await account(tx,actor);
   const now=await clock(tx);
   // Group candidates in SQL, before loading signed receipt/line data. Bound anomalous
   // account scope count explicitly, never silently hide valid ready orders.
   const candidates=await tx.$queryRaw<DeskScope[]>(Prisma.sql`SELECT o."warehouseId",o."stageId" FROM "MarketCommercialOrder" o
    JOIN "MarketCommercialFulfillment" f ON f."orderId"=o.id
    JOIN "MarketWarehouse" w ON w.id=o."warehouseId" AND w."isActive"
    LEFT JOIN "Stage" s ON s.id=o."stageId"
    LEFT JOIN "Season" e ON e.id=s."seasonId"
    WHERE o."ownerId"=${actor.sub} AND o.state='FUNDS_CONFIRMED' AND f."assembledAt"<=${now} AND f."prepaymentState"='REGISTERED'
     AND ((o."receivingMethod"='PICKUP' AND o."stageId" IS NULL) OR
          (o."receivingMethod"='EVENT' AND s.status='PUBLISHED' AND NOT s."isDeleted"
          AND e.id IS NOT NULL AND (e."seriesCode" IS NULL OR e."seriesCode"='RU')))
     AND NOT EXISTS(SELECT 1 FROM "MarketCommercialHandover" h WHERE h."orderId"=o.id)
     AND NOT EXISTS(SELECT 1 FROM "MarketCommercialRefundIntent" r WHERE r."orderId"=o.id AND r.kind='PRE_ISSUE_FULL')
    GROUP BY o."warehouseId",o."stageId" ORDER BY o."warehouseId",o."stageId" NULLS FIRST LIMIT 101`);
   if(candidates.length>100)throw conflict('Слишком много точек выдачи. Обратитесь в поддержку.');
   const scopes:(DeskScope&{label:string})[]=[];
   for(const scope of candidates){
    // Recheck the locked scope and actual signed payment, receipt and stock linkage.
    try{await scopeLocation(tx,scope);}catch(error){if(error instanceof ConflictException)continue;throw error;}
    if(!(await eligibleOrders(tx,actor.sub,scope,now)).length)continue;
    const location=scope.stageId?await tx.stage.findUnique({where:{id:scope.stageId,AND:[russianStageWhere()]},select:{name:true}}):
     await tx.marketWarehouse.findUnique({where:{id:scope.warehouseId},select:{name:true}});
    if(location)scopes.push({...scope,label:location.name});
   }
   return {enabled:true,scopes};
  },trx);
 }

 /** One account claim for all already-ready orders at this warehouse/stage. A new scope revokes the old QR. */
 async mintPickupProof(actor:Actor,scope:DeskScope){
  liveBoundary();scopeValid(scope);
  return this.db.$transaction(async tx=>{
   await account(tx,actor);
   // Serialize initial creation and remint, including when no claim row exists.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-commercial-pickup-claim:'+actor.sub}))`;
   // Claim updates take their exclusive lock before any order locks to match scanning/issue.
   await tx.$queryRaw`SELECT "ownerId" FROM "MarketCommercialPickupProof" WHERE "ownerId"=${actor.sub} FOR UPDATE`;
   await scopeLocation(tx,scope);
   const now=await clock(tx);
   if(!(await eligibleOrders(tx,actor.sub,scope,now)).length)throw hidden();
   const previous=await tx.marketCommercialPickupProof.findUnique({where:{ownerId:actor.sub}});
   if(previous&&previous.expiresAt>now&&now.getTime()-previous.createdAt.getTime()<5000)
    throw new HttpException({code:'MARKET_PICKUP_REMINT_COOLDOWN',message:'Подождите перед обновлением USD ID.',
     retryAfterMs:Math.min(5000,previous.createdAt.getTime()+5000-now.getTime()),
     activeExpiresAt:sameScope(previous,scope)?previous.expiresAt.toISOString():null},429);
   const proof=randomBytes(32).toString('base64url'),expiresAt=new Date(now.getTime()+personalProofMs);
   const data={warehouseId:scope.warehouseId,stageId:scope.stageId,digest:proofDigest(proof),createdAt:now,expiresAt};
   await tx.marketCommercialPickupProof.upsert({where:{ownerId:actor.sub},create:{ownerId:actor.sub,...data},update:data});
   return {proof,expiresAt};
  },trx);
 }

 /** A trusted desk resolves the scanned secret; no public USD ID or search by buyer name/email. */
 async previewPickupProof(actor:Actor,scope:DeskScope,rawProof:string,sportsToken?:string){
  liveBoundary();scopeValid(scope);
  if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
  if(typeof rawProof!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(rawProof))throw hidden();
  const claimDigest=proofDigest(rawProof);
  return this.db.$transaction(async tx=>{
   const pointer=await tx.marketCommercialPickupProof.findUnique({where:{digest:claimDigest},select:{ownerId:true}});
   if(!pointer)throw hidden();
   await account(tx,actor,true,pointer.ownerId);
   const claim=await lockedProof(tx,pointer.ownerId,claimDigest);
   if(!claim||!sameScope(claim,scope))throw hidden();
   await scopeLocation(tx,scope);
   await requireSportsIdentity(tx,pointer.ownerId,sportsToken);
   const now=await clock(tx);
   if(claim.expiresAt<=now)throw hidden();
   const orders=await eligibleOrders(tx,pointer.ownerId,scope,claim.createdAt);
   if(!orders.length)throw hidden();
   return {orders:orders.map(order=>({id:order.id,location:order.locationLabel,method:order.receivingMethod,
    items:[...order.lines].sort((a,b)=>byRef(a.inventory.skuId,b.inventory.skuId))
     .map(({id,title,variant,quantity})=>({id,title,variant,quantity,issuedQuantity:0}))})),expiresAt:claim.expiresAt};
  },trx);
 }

 /** Read-only first partial-package planning. Never creates a reservation,
  * handover, fiscal operation, proof, or provider call. Explicitly disabled
  * by default and cannot relax the full-order handover gate. */
 async planPartialIssue(actor:Actor,rawId:string,scope:DeskScope,input:{proof:string;sportsToken?:string;lines:PackedLine[]}){
  if(actor?.role!=='ADMIN')throw new ForbiddenException();
  liveBoundary();scopeValid(scope);
  if(process.env.USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED!=='true')throw unavailable();
  const orderId=id(rawId),lines=quantities(input?.lines);
  if(typeof input.proof!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.proof))throw hidden();
  const claimDigest=proofDigest(input.proof);
  return this.db.$transaction(async tx=>{
   const pointer=await tx.marketCommercialOrder.findUnique({where:{id:orderId},select:{ownerId:true}});
   if(!pointer?.ownerId)throw hidden();
   await account(tx,actor,true,pointer.ownerId);
   const claim=await lockedProof(tx,pointer.ownerId,claimDigest);
   const order=await lockOrder(tx,orderId);
   if(order.ownerId!==pointer.ownerId)throw hidden();
   await desk(tx,order,scope);
   await requireSportsIdentity(tx,pointer.ownerId,input.sportsToken);
   if(order.handovers.length||order.closedAt||!order.fulfillment?.assembledAt||order.feeMinor!==0)
    throw conflict('Заказ не подходит для предварительного расчёта частичной выдачи.');
   // Hold the same order lock as all refund and handover writers; no native
   // or external monetary operation may have started, even if NOT_SENT.
   if(await tx.marketCommercialRefundIntent.findFirst({where:{orderId},select:{id:true}}))throw conflict('По заказу оформляется возврат.');
   const p=payment(order),pre=prepayment(order,p),now=await clock(tx);
   if(!claim||claim.ownerId!==pointer.ownerId||!sameScope(claim,scope)||claim.digest!==claimDigest||
    claim.createdAt>now||claim.expiresAt<=now||order.fulfillment.assembledAt>claim.createdAt)
    throw new ForbiddenException('Обновите USD ID получателя.');
   if(pre.registeredAt>now||pre.registeredAt.getTime()<p.snapshot.preparedAtMs-5000)throw conflict('Чек предоплаты требует сверки.');
   if(new Set(order.lines.map(l=>l.inventoryId)).size!==order.lines.length)throw conflict();
   const skuIds=[...new Set(order.lines.map(l=>l.inventory.skuId))].sort();
   const skus=await tx.marketSku.findMany({where:{id:{in:skuIds}},select:{id:true,productId:true}});
   const products=[...new Set(skus.map(row=>row.productId))].sort();
   if(skus.length!==skuIds.length||!products.length)throw conflict();
   await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(products)}) ORDER BY id FOR SHARE`;
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(skuIds)}) ORDER BY id FOR SHARE`;
   await assertCommercialMarkingEligibility(tx,skuIds);
   await assertOrdinaryStockHasNoMarkedUnits(tx,skuIds);
   const stocks=await tx.$queryRaw<Stock[]>(Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory"
    WHERE id IN (${Prisma.join(order.lines.map(l=>l.inventoryId))}) AND "warehouseId"=${order.warehouseId} ORDER BY "skuId" FOR SHARE`);
   const byId=new Map(stocks.map(s=>[s.id,s]));
   if(order.lines.some(l=>{const s=byId.get(l.inventoryId),m=l.stockLinks[0]?.movement;
    return !s||s.skuId!==l.inventory.skuId||s.reserved<l.quantity||s.onHand<s.reserved||
     !m||m.quarantineDelta!==0||m.operationKey!==orderId&&m.operationKey!=='';}))throw conflict('Резерв требует сверки.');
   if(await tx.marketMarkedUnitPosition.count({where:{inventoryId:{in:order.lines.map(l=>l.inventoryId)}}}))throw conflict('Поштучный склад нельзя считать обычным.');
   const allocation=partialIssueAllocation(p.snapshot,order.lines,lines);
   if(process.env.USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED!=='true'||!commercialPickupProofEnabled())throw unavailable();
   return {orderId,checkedAt:now,scope:'LOCAL_READ_ONLY' as const,canIssue:false as const,providerVerified:false as const,
    reason:'PARTIAL_SETTLEMENT_PROTOCOL_NOT_ACCEPTED' as const,...allocation};
  },trx);
 }

 async handover(actor:Actor,rawId:string,scope:DeskScope,input:IssueRequest,merchant:LiveYooKassaMerchant){
  liveBoundary();const orderId=id(rawId);
  if(!input||typeof input.requestKey!=='string'||!uuid.test(input.requestKey)||typeof input.proof!=='string'||
   !/^[A-Za-z0-9_-]{43}$/.test(input.proof)||(input.sportsToken!==undefined&&(typeof input.sportsToken!=='string'||!/^[a-f0-9]{48}$/.test(input.sportsToken)))||input.physicalHandoverConfirmed!==true)throw new BadRequestException('Не подтверждена фактическая передача.');
  const lines=quantities(input.lines),claimDigest=proofDigest(input.proof),requestKey=input.requestKey.toLowerCase();
  const intentDigest=digest('usd-live-handover-v1',JSON.stringify([orderId,scope?.warehouseId,scope?.stageId,actor?.sub,claimDigest,input.sportsToken??null,lines]));
  // Before any provider I/O: exact order/desk/operator/one-time buyer authorization; repeat under the order lock before debit.
  const gate=async(tx:Tx)=>{
   // Account locks precede the order lock as in payment admission. Sort both accounts so two
   // operators who also place orders cannot lock each other out during simultaneous handovers.
   if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
   const pointer=await tx.marketCommercialOrder.findUnique({where:{id:orderId},select:{ownerId:true}});
   if(!pointer||!pointer.ownerId)throw hidden();
   await account(tx,actor,true,pointer.ownerId);
   const claim=await lockedProof(tx,pointer.ownerId,claimDigest);
   const order=await lockOrder(tx,orderId);
   if(order.ownerId!==pointer.ownerId)throw hidden();
   await desk(tx,order,scope);checkFull(order,lines);
   await requireSportsIdentity(tx,pointer.ownerId,input.sportsToken);
   const existing=order.handovers.find(h=>h.requestKey===requestKey);
   if(existing){
    if(existing.operatorId!==actor.sub||existing.requestDigest!==intentDigest)throw conflict('Номер операции уже использован.');
    return {existing} as const;
   }
   await assertNoPreIssueRefund(tx,orderId);
   if(order.handovers.length||!order.fulfillment?.assembledAt||!order.ownerId)throw conflict('Заказ не готов к выдаче или уже получен.');
   const p=payment(order),pre=prepayment(order,p),now=await clock(tx);
   if(!claim||!sameScope(claim,scope)||claim.ownerId!==order.ownerId||claim.digest!==claimDigest||claim.expiresAt<=now||
    order.fulfillment.assembledAt>claim.createdAt)throw new ForbiddenException('Обновите USD ID получателя.');
   return {order,p,pre,now,claim} as const;
  };
  const initial=await this.db.$transaction(gate,trx);
  if(initial.existing)return handoverResult(initial.existing);
  const observed=await merchant.readPrepaymentReceipt(initial.p.snapshot,initial.p.paymentId,true);
  const result=await this.db.$transaction(async tx=>{
   const current=await gate(tx);if(current.existing)return handoverResult(current.existing);
   const {order,p,pre,now,claim}=current;
   const actual=observed.state==='REGISTERED'?fiscalData(orderId,p,'PREPAYMENT',observed,p.snapshot.preparedAtMs,now):null;
   if(now.getTime()-initial.now.getTime()>prepLifetimeMs||p.snapshot.digest!==initial.p.snapshot.digest||
    claim.createdAt.getTime()!==initial.claim.createdAt.getTime()||pre.id!==initial.pre.id)
    throw conflict('Не удалось подтвердить чек перед выдачей.');
   if(!actual||!exactReceipt(pre,actual)){
    await tx.marketCommercialFulfillment.update({where:{orderId},data:{checkedAt:now,
     prepaymentState:observed.state==='AWAITING'?'AWAITING':'REVIEW'}});
    return null;
   }
   // The order lock + physical ledger consumes this order, not the shared buyer claim.
   // Other ready orders at the same desk can use the same QR until expiry or remint.
   const h=await tx.marketCommercialHandover.create({data:{orderId,requestKey,requestDigest:intentDigest,operatorId:actor.sub,
    issuedAt:now,amountMinor:order.totalMinor,fiscalOperationId:randomUUID()}});
   for(const l of [...order.lines].sort((a,b)=>byRef(a.inventory.skuId,b.inventory.skuId))){
    const [stock]=await tx.$queryRaw<Stock[]>`UPDATE "MarketInventory" SET "onHand"="onHand"-${l.quantity},reserved=reserved-${l.quantity},
     "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${l.inventoryId} AND "warehouseId"=${order.warehouseId}
     AND reserved>=${l.quantity} AND "onHand">=reserved RETURNING id,"skuId","onHand",reserved`;
    if(!stock)throw conflict('Резерв требует сверки. Операция не проведена.');
    const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'ISSUE',
     reason:'Коммерческая выдача: '+order.id,operationKey:h.id,onHandDelta:-l.quantity,reservedDelta:-l.quantity,
     onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:now},select:{id:true}});
    await tx.marketCommercialHandoverLine.create({data:{handoverId:h.id,orderLineId:l.id,quantity:l.quantity,movementId:movement.id}});
   }
   return handoverResult(h);
  },trx);
  if(!result)throw conflict('Не удалось подтвердить чек перед выдачей.');
  return result;
 }

 /** Exactly one write authorization, from durable handover, committed before touching the provider. */
 async dispatchSettlement(actor:Actor,rawId:string,rawHandoverId:string,merchant:LiveYooKassaMerchant){
  liveBoundary();const orderId=id(rawId),handoverId=id(rawHandoverId);
  const claimed=await this.db.$transaction(async tx=>{
   // Recheck the HTTP operator in the same transaction that grants the only POST.
   // Autonomous recovery never calls this method.
   await account(tx,actor,true);
   const order=await lockOrder(tx,orderId),h=this.findHandover(order,handoverId);
   if(h.fiscalState!=='PREPARED')return {h};
   const p=payment(order),receipt=prepayment(order,p),at=await clock(tx),until=new Date(at.getTime()+60_000);
   const op=operation(order,h,p,receipt,at,until);
   const updated=await tx.marketCommercialHandover.update({where:{id:handoverId},data:{fiscalState:'CLAIMED',fiscalDigest:op.digest,claimedAt:at,dispatchUntil:until}});
   return {h:updated,op};
  },trx);
  if(!claimed.op)return handoverResult(claimed.h);
  let observed:LiveFiscalObservation|'NOT_SENT';
  try{observed=await merchant.dispatchFiscalOperation(claimed.op);}
  catch(e){if(!(e instanceof LiveYooKassaError&&e.code==='NOT_SENT'))throw e;observed='NOT_SENT';}
  return this.project(orderId,handoverId,claimed.op,observed,true);
 }

 async reconcileSettlement(rawId:string,rawHandoverId:string,merchant:LiveYooKassaMerchant){
  liveBoundary();const orderId=id(rawId),handoverId=id(rawHandoverId);
  const claimed=await this.db.$transaction(async tx=>{
   const order=await lockOrder(tx,orderId),h=this.findHandover(order,handoverId),now=await clock(tx);
   if(!['CLAIMED','AWAITING'].includes(h.fiscalState)||!h.claimedAt||!h.dispatchUntil||
    (h.fiscalState==='CLAIMED'&&now<h.dispatchUntil))return {h};
   const p=payment(order),op=operation(order,h,p,prepayment(order,p),h.claimedAt,h.dispatchUntil);
   if(op.digest!==h.fiscalDigest)throw conflict();
   return {h,op};
  },trx);
  if(!claimed.op)return handoverResult(claimed.h);
  const observed=claimed.h.fiscalProviderId?await merchant.readFiscalOperation(claimed.op,claimed.h.fiscalProviderId)
   :await merchant.recoverFiscalOperation(claimed.op);
  return this.project(orderId,handoverId,claimed.op,observed,false);
 }

 /** Operator/worker diagnostic queue (PREPARED, uncertain, known not sent, or inconsistent). No customer contact or proof fields. */
 async unsettled(limit=25){
  liveBoundary();if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new BadRequestException();
  return this.db.marketCommercialHandover.findMany({where:{fiscalState:{not:'REGISTERED'}},
   orderBy:[{issuedAt:'asc'},{id:'asc'}],take:limit,
   select:{id:true,orderId:true,issuedAt:true,fiscalState:true,observedAt:true,fiscalProviderId:true,
    fiscalObservedProviderId:true,fiscalReviewCode:true}});
 }

 private findHandover(order:Order,handoverId:string){
  const [h]=order.handovers;
  if(!h||order.handovers.length!==1||h.id!==handoverId)throw hidden();
  return h;
 }

 private async project(orderId:string,handoverId:string,operationSent:LiveFiscalOperation,obs:LiveFiscalObservation|'NOT_SENT',dispatch:boolean){
  return this.db.$transaction(async tx=>{
   const order=await lockOrder(tx,orderId),h=this.findHandover(order,handoverId);
   if(!['CLAIMED','AWAITING'].includes(h.fiscalState))return handoverResult(h);
   const now=await clock(tx),p=payment(order),pre=prepayment(order,p);
   if(!h.claimedAt||!h.dispatchUntil||h.fiscalDigest!==operationSent.digest||
    operation(order,h,p,pre,h.claimedAt,h.dispatchUntil).digest!==h.fiscalDigest)throw conflict();
   let state='REVIEW',reviewCode:string|null='CONFLICTING_EVIDENCE',providerId=h.fiscalProviderId,receiptId:string|null=null;
   let observedProviderId=h.fiscalObservedProviderId;
   if(obs==='NOT_SENT'){
    if(dispatch&&h.fiscalState==='CLAIMED'&&!providerId){state='NOT_SENT';reviewCode='DISPATCH_NOT_SENT';}
   }else if(obs.amountMinor===operationSent.amountMinor&&(!providerId||!obs.providerId||providerId===obs.providerId)){
    const candidate=isRef(obs.providerId)&&obs.providerId!==p.paymentId&&obs.providerId!==pre.providerReceiptId?obs.providerId:null;
    // Only the original dispatch may bind a new external locator. Discovery is not proof of authorship.
    if(dispatch&&obs.attribution==='BOUND'&&candidate)providerId=candidate;
    if(obs.attribution==='OBSERVED'&&candidate){observedProviderId=candidate;reviewCode='UNATTRIBUTED_RECEIPT';}
    else if(obs.state==='UNKNOWN'||obs.state==='PENDING'){state='AWAITING';reviewCode=obs.state==='PENDING'?'PROVIDER_PENDING':'STATUS_UNKNOWN';}
    if(obs.state==='REGISTERED'&&obs.attribution==='BOUND'&&providerId&&candidate===providerId&&obs.receiptId===providerId){
     const data=fiscalData(orderId,p,'SETTLEMENT',{...obs,receiptId:providerId},h.issuedAt.getTime(),now);
     const receipt=data&&data.registeredAt>=pre.registeredAt?await saveReceipt(tx,data):null;
     if(receipt){state='REGISTERED';receiptId=receipt.id;reviewCode=null;}
    }
   }
   const updated=await tx.marketCommercialHandover.update({where:{id:handoverId},
    data:{fiscalState:state,fiscalProviderId:providerId,fiscalObservedProviderId:observedProviderId,fiscalReviewCode:reviewCode,
     fiscalReceiptId:receiptId,observedAt:now}});
   return handoverResult(updated);
  },trx);
 }
}
