import {useEffect,useState} from 'react';
import {apiGet} from '../api';

const sessionKey='usd:market:commercial-mode-v1';
type LegacyStatus={enabled?:boolean;storefrontOpen?:boolean;stockOperations?:boolean;sandbox?:boolean;commercial?:boolean};
export type CommercialGate={enabled:boolean;storefrontOpen:boolean;commercial:true;sandbox:false};
export function hasCommercialSession(){
 try{
  // The marker is tab scoped. A pending reserve/payment record is independently fail-closed if the marker went missing.
  if(sessionStorage.getItem(sessionKey)==='1')return true;
  for(let i=0;i<sessionStorage.length;i++){
   const k=sessionStorage.key(i);
   if(k&&k.startsWith('usd:market:commercial-v1:')&&(/:reserve$/.test(k)||/:payment:[a-f0-9-]{36}$/i.test(k)))return true;
  }
 }catch{/* In-memory gate below still remembers a known commercial session. */}
 return false;
}
function validGate(v:unknown):v is CommercialGate{
 if(!v||typeof v!=='object')return false;
 const row=v as CommercialGate;
 return row.commercial===true&&row.sandbox===false&&typeof row.enabled==='boolean'&&typeof row.storefrontOpen==='boolean'&&(!row.storefrontOpen||row.enabled);
}
type Result={scope:string;kind:'commercial';data:CommercialGate}|{scope:string;kind:'unmounted'|'failed';status?:number};
/**
 * Real-stock operation is the existing server signal to probe for the separately admitted
 * commercial storefront. Old synthetic/pilot installations do not make a new API request.
 * Once any commercial admission (including closed) was observed, never downgrade this tab
 * or an outstanding financial request to the sandbox. 404 only permits old-server fallback
 * before a commercial session is known and only to the independently gated old storefront.
 */
export function useCommercialMarketGate(path:string,legacy?:LegacyStatus,historyProbe=false){
 const [remembered,setRemembered]=useState(hasCommercialSession),[revision,setRevision]=useState(0),[result,setResult]=useState<Result|null>(null);
 const known=remembered||hasCommercialSession()||legacy?.commercial===true;
 const probing=known||legacy?.stockOperations===true||historyProbe;
 const scope=probing?JSON.stringify([path,revision,legacy?.commercial===true,legacy?.stockOperations===true,historyProbe]):'';
 useEffect(()=>{
  if(!scope)return;let active=true;
  apiGet<unknown>('/market/commercial/status').then(raw=>{
   if(!active)return;
   if(!validGate(raw)){setResult({scope,kind:'failed'});return;}
   try{sessionStorage.setItem(sessionKey,'1')}catch{/* In-memory marker is sufficient for this document. */}
   setRemembered(true);setResult({scope,kind:'commercial',data:raw});
  },e=>{if(active)setResult({scope,kind:(e as {status?:number})?.status===404?'unmounted':'failed',status:(e as {status?:number})?.status});});
  return()=>{active=false;};
 },[scope]);
 const retry=()=>setRevision(n=>n+1),current=result?.scope===scope?result:null;
 if(!probing)return {mode:'legacy' as const,loading:false,failed:false,open:false,retry};
 if(!current)return {mode:known?'commercial' as const:'checking' as const,loading:true,failed:false,open:false,retry};
 if(current.kind==='commercial')return {mode:'commercial' as const,loading:false,failed:false,open:current.data.enabled&&current.data.storefrontOpen,retry};
 if(current.kind==='unmounted'&&!known&&legacy?.sandbox!==true)return {mode:'legacy' as const,loading:false,failed:false,open:false,retry};
 return {mode:known?'commercial' as const:'checking' as const,loading:false,failed:true,open:false,retry};
}
