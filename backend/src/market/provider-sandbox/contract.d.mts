export type Quote={orderId:string;warehouseId:string;version:number;expiresAt:number;totalMinor:number;currency:'RUB';lines:{skuId:string;qty:number;unitMinor:number}[];feeMinor:number};
export type Wire={method:string;path:string;headers?:Record<string,string>; body?:Record<string,unknown>};
export function snapshot(order:unknown,plan:unknown):Quote;
export function requestFor(op:{key:string;kind:'payment'|'refund'},quote:Quote,paymentId?:string):Wire;
export function verifyRead(op:{key:string;kind:'payment'|'refund';provider_id:string},quote:Quote,shopId:string,object:unknown,paymentId?:string):'PENDING'|'SUCCEEDED'|'CANCELED';
export function providerId(val:unknown):string;
