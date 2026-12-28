import {useEffect,useState} from 'react';
import {apiGetFreshStudioSettings,apiGetFreshStudioCompactSettings,apiReadStudioCatalog} from '../api';
import {parseStudioCatalog,studioCatalogMode,studioCatalogRequest,studioCatalogRoute,type StudioCatalogMode,type StudioPublication} from './studio-catalog-model';
import {withoutHiddenStudios} from './studio-owner-visibility-model';
import type {PublicPartner} from '../public/partner-model';
type Snapshot={entry:string;data?:StudioPublication;failed?:boolean};

/** A newly entered route never inherits another reader's snapshot or fallback after a new API error. */
export function useStudioPublicReader(path:string,visibilityChange:number,mode:StudioCatalogMode,hideFloors:ReadonlyMap<string,number>){
 const [retryCount,advance]=useState(0);
 const entry=path?JSON.stringify([path,visibilityChange,retryCount,mode]):'',needed=Boolean(entry);
 const [snapshot,setSnapshot]=useState<Snapshot>({entry});
 if(snapshot.entry!==entry)setSnapshot({entry});
 useEffect(()=>{
  if(!entry||mode==='pending')return;
  let current=true;
  async function load(){
   let capability=mode;
   // Only a valid compact response without a marker permits the old reader.
   // If the bootstrap is unavailable, probe it once afresh, not the old full publisher.
   if(capability==='unknown'||capability==='invalid')capability=studioCatalogMode(await apiGetFreshStudioCompactSettings<unknown>());
   if(!current)return;
   let publication:StudioPublication|null;
   if(capability==='v1'){
    const route=studioCatalogRoute(path);if(!route)throw Error();
    publication=parseStudioCatalog(await apiReadStudioCatalog<unknown>(studioCatalogRequest(route)),route);
    if(!publication||withoutHiddenStudios(publication,hideFloors,true).partners.length!==publication.partners.length)throw Error();
   }else if(capability==='legacy'){
    const {settings}=await apiGetFreshStudioSettings<{settings?:{partners?:unknown;features?:{usdPro?:unknown}}}>();
    const enabled=settings?.features?.usdPro;
    if(!Array.isArray(settings?.partners)||typeof enabled!=='boolean')throw Error();
    publication={partners:settings.partners as PublicPartner[],enabled};
   }else throw Error();
   if(current)setSnapshot({entry,data:publication});
  }
  void load().catch(()=>{if(current)setSnapshot({entry,failed:true})});
  return()=>{current=false};
 },[entry]);
 useEffect(()=>{
  if(!needed)return;
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)advance(value=>value+1)};
  const foreground=()=>{if(document.visibilityState==='visible')advance(value=>value+1)};
  window.addEventListener('pageshow',restore);document.addEventListener('visibilitychange',foreground);window.addEventListener('usd:participant-publication-changed',foreground);
  return()=>{window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('usd:participant-publication-changed',foreground)};
 },[needed]);
 const current=snapshot.entry===entry?snapshot:undefined;
 return {needed,data:current?.data,pending:needed&&!current?.data&&!current?.failed,
  failed:needed&&current?.failed===true,retry:()=>advance(value=>value+1)};
}
