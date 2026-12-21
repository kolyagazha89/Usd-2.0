import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {Prisma} from '../generated/prisma/client';
import {articlePrefix,articleSequence} from './market-auto-article';
import type {MarketSizeRunDto} from './market.dto';
import {skuAttributeKey,skuColorLabel} from './market-sku-attributes';
import {marketCurrency,maxUnitPriceMinor} from './market-stock-policy';

function sizeRunRows(input:MarketSizeRunDto){
 const {prefix,sizes,priceMinor}=input;
 const color=skuColorLabel(input.color).replace(/ +/g,' ');
 if(prefix!==undefined&&(typeof prefix!=='string'||!/^[A-Z0-9][A-Z0-9_-]{0,47}$/.test(prefix))){
  throw new BadRequestException('Проверьте префикс артикула.');
 }
 if(!Array.isArray(sizes)||sizes.length<1||sizes.length>12||new Set(sizes).size!==sizes.length||
    sizes.some(size=>typeof size!=='string'||!/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(size))){
  throw new BadRequestException('Укажите от 1 до 12 разных размеров, например S, M, L.');
 }
 if(!Number.isSafeInteger(priceMinor)||priceMinor<1||priceMinor>maxUnitPriceMinor){
  throw new BadRequestException('Проверьте цену в копейках.');
 }
 return sizes.map(size=>({code:prefix?prefix+'-'+size:'',variant:color+' · '+size,color,size,priceMinor}));
}

// Append only. Never infer a pair from a legacy display label, never update inventory or existing SKUs.
export async function planSizeRun(tx:Prisma.TransactionClient,productId:string,input:MarketSizeRunDto){
 const rows=sizeRunRows(input);
 const product=await tx.marketProduct.findUnique({where:{id:productId},select:{id:true,updatedAt:true}});
 if(!product)throw new NotFoundException('Товар недоступен');
 const automatic=input.prefix===undefined,prefix=articlePrefix(productId);
 const existing=await tx.marketSku.findMany({
  where:{OR:[{productId},automatic?{code:{startsWith:prefix}}:{code:{in:rows.map(row=>row.code)}}]},
  select:{id:true,productId:true,code:true,color:true,size:true,priceMinor:true,currency:true,isActive:true,updatedAt:true},
  orderBy:{code:'asc'},
 });
 const ours=existing.filter(sku=>sku.productId===productId);
 if(ours.some(sku=>sku.isActive&&(!sku.color||!sku.size))){
  throw new ConflictException('Сначала укажите цвет и размер у каждого активного варианта через «Изменить вариант».');
 }
 const next=articleSequence(prefix,existing);
 const items=rows.map(draft=>{
  let row=draft;
  const key=skuAttributeKey(row.color,row.size);
  const pair=ours.find(sku=>sku.color&&sku.size&&skuAttributeKey(sku.color,sku.size)===key);
  if(automatic)row={...row,code:pair?.code??next()};
  const code=existing.find(sku=>sku.code===row.code);
  if(!code&&!pair)return {row,action:'create' as const};
  if(code&&code===pair&&code.isActive&&code.priceMinor===row.priceMinor&&code.currency===marketCurrency){
   return {row,action:'same' as const};
  }
  const reason=pair?'Этот цвет и размер уже есть: '+pair.code+'. Используйте «Изменить вариант».':'Артикул занят. Укажите другой префикс.';
  return {row,action:'conflict' as const,reason};
 });
 const summary={create:items.filter(i=>i.action==='create').length,update:0};
 const revision=createHash('sha256').update(JSON.stringify({product,existing,rows:items.map(item=>item.row)})).digest('hex');
 return {items,summary,revision};
}
