import {useEffect,useState} from 'react';
import {apiReadWiki} from '../api';

/** Wiki draft and public reads never keep an older identity after route,
 * account, BFCache or retry change. */
export function useWikiRead<T>(path:string,scope='public'){
 const [revision,retry]=useState(0),routeKey=JSON.stringify([path,scope,revision]);
 // A→B→A before B settles must not resurrect the old public snapshot for A.
 // Record each committed identity transition, not just its URL string.
 const [identity,setIdentity]=useState({routeKey,generation:0});
 if(identity.routeKey!==routeKey)setIdentity({routeKey,generation:identity.generation+1});
 const key=JSON.stringify([routeKey,identity.generation]);
 const [snapshot,setSnapshot]=useState<{key:string;data?:T;failed?:boolean;status?:number}>();
 useEffect(()=>{
  if(!path)return;
  let active=true;
  void apiReadWiki<T>(path).then(data=>{if(active)setSnapshot({key,data})},(error:{status?:number})=>{if(active)setSnapshot({key,failed:true,status:error?.status})});
  return()=>{active=false};
 },[key]);
 useEffect(()=>{
  if(!path)return;
  const refresh=()=>retry(value=>value+1);
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)refresh()};
  const visible=()=>{if(document.visibilityState==='visible')refresh()};
  window.addEventListener('pageshow',restore);
  // Public identity may close in another tab. Do not retain old public reads
  // on return; private editing uses its existing draft/recovery lifecycle.
  const refreshOnReturn=path.startsWith('/wiki/public')||path.startsWith('/wiki/me?');
  if(refreshOnReturn){window.addEventListener('focus',refresh);window.addEventListener('usd:participant-publication-changed',refresh);document.addEventListener('visibilitychange',visible)}
  return()=>{window.removeEventListener('pageshow',restore);if(refreshOnReturn){window.removeEventListener('focus',refresh);window.removeEventListener('usd:participant-publication-changed',refresh);document.removeEventListener('visibilitychange',visible)}};
 },[path]);
 const current=identity.routeKey===routeKey&&snapshot?.key===key?snapshot:undefined;
 return {data:current?.data,loading:!!path&&!current,failed:current?.failed===true,status:current?.status,retry:()=>retry(value=>value+1)};
}
