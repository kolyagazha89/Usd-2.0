import {handoffEvidence,handoffPlan,providerHandoffAllowed} from './provider-sandbox/provider-test-handoff';
import {ConflictException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {MarketEventPickupIssueDto,MarketEventPickupLookupDto,MarketEventPickupReadinessDto,MarketEventPickupScopeDto} from './market-event-pickup.dto';
import {activeEventPickupScope,generatePickupProof,pickupProofDigest,pickupProofLifetimeMs,pickupProofRemintMs,requirePickupUtcConnection,unavailablePickupProof} from './market-event-pickup.policy';
import {postMarketIssueStock} from './market-issue-stock';
import {marketKey} from './market-reservation.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
type Scope=MarketEventPickupScopeDto&{stageName:string;warehouseName:string};
type StoredProof=MarketEventPickupScopeDto&{userId:string;createdAt:Date;expiresAt:Date};
const released=()=>new ConflictException('QR уже использован или истёк. Откройте свежий QR в USD ID.');
// The deployment gate only permits scalar checks on new tables. Enforce
// this two-column window in all reads and again in the consuming transaction.
const activeProofWindow=Prisma.sql`"createdAt" <= clock_timestamp()
 AND "expiresAt" > clock_timestamp()
 AND "expiresAt" > "createdAt"
 AND "expiresAt" - "createdAt" <= (${pickupProofLifetimeMs}::double precision * INTERVAL '1 millisecond')`;
const stockSelection={
 ...handoffEvidence, id:true,warehouseId:true,totalMinor:true,currency:true,
 checkout:{select:{...handoffPlan,locationLabel:true,goodsMinor:true,feeMinor:true,events:{
  where:{outcome:'APPROVED' as const},take:1,orderBy:{createdAt:'asc' as const},select:{totalMinor:true,currency:true},
 }}},
 lines:{select:{id:true,inventoryId:true,title:true,variant:true,quantity:true,issuedQuantity:true,inventory:{select:{skuId:true}}},orderBy:{id:'asc' as const}},
} satisfies Prisma.MarketOrderSelect;
type Order=Prisma.MarketOrderGetPayload<{select:typeof stockSelection}>;
const verifiedPayment=(order:Order)=>{
 const checkout=order.checkout,event=checkout?.events[0];
 return providerHandoffAllowed(order)&&order.currency==='RUB'&&order.totalMinor>0&&!!checkout&&!!event&&checkout.currency===order.currency&&
  checkout.feeMinor===0&&checkout.goodsMinor===order.totalMinor&&checkout.totalMinor===order.totalMinor&&
  event.totalMinor===order.totalMinor&&event.currency===order.currency;
};
function needSameScope(expected:Scope,input:MarketEventPickupScopeDto){
 if(expected.stageId!==input.stageId||expected.warehouseId!==input.warehouseId)throw unavailablePickupProof();
}

@Injectable()
export class MarketEventPickupService{
 constructor(private readonly db:PrismaService){}
 private async context(tx:Db):Promise<Scope>{
  const scope=await activeEventPickupScope(tx,true);
  if(!scope)throw unavailablePickupProof();
  await requirePickupUtcConnection(tx);
  return scope;
 }
 private async holder(tx:Db,id:string){
  const [user]=await tx.$queryRaw<{id:string}[]>`
   SELECT id FROM "User" WHERE id=${id} AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(!user)throw unavailablePickupProof();
 }
 /** A public sports locator is only an identity assertion, never permission to
  * collect stock. Check the buyer's current, canonical profile, not a redirect.
  * The holder check already locks the linked User; this lock preserves the
  * profile's active token through rotation until this transaction finishes. */
 private async requireSportsIdentity(tx:Db,userId:string,sportsToken?:string){
  if(sportsToken===undefined)return;
  const [identity]=await tx.$queryRaw<{id:string}[]>`
   SELECT p.id FROM "User" u JOIN "Participant" p ON p.id=u."participantId"
   WHERE u.id=${userId} AND p."usdIdToken"=${sportsToken}
    AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id)
   FOR SHARE OF p`;
  if(!identity)throw unavailablePickupProof();
 }
 private async desk(tx:Db,actor:Actor,scope:Scope){
  if(actor.role==='ADMIN'){
   const [admin]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN'
    AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
   if(!admin)throw unavailablePickupProof();
   return;
  }
  const [grant]=await tx.$queryRaw<{id:string}[]>`
   SELECT g.id FROM "MarketIssueGrant" g JOIN "User" u ON u.id=g."userId"
   WHERE g."userId"=${actor.sub} AND g."warehouseId"=${scope.warehouseId}
    AND g.method='EVENT' AND g."eventRef"=${scope.stageId}
    AND g."revokedAt" IS NULL AND g."expiresAt">clock_timestamp()
    AND u."isActive"=true AND u."emailVerifiedAt" IS NOT NULL
   FOR SHARE OF g,u`;
  if(!grant)throw unavailablePickupProof();
 }
 private orderFilter(tx:Db,scope:Scope,ready:boolean,proofCreatedAt?:Date):Prisma.MarketOrderWhereInput{
  return {state:'TEST_PAID',warehouseId:scope.warehouseId,checkout:{
   warehouseId:scope.warehouseId,eventId:scope.stageId,method:'EVENT',events:{some:{outcome:'APPROVED'}},
  },offlineLocks:{none:{OR:[{state:'HELD'},...(proofCreatedAt?[{
   state:'RELEASED' as const,batch:{OR:[{closedAt:null},{closedAt:{gte:proofCreatedAt}}]},
  }]:[])]}},lines:{some:{issuedQuantity:{lt:tx.marketOrderLine.fields.quantity}}},
  AND:[{OR:[{sandboxIssue:null},{sandboxIssue:{issuedAt:null}}]},...(ready?[{eventPickupReady:{isNot:null}}]:[])]};
 }
 private async lockOrder(tx:Db,id:string,scope:Scope,owner?:string){
  const locked=owner?
   await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${owner} AND "warehouseId"=${scope.warehouseId} FOR UPDATE`:
   await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "warehouseId"=${scope.warehouseId} FOR UPDATE`;
  if(!locked.length)throw unavailablePickupProof();
 }
 private async eligible(tx:Db,scope:Scope,userId:string,proofCreatedAt?:Date){
  return (await tx.marketOrder.findMany({where:{...this.orderFilter(tx,scope,true,proofCreatedAt),userId},
   select:stockSelection,orderBy:[{createdAt:'asc'},{id:'asc'}],take:30})).filter(verifiedPayment);
 }
 private async proof(tx:Db,digest:string,locked=false){
  const rows=locked?await tx.$queryRaw<StoredProof[]>`
   SELECT "userId","stageId","warehouseId","createdAt","expiresAt" FROM "MarketEventPickupProof"
   WHERE digest=${digest} AND ${activeProofWindow} FOR UPDATE`:
   await tx.$queryRaw<StoredProof[]>`
   SELECT "userId","stageId","warehouseId","createdAt","expiresAt" FROM "MarketEventPickupProof"
   WHERE digest=${digest} AND ${activeProofWindow}`;
  return rows[0]??null;
 }
 async deskContext(actor:Actor){
  return this.db.$transaction(async tx=>{
   const scope=await this.context(tx);
   await this.desk(tx,actor,scope);
   return scope;
  });
 }
 async status(actor:Actor){
  try{
   return await this.db.$transaction(async tx=>{
    const scope=await this.context(tx);
    await this.holder(tx,actor.sub);
    return {eligible:(await this.eligible(tx,scope,actor.sub)).length>0};
   });
  }catch(error){
   if(error instanceof NotFoundException)return {eligible:false};
   throw error;
  }
 }
 async mint(actor:Actor){
  return this.db.$transaction(async tx=>{
   const scope=await this.context(tx);
   await this.holder(tx,actor.sub);
   if(!(await this.eligible(tx,scope,actor.sub)).length)throw unavailablePickupProof();
   // Prevent concurrent remint attempts from creating more than one live code.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-market-pickup-proof:'+actor.sub}))`;
   const [clock]=await tx.$queryRaw<{nowMs:bigint}[]>`SELECT FLOOR(EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS "nowMs"`;
   const now=new Date(Number(clock.nowMs));
   const previous=await tx.marketEventPickupProof.findUnique({where:{userId:actor.sub},select:{createdAt:true,expiresAt:true,stageId:true,warehouseId:true}});
   const previousAge=previous?now.getTime()-previous.createdAt.getTime():-1;
   if(previous&&previousAge>=0&&previousAge<pickupProofRemintMs&&previous.expiresAt>now&&
     previous.expiresAt.getTime()-previous.createdAt.getTime()<=pickupProofLifetimeMs)
    throw new HttpException({code:'MARKET_PICKUP_REMINT_COOLDOWN',message:'Подождите несколько секунд перед обновлением QR.',
     retryAfterMs:Math.min(pickupProofRemintMs,previous.createdAt.getTime()+pickupProofRemintMs-now.getTime()),
     // Non-secret receipt: only acknowledge the current user's proof at the current stage and point.
     activeExpiresAt:previous.stageId===scope.stageId&&previous.warehouseId===scope.warehouseId?previous.expiresAt.toISOString():null},429);
   const proof=generatePickupProof(),expiresAt=new Date(now.getTime()+pickupProofLifetimeMs);
   const data={digest:pickupProofDigest(proof),createdAt:now,expiresAt,stageId:scope.stageId,warehouseId:scope.warehouseId};
   await tx.marketEventPickupProof.upsert({where:{userId:actor.sub},create:{...data,userId:actor.sub},update:data});
   return {proof,expiresAt,simulation:true};
  });
 }
 async preview(actor:Actor,input:MarketEventPickupLookupDto){
  const digest=pickupProofDigest(input.proof);
  return this.db.$transaction(async tx=>{
   const scope=await this.context(tx);
   needSameScope(scope,input);
   await this.desk(tx,actor,scope);
   const proof=await this.proof(tx,digest);
   if(!proof)throw unavailablePickupProof();
   needSameScope(scope,proof);
   await this.holder(tx,proof.userId);
   await this.requireSportsIdentity(tx,proof.userId,input.sportsToken);
   const orders=await this.eligible(tx,scope,proof.userId,proof.createdAt);
   if(!orders.length)throw unavailablePickupProof();
   return {orders:orders.map(order=>({id:order.id,location:order.checkout!.locationLabel,method:'EVENT' as const,
    items:order.lines.map(({id,title,variant,quantity,issuedQuantity})=>({id,title,variant,quantity,issuedQuantity}))})),
    expiresAt:proof.expiresAt,simulation:true};
  });
 }
 async markReady(actor:Actor,orderId:string,input:MarketEventPickupReadinessDto){
  orderId=marketKey(orderId);
  if(input.confirmed!==true)throw new ConflictException('Подтвердите, что заказ собран.');
  return this.db.$transaction(async tx=>{
   const scope=await this.context(tx);
   needSameScope(scope,input);
   await this.desk(tx,actor,scope);
   await this.lockOrder(tx,orderId,scope);
   await this.desk(tx,actor,scope); // recheck a shift deadline after waiting on the order
   const order=await tx.marketOrder.findFirst({where:{...this.orderFilter(tx,scope,false),id:orderId,userId:{not:null}},select:stockSelection});
   if(!order||!verifiedPayment(order))throw unavailablePickupProof();
   const existing=await tx.marketEventPickupReady.findUnique({where:{orderId},select:{preparedAt:true}});
   if(existing)return {readyAt:existing.preparedAt,simulation:true};
   const row=await tx.marketEventPickupReady.create({data:{orderId,preparedAt:new Date(),preparedById:actor.sub},select:{preparedAt:true}});
   await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_EVENT_PICKUP_READY',entity:'MarketOrder',entityId:orderId,
    metadata:{stageId:scope.stageId,warehouseId:scope.warehouseId}}});
   return {readyAt:row.preparedAt,simulation:true};
  });
 }
 async redeem(actor:Actor,input:MarketEventPickupIssueDto){
  const orderId=marketKey(input.orderId),digest=pickupProofDigest(input.proof);
  if(input.confirmed!==true||!Array.isArray(input.items)||!input.items.length)
   throw new ConflictException('Выберите позиции и подтвердите выдачу.');
  return this.db.$transaction(async tx=>{
   const scope=await this.context(tx);
   needSameScope(scope,input);
   await this.desk(tx,actor,scope);
   const found=await this.proof(tx,digest);
   if(!found)throw released();
   needSameScope(scope,found);
   await this.holder(tx,found.userId);
   const proof=await this.proof(tx,digest,true);
   if(!proof||proof.userId!==found.userId)throw released();
   needSameScope(scope,proof);
   await this.lockOrder(tx,orderId,scope,proof.userId);
   await this.desk(tx,actor,scope); // recheck a shift deadline after waiting on the order
   await this.requireSportsIdentity(tx,proof.userId,input.sportsToken);
   const order=await tx.marketOrder.findFirst({where:{...this.orderFilter(tx,scope,true,proof.createdAt),id:orderId,userId:proof.userId},select:stockSelection});
   if(!order||!verifiedPayment(order))throw unavailablePickupProof();
   // Check expiry again after acquiring the order/authorization locks.
   // Deletion rolls back together with stock, so a failed scan never loses the proof.
   const consumed=await tx.$executeRaw`DELETE FROM "MarketEventPickupProof" WHERE digest=${digest} AND ${activeProofWindow}`;
   if(consumed!==1)throw released();
   const {complete,operationKey}=await postMarketIssueStock(tx,actor.sub,order,input.items,true);
   const now=new Date(),issuedAt=complete?now:null;
   const data={pinDigest:'',salt:'',expiresAt:now,attempts:0,consumedAt:now,issuedAt,issuedById:actor.sub};
   // Use the existing issue ledger/terminal exclusion state for old readers and rollback.
   await tx.marketSandboxIssue.upsert({where:{orderId},create:{orderId,...data},update:data});
   await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_EVENT_PICKUP_USD_ID',entity:'MarketOrder',entityId:orderId,
    metadata:{stageId:scope.stageId,warehouseId:scope.warehouseId,operationKey,complete,items:input.items.map(({lineId,quantity})=>({lineId,quantity}))}}});
   return {issuedAt,partial:!complete,simulation:true};
  });
 }
}
