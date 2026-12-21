import {randomUUID} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {MarketIssueDto} from './market-issue.dto';
import {chooseIssueQuantities} from './market-issue-policy';

type IssueOrder={id:string;warehouseId:string;lines:{
 id:string;inventoryId:string;quantity:number;issuedQuantity:number;inventory:{skuId:string};
}[]};

/** Shared ledger write. Call only after order lock and method-specific authorization, inside the caller transaction. */
export async function postMarketIssueStock(tx:Prisma.TransactionClient,actorId:string,order:IssueOrder,
 items:MarketIssueDto['items'],byUsdId=false){
 const scope=chooseIssueQuantities(order.lines,items);
 const operationKey=randomUUID(),id=order.id;
 const sorted=scope.selected.sort((a,b)=>a.inventory.skuId<b.inventory.skuId?-1:a.inventory.skuId>b.inventory.skuId?1:0);
 for(const line of sorted){
  const quantity=line.selectedQuantity;
  const changed=await tx.marketInventory.updateMany({
   where:{id:line.inventoryId,warehouseId:order.warehouseId,onHand:{gte:quantity},reserved:{gte:quantity}},
   data:{onHand:{decrement:quantity},reserved:{decrement:quantity}},
  });
  if(changed.count!==1)throw new ConflictException('Остаток не совпадает. Выдача не проводилась.');
  const after=await tx.marketInventory.findUniqueOrThrow({where:{id:line.inventoryId},select:{onHand:true,reserved:true}});
  await tx.marketOrderLine.update({where:{id:line.id},data:{issuedQuantity:{increment:quantity}}});
  await tx.marketStockMovement.create({data:{inventoryId:line.inventoryId,orderId:id,actorUserId:actorId,kind:'ISSUE',operationKey,
   reason:(scope.complete?'Тестовая выдача заказа':'Частичная тестовая выдача')+(byUsdId?' по USD ID':''),
   onHandDelta:-quantity,reservedDelta:-quantity,onHandAfter:after.onHand,reservedAfter:after.reserved}});
 }
 return {complete:scope.complete,operationKey};
}
