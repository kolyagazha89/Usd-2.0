import {useCallback,useEffect,useRef,useState} from 'react';
import {apiGet,apiPostOnce} from '../api';
import {makeCommercialPickupQr,marketPickupExpires,pickupRemintCooldown,responseStatus} from './market-pickup-proof-model';

const endpoint='/market/commercial/pickup-proof';
type Proof={proof:string;expiresAt:string};
type Scope={warehouseId:string;stageId:string|null;label:string};
const key=(scope:Scope)=>JSON.stringify([scope.warehouseId,scope.stageId]);
function readStatus(value:unknown):{enabled:boolean;scopes:Scope[]}|null{
 if(!value||typeof value!=='object'||!('enabled' in value)||typeof value.enabled!=='boolean'||!('scopes' in value)||!Array.isArray(value.scopes))return null;
 const scopes=value.scopes as Scope[];
 if(!scopes.every(scope=>scope&&typeof scope.warehouseId==='string'&&scope.warehouseId.length>0&&(scope.stageId===null||typeof scope.stageId==='string'&&scope.stageId.length>0)&&typeof scope.label==='string'&&scope.label.trim())||new Set(scopes.map(key)).size!==scopes.length||!value.enabled&&scopes.length>0)return null;
 return {enabled:value.enabled,scopes};
}

/** A short-lived commercial claim stays in this open tab only. It never uses the test endpoint. */
export function useCommercialPickupProof(active:boolean){
 const [scopes,setScopes]=useState<Scope[]>([]),[scopeKey,setScopeKey]=useState(''),[enabled,setEnabled]=useState(false);
 const [proof,setProof]=useState<Proof|null>(null),[loading,setLoading]=useState(active),[message,setMessage]=useState(''),[expired,setExpired]=useState(false),[cooldown,setCooldown]=useState(0);
 const version=useRef(0),working=useRef(false),retryAt=useRef(0),scope=useRef('');
 const clear=useCallback((expired=false)=>{
  ++version.current;working.current=false;retryAt.current=0;scope.current='';
  setProof(null);setScopes([]);setScopeKey('');setEnabled(false);setLoading(false);setMessage('');setExpired(expired);setCooldown(0);
 },[]);
 const refresh=useCallback(async(wanted?:string)=>{
  if(!active||document.hidden||working.current||Date.now()<retryAt.current)return;
  const request=++version.current;
  working.current=true;setLoading(true);setMessage('');setExpired(false);
  try{
   const status=readStatus(await apiGet<unknown>(endpoint+'/status'));
   if(request!==version.current)return;
   if(!status)throw new Error('Invalid commercial pickup proof status');
   const selected=status.scopes.find(item=>key(item)===(wanted??scope.current))??(status.scopes.length===1?status.scopes[0]:undefined);
   setEnabled(status.enabled);setScopes(status.scopes);const selectedKey=selected?key(selected):'';
   if(selectedKey!==scope.current||!selectedKey)setProof(null);
   scope.current=selectedKey;setScopeKey(selectedKey);
   if(!status.enabled||!selected){setProof(null);return;}
   const {warehouseId,stageId}=selected;
   const next=await apiPostOnce<Proof>(endpoint,{warehouseId,stageId});
   if(request!==version.current)return;
   if(!next||'simulation' in next||!makeCommercialPickupQr(next.proof)||!marketPickupExpires(next.expiresAt)){setProof(null);setExpired(true);return;}
   setProof(next);
  }catch(error){
   if(request!==version.current)return;
   const wait=pickupRemintCooldown(error);
   if(wait){
    setProof(current=>current&&current.expiresAt===wait.activeExpiresAt&&marketPickupExpires(current.expiresAt)>0?current:null);
    retryAt.current=Date.now()+wait.retryMs;setCooldown(retryAt.current);
   }else{
    setProof(null);
    if(responseStatus(error)===404){setScopes([]);setScopeKey('');scope.current='';setEnabled(false);}
    else setMessage('Не удалось получить USD ID для выдачи. Попробуйте ещё раз.');
   }
  }finally{if(request===version.current){working.current=false;setLoading(false);}}
 },[active]);
 function select(next:string){
  if(working.current||!scopes.some(item=>key(item)===next))return;
  scope.current=next;setScopeKey(next);setProof(null);void refresh(next);
 }
 useEffect(()=>{
  if(!active){clear();return;}
  void refresh();
  return()=>{++version.current;working.current=false;};
 },[active,clear,refresh]);
 useEffect(()=>{
  if(!active)return;
  const hideCard=()=>clear(true),hide=()=>{if(document.hidden)hideCard();},leave=()=>clear();
  window.addEventListener('pagehide',hideCard);document.addEventListener('visibilitychange',hide);window.addEventListener('usd:auth-context-changed',leave);
  return()=>{window.removeEventListener('pagehide',hideCard);document.removeEventListener('visibilitychange',hide);window.removeEventListener('usd:auth-context-changed',leave);};
 },[active,clear]);
 useEffect(()=>{if(!proof)return;const stop=window.setTimeout(()=>{setProof(null);setExpired(true);},marketPickupExpires(proof.expiresAt));return()=>window.clearTimeout(stop);},[proof]);
 useEffect(()=>{if(!cooldown)return;const stop=window.setTimeout(()=>setCooldown(0),Math.max(0,cooldown-Date.now()));return()=>window.clearTimeout(stop);},[cooldown]);
 return {proof:active?proof:null,loading:active&&loading,message:active?message:'',expired:active&&expired,unavailable:active&&!loading&&(!enabled||!scopes.length),cooldown:active&&cooldown>0,refresh:()=>refresh(),select,scopeKey:active?scopeKey:'',options:active?scopes.map(item=>({key:key(item),label:item.label})):[]};
}
