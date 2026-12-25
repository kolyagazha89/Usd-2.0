import {dispositionEnabled,evidencedDispositionIds} from './provider-sandbox/return-disposition';
import {reviewEnabled} from './provider-sandbox/provider-return-review.service';
import {issuedRows,fullIssueBatches} from './provider-sandbox/post-issue-order';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage,requireMarketPilot} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {handoffEvidence,handoffPlan,providerHandoffAllowed} from './provider-sandbox/provider-test-handoff';
import {activeCancellationAdmin} from './market-paid-cancellation.service';
import {returnCredit,returnTransition} from './market-return-policy';
import type {MarketReturnDecisionDto,MarketReturnDto} from './market-return.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const evidence={...handoffEvidence,checkout:{select:{...handoffPlan,method:true}},offlineLocks:{where:{state:'HELD' as const},take:1,select:{batchId:true}},state:true} as const;
type Proof=Prisma.MarketOrderGetPayload<{select:typeof evidence}>;
function intake(o:Proof){return process.env.USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED==='true' && o.state==='TEST_PAID' && !o.offlineLocks.length && (o.checkout?.method==='PICKUP'||o.checkout?.method==='EVENT') && providerHandoffAllowed(o);}
function present<T extends {providerIntakeAttemptId:string|null}>(row:T){const {providerIntakeAttemptId,...rest}=row;return {...rest,providerIntake:!!providerIntakeAttemptId};}
const select={providerIntakeAttemptId:true,id:true,lineId:true,orderId:true,quantity:true,creditMinor:true,reason:true,state:true,disposition:true,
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
   ...evidence,sandboxReturns:{select:{...select,requestKey:true},orderBy:{createdAt:'desc'}},lines:{select:{id:true,title:true,variant:true,priceMinor:true,issuedQuantity:true}},
  }});
  if(!order)throw new NotFoundException('Тестовый заказ не найден');
  return {lines:order.lines,sandboxReturns:order.sandboxReturns.map(present),mode:!order.providerTestAttempt?'SIMULATION':intake(order)?'PROVIDER_INTAKE':'BLOCKED',simulation:true};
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
    if(existing.lineId===input.lineId&&existing.quantity===input.quantity&&existing.reason===reason)return present(existing);
    throw new ConflictException('Ключ попытки уже использован для другого запроса возврата.');
   }
   const order=await tx.marketOrder.findUniqueOrThrow({where:{id},select:evidence});
   const attempt=order.providerTestAttempt;
   if(attempt&&!intake(order))throw new ConflictException('Для этого заказа приём возврата недоступен. Деньги и остатки не менялись.');
   const line=await tx.marketOrderLine.findFirst({where:{id:input.lineId,orderId:id,order:{state:'TEST_PAID'}},
    select:{id:true,issuedQuantity:true,priceMinor:true,quantity:true,inventory:{select:{skuId:true,warehouseId:true}}}});
   if(!line)throw new NotFoundException('Позиция тестового заказа не найдена.');
   // Do not price a physical claim from a changed live catalogue or a modified order line.
   if(attempt){
    const proof=await tx.marketProviderTestAttempt.findUniqueOrThrow({where:{id:attempt.id},select:{quote:true}});
    const quote=proof.quote as {orderId?:string;warehouseId?:string;lines?:{skuId?:string;qty?:number;unitMinor?:number}[]}|null;
    const matches=Array.isArray(quote?.lines)?quote.lines.filter(x=>x?.skuId===line.inventory.skuId):[];
    if(quote?.orderId!==id||quote.warehouseId!==line.inventory.warehouseId||matches.length!==1||
     matches[0].qty!==line.quantity||matches[0].unitMinor!==line.priceMinor||line.issuedQuantity>line.quantity)
     throw new ConflictException('Позиция не совпадает с подтверждённым составом заказа. Возврат не создан.');
   }
   const claimed=await tx.marketSandboxReturn.aggregate({where:{lineId:line.id,state:{not:'REJECTED'}},_sum:{quantity:true}});
   const creditMinor=returnCredit(line.issuedQuantity,claimed._sum.quantity??0,input.quantity,line.priceMinor);
   return present(await tx.marketSandboxReturn.create({data:{...request,lineId:line.id,quantity:input.quantity,creditMinor,reason,providerIntakeAttemptId:attempt?.id},select}));
  });
 }
 async queue(actor:Actor,state?:string,page?:string,orderId?:string){
  admin(actor);const at=marketPage(page),limit=12;
  if(state!==undefined&&!['REQUESTED','QUARANTINED','TEST_REFUNDED','REJECTED'].includes(state)){
   throw new BadRequestException('Неизвестный статус возврата.');
  }
  const key=(state??'REQUESTED') as 'REQUESTED'|'QUARANTINED'|'TEST_REFUNDED'|'REJECTED';
  const showFinance=reviewEnabled();
  const rows=await this.db.marketSandboxReturn.findMany({where:{
   ...(orderId===undefined?{}:{orderId:marketKey(orderId)}),
   ...(orderId!==undefined&&state===undefined?{}:{state:key})},select:{...select,...(showFinance?{fiscalEvidence:{select:{createdAt:true}}}:{}),order:{select:{...evidence,...(showFinance?issuedRows:{})}}},
   orderBy:[{updatedAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit});
  const ready=await evidencedDispositionIds(this.db,rows.slice(0,limit).filter(r=>!!r.fiscalEvidence).map(r=>r.id));
  return {items:rows.slice(0,limit).map(({order,fiscalEvidence,...row})=>{
   const issue=showFinance&&row.state==='QUARANTINED'&&row.providerIntakeAttemptId&&order.movements&&order.lines&&intake(order)
    ?fullIssueBatches({movements:order.movements,lines:order.lines}):null;
   return {...present(row),...(issue?.unambiguous&&ready.has(row.id)?{dispositionAvailable:true}:{}),...(issue?{financeReview:fiscalEvidence?'VERIFIED':issue.unambiguous?'AVAILABLE':'MANUAL',
    financeVerifiedAt:fiscalEvidence?.createdAt??null}:{}),intakeAvailable:!!row.providerIntakeAttemptId&&row.providerIntakeAttemptId===order.providerTestAttempt?.id&&intake(order)};
  }),hasMore:rows.length>limit&&at<99};
 }
 async decide(actor:Actor,id:string,input:MarketReturnDecisionDto){
  admin(actor);id=marketKey(id);
  const note=clean(input.reason??'',240);
  if(['REJECT','SCRAP'].includes(input.action)&&!note)throw new BadRequestException('Укажите причину решения.');
  return this.db.$transaction(async tx=>{
   const linked=await tx.marketSandboxReturn.findUnique({where:{id},select:{orderId:true}});
   if(!linked)throw new NotFoundException('Тестовый возврат не найден');
   await this.lock(tx,linked.orderId);
   const row=await tx.marketSandboxReturn.findUnique({where:{id},select:{providerIntakeAttemptId:true,state:true,quantity:true,revision:true,orderId:true,
    line:{select:{inventoryId:true}},order:{select:{...evidence,warehouseId:true}}}});
   if(!row||row.revision!==input.revision)throw new ConflictException('Статус изменился. Обновите список.');
   if(row.providerIntakeAttemptId||row.order.providerTestAttempt){
    await activeCancellationAdmin(tx,actor);
    if(row.providerIntakeAttemptId!==row.order.providerTestAttempt?.id||!intake(row.order))
     throw new ConflictException('Связь возврата с заказом не подтверждена.');
    if(input.action==='RESTOCK'||input.action==='SCRAP'){
     if(!dispositionEnabled())throw new ConflictException('Решение по товару недоступно.');
     await requireMarketPilot(tx);
     const order=await tx.marketOrder.findUniqueOrThrow({where:{id:row.orderId},select:issuedRows});
     if(!fullIssueBatches(order)?.unambiguous||!(await evidencedDispositionIds(tx,[id])).has(id))
      throw new ConflictException('Для решения по товару нужны приём в карантин и сверенный возврат денег. Остатки не менялись.');
    }
   }
   const action=returnTransition(row.state,input.action);
   if(row.providerIntakeAttemptId){
    await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_PROVIDER_INTAKE_'+input.action,entity:'MarketSandboxReturn',entityId:id,
     metadata:{quantity:row.quantity,revision:row.revision+1,transition:action.state}}});
   }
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
     operationKey:id,reason:(row.providerIntakeAttemptId?'Тестовый приём возврата ЮKassa · ':'Симуляция возврата · ')+row.quantity+' шт.',onHandDelta:action.onHandDelta*row.quantity,
     quarantineDelta:action.state==='QUARANTINED'?row.quantity:-row.quantity,
     onHandAfter:stock.onHand,reservedAfter:stock.reserved}});
   }
   return present(await tx.marketSandboxReturn.update({where:{id},data:{state:action.state,disposition:action.disposition,
    decisionReason:note||null,revision:{increment:1},
    resolvedAt:action.state==='TEST_REFUNDED'||action.state==='REJECTED'?new Date():null},select}));
  });
 }
}
