import {useEffect,useState} from 'react';
import {apiReadWiki} from '../api';

/** Wiki draft and public reads never keep an older identity after route,
 * account, BFCache or retry change. */
export function useWikiRead<T>(path:string,scope='public'){
 const [revision,retry]=useState(0),key=JSON.stringify([path,scope,revision]);
 const [snapshot,setSnapshot]=useState<{key:string;data?:T;failed?:boolean;status?:number}>();
 useEffect(()=>{
  if(!path)return;
  let active=true;
  void apiReadWiki<T>(path).then(data=>{if(active)setSnapshot({key,data})},(error:{status?:number})=>{if(active)setSnapshot({key,failed:true,status:error?.status})});
  return()=>{active=false};
 },[key]);
 useEffect(()=>{
  if(!path)return;
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)retry(value=>value+1)};
  window.addEventListener('pageshow',restore);
  return()=>window.removeEventListener('pageshow',restore);
 },[path]);
 const current=snapshot?.key===key?snapshot:undefined;
 return {data:current?.data,loading:!!path&&!current,failed:current?.failed===true,status:current?.status,retry:()=>retry(value=>value+1)};
}
