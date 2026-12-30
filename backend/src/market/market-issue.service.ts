import {russianStageWhere} from '../common/sporting-scope';
import {handoffEvidence,handoffPlan,providerHandoffAllowed} from './provider-sandbox/provider-test-handoff';
import {randomUUID} from 'node:crypto';
import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {MarketIssueDto} from './market-issue.dto';
import {generateIssuePin,issueCodeDurationMs,issueEligibility,issueMaxAttempts,issuePinDigest,issuePinMatches} from './market-issue-policy';
import {activeEventPickupScope,usesEventPickupProof} from './market-event-pickup.policy';
import {postMarketIssueStock} from './market-issue-stock';
import {marketKey} from './market-reservation.service';
import {deskOrderScope} from './market-desk-policy';
import {requireMarketSandbox} from './market-sandbox.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
type DeskMode='admin'|'operator';
function operatorScope(order:{warehouseId:string;checkout:{warehouseId:string;method:string;eventId:string|null}|null}){
 return deskOrderScope(order.warehouseId,order.checkout,process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID||null);
}
const select={...handoffEvidence,id:true,state:true,warehouseId:true,
 offlineLocks:{where:{state:'HELD' as const},take:1,select:{batchId:true}},
 checkout:{select:{...handoffPlan,method:true,warehouseId:true,eventId:true,locationLabel:true}},
 sandboxIssue:{select:{pinDigest:true,salt:true,expiresAt:true,attempts:true,issuedAt:true,consumedAt:true}},
 lines:{select:{id:true,inventoryId:true,title:true,variant:true,quantity:true,issuedQuantity:true,inventory:{select:{skuId:true}}}},
} as const;

