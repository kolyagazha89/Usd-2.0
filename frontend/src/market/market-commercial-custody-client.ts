import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPostOnce} from '../api';
import {custodyReadbackPath,isCustodyAttempt,isRecordedCustody,type CustodyAttempt} from './market-commercial-operator-actions-model';
import {responseStatus} from './market-pickup-proof-model';

const journal='usd.market.custody-request.v1:';
const key=(actor:string,orderRef:string)=>journal+encodeURIComponent(actor)+':'+encodeURIComponent(orderRef);
function read(storageKey:string):CustodyAttempt|null{
 try{const parsed=JSON.parse(localStorage.getItem(storageKey)??'null');return isCustodyAttempt(parsed)?parsed:null;}catch{return null;}
}
function release(storageKey:string,attempt:CustodyAttempt){
 // A response from a discarded node cannot delete a new operation in this tab or another tab.
 try{if(read(storageKey)?.requestKey===attempt.requestKey)localStorage.removeItem(storageKey);}catch{/* exact proof stays reloadable if removal fails */}
}
export function useCommercialCustodyJournal(operatorId:string,orderRef:string,onRecorded:()=>void){
 const storageKey=key(operatorId,orderRef);
 const [pending,setPending]=useState<CustodyAttempt|null>(()=>read(storageKey)),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const active=useRef(false),inFlight=useRef(false),authorized=useRef(true),callback=useRef(onRecorded);
 callback.current=onRecorded;
 useEffect(()=>{
  const sync=(event:StorageEvent)=>{if(event.key===storageKey||event.key===null)setPending(read(storageKey));};
  const leave=()=>{authorized.current=false;setPending(null);setBusy(false);setMessage('Сеанс изменился. Откройте заказ заново.');};
  active.current=true;
  window.addEventListener('storage',sync);window.addEventListener('usd:auth-context-changed',leave);
  return()=>{active.current=false;window.removeEventListener('storage',sync);window.removeEventListener('usd:auth-context-changed',leave);};
 },[storageKey]);
 async function verify(attempt:CustodyAttempt){
  try{
   if(!isRecordedCustody(await apiGet<unknown>(custodyReadbackPath(attempt))))throw new Error('No recorded custody outcome');
   release(storageKey,attempt);
   if(active.current&&authorized.current){setPending(null);setMessage('Сервер подтвердил операцию. Не повторяйте её.');callback.current();}
   return true;
  }catch{
   if(active.current&&authorized.current)setMessage('Запись не подтверждена. Не повторяйте операцию и не передавайте товар повторно до сверки.');
   return false;
  }
 }
 async function reconcile(){
  const attempt=read(storageKey);
  if(!attempt||inFlight.current||!authorized.current||document.hidden)return;
  inFlight.current=true;setBusy(true);setMessage('');
  try{await verify(attempt);}finally{inFlight.current=false;if(active.current&&authorized.current)setBusy(false);}
 }
 async function run(attempt:CustodyAttempt,path:string,body:Record<string,unknown>){
  if(inFlight.current||!authorized.current||document.hidden||!operatorId||attempt.orderRef!==orderRef||!isCustodyAttempt(attempt))return;
  inFlight.current=true;setBusy(true);setMessage('');
  try{
   // Lock the local journal across tabs before writing. Older browsers are still
   // protected by frozen server request IDs and stock locks; never issue a second POST here.
   const start=()=>{
    if(!active.current||!authorized.current||document.hidden)return false;
    if(localStorage.getItem(storageKey)!==null){setPending(read(storageKey));setMessage('У заказа уже есть операция для сверки.');return false;}
    localStorage.setItem(storageKey,JSON.stringify(attempt));
    if(read(storageKey)?.requestKey!==attempt.requestKey)throw new Error('Custody request journal not verified');
    setPending(attempt);return true;
   };
   let canSend=false;
   try{canSend=navigator.locks?await navigator.locks.request(storageKey,start):start();}
   catch{if(active.current&&authorized.current)setMessage('Не удалось сохранить номер операции на этом устройстве. Товар не списан. Проверьте настройки хранения браузера.');return;}
   if(!canSend)return;
   try{await apiPostOnce<unknown>(path,{...body,requestKey:attempt.requestKey});}
   catch(error){
    const status=responseStatus(error);
    // These are explicit, rejected validations/authorizations, not ambiguous network results.
    if([400,401,403,404,409,422,429].includes(status??0)){
     release(storageKey,attempt);
     if(active.current&&authorized.current){setPending(null);setMessage('Сервер отклонил операцию. Обновите заказ перед повторной проверкой.');callback.current();}
     return;
    }
   }
   if(authorized.current)await verify(attempt);
  }finally{inFlight.current=false;if(active.current&&authorized.current)setBusy(false);}
 }
 return {pending,busy,message,run,reconcile};
}
