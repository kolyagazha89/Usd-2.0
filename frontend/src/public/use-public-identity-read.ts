import {useCallback,useEffect,useState} from 'react';
import {apiReadPublicIdentity} from '../api';

type Snapshot<T>={key:string;epoch:number;revision:number;status:'ready'|'missing'|'failed';data?:T};

/** Public identity reads never display a previous route/account/revision while revalidating. */
export function usePublicIdentityRead<T extends {id:string}>(endpoint:string,accountId?:string|null,expectedCarId?:string){
 const key=JSON.stringify([endpoint,accountId??null,expectedCarId??null]);
 const [scope,setScope]=useState({key,epoch:0});
 // Render-time state adjustment ensures A→B→A cannot reuse A's old snapshot.
 if(scope.key!==key)setScope({key,epoch:scope.epoch+1});
 const {epoch}=scope;
 const [revision,setRevision]=useState(0),[snapshot,setSnapshot]=useState<Snapshot<T>>();
 const refresh=useCallback(()=>setRevision(old=>old+1),[]);
 useEffect(()=>{
  if(!endpoint)return;
  const controller=new AbortController();let alive=true;
  apiReadPublicIdentity<T|{data:T}>(endpoint,controller.signal).then(result=>{
   if(!alive)return;
   const data=(result&&'data' in result?result.data:result) as T;
   if(!data||typeof data.id!=='string'||!data.id.trim()||expectedCarId&&data.id!==expectedCarId)throw new Error('Invalid public identity');
   setSnapshot({key,epoch,revision,status:'ready',data});
  }).catch((error:unknown)=>{
   if(alive)setSnapshot({key,epoch,revision,status:(error as {status?:number})?.status===404?'missing':'failed'});
  });
  return()=>{alive=false;controller.abort()};
 },[endpoint,key,epoch,revision,expectedCarId]);
 useEffect(()=>{
  if(!endpoint)return;
  const foreground=()=>{if(document.visibilityState==='visible')refresh()};
  const restored=(event:PageTransitionEvent)=>{if(event.persisted)refresh()};
  window.addEventListener('focus',foreground);
  document.addEventListener('visibilitychange',foreground);
  window.addEventListener('pageshow',restored);
  window.addEventListener('usd:participant-publication-changed',refresh);
  return()=>{window.removeEventListener('focus',foreground);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('pageshow',restored);window.removeEventListener('usd:participant-publication-changed',refresh)};
 },[endpoint,refresh]);
 const current=scope.key===key&&snapshot?.key===key&&snapshot.epoch===epoch&&snapshot.revision===revision?snapshot:undefined;
 return {data:current?.data??null,loading:!!endpoint&&!current,failed:current?.status==='failed',missing:current?.status==='missing',refresh};
}
