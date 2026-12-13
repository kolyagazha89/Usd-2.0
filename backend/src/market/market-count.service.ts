import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {countVariance} from './market-count-policy';
import type {MarketCountDto} from './market-count.dto';

type Actor=AuthenticatedRequest['user'];
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
const countSelect={id:true,actorLabel:true,expectedOnHand:true,reserved:true,countedOnHand:true,reason:true,createdAt:true} as const;
const stale=()=>new ConflictException('Остаток изменился после загрузки. Обновите сверку и пересчитайте полку.');

@Injectable()
export class MarketCountService{
 constructor(private readonly db:PrismaService){}
 async load(actor:Actor,skuId:string,warehouseId:string,page?:string){
  admin(actor);
  const position=marketPage(page),limit=12;
  const stock=await this.db.marketInventory.findFirst({
   where:{skuId:marketKey(skuId),warehouseId:marketKey(warehouseId),warehouse:{isActive:true}},
   select:{id:true,onHand:true,reserved:true,updatedAt:true,
    counts:{select:countSelect,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1}},
  });
  if(!stock)throw new NotFoundException('На этой активной точке ещё нет учётной карточки товара. Первым запишите приход.');
  const {counts,updatedAt,...line}=stock;
  return {stock:{...line,version:updatedAt.toISOString()},counts:counts.slice(0,limit),hasMore:counts.length>limit&&position<99};
 }
 async record(actor:Actor,input:MarketCountDto){
  admin(actor);
  const inventoryId=marketKey(input.inventoryId),version=new Date(input.version);
  if(!Number.isFinite(version.getTime())||version.toISOString()!==input.version)throw new BadRequestException('Обновите снимок остатка.');
  const {reason,delta}=countVariance(input.expectedOnHand,input.expectedReserved,input.countedOnHand,input.reason);
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-count:'+input.requestKey}))`;
   const old=await tx.marketInventoryCount.findUnique({where:{requestKey:input.requestKey},
    select:{...countSelect,inventoryId:true,expectedVersion:true,actorUserId:true}});
   if(old){
    const same=old.inventoryId===inventoryId&&old.actorUserId===actor.sub&&old.expectedVersion.getTime()===version.getTime()&&
     old.expectedOnHand===input.expectedOnHand&&old.reserved===input.expectedReserved&&old.countedOnHand===input.countedOnHand&&old.reason===reason;
    if(!same)throw new ConflictException('Этот ключ уже использован для другой сверки.');
    const {inventoryId:_inventory,expectedVersion:_version,actorUserId:_actor,...receipt}=old;
    return receipt;
   }
   const person=await tx.user.findFirst({where:{id:actor.sub,role:'ADMIN',isActive:true},select:{name:true}});
   if(!person)throw new ForbiddenException();
   // This also invalidates the shown snapshot for a logged zero variance, so all count requests use the same lock/recheck path.
   const changed=await tx.marketInventory.updateMany({
    where:{id:inventoryId,updatedAt:version,onHand:input.expectedOnHand,reserved:input.expectedReserved,warehouse:{isActive:true}},
    data:{onHand:input.countedOnHand,updatedAt:new Date(Math.max(Date.now(),version.getTime()+1))},
   });
   if(!changed.count)throw stale();
   const receipt=await tx.marketInventoryCount.create({
    data:{inventoryId,actorUserId:actor.sub,actorLabel:person.name?.trim().slice(0,120)||'Администратор',
     requestKey:input.requestKey,expectedVersion:version,expectedOnHand:input.expectedOnHand,reserved:input.expectedReserved,
     countedOnHand:input.countedOnHand,reason},select:countSelect,
   });
   if(delta!==0)await tx.marketStockMovement.create({data:{inventoryId,actorUserId:actor.sub,inventoryCountId:receipt.id,
    kind:'CYCLE_COUNT',reason,onHandDelta:delta,onHandAfter:input.countedOnHand,reservedAfter:input.expectedReserved}});
   return receipt;
  });
 }
}
