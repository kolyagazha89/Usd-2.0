import {BadRequestException,ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

export type SkuAttributes={color:string;size:string};
type StoredAttributes={color?:string|null;size?:string|null};

function attribute(value:unknown, limit:number, label:string){
 if(typeof value!=='string'||value.trim().length===0||value.trim().length>limit||/[\p{Cc}\p{Cf}]/u.test(value)){
  throw new BadRequestException('Укажите '+label+' длиной до '+limit+' символов.');
 }
 return value.trim();
}
export function skuColorLabel(color:unknown){return attribute(color,54,'цвет');}
export function skuAttributeChange(color:unknown,size:unknown):SkuAttributes|{color:null;size:null}|undefined{
 if(color===undefined&&size===undefined)return undefined;
 if(color===null&&size===null)return {color:null,size:null};
 if(color==null||size==null)throw new BadRequestException('Укажите цвет и размер вместе или очистите оба поля.');
 return {color:skuColorLabel(color),size:attribute(size,32,'размер')};
}
export function normalizedSkuOption(value:string){return value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');}
export function skuAttributeKey(color:string,size:string){return JSON.stringify([normalizedSkuOption(color),normalizedSkuOption(size)]);}
export async function assertUniqueSkuAttributes(tx:Prisma.TransactionClient,productId:string,attrs:SkuAttributes|{color:null;size:null}|undefined,excludeId?:string){
 if(!attrs?.color)return;
 const key=skuAttributeKey(attrs.color,attrs.size);
 const rows=await tx.marketSku.findMany({where:{productId,...(excludeId?{id:{not:excludeId}}:{}),color:{not:null},size:{not:null}},
  select:{color:true,size:true}});
 if(rows.some(row=>row.color&&row.size&&skuAttributeKey(row.color,row.size)===key)){
  throw new ConflictException('У этого товара уже есть вариант с таким цветом и размером.');
 }
}

export function frozenSkuVariant(sku:StoredAttributes&{variant:string}){
 return sku.color&&sku.size?sku.color+' · '+sku.size:sku.variant;
}
export function expectedSkuAttributes(items:unknown){
 const result=new Map<string,SkuAttributes>();
 // normalizeMarketBasket checks the array and each skuId before this is read.
 for(const row of items as {skuId:string;expectedColor?:unknown;expectedSize?:unknown}[]){
  const {expectedColor,expectedSize}=row;
  const attrs=skuAttributeChange(expectedColor,expectedSize);
  if(!attrs)continue;
  if(!attrs.color)throw new BadRequestException('Некорректный выбор цвета и размера. Обновите корзину.');
  const previous=result.get(row.skuId);
  if(previous&&(previous.color!==attrs.color||previous.size!==attrs.size)){
   throw new BadRequestException('У одного артикула указаны разные цвет и размер. Обновите корзину.');
  }
  result.set(row.skuId,attrs);
 }
 return result;
}
export function assertExpectedSkuAttributes(actual:StoredAttributes|undefined,expected:SkuAttributes){
 if(actual?.color!==expected.color||actual?.size!==expected.size){
  throw new ConflictException({statusCode:409,code:'MARKET_SKU_ATTRIBUTES_CHANGED',
   message:'Цвет или размер товара изменился. Удалите этот вариант из корзины и выберите нужный заново.'});
 }
}
