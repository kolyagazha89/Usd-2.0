export const writeoffMaxLines=20;
export const writeoffMaxQuantity=1_000_000;
export type WriteoffSku={id:string;code:string;variant:string;title:string;available:number};
export type WriteoffDraftLine={sku:WriteoffSku;quantity:string};
export type WriteoffIntent={requestKey:string;warehouseId:string;reason:string;lines:{skuId:string;quantity:number}[]};
export type WriteoffReceipt={id:string;warehouseId:string;warehouseName:string;actorLabel:string;reason:string;createdAt:string;totalUnits:number;
 lines:{skuId:string;skuCode:string;title:string;variant:string;quantity:number;movementId:string;onHandAfter:number;reservedAfter:number}[]};
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_-]{1,128}$/i.test(v);
const v4=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const units=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const label=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max;
const validReason=(v:unknown):v is string=>label(v,240)&&v===v.trim()&&[...v].every(c=>{const code=c.codePointAt(0)!;return code>=32&&code!==127});
function validIntent(v:unknown):v is WriteoffIntent{
 if(!record(v)||Object.keys(v).length!==4||!v4(v.requestKey)||!id(v.warehouseId)||!validReason(v.reason)||
  !Array.isArray(v.lines)||v.lines.length<1||v.lines.length>writeoffMaxLines)return false;
 const seen=new Set<string>();
 return v.lines.every(l=>{
  if(!record(l)||Object.keys(l).length!==2||!id(l.skuId)||seen.has(l.skuId)||!units(l.quantity,1,writeoffMaxQuantity))return false;
  seen.add(l.skuId);return true;
 });
}
export function decodePendingWriteoff(raw:string|null):WriteoffIntent|null|'invalid'{
 if(raw===null)return null;
 try{if(raw.length>10_000)return 'invalid';const value:unknown=JSON.parse(raw);return validIntent(value)?value:'invalid'}catch{return 'invalid'}
}
export function writeoffDraft(warehouseId:string,reason:string,rows:WriteoffDraftLine[],requestKey:string):WriteoffIntent|null{
 if(rows.some(row=>!(/^[1-9]\d{0,6}$/u.test(row.quantity))||Number(row.quantity)>row.sku.available))return null;
 const candidate={requestKey,warehouseId,reason:reason.trim(),lines:rows.map(row=>({skuId:row.sku.id,quantity:Number(row.quantity)}))};
 return validIntent(candidate)?candidate:null;
}
export function matchesWriteoff(intent:WriteoffIntent,receipt:unknown):receipt is WriteoffReceipt{
 if(!record(receipt)||!id(receipt.id)||receipt.warehouseId!==intent.warehouseId||receipt.reason!==intent.reason||
  !label(receipt.warehouseName,120)||!label(receipt.actorLabel,120)||typeof receipt.createdAt!=='string'||!Number.isFinite(Date.parse(receipt.createdAt))||
  receipt.totalUnits!==intent.lines.reduce((a,l)=>a+l.quantity,0)||!Array.isArray(receipt.lines)||receipt.lines.length!==intent.lines.length)return false;
 const expected=new Map(intent.lines.map(l=>[l.skuId,l.quantity])),movements=new Set<string>();
 return receipt.lines.every(row=>{
  if(!record(row)||!id(row.skuId)||!expected.has(row.skuId)||expected.get(row.skuId)!==row.quantity||!id(row.movementId)||movements.has(row.movementId)||
   !label(row.skuCode,64)||!label(row.title,120)||!label(row.variant,100)||!units(row.onHandAfter,0,writeoffMaxQuantity)||!units(row.reservedAfter,0,row.onHandAfter))return false;
  expected.delete(row.skuId);movements.add(row.movementId);return true;
 });
}
export function lookupWriteoff(intent:WriteoffIntent,response:unknown):{state:'posted';document:WriteoffReceipt}|{state:'absent'|'unknown'}{
 if(!record(response)||response.requestKey!==intent.requestKey)return {state:'unknown'};
 if(response.document===null)return {state:'absent'};
 return matchesWriteoff(intent,response.document)?{state:'posted',document:response.document}:{state:'unknown'};
}
export function writeoffRejection(intent:WriteoffIntent,error:unknown):string|null{
 if(!record(error)||!record(error.responseBody))return null;
 const body=error.responseBody;
 if(body.requestKey!==intent.requestKey||!label(body.message,300))return null;
 if(error.status===409&&body.code==='MARKET_WRITEOFF_STOCK_UNAVAILABLE'&&intent.lines.some(x=>x.skuId===body.skuId))return body.message;
 if(error.status===404&&body.code==='MARKET_WRITEOFF_REFERENCE_UNAVAILABLE')return body.message;
 return null;
}
