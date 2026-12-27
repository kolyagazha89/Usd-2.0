import {ConflictException} from '@nestjs/common';
import type {LivePaymentIntent} from './provider-live/yookassa-live';

const MAX_MINOR=100_100_000;
type Choice={lineId:string;quantity:number};
type OriginalLine={id:string;inventory:{skuId:string};quantity:number;priceMinor:number;subtotalMinor:number};
const ref=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const qty=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=999;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=MAX_MINOR;
const invalid=()=>new ConflictException('Состав частичной выдачи или снимок предоплаты требует сверки.');

/** Internal allocation of the already paid, ordinary goods. No receipt payload,
 * no external references, no request key, no issuance authorization. This is
 * deliberately not usable as a LiveFiscalOperation. Caller must revalidate
 * the local payment, custody, account/claim and warehouse under locks. */
export function partialIssueAllocation(snapshot:LivePaymentIntent,original:readonly OriginalLine[],chosen:readonly Choice[]){
 if(snapshot.currency!=='RUB'||snapshot.feeMinor!==0||snapshot.receiving.method==='COURIER'||
  !money(snapshot.totalMinor)||snapshot.goodsMinor!==snapshot.totalMinor||
  original.length===0||original.length>80||snapshot.lines.length!==original.length||
  chosen.length===0||chosen.length>original.length)throw invalid();
 const selections=new Map<string,number>();
 for(const row of chosen){if(!ref(row.lineId)||!qty(row.quantity)||selections.has(row.lineId))throw invalid();selections.set(row.lineId,row.quantity);}
 const fiscal=new Map(snapshot.lines.map(row=>[row.skuId,row]));
 if(fiscal.size!==original.length)throw invalid();
 const ids=new Set<string>(),skus=new Set<string>();
 let full=0,allocated=0,remaining=0;
 const lines=[...original].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>{
  const sku=row.inventory.skuId,paid=fiscal.get(sku),selected=selections.get(row.id)??0;
  if(!ref(row.id)||!ref(sku)||ids.has(row.id)||skus.has(sku)||!qty(row.quantity)||!money(row.priceMinor)||
   row.subtotalMinor!==row.quantity*row.priceMinor||!money(row.subtotalMinor)||selected>row.quantity||
   !paid||paid.kind!=='PRODUCT'||paid.paymentSubject!=='commodity'||paid.marking!=='NOT_REQUIRED'||
   paid.quantity!==row.quantity||paid.unitMinor!==row.priceMinor||!Number.isSafeInteger(paid.vatCode)||paid.vatCode<1||paid.vatCode>12)
   throw invalid();
  ids.add(row.id);skus.add(sku);
  const proposedAmountMinor=selected*row.priceMinor,retainedAmountMinor=(row.quantity-selected)*row.priceMinor;
  full+=row.subtotalMinor;allocated+=proposedAmountMinor;remaining+=retainedAmountMinor;
  return {lineId:row.id,originalQuantity:row.quantity,proposedQuantity:selected,remainingQuantity:row.quantity-selected,
   unitMinor:row.priceMinor,vatCode:paid.vatCode,proposedAmountMinor,remainingAmountMinor:retainedAmountMinor};
 });
 if([...selections.keys()].some(id=>!ids.has(id))||full!==snapshot.totalMinor||!money(allocated)||!money(remaining)||allocated+remaining!==full)
  throw invalid(); // Not an empty or full package, never a partial amount derived from client price.
 return {currency:'RUB' as const,paidTotalMinor:full,proposedPackageMinor:allocated,remainingPrepaymentMinor:remaining,lines};
}
