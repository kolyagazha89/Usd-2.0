import {useCallback,useEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {makeMarketPickupQr,marketPickupExpires,pickupRemintCooldown,responseStatus,type PickupProof} from './market-pickup-proof-model';

export function useMarketPickupProof(enabled:boolean){
 const [proof,setProof]=useState<PickupProof|null>(null),[loading,setLoading]=useState(enabled);
 const [message,setMessage]=useState(''),[expired,setExpired]=useState(false),[unavailable,setUnavailable]=useState(false);
 const [cooldown,setCooldown]=useState(0);
 const request=useRef(0),working=useRef(false),retryAt=useRef(0);
 const clear=useCallback((expired=false)=>{
  request.current++;working.current=false;retryAt.current=0;
  setProof(null);setLoading(false);setExpired(expired);setUnavailable(false);setMessage('');setCooldown(0);
 },[]);
 const refresh=useCallback(async()=>{
  if(!enabled||working.current||Date.now()<retryAt.current)return;
  working.current=true;const id=++request.current;
  setLoading(true);setMessage('');setExpired(false);setUnavailable(false);
  try{
   const state=await apiGet<{eligible:boolean}>('/market/sandbox/pickup-proof/status');
   if(request.current!==id)return;
   if(state?.eligible!==true){setProof(null);setUnavailable(true);return}
   const next=await apiPost<PickupProof>('/market/sandbox/pickup-proof',{});
   if(request.current!==id)return;
   if(next?.simulation!==true||!makeMarketPickupQr(next.proof)||!marketPickupExpires(next.expiresAt)){setProof(null);setExpired(true);return}
   setProof(next);
  }catch(error){
   if(request.current!==id)return;
   const wait=pickupRemintCooldown(error);
   if(wait){
    // Keep an unexpired, server-acknowledged code on this same open identity card.
    // Codes are never saved to storage or restored after navigation/sign-out.
    setProof(current=>current&&current.expiresAt===wait.activeExpiresAt&&marketPickupExpires(current.expiresAt)>0?current:null);
    retryAt.current=Date.now()+wait.retryMs;setCooldown(retryAt.current);
   }else{
    setProof(null);
    if(responseStatus(error)===404)setUnavailable(true);
    else setMessage('Не удалось получить QR для выдачи. Проверьте связь и обновите код.');
   }
  }finally{if(request.current===id){working.current=false;setLoading(false)}}
 },[enabled]);
 useEffect(()=>{
  if(!enabled){clear();return}
  void refresh();
  return()=>{request.current++;working.current=false};
 },[enabled,refresh,clear]);
 useEffect(()=>{
  if(!enabled)return;
  const hideCard=()=>clear(true);
  const closeSession=()=>clear();
  const hide=()=>{if(document.hidden)hideCard()};
  window.addEventListener('pagehide',hideCard);document.addEventListener('visibilitychange',hide);
  window.addEventListener('usd:auth-context-changed',closeSession);
  return()=>{window.removeEventListener('pagehide',hideCard);document.removeEventListener('visibilitychange',hide);
   window.removeEventListener('usd:auth-context-changed',closeSession)};
 },[enabled,clear]);
 useEffect(()=>{
  if(!proof)return;
  const stop=window.setTimeout(()=>{setProof(null);setExpired(true)},marketPickupExpires(proof.expiresAt));
  return()=>window.clearTimeout(stop);
 },[proof]);
 useEffect(()=>{
  if(!cooldown)return;
  const stop=window.setTimeout(()=>{setCooldown(0);setMessage('')},Math.max(0,cooldown-Date.now()));
  return()=>window.clearTimeout(stop);
 },[cooldown]);
 return {proof:enabled?proof:null,loading:enabled&&loading,message:enabled?message:'',expired:enabled&&expired,unavailable:enabled&&unavailable,cooldown:enabled&&cooldown>0,refresh};
}
