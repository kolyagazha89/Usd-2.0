import {useEffect,useState} from 'react';
import {apiReadStudioCatalog} from '../api';
import {ownerPortfolioEndpoint,ownerPortfolioRequest,parseOwnerPortfolioPage,parseOwnerWork,type OwnerWorkDetail,type WorkMembership} from './studio-portfolio-protocol';
export type CanonicalWriterScope={revision:string;workRevision?:string;membership?:WorkMembership};
type Result={scope:CanonicalWriterScope;detail?:OwnerWorkDetail};
// Only invoked after an authenticated cabinet explicitly advertises protocol 2.
export function useOwnerPortfolioWork(studioId:string|undefined,target:string|undefined){
 const entry=studioId&&target?JSON.stringify([studioId,target]):'',[generation,retry]=useState(0),[snapshot,setSnapshot]=useState<{entry:string;generation:number;data?:Result;error?:boolean;missing?:boolean}>();
 useEffect(()=>{
  if(!entry||!studioId||!target)return;let alive=true;
  async function read(){
   if(target==='new'){const page=parseOwnerPortfolioPage(await apiReadStudioCatalog<unknown>(ownerPortfolioRequest(studioId!,'LISTED')),'LISTED');if(!page?.enabled||!page.revision)throw Error();return {scope:{revision:page.revision}};}
   const detail=parseOwnerWork(await apiReadStudioCatalog<unknown>(ownerPortfolioEndpoint(studioId!)+'/'+encodeURIComponent(target!)),target!);
   if(!detail)throw Error();return {scope:{revision:detail.revision,workRevision:detail.item.revision,membership:detail.item.membership},detail};
  }
  void read().then(data=>{if(alive)setSnapshot({entry,generation,data})},error=>{if(alive)setSnapshot({entry,generation,...((error as {status?:number})?.status===404?{missing:true}:{error:true})})});
  return()=>{alive=false};
 },[entry,generation]);
 const current=snapshot?.entry===entry&&snapshot.generation===generation?snapshot:undefined;
 return {data:current?.data,loading:Boolean(entry)&&!current,failed:current?.error===true,missing:current?.missing===true,retry:()=>retry(n=>n+1)};
}
