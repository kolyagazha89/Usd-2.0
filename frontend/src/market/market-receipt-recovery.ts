import type {ReceiptLine} from './market-receipt-document';

export type ReceiptIntent={requestKey:string;warehouseId:string;supplierId:string;batchCode:string;receivedOn:string;lines:ReceiptLine[]};
type RecordValue=Record<string,unknown>;
const record=(v:unknown):v is RecordValue=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_-]{1,128}$/i.test(v);
const v4=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const units=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export function validReceiptIntent(v:unknown):v is ReceiptIntent{
 if(!record(v)||Object.keys(v).length!==6||!v4(v.requestKey)||!id(v.warehouseId)||!id(v.supplierId)||
  typeof v.batchCode!=='string'||!/^[A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9_/-]{0,63}$/u.test(v.batchCode.toUpperCase())||
  typeof v.receivedOn!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v.receivedOn)||
  !Array.isArray(v.lines)||!v.lines.length||v.lines.length>30)return false;
 const ms=Date.parse(v.receivedOn+'T00:00:00Z');
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==v.receivedOn)return false;
 const skus=new Set<string>();
 return v.lines.every(l=>{
  if(!record(l)||Object.keys(l).length!==3||!id(l.skuId)||skus.has(l.skuId)||!units(l.quantity,1,1_000_000)||!units(l.unitCostMinor,0,10_000_000))return false;
  skus.add(l.skuId);return true;
 });
}
export function decodePendingReceipt(raw:string|null):ReceiptIntent|null|'invalid'{
 if(raw===null)return null;
 try{if(raw.length>24_000)return 'invalid';const parsed:unknown=JSON.parse(raw);return validReceiptIntent(parsed)?parsed:'invalid'}catch{return 'invalid'}
}
export function matchesReceipt(intent:ReceiptIntent,result:unknown):boolean{
 if(!record(result)||!id(result.id)||result.batchCode!==intent.batchCode.toUpperCase()||result.receivedOn!==intent.receivedOn||
  result.warehouseId!==intent.warehouseId||result.supplierId!==intent.supplierId||result.currency!=='RUB'||
  result.totalQuantity!==intent.lines.reduce((a,l)=>a+l.quantity,0)||
  result.totalCostMinor!==String(intent.lines.reduce((a,l)=>a+l.quantity*l.unitCostMinor,0))||
  result.lineCount!==intent.lines.length||!Array.isArray(result.lines)||result.lines.length!==intent.lines.length)return false;
 const missing=new Map(intent.lines.map(l=>[l.skuId,l])),lots=new Set<string>();
 return result.lines.every(l=>{
  if(!record(l)||!id(l.lotId)||lots.has(l.lotId)||!id(l.skuId))return false;
  const expected=missing.get(l.skuId);
  if(!expected||expected.quantity!==l.quantity||expected.unitCostMinor!==l.unitCostMinor)return false;
  lots.add(l.lotId);missing.delete(l.skuId);return true;
 });
}
export function lookupOutcome(intent:ReceiptIntent,result:unknown):'posted'|'absent'|'unknown'{
 if(!record(result)||result.requestKey!==intent.requestKey)return 'unknown';
 return result.document===null?'absent':matchesReceipt(intent,result.document)?'posted':'unknown';
}

export function verifiedReceiptRejection(intent:ReceiptIntent,error:unknown):string|null{
 if(!record(error)||![404,409].includes(Number(error.status))||!record(error.responseBody))return null;
 const body=error.responseBody;
 return body.code==='MARKET_RECEIPT_REJECTED'&&body.requestKey===intent.requestKey&&typeof body.message==='string'&&body.message.length>0&&body.message.length<=300?body.message:null;
}
