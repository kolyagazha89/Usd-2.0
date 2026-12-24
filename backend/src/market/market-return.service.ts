import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {returnCredit,returnTransition} from './market-return-policy';
import type {MarketReturnDecisionDto,MarketReturnDto} from './market-return.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const select={id:true,lineId:true,orderId:true,quantity:true,creditMinor:true,reason:true,state:true,disposition:true,
 decisionReason:true,revision:true,createdAt:true,resolvedAt:true,line:{select:{title:true,variant:true}}} as const;
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function clean(value:string,max:number){
 const result=typeof value==='string'?value.trim():'';
 if(result.length>max||/[\x00-\x1f\x7f]/.test(result))throw new BadRequestException('Укажите короткую причину без переносов строк.');
 return result;
}

@Injectable()
export class MarketReturnService{
 constructor(private readonly db:PrismaService){}
 private async lock(tx:Db,id:string,owner?:string){
  const found=owner
   ?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} AND "userId"=${owner} FOR UPDATE`
   :await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`;
  if(!found.length)throw new NotFoundException('Тестовый заказ не найден');
 }
 async list(actor:Actor,id:string){
  requireMarketSandbox();id=marketKey(id);
  const order=await this.db.marketOrder.findFirst({where:{id,userId:actor.sub},select:{
   sandboxReturns:{select:{...select,requestKey:true},orderBy:{createdAt:'desc'}},lines:{select:{id:true,title:true,variant:true,priceMinor:true,issuedQuantity:true}},
  }});
  if(!order)throw new NotFoundException('Тестовый заказ не найден');
  return {...order,simulation:true};
 }
 async request(actor:Actor,id:string,input:MarketReturnDto){
  requireMarketSandbox();id=marketKey(id);
  const reason=clean(input.reason,300);
  if(!reason)throw new BadRequestException('Укажите причину тестового возврата.');
  return this.db.$transaction(async tx=>{
   await this.lock(tx,id,actor.sub);
   const request={orderId:id,requestKey:input.requestKey};
   const existing=await tx.marketSandboxReturn.findUnique({where:{orderId_requestKey:request},select});
   if(existing){
    if(existing.lineId===input.lineId&&existing.quantity===input.quantity&&existing.reason===reason)return existing;
    throw new ConflictException('Ключ попытки уже использован для другого запроса возврата.');
   }
   if(await tx.marketProviderTestAttempt.count({where:{orderId:id}})) throw new ConflictException('Для этого заказа нужен возврат через ЮKassa. Имитация возврата недоступна.');
   const line=await tx.marketOrderLine.findFirst({where:{id:input.lineId,orderId:id,order:{state:'TEST_PAID'}},
    select:{id:true,issuedQuantity:true,priceMinor:true}});
   if(!line)throw new NotFoundException('Позиция тестового заказа не найдена.');
   const claimed=await tx.marketSandboxReturn.aggregate({where:{lineId:line.id,state:{not:'REJECTED'}},_sum:{quantity:true}});
   const creditMinor=returnCredit(line.issuedQuantity,claimed._sum.quantity??0,input.quantity,line.priceMinor);
   return tx.marketSandboxReturn.create({data:{...request,lineId:line.id,quantity:input.quantity,creditMinor,reason},select});
  });
 }
 async queue(actor:Actor,state?:string,page?:string,orderId?:string){
  admin(actor);const at=marketPage(page),limit=12;
  if(state!==undefined&&!['REQUESTED','QUARANTINED','TEST_REFUNDED','REJECTED'].includes(state)){
   throw new BadRequestException('Неизвестный статус возврата.');
  }
  const key=(state??'REQUESTED') as 'REQUESTED'|'QUARANTINED'|'TEST_REFUNDED'|'REJECTED';
  const rows=await this.db.marketSandboxReturn.findMany({where:{
   ...(orderId===undefined?{}:{orderId:marketKey(orderId)}),
   ...(orderId!==undefined&&state===undefined?{}:{state:key})},select,
   orderBy:[{updatedAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit});
  return {items:rows.slice(0,limit),hasMore:rows.length>limit&&at<99};
 }
 async decide(actor:Actor,id:string,input:MarketReturnDecisionDto){
  admin(actor);id=marketKey(id);
  const note=clean(input.reason??'',240);
  if(['REJECT','SCRAP'].includes(input.action)&&!note)throw new BadRequestException('Укажите причину решения.');
  return this.db.$transaction(async tx=>{
   const linked=await tx.marketSandboxReturn.findUnique({where:{id},select:{orderId:true}});
   if(!linked)throw new NotFoundException('Тестовый возврат не найден');
   await this.lock(tx,linked.orderId);
   const row=await tx.marketSandboxReturn.findUnique({where:{id},select:{state:true,quantity:true,revision:true,orderId:true,
    line:{select:{inventoryId:true}},order:{select:{warehouseId:true}}}});
   if(!row||row.revision!==input.revision)throw new ConflictException('Статус изменился. Обновите список.');
   if(await tx.marketProviderTestAttempt.count({where:{orderId:row.orderId}})) throw new ConflictException('Возврат по провайдеру нельзя провести как имитацию.');
   const action=returnTransition(row.state,input.action);
   const inventoryId=row.line.inventoryId;
   if(action.onHandDelta>0){
    const changed=await tx.marketInventory.updateMany({where:{id:inventoryId,warehouseId:row.order.warehouseId,
     onHand:{lte:1_000_000-row.quantity}},data:{onHand:{increment:row.quantity}}});
    if(!changed.count)throw new ConflictException('Не удалось вернуть остаток. Товар остался в карантине.');
   }
   if(action.movement){
    // Lock even for quarantine/scrap to keep ledger balances aligned with receiving.
    const counts=await tx.$queryRaw<{onHand:number;reserved:number}[]>`SELECT "onHand",reserved FROM "MarketInventory" WHERE id=${inventoryId} FOR UPDATE`;
    const stock=counts[0];if(!stock)throw new ConflictException('Остаток не найден.');
    await tx.marketStockMovement.create({data:{inventoryId,actorUserId:actor.sub,orderId:row.orderId,kind:action.movement,
     operationKey:id,reason:'Симуляция возврата · '+row.quantity+' шт.',onHandDelta:action.onHandDelta*row.quantity,
     quarantineDelta:action.state==='QUARANTINED'?row.quantity:-row.quantity,
     onHandAfter:stock.onHand,reservedAfter:stock.reserved}});
   }
   return tx.marketSandboxReturn.update({where:{id},data:{state:action.state,disposition:action.disposition,
    decisionReason:note||null,revision:{increment:1},
    resolvedAt:action.state==='TEST_REFUNDED'||action.state==='REJECTED'?new Date():null},select});
  });
 }
}
