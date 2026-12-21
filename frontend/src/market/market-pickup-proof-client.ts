import {useCallback,useEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {makeMarketPickupQr,marketPickupExpires,responseStatus,type PickupProof} from './market-pickup-proof-model';

export function useMarketPickupProof(enabled:boolean){
 const [proof,setProof]=useState<PickupProof|null>(null),[loading,setLoading]=useState(enabled);
 const [message,setMessage]=useState(''),[expired,setExpired]=useState(false),[unavailable,setUnavailable]=useState(false);
 const request=useRef(0),working=useRef(false);
 const refresh=useCallback(async()=>{
  if(!enabled||working.current)return;
  working.current=true;const id=++request.current;
  setProof(null);setLoading(true);setMessage('');setExpired(false);setUnavailable(false);
  try{
   const state=await apiGet<{eligible:boolean}>('/market/sandbox/pickup-proof/status');
   if(request.current!==id)return;
   if(state?.eligible!==true){setUnavailable(true);return}
   const next=await apiPost<PickupProof>('/market/sandbox/pickup-proof',{});
   if(request.current!==id)return;
   if(next?.simulation!==true||!makeMarketPickupQr(next.proof)||!marketPickupExpires(next.expiresAt)){setExpired(true);return}
   setProof(next);
  }catch(error){
   if(request.current!==id)return;
   if(responseStatus(error)===404)setUnavailable(true);
   else setMessage('Не удалось получить QR для выдачи. Проверьте связь и обновите код.');
  }finally{if(request.current===id){working.current=false;setLoading(false)}}
 },[enabled]);
 useEffect(()=>{
  if(!enabled){setProof(null);setLoading(false);setMessage('');setExpired(false);setUnavailable(false);return}
  void refresh();
  return()=>{request.current++;working.current=false};
 },[enabled,refresh]);
 useEffect(()=>{
  if(!enabled)return;
  const clear=()=>{request.current++;working.current=false;setProof(null);setLoading(false);setExpired(true);setUnavailable(false);setMessage('')};
  const hide=()=>{if(document.hidden)clear()};
  window.addEventListener('pagehide',clear);document.addEventListener('visibilitychange',hide);
  return()=>{window.removeEventListener('pagehide',clear);document.removeEventListener('visibilitychange',hide)};
 },[enabled]);
 useEffect(()=>{
  if(!proof)return;
  const stop=window.setTimeout(()=>{setProof(null);setExpired(true)},marketPickupExpires(proof.expiresAt));
  return()=>window.clearTimeout(stop);
 },[proof]);
 return {proof:enabled?proof:null,loading:enabled&&loading,message:enabled?message:'',expired:enabled&&expired,unavailable:enabled&&unavailable,refresh};
}
