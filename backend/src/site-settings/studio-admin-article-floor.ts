import {ConflictException} from '@nestjs/common';
import {isDeepStrictEqual} from 'node:util';

const object=(value:unknown):Record<string,unknown>|null=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const worksOf=(value:unknown)=>object(object(value)?.studioProfile)?.works;
const protectedWorks=(works:unknown):works is unknown[]=>Array.isArray(works)&&works.some(work=>{
 const row=object(work);
 return row!==null&&(Object.hasOwn(row,'articleBlocks')||Object.hasOwn(row,'legacyKey'));
});
const conflict=()=>new ConflictException('Партнёрская карточка не меняет опубликованные статьи. Правьте работы в кабинете студии; для паузы скройте карточку.');
const withoutBlocks=(works:unknown[],omitKeys=false)=>works.map(work=>{
 const row=object(work);
 if(!row)return work;
 const {articleBlocks:_,articleFormat:_format,legacyKey,...legacy}=row;
 return omitKeys||legacyKey===undefined?legacy:{...legacy,legacyKey};
});

/**
 * Generic admin partners updates are for card metadata/visibility, not authored articles.
 * Accept a compatible round-trip (including older forms dropping only articleBlocks),
 * and preserve raw stored work JSON from the current transaction, not the incoming body.
 */
export function retainStudioArticlesInPartnerPatch(
 incoming:Record<string,unknown>[]|undefined,
 previous:Record<string,unknown>[],
):Record<string,unknown>[]|undefined{
 if(!Array.isArray(incoming))return incoming;
 const protectedRows=new Map<string,Record<string,unknown>>();
 for(const old of previous)if(typeof old?.id==='string'&&protectedWorks(worksOf(old)))protectedRows.set(old.id,old);
 const seen=new Set<string>();
 const result=incoming.map(raw=>{
  const row=object(raw);
  if(!row)return raw; // The existing partners validator reports malformed rows.
  const old=typeof row.id==='string'?protectedRows.get(row.id):undefined;
  const suppliedProfile=object(row.studioProfile),suppliedWorks=worksOf(row);
  if(!old){
   if(protectedWorks(suppliedWorks))throw conflict();
   return row;
  }
  seen.add(row.id as string);
  if(row.tier!=='STUDIO'||row.studioProfile!==undefined&&!suppliedProfile)throw conflict();
  const oldProfile=object(old.studioProfile)!;
  const oldWorks=oldProfile.works as unknown[];
  if(suppliedWorks!==undefined&&!isDeepStrictEqual(suppliedWorks,oldWorks)&&
   !isDeepStrictEqual(suppliedWorks,withoutBlocks(oldWorks))&&
   !isDeepStrictEqual(suppliedWorks,withoutBlocks(oldWorks,true)))throw conflict();
  return {...row,studioProfile:{...oldProfile,...suppliedProfile,works:oldWorks}};
 });
 if([...protectedRows.keys()].some(id=>!seen.has(id)))throw conflict();
 return result;
}