@Injectable()
export class MarketIssueService{
 constructor(private readonly db:PrismaService){}
 private async lock(tx:Db,id:string,owner?:string){
  const found=owner
   ?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${owner} FOR UPDATE`
   :await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`;
  if(!found.length)throw new NotFoundException('Тестовый заказ не найден');
 }
 private async order(tx:Db,id:string,owner?:string){
  const order=await tx.marketOrder.findFirst({where:{id,...(owner?{userId:owner}:{})},select});
  if(!order)throw new NotFoundException('Тестовый заказ не найден');
  const stage=(order.checkout?.method==='EVENT'&&process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID)
   ?await tx.stage.findFirst({where:{id:process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID,
      ...russianStageWhere(),isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},select:{id:true}}):null;
  return {order,eligible:providerHandoffAllowed(order)&&!order.offlineLocks?.length&&issueEligibility(order,stage?.id??null)};
 }
 private async authorizeDesk(db:Db,actor:Actor,order:Parameters<typeof operatorScope>[0],lock:boolean){
  if(actor.role==='ADMIN')return;
  const scope=operatorScope(order);
  const missing=()=>new NotFoundException('Тестовый заказ не найден');
  if(!scope)throw missing();
  const {warehouseId,method,eventRef}=scope;
  // Share the live grant row with the redeem transaction. Revocation and
  // account/point deactivation wait for in-flight issue and deny the next one.
  const grant=lock?await db.$queryRaw<{id:string}[]>`
   SELECT g.id FROM "MarketIssueGrant" g
   JOIN "User" u ON u.id=g."userId" JOIN "MarketWarehouse" w ON w.id=g."warehouseId"
   WHERE g."userId"=${actor.sub} AND g."warehouseId"=${warehouseId} AND g.method::text=${method}
    AND g."eventRef"=${eventRef} AND g."revokedAt" IS NULL AND g."expiresAt">clock_timestamp()
    AND u."isActive"=true AND u."emailVerifiedAt" IS NOT NULL AND w."isActive"=true
   FOR SHARE OF g,u,w`:await db.marketIssueGrant.findMany({where:{userId:actor.sub,...scope,revokedAt:null,expiresAt:{gt:new Date()},
    user:{isActive:true,emailVerifiedAt:{not:null}},warehouse:{isActive:true}},select:{id:true},take:1});
  if(!grant.length)throw missing();
 }
 async status(actor:Actor,id:string,mode:boolean|DeskMode=false){
  requireMarketSandbox();
  if((mode===true||mode==='admin')&&actor.role!=='ADMIN')throw new ForbiddenException();
  const {order,eligible}=await this.order(this.db,marketKey(id),mode?undefined:actor.sub);
  if(mode==='operator')await this.authorizeDesk(this.db,actor,order,false);
  const proof=order.sandboxIssue;
  const qr=order.checkout?.method==='EVENT'&&usesEventPickupProof(await activeEventPickupScope(this.db),order);
  const partial=order.lines.some(line=>line.issuedQuantity>0)&&!proof?.issuedAt;
  const ready=qr?await this.db.marketEventPickupReady.findUnique({where:{orderId:order.id},select:{preparedAt:true}}):null;
  if(!mode)return {eligible,issuedAt:proof?.issuedAt??null,partial,eventPickupProof:qr,...(qr?{readyAt:ready?.preparedAt??null}:{}),...(order.offlineLocks?.length?{offlineCustody:true}:{})};
  if(!eligible&&!proof?.issuedAt)throw new NotFoundException('Заказ не доступен для тестовой выдачи');
  return {eligible,issuedAt:proof?.issuedAt??null,partial,eventPickupProof:qr,...(qr?{readyAt:ready?.preparedAt??null}:{}),location:order.checkout?.locationLabel,
   method:order.checkout?.method,items:order.lines.map(({id,title,variant,quantity,issuedQuantity})=>({id,title,variant,quantity,issuedQuantity}))};
 }
 async issueCode(actor:Actor,id:string){
  requireMarketSandbox();id=marketKey(id);
  return this.db.$transaction(async tx=>{
   const eventScope=await activeEventPickupScope(tx,true);
   await this.lock(tx,id,actor.sub);
   const {order,eligible}=await this.order(tx,id,actor.sub);
   if(usesEventPickupProof(eventScope,order))throw new ConflictException('Для выдачи на этапе откройте живой QR в USD ID.');
   if(!eligible||order.sandboxIssue?.issuedAt)throw new ConflictException('Тестовый заказ недоступен для выдачи');
   const old=order.sandboxIssue;
   const now=Date.now();
   if(old&&old.expiresAt.getTime()>now&&old.attempts>=issueMaxAttempts){
    throw new ConflictException('Лимит попыток исчерпан. Дождитесь окончания срока кода.');
   }
   const pin=generateIssuePin(),salt=randomUUID(),pinDigest=issuePinDigest(id,salt,pin);
   const validWindow=old&&old.expiresAt.getTime()>now&&!old.consumedAt;
   const data={pinDigest,salt,expiresAt:validWindow?old.expiresAt:new Date(now+issueCodeDurationMs),
    attempts:validWindow?old.attempts:0,consumedAt:null};
   await tx.marketSandboxIssue.upsert({where:{orderId:id},create:{...data,orderId:id},update:data});
   return {pin,expiresAt:data.expiresAt,simulation:true};
  });
 }
 async redeem(actor:Actor,id:string,input:MarketIssueDto,mode:DeskMode='admin'){
  requireMarketSandbox();id=marketKey(id);
  if(mode==='admin'&&actor.role!=='ADMIN')throw new ForbiddenException();
  if(input.confirmed!==true)throw new ConflictException('Подтвердите тестовую выдачу');
  const result=await this.db.$transaction(async tx=>{
   const eventScope=await activeEventPickupScope(tx,true);
   await this.lock(tx,id);
   const {order,eligible}=await this.order(tx,id);
   if(mode==='operator')await this.authorizeDesk(tx,actor,order,true);
   if(usesEventPickupProof(eventScope,order))throw new ConflictException('Для выдачи на этапе нужен живой QR из USD ID.');
   const code=order.sandboxIssue,now=new Date();
   if(code?.issuedAt)return {kind:'issued' as const};
   if(code?.consumedAt)return {kind:'consumed' as const};
   if(!eligible||!order.lines.length||!code||code.expiresAt<=now||code.attempts>=issueMaxAttempts)return {kind:'invalid' as const};
   if(!issuePinMatches(code.pinDigest,id,code.salt,input.pin)){
    await tx.marketSandboxIssue.update({where:{orderId:id},data:{attempts:{increment:1}}});
    return {kind:'invalid' as const};
   }
   const scope=await postMarketIssueStock(tx,actor.sub,order,input.items);
   await tx.marketSandboxIssue.update({where:{orderId:id},data:{issuedAt:scope.complete?now:null,consumedAt:now,issuedById:actor.sub,pinDigest:'',salt:''}});
   return {kind:'success' as const,issuedAt:scope.complete?now:null,partial:!scope.complete};
  });
  if(result.kind==='issued')throw new ConflictException('Тестовый заказ уже выдан. Остатки не изменились.');
  if(result.kind==='consumed')throw new ConflictException('Код уже использован для части заказа. Нужен новый код.');
  if(result.kind==='invalid')throw new ConflictException('Код неверный, истёк или больше не доступен.');
  return {issuedAt:result.issuedAt,partial:result.partial,simulation:true};
 }
}
