import {useCallback,useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
export const judgeReadDenied=(error:unknown)=>[401,403,503].includes((error as {status?:number}|null)?.status??0);
type Status='loading'|'ready'|'denied'|'error';
type Snapshot<T>={ownerKey:string;status:Status;data:T|null};
/** Country/assignment-specific reads invalidate synchronously before BFCache,
 * on hide, and on session changes; old in-flight responses never commit. */
export function useCountryJudgeRead<T>(enabled:boolean,ownerKey:string,read:()=>Promise<T>,onClear?:()=>void){
 const [state,S]=useState<Snapshot<T>|null>(null),generation=useRef(0),live=useRef(false),invalidated=useRef(false),clearRef=useRef(onClear);
 clearRef.current=onClear;
 const clear=useCallback(()=>{
  generation.current++;clearRef.current?.();
  S({ownerKey,data:null,status:invalidated.current?'denied':'loading'});
 },[ownerKey]);
 const refresh=useCallback(async()=>{
  if(!enabled||!live.current||invalidated.current||document.visibilityState==='hidden')return;
  clear();const ticket=generation.current;
  try{const data=await read();if(live.current&&ticket===generation.current&&!invalidated.current)S({ownerKey,data,status:'ready'})}
  catch(error){if(live.current&&ticket===generation.current)S({ownerKey,data:null,status:judgeReadDenied(error)?'denied':'error'})}
 },[enabled,ownerKey,read,clear]);
 useEffect(()=>{
  live.current=true;invalidated.current=false;let restoring=false;
  const hide=()=>flushSync(clear);
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;hide()}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;hide();void refresh()}};
  const visibility=()=>{if(document.visibilityState==='hidden')hide();else if(!restoring)void refresh()};
  const expiry=()=>{invalidated.current=true;hide()};
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('usd:auth-context-changed',expiry);
  if(enabled)void refresh();else clear();
  return()=>{live.current=false;generation.current++;window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('usd:auth-context-changed',expiry)};
 },[enabled,ownerKey,refresh,clear]);
 return {data:enabled&&state?.ownerKey===ownerKey?state.data:null,status:enabled&&state?.ownerKey===ownerKey?state.status:enabled?'loading':'denied' as Status,refresh,
  ticket:()=>generation.current,isCurrent:(ticket:number)=>live.current&&!invalidated.current&&ticket===generation.current&&document.visibilityState!=='hidden',
  invalidate:()=>{invalidated.current=true;clear()},
 };
}
