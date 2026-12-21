import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

// A readable namespace, not identity. Two products with the same prefix share the allocator.
export function articlePrefix(productId:string){
 return 'USD-'+(productId.replace(/[^A-Z0-9]/gi,'').slice(0,8).toUpperCase()||'ITEM')+'-';
}
export function articleSequence(prefix:string,rows:readonly {code:string}[]){
 let last=0;
 const used=new Set<number>();
 for(const {code} of rows){
  if(!code.startsWith(prefix))continue;
  const suffix=code.slice(prefix.length);
  if(/^\d{3,6}$/.test(suffix)){used.add(Number(suffix));last=Math.max(last,Number(suffix))}
 }
 return ()=>{
  if(last>=999999)last=0;
  while(used.has(last+1))last++;
  if(last>=999999)throw new ConflictException('Серия артикулов заполнена. Укажите свой артикул.');
  used.add(++last);
  return prefix+String(last).padStart(3,'0');
 };
}
export async function lockArticlePrefix(tx:Prisma.TransactionClient,productId:string){
 const key='usd-market-auto-article:'+articlePrefix(productId);
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
