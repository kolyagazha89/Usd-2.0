import {createHash,randomUUID} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {isDeepStrictEqual} from 'node:util';
import {asStudioObject} from './studio-photo-registry';
import {readStudioWorks,studioWorkAlias} from './studio-profile';

type Work=NonNullable<ReturnType<typeof readStudioWorks>>[number];
const hasBlocks=(value:unknown)=>Object.hasOwn(asStudioObject(value),'articleBlocks');
const withoutBlocks=(value:Work,omitId=false)=>{
 const {articleBlocks:_,articleFormat:_format,id,...fallback}=value;
 return omitId||!id?fallback:{id,...fallback};
};
const conflict=()=>new ConflictException('Новый редактор пока выключен. Сохраните изменения этой статьи отдельно; опубликованная версия не изменена.');

// Temporary UUID for a pre-UUID gallery. The owner form already echoes IDs;
// a rename, new URL and replacement of every picture can happen in one save.
export function cabinetWorkId(work:Work,index:number){
 if(work.id)return work.id;
 const h=createHash('sha256').update(JSON.stringify(['studio-work',index,work])).digest('hex');
 return [h.slice(0,8),h.slice(8,12),'8'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-');
}

function previousIndex(work:Work,before:Work[]){
 const exact=before.findIndex((old,i)=>cabinetWorkId(old,i)===work.id);
 if(exact>=0)return exact;
 // Already-open pre-upgrade tabs generated random IDs. A gallery URL and
 // photo IDs are unique per portfolio. Never match by title or list order.
 const matches=before.flatMap((old,i)=>!old.id&&(old.url&&old.url===work.url||
  old.photos?.some(photo=>work.photos?.some(next=>next.id===photo.id)))?[i]:[]);
 if(matches.length>1)throw new ConflictException('Уточните, к какой работе относятся фотографии. Обновите кабинет.');
 return matches[0]??-1;
}

/** This reader floor never accepts a new, changed or removed structured article. */
export function retainStoredStudioWorks(stored:unknown,incoming:Work[],submitted:unknown[]){
 const raw=Array.isArray(stored)?stored:[];
 const before=readStudioWorks(raw);
 const protectedIndexes=raw.flatMap((work,index)=>hasBlocks(work)?[index]:[]);
 if(protectedIndexes.length&&!before)throw conflict();
 const exact=new Map<number,Record<string,unknown>>();
 const storedIds=new Set(before?.flatMap(work=>work.id?[work.id]:[])??[]);
 for(const oldIndex of protectedIndexes){
  const old=before![oldIndex];
  const oldRaw=asStudioObject(raw[oldIndex]);
  const index=old.id?incoming.findIndex(work=>work.id===old.id):oldIndex;
  const proposed=incoming[index];
  if(!proposed||exact.has(index)||(!old.id&&proposed.id&&storedIds.has(proposed.id))||
   !isDeepStrictEqual(withoutBlocks(proposed,!old.id),withoutBlocks(old,!old.id)))throw conflict();
  if(hasBlocks(submitted[index])){
   const supplied=asStudioObject(submitted[index]).articleBlocks;
   if(!isDeepStrictEqual(supplied,oldRaw.articleBlocks)&&!isDeepStrictEqual(supplied,old.articleBlocks))throw conflict();
  }
  exact.set(index,oldRaw);
 }
 const forValidation:Work[]=[];
 const usedKeys=new Set<string>();
 const works=incoming.map((work,index)=>{
  if(exact.has(index))return exact.get(index)!;
  if(hasBlocks(submitted[index]))throw conflict();
  const oldIndex=previousIndex(work,before??[]);
  const previous=before?.[oldIndex];
  const oldRaw=asStudioObject(raw[oldIndex]);
  const legacyKey=previous?studioWorkAlias(oldRaw,previous.id,oldIndex):undefined;
  // Only the stored snapshot may bind an existing project-N. The incoming
  // parser deliberately drops this private field, even when the form echoes it.
  if(typeof legacyKey==='string'){
   if(usedKeys.has(legacyKey)||hasBlocks(oldRaw))throw conflict();
   usedKeys.add(legacyKey);
   if(previous&&oldIndex===index&&isDeepStrictEqual(withoutBlocks(work,true),withoutBlocks(previous,true)))return oldRaw;
  }
  forValidation.push(work);
  return {...work,id:work.id??randomUUID(),...(typeof legacyKey==='string'?{legacyKey}:{})};
 });
 return {works,forValidation};
}
