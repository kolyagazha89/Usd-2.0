import {BadRequestException} from '@nestjs/common';

type Sources={state:string;method:string|null;shipment:string|null;localHold:boolean;issued:boolean;
 lines:{quantity:number;issuedQuantity:number}[]};
export function orderBoardProgress(row:Sources){
 const totals=row.lines.reduce((a,line)=>({handed:a.handed+line.issuedQuantity,total:a.total+line.quantity}),{handed:0,total:0});
 // Delivery and issue are independently projected; payment is not inferred
 // from a stock transaction or a customer's message.
 const status=row.state!=='TEST_PAID'?'NOT_READY':
  row.localHold?'AT_TERMINAL':
  row.method==='COURIER'?(row.shipment==='DELIVERED'?'DELIVERED':row.shipment==='SENT'?'SENT':row.shipment==='PACKED'?'PACKED':'AWAITING_PACK'):
  row.issued?'ISSUED':totals.handed>0?'PARTIAL':
  row.method==='EVENT'||row.method==='PICKUP'?'AT_POINT':'NO_PLAN';
 return {status,...totals};
}
export function orderBoardPrefix(query:string|undefined){
 const text=(query??'').trim().toLowerCase();
 if(text&&!/^[a-z0-9-]{4,36}$/.test(text))throw new BadRequestException('Укажите минимум четыре символа номера заказа.');
 return text;
}
export function returnBoardTotals(states:(string|{state:string;count:number})[]){
 let pending=0,posted=0,denied=0;
 for(const row of states){
  const state=typeof row==='string'?row:row.state,count=typeof row==='string'?1:row.count;
  if(state==='REQUESTED'||state==='QUARANTINED')pending+=count;
  else if(state==='TEST_REFUNDED')posted+=count;
  else if(state==='REJECTED')denied+=count;
 }
 return {pending,posted,denied};
}
