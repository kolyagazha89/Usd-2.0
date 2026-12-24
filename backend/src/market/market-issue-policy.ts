import {ConflictException} from '@nestjs/common';
import {randomInt,scryptSync,timingSafeEqual} from 'node:crypto';

export const issueCodeDurationMs=15*60*1000;
export const issueMaxAttempts=5;
export const issuePinPattern=/^\d{10}$/;
export function generateIssuePin(){return String(randomInt(10_000_000_000)).padStart(10,'0')}
export function issuePinDigest(orderId:string,salt:string,pin:string){
 return scryptSync(pin,salt+':'+orderId,32).toString('hex');
}
export function issuePinMatches(digest:string,orderId:string,salt:string,pin:string){
 if(!issuePinPattern.test(pin)||!/^[0-9a-f]{64}$/.test(digest))return false;
 return timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(issuePinDigest(orderId,salt,pin),'hex'));
}
type Candidate={state:string;warehouseId:string;checkout:{warehouseId:string;eventId:string|null;method:string}|null};
export function issueEligibility(order:Candidate,stageId:string|null){
 const plan=order.checkout;
 return order.state==='TEST_PAID'&&plan?.warehouseId===order.warehouseId&&
  (plan.method==='PICKUP'&&plan.eventId===null||plan.method==='EVENT'&&!!stageId&&plan.eventId===stageId);
}

export function chooseIssueQuantities<T extends {id:string;quantity:number;issuedQuantity:number}>(lines:T[],input?:{lineId:string;quantity:number}[]){
 const left=lines.filter(line=>line.issuedQuantity<line.quantity);
 if(!left.length)throw new ConflictException('В заказе уже не осталось позиций для выдачи.');
 const remaining=new Map(left.map(line=>[line.id,line]));
 const requested=input??left.map(line=>({lineId:line.id,quantity:line.quantity-line.issuedQuantity}));
 if(!requested.length||requested.length>left.length)throw new ConflictException('Выберите позиции для выдачи.');
 const seen=new Set<string>();
 const selected=requested.map(({lineId,quantity})=>{
  const line=remaining.get(lineId);
  if(!line||seen.has(lineId)||!Number.isInteger(quantity)||quantity<1||quantity>line.quantity-line.issuedQuantity){
   throw new ConflictException('Позиции или количества изменились. Проверьте остаток заказа.');
  }
  seen.add(lineId);
  return {...line,selectedQuantity:quantity};
 });
 return {selected,complete:selected.length===left.length&&selected.every(line=>line.selectedQuantity+line.issuedQuantity===line.quantity)};
}
