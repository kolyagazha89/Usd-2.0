import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {commercialAdmissionAllowed} from './market-commercial-config';
import {markedUnitAad} from './market-marked-receipt';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {decryptMarkCode,currentMarkingDecision,markingHash,markingSkuSelect,parseLightIndustryMark} from './market-marking-policy';
import {loadCommercialFiscalClassifications} from './market-sku-fiscal.service';
import type {MarketChzTrueApiReadAdapter} from './provider-live/chz-true-api-read';
import {atolMarkedReceiptItem,freshPiotObservation,markedCheckWindowMs,markedPermissionAgeMs,markedVerificationLocator,
 type AtolMarkedCashRegister,type MarkVerificationObservation} from './provider-live/yookassa-marking';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
type CheckInput={requestKey:string;lineId:string;unitId:string;markCode:string};
type ScopeInput=Pick<CheckInput,'lineId'|'unitId'>;
type PlanInput={requestKey:string;orderId:string;checkKeys:string[]};
type Plan=Prisma.MarketMarkedSettlementPlanGetPayload<{include:{units:{select:{checkKey:true}}}}>;
type PrivatePolicy={register:AtolMarkedCashRegister;ownership:Pick<MarketChzTrueApiReadAdapter,'readStockStatus'|'matchesOwner'|'environment'|'source'>;storageKey:Buffer};
type Check=Prisma.MarketMarkedSaleCheckGetPayload<Record<never,never>>;
const transaction={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const ref=/^[A-Za-z0-9_-]{1,128}$/;
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const piotUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const maxPlanUnits=100;
const leaseMs=110_000; // longer than normal TrueAPI ownership + settings + verification deadlines
const repeatDelayMs=30_000; // vendor cancellation guidance; same-key recovery is also rate bounded
const blocked=()=>new ConflictException('Марку или заказ нужно сверить. Выдача не разрешена.');
const hidden=()=>new NotFoundException('Поштучная позиция не найдена.');
const unavailable=()=>new ServiceUnavailableException('Маркировка для продажи пока не подключена.');
const safeStore=(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='P2002';
const orderInclude={
 inventory:{select:{skuId:true,warehouseId:true,onHand:true,reserved:true}},
 stockLinks:{select:{kind:true,movement:{select:{id:true,kind:true,inventoryId:true,onHandDelta:true,reservedDelta:true,quarantineDelta:true}}}},
 order:{select:{id:true,ownerId:true,warehouseId:true,receivingMethod:true,stageId:true,state:true,currency:true,totalMinor:true,feeMinor:true,paidAt:true,closedAt:true,
  paymentIntent:{select:{shopId:true,fiscalPolicyHash:true,snapshotDigest:true,state:true,amountMinor:true,currency:true,providerId:true,reviewAt:true,observedAt:true}},
  fulfillment:{select:{prepaymentState:true,prepaymentReceipt:true}},
  handovers:{take:1,select:{id:true}},refundIntents:{take:1,select:{id:true}}}},
} as const satisfies Prisma.MarketCommercialOrderLineInclude;
const markInclude={
 approval:{select:{skuId:true,gtin:true}},lot:{select:{skuId:true,receiptLine:{select:{documentId:true}}}},
 receiptProof:{select:{id:true,environment:true,documentId:true}},position:{select:{inventoryId:true,revision:true,transitLineId:true}},
 claim:{select:{lineId:true}},
} as const satisfies Prisma.MarketMarkedUnitInclude;

function view(row:Check,now:Date){
 const age=now.getTime()-row.createdAt.getTime(),n=now.getTime()-row.attemptedAt.getTime();
 const freshness=row.state==='ALLOWED'&&freshPiotObservation(row.piotRequestTimestamp?.getTime(),row.observedAt?.getTime(),now.getTime(),row.createdAt.getTime());
 const stale=row.state==='ALLOWED'&&!freshness||['PENDING','RETRY'].includes(row.state)&&age>=markedCheckWindowMs||row.state==='PENDING'&&row.attempts>=2&&n>=leaseMs;
 return {requestKey:row.requestKey,lineId:row.lineId,unitId:row.unitId,state:stale?'REVIEW':row.state,
  canRetry:!stale&&row.attempts<2&&(row.state==='PENDING'&&n>=leaseMs||row.state==='RETRY'&&n>=repeatDelayMs),
  observedAt:row.observedAt?.toISOString()??null};
}
async function clock(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw unavailable();
 const [row]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!row||!Number.isFinite(row.now.getTime()))throw unavailable();
 return row.now;
}
async function activeAdmin(tx:Tx,actor:Actor){
 if(!actor||actor.role!=='ADMIN'||typeof actor.sub!=='string'||!ref.test(actor.sub))throw new ForbiddenException();
 const [row]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(!row)throw new ForbiddenException();
}
function requestKey(value:unknown){
 if(typeof value!=='string'||!uuid4.test(value))throw new BadRequestException('Нужен номер проверки марки.');
 return value;
}
function scopeInput(input:ScopeInput){
 if(!input||typeof input.lineId!=='string'||!ref.test(input.lineId)||typeof input.unitId!=='string'||!ref.test(input.unitId))throw hidden();
 return {lineId:input.lineId,unitId:input.unitId};
}

function planInput(input:PlanInput){
 if(!input||typeof input.orderId!=='string'||!ref.test(input.orderId))throw hidden();
 const key=requestKey(input.requestKey),checkKeys=input.checkKeys;
 if(!Array.isArray(checkKeys)||checkKeys.length<1||checkKeys.length>maxPlanUnits||
  checkKeys.some(k=>typeof k!=='string'||!uuid4.test(k))||new Set(checkKeys).size!==checkKeys.length)
  throw new BadRequestException('Укажите отдельные проверки для всех единиц заказа.');
 const keys=[...checkKeys].sort();
 return {key,orderId:input.orderId,keys,inputDigest:markingHash(JSON.stringify(['usd-marked-plan-input-v1',key,input.orderId,keys]))};
}
function planView(row:Plan,state:'PLAN_READY'|'REVIEW'|'EXPIRED'){
 return {requestKey:row.requestKey,orderId:row.orderId,state,unitCount:row.unitCount,totalMinor:row.totalMinor,
  expiresAt:row.expiresAt.toISOString(),canDispatch:false as const,canIssue:false as const};
}
const planInclude={units:{select:{checkKey:true}}} as const;

async function scope(tx:Tx,input:ScopeInput,options:PrivatePolicy){
 const route=await tx.marketCommercialOrderLine.findUnique({where:{id:input.lineId},select:{orderId:true,inventoryId:true,inventory:{select:{skuId:true,sku:{select:{productId:true}}}}}});
 if(!route)throw hidden();
 await tx.$queryRaw`SELECT id FROM "MarketCommercialOrder" WHERE id=${route.orderId} FOR UPDATE`;
 const policy=options.register.policy;
 const [warehouse]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketWarehouse" WHERE id=${policy.warehouseId} AND "isActive"=true FOR SHARE`;
 if(!warehouse)throw blocked();
 await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id=${route.inventory.sku.productId} FOR SHARE`;
 await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${route.inventory.skuId} FOR SHARE`;
 await tx.$queryRaw`SELECT id FROM "MarketInventory" WHERE id=${route.inventoryId} FOR UPDATE`;
 const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketMarkedUnit" WHERE id=${input.unitId} FOR UPDATE`;
 if(!locked)throw hidden();
 const unit=await tx.marketMarkedUnit.findUniqueOrThrow({where:{id:input.unitId},include:markInclude});
 const line=await tx.marketCommercialOrderLine.findUniqueOrThrow({where:{id:input.lineId},include:orderInclude});
 const order=line.order,payment=order.paymentIntent,receipt=order.fulfillment?.prepaymentReceipt,stock=line.inventory;
 // Retail shop only. Event/mobile KKT and distance withdrawal have distinct acceptance rules.
 if(!order.ownerId||order.receivingMethod!=='PICKUP'||order.stageId!==null||order.warehouseId!==policy.warehouseId||
  order.state!=='FUNDS_CONFIRMED'||!order.paidAt||order.closedAt||order.currency!=='RUB'||order.feeMinor!==0||order.handovers.length||order.refundIntents.length||
  !payment||payment.shopId!==policy.shopId||payment.fiscalPolicyHash!==options.register.policyHash||!hash.test(payment.snapshotDigest)||
  payment.state!=='VERIFIED_PAID'||payment.amountMinor!==order.totalMinor||payment.currency!=='RUB'||!payment.providerId||!payment.observedAt||payment.reviewAt||
  order.fulfillment?.prepaymentState!=='REGISTERED'||!receipt||receipt.kind!=='PREPAYMENT'||receipt.orderId!==order.id||receipt.shopId!==policy.shopId||
  receipt.snapshotDigest!==payment.snapshotDigest||receipt.amountMinor!==order.totalMinor||receipt.paymentId!==payment.providerId||
  receipt.fiscalStorageNumber!==policy.fiscalStorageNumber||receipt.reportedTaxSystemCode!==policy.taxSystemCode||!/^\d{1,20}$/.test(receipt.fiscalAttribute)||
  !/^\d{1,20}$/.test(receipt.fiscalDocumentNumber))throw blocked();
 const reserve=line.stockLinks[0];
 if(line.inventoryId!==route.inventoryId||stock.skuId!==route.inventory.skuId||stock.warehouseId!==policy.warehouseId||stock.reserved<line.quantity||
  stock.reserved>stock.onHand||line.priceMinor<1||line.quantity<1||line.subtotalMinor!==line.priceMinor*line.quantity||
  line.stockLinks.length!==1||reserve.kind!=='RESERVE'||reserve.movement.inventoryId!==line.inventoryId||reserve.movement.kind!=='RESERVE'||
  reserve.movement.onHandDelta!==0||reserve.movement.quarantineDelta!==0||reserve.movement.reservedDelta!==line.quantity)throw blocked();
 if(!unit.position||unit.position.inventoryId!==line.inventoryId||unit.position.transitLineId!==null||unit.claim&&unit.claim.lineId!==line.id||
  !unit.receiptProof||unit.receiptProof.environment!=='PRODUCTION'||unit.receiptProof.documentId!==unit.lot.receiptLine?.documentId||
  unit.lot.skuId!==stock.skuId||unit.approval.skuId!==stock.skuId)throw blocked();
 const sku=await tx.marketSku.findUniqueOrThrow({where:{id:stock.skuId},select:markingSkuSelect}),approval=currentMarkingDecision(sku);
 if(!approval||approval.decision!=='REQUIRED'||approval.gtin!==unit.approval.gtin||line.skuCode!==sku.code)throw blocked();
 const [classification]=await loadCommercialFiscalClassifications(tx,[sku.id],policy.policyVersion);
 if(classification.marking!=='REQUIRED'||classification.markingApprovalId!==approval.id)throw blocked();
 const units=await tx.marketMarkedUnitPosition.count({where:{inventoryId:line.inventoryId,transitLineId:null,
  unit:{approval:{skuId:sku.id,gtin:approval.gtin},receiptProof:{environment:'PRODUCTION'}}}});
 if(units!==stock.onHand||await tx.marketMarkedUnitPosition.count({where:{inventoryId:line.inventoryId}})!==stock.onHand)throw blocked();
 const mark=parseLightIndustryMark(decryptMarkCode(unit.encryptedCode,options.storageKey,markedUnitAad(unit)));
 if(mark.identityHash!==unit.identityHash||mark.gtin!==approval.gtin)throw blocked();
 const context=markingHash(JSON.stringify(['usd-retail-mark-proof-v1',options.register.policyHash,line.id,order.ownerId,order.id,order.warehouseId,
  line.inventoryId,unit.position.revision,unit.id,mark.codeHash,unit.receiptProof.id,receipt.id,order.totalMinor,payment.providerId,payment.snapshotDigest,
  reserve.movement.id,line.priceMinor,line.quantity,line.title,line.variant,classification.fiscalApprovalId,classification.markingApprovalId,classification.vatCode]));
 return {unit,line,context,mark,vatCode:classification.vatCode};
}
type ClaimScope=Awaited<ReturnType<typeof scope>>;
function finalData(answer:MarkVerificationObservation,claimed:Check,now:Date):Prisma.MarketMarkedSaleCheckUpdateManyMutationInput{
 const observedAt=now,clear={observedAt,providerId:null,piotRequestId:null,piotRequestTimestamp:null};
 const retry={...clear,state:claimed.attempts<2?'RETRY':'REVIEW'};const review={...clear,state:'REVIEW'};
 if(answer.state==='NOT_SENT')return retry;
 if(answer.state==='UNKNOWN')return answer.retryable?retry:review;
 const event=answer.observedAtMs;
 if(typeof answer.providerId!=='string'||!markedVerificationLocator.test(answer.providerId)||!Number.isSafeInteger(event)||
  event<claimed.attemptedAt.getTime()-5000||event>now.getTime()+5000||now.getTime()-event>markedPermissionAgeMs)return review;
 if(answer.state==='PROHIBITED'||answer.state==='CANCELED')return {...clear,state:answer.state,providerId:answer.providerId};
 if(answer.state!=='ALLOWED'||!piotUuid.test(answer.requestId)||!freshPiotObservation(answer.requestTimestampMs,answer.observedAtMs,now.getTime(),claimed.createdAt.getTime()))return review;
 return {state:'ALLOWED',observedAt,providerId:answer.providerId,piotRequestId:answer.requestId,piotRequestTimestamp:new Date(answer.requestTimestampMs)};
}

/** No controller/module registration. Prepares/observes statutory retail permission.
 * Neither an operator's scan, stock ownership read nor ALLOWED writes a fiscal receipt
 * or withdraws/ships/releases the mark. The marked sale boundary remains closed.
 */
export class MarketMarkedSaleCheckService {
 constructor(private readonly db:PrismaService,private readonly provisioned?:PrivatePolicy){}
 private policy(){
  const options=this.provisioned;
  if(!commercialAdmissionAllowed()||!options||process.env.USD_MARKET_ACCEPTED_MARKED_POLICY_HASH!==options.register.policyHash||
   !Buffer.isBuffer(options.storageKey)||options.storageKey.length!==32||options.ownership.environment!=='PRODUCTION'||options.ownership.source!=='CHZ'||
   !options.ownership.matchesOwner(options.register.policy.sellerInn))throw unavailable();
  return options;
 }
 async verify(actor:Actor,input:CheckInput){
  const options=this.policy(),key=requestKey(input?.requestKey),target=scopeInput(input),scanned=parseLightIndustryMark(input?.markCode);
  return this.run(actor,key,options,target,scanned.codeHash);
 }
 async reconcile(actor:Actor,rawKey:string){
  const options=this.policy(),key=requestKey(rawKey);
  return this.run(actor,key,options);
 }
 private async run(actor:Actor,key:string,options:PrivatePolicy,target?:ScopeInput,scanHash?:string){
  const claim=await this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const prior=await tx.marketMarkedSaleCheck.findUnique({where:{requestKey:key}});
   if(prior&&prior.operatorId!==actor.sub||!prior&&!target)throw hidden();
   const source=target??scopeInput(prior!);
   if(prior&&(prior.lineId!==source.lineId||prior.unitId!==source.unitId))throw blocked();
   const current=await scope(tx,source,options),now=await clock(tx);
   if(scanHash&&scanHash!==current.mark.codeHash)throw blocked();
   const latest=await tx.marketMarkedSaleCheck.findFirst({where:{unitId:source.unitId},orderBy:{sequence:'desc'}});
   // Re-read after the order and unit locks: simultaneous duplicate submissions arrive here after the first commit.
   const saved=await tx.marketMarkedSaleCheck.findUnique({where:{requestKey:key}});
   if(saved){
    if(saved.operatorId!==actor.sub||saved.lineId!==source.lineId||saved.unitId!==source.unitId||saved.scopeHash!==current.context||
     saved.policyHash!==options.register.policyHash||latest?.requestKey!==saved.requestKey)throw blocked();
    const status=view(saved,now);
    if(!status.canRetry)return {dispatch:false as const,status};
    const row=await tx.marketMarkedSaleCheck.update({where:{requestKey:key},data:{attemptedAt:now,attempts:{increment:1},state:'PENDING',observedAt:null}});
    return {dispatch:true as const,row,current};
   }
   if(!target||!scanHash||
    latest&&((['PENDING','RETRY'].includes(latest.state)&&now.getTime()-latest.createdAt.getTime()<markedCheckWindowMs)||
     latest.state==='ALLOWED'&&now.getTime()-(latest.piotRequestTimestamp?.getTime()??0)<markedPermissionAgeMs||
     now.getTime()-(latest.observedAt??latest.attemptedAt).getTime()<repeatDelayMs))throw blocked();
   // An order-line lock serializes independent unit scans; no over-authorizing a single-unit quantity.
   const busy=await tx.marketMarkedSaleCheck.count({where:{lineId:source.lineId,OR:[
    {state:{in:['PENDING','RETRY']},createdAt:{gt:new Date(now.getTime()-markedCheckWindowMs)}},
    {state:'ALLOWED',piotRequestTimestamp:{gt:new Date(now.getTime()-markedPermissionAgeMs)}}]}});
   if(busy>=current.line.quantity)throw blocked();
   const row=await tx.marketMarkedSaleCheck.create({data:{...source,requestKey:key,operatorId:actor.sub,sequence:(latest?.sequence??0)+1,
    policyHash:options.register.policyHash,scopeHash:current.context,state:'PENDING',attempts:1,createdAt:now,attemptedAt:now}});
   return {dispatch:true as const,row,current};
  },transaction).catch(error=>{if(safeStore(error))throw blocked();throw error;});
  if(!claim.dispatch)return claim.status;
  const {row,current}=claim;
  let answer:MarkVerificationObservation={state:'UNKNOWN',retryable:true};
  try{
   const owned=await options.ownership.readStockStatus(current.mark.full),t=owned.observedAt.getTime(),now=Date.now();
   if(owned.identityHash!==current.mark.identityHash||owned.codeHash!==current.mark.codeHash||!freshPiotObservation(t,t,now,row.attemptedAt.getTime()-5000)||
    owned.externalState!=='IN_CIRCULATION'||owned.cryptoChecked!==true||owned.cryptoVerified!==true||owned.ownedByParticipant!==true)
    answer={state:'UNKNOWN',retryable:false};
   else answer=await options.register.verify({requestKey:key,policyHash:options.register.policyHash,markCode:current.mark.full,codeHash:current.mark.codeHash,
    unitMinor:current.line.priceMinor,createdAtMs:row.createdAt.getTime(),dispatchUntilMs:Math.min(row.createdAt.getTime()+markedCheckWindowMs,row.attemptedAt.getTime()+leaseMs)});
  }catch{/* provider, storage and taxpayer errors may contain secrets; only redacted ledger outcomes */}
  const persist=(forceReview=false)=>this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   let bound:ClaimScope|undefined;
   if(!forceReview){try{bound=await scope(tx,row,options);}catch(error){if(!(error instanceof ConflictException||error instanceof NotFoundException))throw error;}}
   const now=await clock(tx);
   const result:Prisma.MarketMarkedSaleCheckUpdateManyMutationInput=bound?.context===row.scopeHash&&now.getTime()-row.createdAt.getTime()<markedCheckWindowMs&&
    now.getTime()-row.attemptedAt.getTime()<leaseMs ?finalData(answer,row,now):{state:'REVIEW',observedAt:now};
   await tx.marketMarkedSaleCheck.updateMany({where:{requestKey:key,state:'PENDING',attempts:row.attempts,attemptedAt:row.attemptedAt},data:result});
   return view(await tx.marketMarkedSaleCheck.findUniqueOrThrow({where:{requestKey:key}}),now);
  },transaction);
  try{return await persist();}
  catch(error){if(safeStore(error))return persist(true);throw error;}
 }

 /**
  * Transactional, read-only preparation for future settlement. Caller must bind all
  * units and the whole receipt into a separate immutable, once-only fiscal dispatch
  * and complete readback before handover. Never expose this item in a public DTO.
  */
 async privateReceiptItem(tx:Tx,actor:Actor,rawKey:string){
  const options=this.policy(),key=requestKey(rawKey);
  await activeAdmin(tx,actor);
  return (await this.receiptProof(tx,actor,key,options)).item;
 }
 private async receiptProof(tx:Tx,actor:Actor,key:string,options:PrivatePolicy){
  const known=await tx.marketMarkedSaleCheck.findUnique({where:{requestKey:key}});
  if(!known||known.operatorId!==actor.sub)throw hidden();
  const current=await scope(tx,known,options),now=await clock(tx);
  const proof=await tx.marketMarkedSaleCheck.findFirst({where:{unitId:known.unitId},orderBy:{sequence:'desc'}});
  if(!proof||proof.requestKey!==key||proof.scopeHash!==current.context||proof.policyHash!==options.register.policyHash||
   proof.state!=='ALLOWED'||!proof.providerId||!proof.observedAt||!proof.piotRequestId||!proof.piotRequestTimestamp||
   !freshPiotObservation(proof.piotRequestTimestamp.getTime(),proof.observedAt.getTime(),now.getTime(),proof.createdAt.getTime()))throw blocked();
  let item:ReturnType<typeof atolMarkedReceiptItem>;
  try{item=atolMarkedReceiptItem({markCode:current.mark.full,unitMinor:current.line.priceMinor,description:current.line.title,vatCode:current.vatCode},
   {policyHash:proof.policyHash,unitMinor:current.line.priceMinor,codeHash:current.mark.codeHash,providerId:proof.providerId,
    requestId:proof.piotRequestId,requestTimestampMs:proof.piotRequestTimestamp.getTime(),observedAtMs:proof.observedAt.getTime()},options.register.policyHash,now.getTime());}
  catch{throw blocked();}
  return {current,proof,item};
 }

 /** Local whole-order planning only. No marked settlement dispatch, receipt or stock write.
  * An exact replay may be READY, EXPIRED or REVIEW; never permission to issue.
  * The independent plan gate is deliberately unconfigured by default and has no HTTP/module binding.
  */
 async prepareSettlementPlan(actor:Actor,input:PlanInput){
  const options=this.policy();
  if(process.env.USD_MARKET_ACCEPTED_MARKED_SETTLEMENT_PLAN_POLICY_HASH!==options.register.policyHash)throw unavailable();
  const parsed=planInput(input);
  return this.db.$transaction(async tx=>{
   await activeAdmin(tx,actor);
   const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${parsed.orderId} FOR UPDATE`;
   if(!locked)throw hidden();
   const prior=await tx.marketMarkedSettlementPlan.findUnique({where:{requestKey:parsed.key},include:planInclude});
   if(prior){
    if(prior.operatorId!==actor.sub||prior.orderId!==parsed.orderId)throw hidden();
    if(prior.inputDigest!==parsed.inputDigest||prior.units.map(u=>u.checkKey).sort().join(',')!==parsed.keys.join(','))throw blocked();
    if(prior.policyHash!==options.register.policyHash)return planView(prior,'REVIEW');
    if((await clock(tx))>=prior.expiresAt)return planView(prior,'EXPIRED');
    try{
     const next=await this.planProof(tx,actor,parsed,options,prior.createdAt);
     if(next.planDigest!==prior.planDigest||next.totalMinor!==prior.totalMinor||next.unitCount!==prior.unitCount||
      next.expiresAt.getTime()!==prior.expiresAt.getTime())return planView(prior,'REVIEW');
     return planView(prior,'PLAN_READY');
    }catch(error){if(error instanceof ConflictException||error instanceof NotFoundException)return planView(prior,'REVIEW');throw error;}
   }
   const createdAt=await clock(tx);
   if(await tx.marketMarkedSettlementPlan.findFirst({where:{orderId:parsed.orderId,expiresAt:{gt:createdAt}},select:{requestKey:true}}))throw blocked();
   if(await tx.marketMarkedSettlementPlanUnit.count({where:{checkKey:{in:parsed.keys}}}))throw blocked();
   const seal=await this.planProof(tx,actor,parsed,options,createdAt);
   const prepared=await tx.marketMarkedSettlementPlan.create({data:{requestKey:parsed.key,orderId:parsed.orderId,operatorId:actor.sub,
    policyHash:options.register.policyHash,inputDigest:parsed.inputDigest,createdAt,...seal,
    units:{create:parsed.keys.map(checkKey=>({checkKey}))}},include:planInclude});
   return planView(prepared,(await clock(tx))>=prepared.expiresAt?'EXPIRED':'PLAN_READY');
  },transaction).catch(error=>{if(safeStore(error))throw blocked();throw error;});
 }

 private async planProof(tx:Tx,actor:Actor,parsed:ReturnType<typeof planInput>,options:PrivatePolicy,createdAt:Date){
  const order=await tx.marketCommercialOrder.findUniqueOrThrow({where:{id:parsed.orderId},select:{id:true,goodsMinor:true,totalMinor:true,
   lines:{take:maxPlanUnits+1,select:{id:true,quantity:true,priceMinor:true,subtotalMinor:true}}}});
  const lines=new Map(order.lines.map(l=>[l.id,l]));
  if(!lines.size||lines.size>maxPlanUnits||order.goodsMinor!==order.totalMinor||order.totalMinor<1||
   order.lines.some(l=>!Number.isSafeInteger(l.priceMinor*l.quantity)||l.quantity<1||l.priceMinor<1||l.subtotalMinor!==l.quantity*l.priceMinor)||
   order.lines.reduce((a,l)=>a+l.quantity,0)!==parsed.keys.length||order.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==order.totalMinor)throw blocked();
  const checks=await tx.marketMarkedSaleCheck.findMany({where:{requestKey:{in:parsed.keys}},select:{requestKey:true,unitId:true,lineId:true,operatorId:true,
   line:{select:{orderId:true,inventory:{select:{id:true,skuId:true,sku:{select:{productId:true}}}}}}}});
  if(checks.length!==parsed.keys.length||new Set(checks.map(c=>c.unitId)).size!==checks.length||
   checks.some(c=>c.operatorId!==actor.sub||c.line.orderId!==order.id||!lines.has(c.lineId)))throw blocked();
  const counts=new Map<string,number>(),evidence:unknown[][]=[];
  let expires=createdAt.getTime()+markedPermissionAgeMs;
  // Match row-lock hierarchy: product → SKU → inventory → unit, ordered across all lines.
  const lockKey=(c:typeof checks[number])=>[c.line.inventory.sku.productId,c.line.inventory.skuId,c.line.inventory.id,c.unitId].join('\0');
  checks.sort((a,b)=>lockKey(a)<lockKey(b)?-1:lockKey(a)>lockKey(b)?1:0);
  for(const check of checks){
   const {current,proof,item}=await this.receiptProof(tx,actor,check.requestKey,options);
   if(current.line.order.id!==order.id||current.line.id!==check.lineId||current.unit.id!==check.unitId)throw blocked();
   counts.set(check.lineId,(counts.get(check.lineId)??0)+1);
   expires=Math.min(expires,proof.piotRequestTimestamp!.getTime()+markedPermissionAgeMs,proof.observedAt!.getTime()+markedPermissionAgeMs);
   // Only the digest of transient mark-bearing data is retained. The plan is never a fiscal payload.
   evidence.push([check.requestKey,proof.scopeHash,markingHash(JSON.stringify(item)),proof.providerId,proof.observedAt!.getTime()]);
  }
  if(order.lines.some(l=>counts.get(l.id)!==l.quantity)||(await clock(tx)).getTime()>=expires)throw blocked();
  evidence.sort((a,b)=>String(a[0])<String(b[0])?-1:1);
  const unitCount=parsed.keys.length,totalMinor=order.totalMinor,expiresAt=new Date(expires);
  const planDigest=markingHash(JSON.stringify(['usd-marked-settlement-plan-v1',parsed.inputDigest,options.register.policyHash,
   actor.sub,totalMinor,unitCount,createdAt.getTime(),expires,evidence]));
  return {unitCount,totalMinor,expiresAt,planDigest};
 }
}
