import {russianStageWhere} from '../common/sporting-scope';
import {assertOrdinaryInventoriesHaveNoMarkedUnits} from './market-marking-policy';
import {createHash,createPrivateKey,createPublicKey,randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {custodyCanAllocate,custodyReleasePlan} from './market-custody-policy';
import {checkOfflineClosure,createOfflineManifest,deriveOfflineClaim,openOfflineManifest,type SignedManifest} from './market-offline-proof';
import type {MarketCustodyCloseDto,MarketCustodyDto} from './market-custody.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const select={providerTestAttempt:{select:{id:true}},id:true,warehouseId:true,state:true,checkout:{select:{eventId:true,method:true,warehouseId:true}},
 sandboxIssue:{select:{issuedAt:true}},offlineLocks:{where:{state:'HELD' as const},select:{batchId:true}},
 lines:{select:{id:true,variant:true,title:true,quantity:true,issuedQuantity:true,inventoryId:true},orderBy:{id:'asc' as const}}} as const;
const listed={id:true,stageId:true,warehouseId:true,terminalId:true,startsAt:true,expiresAt:true,closedAt:true,
 warehouse:{select:{name:true}},orders:{select:{orderId:true,state:true}}} as const;
const hash=(raw:unknown)=>createHash('sha256').update(JSON.stringify(raw)).digest('hex');
function gated(){
 requireMarketSandbox();
 if(process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED!=='true')throw new NotFoundException('Тестовая автономная выдача не настроена.');
}
function admin(actor:Actor){gated();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function signingKey(){
 const raw=process.env.USD_MARKET_SYNTHETIC_OFFLINE_SIGNING_PEM_B64;
 if(!raw||raw.length>2048)throw new NotFoundException('Тестовый ключ пакета не настроен.');
 try{
  const key=createPrivateKey(Buffer.from(raw,'base64'));
  if(key.asymmetricKeyType!=='ed25519')throw new Error();
  return key;
 }catch{throw new NotFoundException('Тестовый ключ пакета не настроен.')}
}
function tokens(){
 const raw=process.env.USD_MARKET_SYNTHETIC_OFFLINE_TOKEN_KEY;
 if(!raw||!/^[a-f0-9]{64}$/.test(raw))throw new NotFoundException('Тестовый ключ QR не настроен.');
 return Buffer.from(raw,'hex');
}
async function ordersLock(tx:Db,ids:string[]){
 const locked=await tx.$queryRaw<{id:string}[]>(Prisma.sql`SELECT id FROM "MarketOrder"
  WHERE id IN (${Prisma.join(ids)}) ORDER BY id ASC FOR UPDATE`);
 if(locked.length!==ids.length)throw new NotFoundException('Некоторые заказы недоступны.');
}

@Injectable()
export class MarketCustodyService{
 constructor(private readonly db:PrismaService){}
 async list(actor:Actor,page?:string){
  admin(actor);const at=marketPage(page),limit=12;
  const items=await this.db.marketOfflineBatch.findMany({select:listed,orderBy:[{startsAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit});
  return {items:items.slice(0,limit),hasMore:items.length>limit&&at<99,simulation:true};
 }
 async options(actor:Actor,point?:string){
  admin(actor);
  const stageId=process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID||'';
  const stage=stageId?await this.db.stage.findFirst({where:{id:stageId,...russianStageWhere(),isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},
   select:{id:true,name:true}}):null;
  if(!stage||!point)return {stage,items:[],simulation:true};
  const warehouseId=marketKey(point);
  const rows=await this.db.marketOrder.findMany({where:{warehouseId,state:'TEST_PAID',providerTestAttempt:null,
   warehouse:{isActive:true},checkout:{method:'EVENT',eventId:stage.id,warehouseId},offlineLocks:{none:{state:'HELD'}},
   lines:{some:{},every:{issuedQuantity:0}},OR:[{sandboxIssue:null},{sandboxIssue:{issuedAt:null}}]},
   orderBy:[{createdAt:'asc'},{id:'asc'}],take:50,
   select:{id:true,lines:{select:{title:true,variant:true,quantity:true}}}});
  return {stage,items:rows,simulation:true};
 }
 async package(actor:Actor,id:string){
  admin(actor);
  const row=await this.db.marketOfflineBatch.findUnique({where:{id:marketKey(id)},select:{id:true,manifest:true,centrePem:true}});
  if(!row)throw new NotFoundException('Тестовый пакет не найден.');
  return {id:row.id,manifest:row.manifest,publicKey:row.centrePem,simulation:true};
 }
 async allocate(actor:Actor,request:MarketCustodyDto){
  admin(actor);const stageId=marketKey(request.stageId),warehouseId=marketKey(request.warehouseId),terminalId=marketKey(request.terminalId);
  if(process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID!==stageId)throw new NotFoundException('Этап не открыт для тестового пакета.');
  const ids=request.orderIds.map(marketKey).sort();
  if(!ids.length||new Set(ids).size!==ids.length)throw new BadRequestException('Укажите уникальные номера заказов.');
  const id=randomUUID(),centre=signingKey(),centrePem=createPublicKey(centre).export({format:'pem',type:'spki'}).toString(),proofKey=tokens();
  return this.db.$transaction(async tx=>{
   await ordersLock(tx,ids);
   const startsAt=new Date(),expiresAt=new Date(request.expiresAt);
   if(!Number.isFinite(expiresAt.getTime())||expiresAt.toISOString()!==request.expiresAt||
    expiresAt.getTime()-startsAt.getTime()<5000||expiresAt.getTime()-startsAt.getTime()>43_200_000){
    throw new BadRequestException('Укажите окончание тестовой смены: от 5 секунд до 12 часов.');
   }
   const [stage,point,orders]=await Promise.all([
    tx.stage.findFirst({where:{id:stageId,...russianStageWhere(),isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},select:{id:true}}),
    tx.marketWarehouse.findFirst({where:{id:warehouseId,isActive:true},select:{id:true}}),
    tx.marketOrder.findMany({where:{id:{in:ids}},select,orderBy:{id:'asc'}}),
   ]);
   if(!stage||!point||orders.length!==ids.length||orders.some(order=>!!order.providerTestAttempt||order.checkout?.warehouseId!==warehouseId||!custodyCanAllocate({
    state:order.state,warehouseId:order.warehouseId,method:order.checkout?.method??null,eventId:order.checkout?.eventId??null,
    hasActiveLease:order.offlineLocks.length!==0,onlineIssued:Boolean(order.sandboxIssue?.issuedAt),lines:order.lines,
   },{stageId,warehouseId})))throw new ConflictException('В пакет входят только оплаченные тестовые заказы этого этапа, ещё не переданные к выдаче.');
   await assertOrdinaryInventoriesHaveNoMarkedUnits(tx,orders.flatMap(order=>order.lines.map(line=>line.inventoryId)));
   let manifest:SignedManifest;
   try{
    manifest=createOfflineManifest({leaseId:id,stageId,warehouseId,terminalId,stationPem:request.stationPem,
     startsAt:startsAt.toISOString(),expiresAt:expiresAt.toISOString()},orders.map(order=>({
     id:order.id,digest:deriveOfflineClaim(id,order.id,proofKey).digest,
     lines:order.lines.map(line=>({id:line.id,quantity:line.quantity,label:(line.title+' · '+line.variant).slice(0,160)})),
    })),centre);
   }catch{throw new BadRequestException('Не удалось собрать тестовый пакет: проверьте публичный ключ терминала и позиции заказов.')}
   await tx.marketOfflineBatch.create({data:{id,stageId,warehouseId,terminalId,centrePem,startsAt,expiresAt,
    manifest:manifest as Prisma.InputJsonValue,orders:{createMany:{data:ids.map(orderId=>({orderId}))}}}});
   // A previous online QR may have been photographed before the transfer.
   // Deactivate it here so it does not come back to life on release.
   await tx.marketSandboxIssue.updateMany({where:{orderId:{in:ids},issuedAt:null},
    data:{pinDigest:'',salt:'',expiresAt:startsAt,consumedAt:null,attempts:0}});
   await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_OFFLINE_ALLOCATE',entity:'MarketOfflineBatch',entityId:id}});
   return {id,manifest,publicKey:centrePem,simulation:true};
  });
 }
 async ownerClaim(actor:Actor,orderId:string){
  gated();
  const link=await this.db.marketOfflineOrder.findFirst({where:{orderId:marketKey(orderId),state:'HELD',
   order:{userId:actor.sub},batch:{closedAt:null,expiresAt:{gt:new Date()}}},select:{batchId:true,batch:{select:{manifest:true,expiresAt:true}}}});
  if(!link)throw new NotFoundException('Локальный тестовый QR не доступен для этого заказа.');
  const manifest=link.batch.manifest as unknown as SignedManifest;
  const next=deriveOfflineClaim(link.batchId,orderId,tokens());
  if(manifest.manifest.orders.find(item=>item.id===orderId)?.digest!==next.digest){
   throw new ConflictException('Ключ QR изменился. Тестовый резерв остаётся у назначенного терминала.');
  }
  return {qr:next.qr,expiresAt:link.batch.expiresAt,simulation:true};
 }
 async close(actor:Actor,id:string,input:MarketCustodyCloseDto){
  admin(actor);id=marketKey(id);
  const proofDigest=hash(input);
  return this.db.$transaction(async tx=>{
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOfflineBatch" WHERE id=${id} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Тестовый пакет не найден.');
   const batch=await tx.marketOfflineBatch.findUniqueOrThrow({where:{id},include:{orders:{select:{orderId:true,state:true}}}});
   const stats=()=>({issued:batch.orders.filter(row=>row.state==='ISSUED').length,
    released:batch.orders.filter(row=>row.state==='RELEASED').length,simulation:true});
   if(batch.closedAt){
    if(batch.closureDigest!==proofDigest)throw new ConflictException('Другой журнал уже принят для этой смены.');
    return stats();
   }
   const all=batch.orders.map(row=>row.orderId),now=new Date();
   let finalized:string[];
   try{
    const local=openOfflineManifest(batch.manifest as unknown as SignedManifest,createPublicKey(batch.centrePem),
     {stageId:batch.stageId,terminalId:batch.terminalId},batch.startsAt);
    finalized=checkOfflineClosure(local,input.journal,input.seal,now);
   }catch{throw new ConflictException('Нужны подлинный полный журнал терминала и закрытие после окончания смены. Резерв пока не снят.')}
   const plan=custodyReleasePlan(all,finalized,true);
   await ordersLock(tx,all);
   const orders=await tx.marketOrder.findMany({where:{id:{in:plan.issued}},select});
   if(orders.length!==plan.issued.length||orders.some(row=>row.state!=='TEST_PAID'||row.warehouseId!==batch.warehouseId||
    row.checkout?.eventId!==batch.stageId||row.checkout?.method!=='EVENT'||row.sandboxIssue?.issuedAt||
    row.lines.some(line=>line.issuedQuantity!==0)||row.offlineLocks[0]?.batchId!==batch.id)){
     throw new ConflictException('Центральный резерв изменился. Журнал не принят и остаток не списан.');
   }
   const inventoryIds=[...new Set(orders.flatMap(row=>row.lines.map(line=>line.inventoryId)))];
   await assertOrdinaryInventoriesHaveNoMarkedUnits(tx,inventoryIds);
   if(inventoryIds.length){
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "MarketInventory" WHERE id IN (${Prisma.join(inventoryIds)})
     ORDER BY "skuId" ASC,id ASC FOR UPDATE`);
   }
   const byOrder=new Map(input.journal.map(row=>[row.receipt.orderId,row]));
   for(const order of orders){
    const row=byOrder.get(order.id);
    if(!row||row.receipt.lines.length!==order.lines.length||row.receipt.lines.some((item,n)=>item.id!==order.lines[n].id||
      item.quantity!==order.lines[n].quantity))throw new ConflictException('Состав заказа изменился. Журнал не принят.');
    const issuedAt=new Date(row.receipt.issuedAt);
    for(const line of order.lines){
     const n=line.quantity;
     const moved=await tx.marketInventory.updateMany({where:{id:line.inventoryId,warehouseId:batch.warehouseId,onHand:{gte:n},reserved:{gte:n}},
      data:{onHand:{decrement:n},reserved:{decrement:n}}});
     if(!moved.count)throw new ConflictException('Не удалось сверить остаток. Журнал не принят.');
     const after=await tx.marketInventory.findUniqueOrThrow({where:{id:line.inventoryId},select:{onHand:true,reserved:true}});
     await tx.marketStockMovement.create({data:{inventoryId:line.inventoryId,orderId:order.id,actorUserId:actor.sub,kind:'OFFLINE_ISSUE',
      operationKey:batch.id,reason:'Сверка автономной тестовой выдачи',onHandDelta:-n,reservedDelta:-n,
      onHandAfter:after.onHand,reservedAfter:after.reserved}});
     await tx.marketOrderLine.update({where:{id:line.id},data:{issuedQuantity:n}});
    }
    const proof={issuedAt,consumedAt:issuedAt,expiresAt:issuedAt,pinDigest:'',salt:'',issuedById:actor.sub};
    await tx.marketSandboxIssue.upsert({where:{orderId:order.id},create:{...proof,orderId:order.id},update:proof});
    await tx.marketOfflineOrder.update({where:{batchId_orderId:{batchId:batch.id,orderId:order.id}},
     data:{state:'ISSUED',issuedAt,receiptDigest:hash(row)}});
   }
   await tx.marketOfflineOrder.updateMany({where:{batchId:batch.id,orderId:{in:plan.release},state:'HELD'},data:{state:'RELEASED'}});
   // Authoritative return to online custody is stamped under the already-held
   // order locks, not at the earlier signature check before waiting on them.
   const [clock]=await tx.$queryRaw<{nowMs:bigint}[]>`SELECT (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS "nowMs"`;
   await tx.marketOfflineBatch.update({where:{id},data:{closedAt:new Date(Number(clock.nowMs)),closureDigest:proofDigest}});
   await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_OFFLINE_RECONCILE',entity:'MarketOfflineBatch',entityId:id,
    metadata:{issued:plan.issued.length,released:plan.release.length}}});
   return {issued:plan.issued.length,released:plan.release.length,simulation:true};
  });
 }
}
