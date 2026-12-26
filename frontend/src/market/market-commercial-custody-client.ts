import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPostOnce} from '../api';
import {custodyReadbackPath,isCustodyAttempt,isRecordedCustody,type CustodyAttempt} from './market-commercial-operator-actions-model';
import {readExternalRefundReceipt} from './market-external-refund-evidence-model';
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
 const [pending,setPending]=useState<CustodyAttempt|null>(()=>read(storageKey)),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[externalRetryableKey,setExternalRetryableKey]=useState<string|null>(null);
 const active=useRef(false),inFlight=useRef(false),authorized=useRef(true),callback=useRef(onRecorded);
 callback.current=onRecorded;
 useEffect(()=>{
  const sync=(event:StorageEvent)=>{if(event.key===storageKey||event.key===null){setPending(read(storageKey));setExternalRetryableKey(null);}};
  const leave=()=>{authorized.current=false;setPending(null);setExternalRetryableKey(null);setBusy(false);setMessage('Сеанс изменился. Откройте заказ заново.');};
  active.current=true;
  window.addEventListener('storage',sync);window.addEventListener('usd:auth-context-changed',leave);
  return()=>{active.current=false;window.removeEventListener('storage',sync);window.removeEventListener('usd:auth-context-changed',leave);};
 },[storageKey]);
 async function verify(attempt:CustodyAttempt){
  const external=attempt.action==='EXTERNAL_REFUND_ADJUDICATION';
  if(active.current&&authorized.current)setExternalRetryableKey(null);
  try{
   const raw=await apiGet<unknown>(custodyReadbackPath(attempt));
   if(external?!readExternalRefundReceipt(raw,orderRef,attempt.refundId!,attempt.amountMinor!):!isRecordedCustody(raw))throw new Error('No recorded outcome');
   release(storageKey,attempt);
   if(active.current&&authorized.current){setPending(null);setMessage(external?'Внешний возврат и чек учтены в USD. Нового перечисления не было. Товар остаётся в карантине до отдельного решения.':'Сервер подтвердил операцию. Не повторяйте её.');callback.current();}
   return true;
  }catch(error){
   if(active.current&&authorized.current){
    if(external){
     if(responseStatus(error)===404)setExternalRetryableKey(attempt.requestKey);
     setMessage('Запись внешнего возврата не подтверждена. Сначала сверьте запись по тому же номеру. Не отправляйте деньги и не меняйте остатки.');
    }else setMessage('Запись не подтверждена. Не повторяйте операцию и не передавайте товар повторно до сверки.');
   }
   return false;
  }
 }
 function externalPath(attempt:CustodyAttempt){return custodyReadbackPath(attempt).split('/submitted/')[0];}
 // Only an explicit operator retry after readback absence can reuse the saved
 // key. A timeout or invalid receipt does not authorize a retry; there is never
 // a fresh key for an unresolved attempt.
 async function retryExternal(attempt:CustodyAttempt){
  if(inFlight.current||!authorized.current||document.hidden||attempt.action!=='EXTERNAL_REFUND_ADJUDICATION'||attempt.requestKey!==externalRetryableKey||
   JSON.stringify(attempt)!==JSON.stringify(read(storageKey)))return;
  inFlight.current=true;setBusy(true);setMessage('');setExternalRetryableKey(null);
  try{
   const send=async()=>{
    if(!active.current||!authorized.current||document.hidden||JSON.stringify(attempt)!==JSON.stringify(read(storageKey)))return;
    try{await apiPostOnce<unknown>(externalPath(attempt),{requestKey:attempt.requestKey});}catch{/* only exact receipt resolves uncertainty */}
    if(authorized.current)await verify(attempt);
   };
   if(navigator.locks)await navigator.locks.request(storageKey,send);else await send();
  }catch{if(active.current&&authorized.current)setMessage('Операция ожидает сверки. Не создавайте другой номер запроса.');}
  finally{inFlight.current=false;if(active.current&&authorized.current)setBusy(false);}
 }
 async function reconcile(){
  const attempt=read(storageKey);
  if(!attempt||inFlight.current||!authorized.current||document.hidden)return;
  inFlight.current=true;setBusy(true);setMessage('');
  try{await verify(attempt);}finally{inFlight.current=false;if(active.current&&authorized.current)setBusy(false);}
 }
 async function run(attempt:CustodyAttempt,path:string,body:Record<string,unknown>){
  if(inFlight.current||!authorized.current||document.hidden||!operatorId||attempt.orderRef!==orderRef||!isCustodyAttempt(attempt)||
   attempt.action==='EXTERNAL_REFUND_ADJUDICATION'&&(path!==externalPath(attempt)||Object.keys(body).length>0))return;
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
   catch{if(active.current&&authorized.current)setMessage(attempt.action==='EXTERNAL_REFUND_ADJUDICATION'?'Не удалось сохранить номер операции на этом устройстве. Запрос не отправлен. Проверьте настройки хранения браузера.':'Не удалось сохранить номер операции на этом устройстве. Товар не списан. Проверьте настройки хранения браузера.');return;}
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
 return {pending,busy,message,run,reconcile,retryExternal,externalRetryable:pending?.requestKey===externalRetryableKey};
}
