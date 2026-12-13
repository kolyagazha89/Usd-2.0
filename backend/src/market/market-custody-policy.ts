import {ConflictException} from '@nestjs/common';

type Candidate={state:string;warehouseId:string;method:string|null;eventId:string|null;hasActiveLease:boolean;
 onlineIssued:boolean;lines:{quantity:number;issuedQuantity:number}[]};
type Scope={stageId:string;warehouseId:string};
export function custodyCanAllocate(order:Candidate,scope:Scope){
 return order.state==='TEST_PAID'&&order.warehouseId===scope.warehouseId&&order.method==='EVENT'&&
  order.eventId===scope.stageId&&!order.hasActiveLease&&!order.onlineIssued&&order.lines.length>0&&
  order.lines.every(line=>Number.isSafeInteger(line.quantity)&&line.quantity>0&&line.issuedQuantity===0);
}
export function custodyReleasePlan(allocated:string[],issued:string[],finalized:boolean){
 if(!finalized)throw new ConflictException('Дождитесь подписанного закрытия локальной смены.');
 const held=new Set(allocated),used=new Set(issued);
 if(held.size!==allocated.length||used.size!==issued.length||issued.some(id=>!held.has(id))){
  throw new ConflictException('Набор операций содержит заказы не из этого резерва.');
 }
 return {issued,release:allocated.filter(id=>!used.has(id))};
}
