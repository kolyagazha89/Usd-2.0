import type {Quote,Wire} from './contract.mjs';
export type TestConfig={shopId:string,key:string,vat:number,tax:number,email:string,returnOrigin?:string};
export function fiscalLines(quote:Quote,config:TestConfig):unknown[];
export function testShop(cfg:TestConfig,fetchImpl?:typeof fetch):{attest():Promise<void>;receiptEvidence(kind:'payment'|'refund',id:string,pid:string,q:Quote):Promise<{state:'AWAITING'|'REGISTERED'|'REVIEW';id:string|null}>;findRefund(paymentId:string,key:string):Promise<string|null>;findPayment(orderId:string,key:string,date:number):Promise<string|null>;exchange(req:Wire):Promise<{id?:string}>;forQuote(q:Quote):{exchange(r:Wire):Promise<{id?:string}>};receipts(kind:'payment'|'refund',id:string,pid:string,q:Quote):Promise<'AWAITING'|'REGISTERED'|'REVIEW'>};
export function confirmationLink(object:unknown):string|null;
