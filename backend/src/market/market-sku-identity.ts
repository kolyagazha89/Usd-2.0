import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {normalizedSkuOption} from './market-sku-attributes';

type Identity={variant:string;color?:string|null;size?:string|null};
const normalized=(value:string|null|undefined)=>value==null?null:normalizedSkuOption(value);

export function changesSkuIdentity(current:Identity,next:Identity){
 // Legacy CSV and older clients omit the structured attributes, rather than clearing them.
 return normalized(current.variant)!==normalized(next.variant)||
  (next.color!==undefined&&normalized(current.color)!==normalized(next.color))||
  (next.size!==undefined&&normalized(current.size)!==normalized(next.size));
}

export const skuIdentityLockedMessage=
 'Этот артикул уже использован в учёте. Цвет, размер и название варианта нельзя заменить. Создайте новый вариант с новым артикулом.';

export async function lockedSkuIdentities(db:Pick<Prisma.TransactionClient,'marketSku'>,ids:string[]){
 if(!ids.length)return new Set<string>();
 // Even a zero balance remains evidence: an order, journal entry or count
 // may still refer to that inventory card. Direct documents may also use
 // the same SKU, e.g. a transfer still in transit or a preorder.
 const used=await db.marketSku.findMany({where:{id:{in:ids},OR:[
  {inventory:{some:{}}},{receivingLots:{some:{}}},{transfers:{some:{}}},
  {transferDocumentLines:{some:{}}},{preorderOffer:{isNot:null}},
 ]},select:{id:true}});
 return new Set(used.map(sku=>sku.id));
}

export async function assertSkuIdentityEditable(tx:Prisma.TransactionClient,id:string,current:Identity,next:Identity){
 if(changesSkuIdentity(current,next)&&(await lockedSkuIdentities(tx,[id])).has(id)){
  throw new ConflictException({code:'MARKET_SKU_IDENTITY_LOCKED',message:skuIdentityLockedMessage});
 }
}
