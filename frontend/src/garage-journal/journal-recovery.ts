import type {ArticleBlock} from './journal-api';
import {ARTICLE_BLOCK_LIMIT} from './journal-editing';

export type JournalSnapshot={
 recoveryId:string;
 requestKey:string;
 editRevision?:string;
 title:string;
 blocks:ArticleBlock[];
 article?:{id:string;version:number};
 reselectPhotos:boolean;
 // Kept with the same account/car scoped draft. No file bytes or paths are stored.
 pendingPhotoGap?:{at:number;names:string[];sizes?:(number|null)[]};
 origin?:'new';
 savedAt:number;
};
const DAY_MS=86_400_000;
// Even the largest editable list can expand sixfold per UTF-16 code unit
// when JSON escapes control characters. Keep the read/write bound identical.
const MAX_SNAPSHOT_LENGTH=720*1024;
const PREFIX='usd-journal-draft-v1:';
export function journalRecoveryKey(accountId:string|undefined,carId:string){
 return accountId?PREFIX+encodeURIComponent(accountId)+':'+encodeURIComponent(carId):'';
}
function storage(persistent:boolean){
 return persistent?window.localStorage:window.sessionStorage;
}
function isString(value:unknown,max:number):value is string{return typeof value==='string'&&value.length<=max}
const isId=(value:unknown)=>typeof value==='string'&&/^[a-z0-9._-]{1,250}$/i.test(value);
function isBlock(value:unknown):value is ArticleBlock{
 if(!value||typeof value!=='object')return false;
 const row=value as Record<string,unknown>;
 switch(row.kind){
 case 'paragraph':return isString(row.text,2500);
 case 'heading':return isString(row.text,120);
 case 'quote':return isString(row.text,1000);
 case 'link':return isString(row.text,140)&&isString(row.href,1000);
 case 'image':return (row.cover===undefined||row.cover===true)&&isId(row.assetId)&&isString(row.alt,180)&&isString(row.caption,240);
 case 'list':return Array.isArray(row.items)&&row.items.length<=12&&row.items.every(item=>isString(item,240));
 default:return false;
 }
}
function parse(raw:string|null):JournalSnapshot|null{
 if(!raw||raw.length>MAX_SNAPSHOT_LENGTH)return null;
 const row=JSON.parse(raw);
 if(!row||!isId(row.recoveryId)||!isId(row.requestKey)||!isString(row.title,120)||!Array.isArray(row.blocks)||row.blocks.length>ARTICLE_BLOCK_LIMIT||
  !row.blocks.every(isBlock)||(row.editRevision!==undefined&&!isId(row.editRevision))||(row.origin!==undefined&&row.origin!=='new')||typeof row.reselectPhotos!=='boolean'||!Number.isFinite(row.savedAt)||Date.now()-row.savedAt>7*DAY_MS||
  (row.article&&(!isId(row.article.id)||!Number.isSafeInteger(row.article.version))))return null;
 // Treat unknown/older metadata as a legacy "reselect" flag, not as a reason to discard the manuscript.
 const gap=row.pendingPhotoGap;
 if(gap&&(!Number.isInteger(gap.at)||gap.at<0||gap.at>row.blocks.length||!Array.isArray(gap.names)||gap.names.length===0||gap.names.length>8||
  gap.names.length+row.blocks.length>ARTICLE_BLOCK_LIMIT||!gap.names.every((name:unknown)=>isString(name,512)&&name.length>0)))delete row.pendingPhotoGap;
 if(row.pendingPhotoGap&&gap.sizes&&(!Array.isArray(gap.sizes)||gap.sizes.length!==gap.names.length||!gap.sizes.every((n:unknown)=>n===null||typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)))delete gap.sizes;
 return row as JournalSnapshot;
}
function read(key:string,keepOnDevice:boolean){
 try{
  const area=storage(keepOnDevice),raw=area.getItem(key),snapshot=parse(raw);
  if(raw&&!snapshot)area.removeItem(key);
  return snapshot;
 }catch{return null}
}
function latest(key:string,persistent:boolean,accept:(candidate:JournalSnapshot)=>boolean){
 try{
  const area=storage(persistent),prefix=key+':',keys=Array.from({length:area.length},(_,index)=>area.key(index));
  let found:JournalSnapshot|null=null;
  for(const name of keys){
   if(!name?.startsWith(prefix))continue;
   const candidate=read(name,persistent);
   if(candidate&&accept(candidate)&&(!found||candidate.savedAt>found.savedAt))found=candidate;
  }
  return found;
 }catch{return null}
}
function snapshotKey(key:string,recoveryId:string){return key+':'+encodeURIComponent(recoveryId)}
export function readJournalRecovery(key:string,forWriter?:{entryId:string}){
 if(!key)return null;
 const accept=(candidate:JournalSnapshot)=>!forWriter||(forWriter.entryId?candidate.article?.id===forWriter.entryId:
  candidate.origin==='new'||!candidate.article);
 const tab=latest(key,false,accept),device=latest(key,true,accept);
 if(device&&(!tab||device.savedAt>=tab.savedAt))return {snapshot:device,keepOnDevice:true};
 return tab?{snapshot:tab,keepOnDevice:false}:null;
}
export function clearJournalRecovery(key:string,recoveryId:string,own?:{editRevision?:string;savedAt?:number}){
 if(!key)return;
 for(const persistent of [false,true]){
  try{
   const name=snapshotKey(key,recoveryId);
   if(own){
    const current=read(name,persistent);
    if(!current||current.editRevision!==own.editRevision||(own.savedAt!==undefined&&current.savedAt!==own.savedAt))continue;
   }
   storage(persistent).removeItem(name);
  }
  catch{/* Storage is optional; the server draft remains available. */}
 }
}
export function writeJournalRecoveryDetail(key:string,snapshot:JournalSnapshot,keepOnDevice:boolean):'tab'|'device'|false{
 if(!key)return false;
 const name=snapshotKey(key,snapshot.recoveryId),value=JSON.stringify(snapshot);
 if(value.length>MAX_SNAPSHOT_LENGTH)return false;
 let storedInTab=false;
 try{storage(false).setItem(name,value);storedInTab=true}
 catch{/* Only opt-in device storage may be used as a fallback. */}
 try{
  if(keepOnDevice){storage(true).setItem(name,value);return 'device'}
  if(storedInTab)storage(true).removeItem(name);
 }catch{/* A successful tab copy still protects refresh even if device storage failed. */}
 return storedInTab?'tab':false;
}
export function writeJournalRecovery(key:string,snapshot:JournalSnapshot,keepOnDevice:boolean){
 return Boolean(writeJournalRecoveryDetail(key,snapshot,keepOnDevice));
}
