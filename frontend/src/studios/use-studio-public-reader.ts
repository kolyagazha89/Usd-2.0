import {useEffect,useState} from 'react';
import {apiGetFreshStudioSettings} from '../api';

type StudioPublication={partners:unknown[];enabled:boolean};
type Snapshot={entry:string;data?:StudioPublication;failed?:boolean};

/** A newly entered public studio route must not inherit another reader's snapshot. */
export function useStudioPublicReader(path:string,visibilityChange:number){
 const [retryCount,advance]=useState(0);
 const entry=path?JSON.stringify([path,visibilityChange,retryCount]):'',needed=Boolean(entry);
 const [snapshot,setSnapshot]=useState<Snapshot>({entry});
 // Invalidate before render, including A → B → A and browser Back. An old
 // result is never usable while the newly entered route awaits authority.
 if(snapshot.entry!==entry)setSnapshot({entry});
 useEffect(()=>{
  if(!entry)return;
  let current=true;
  void apiGetFreshStudioSettings<{settings?:{partners?:unknown;features?:{usdPro?:unknown}}}>().then(({settings})=>{
   if(!current)return;
   const enabled=settings?.features?.usdPro;
   // The fresh response alone authorizes publication. An omitted or malformed
   // gate must not inherit the earlier shared site-settings snapshot.
   if(!Array.isArray(settings?.partners)||typeof enabled!=='boolean'){setSnapshot({entry,failed:true});return;}
   setSnapshot({entry,data:{partners:settings.partners,enabled}});
  }).catch(()=>{if(current)setSnapshot({entry,failed:true})});
  return()=>{current=false};
 },[entry]);
 useEffect(()=>{
  if(!needed)return;
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)advance(value=>value+1)};
  window.addEventListener('pageshow',restore);
  return()=>window.removeEventListener('pageshow',restore);
 },[needed]);
 const current=snapshot.entry===entry?snapshot:undefined;
 return {needed,data:current?.data,pending:needed&&!current?.data&&!current?.failed,
  failed:needed&&current?.failed===true,retry:()=>advance(value=>value+1)};
}
