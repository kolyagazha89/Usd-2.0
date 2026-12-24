import {useStockBase,useRealStock} from './market-stock-context';
import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {decodePendingReceipt,lookupOutcome,matchesReceipt,verifiedReceiptRejection,validReceiptIntent,type ReceiptIntent} from './market-receipt-recovery';


const unavailable='Браузер не может сохранить номер операции. Накладная не отправлена.';
const uncertain='Ответ склада не подтверждён. Проверьте, проведена ли накладная.';
export function useReceiptSubmission(operatorId:string,onPosted:(p:ReceiptIntent)=>void,onEditable:(p:ReceiptIntent)=>void){
 const stock=useRealStock(),receiptEndpoint=useStockBase()+'/receiving/documents';
 const key=(stock?'usd:market:stock-receipt:v1:':'usd:market:pending-receipt:v1:')+operatorId;
 const [pending,setPending]=useState<ReceiptIntent|null|'invalid'>(()=>{
  try{return decodePendingReceipt(sessionStorage.getItem(key))}catch{return 'invalid'}
 });
 const [absent,setAbsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const editing=useRef<ReceiptIntent|null>(null);
 const lock=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 function forget(p:ReceiptIntent){
  // A stale acknowledgement after navigating away must not dismiss another operation.
  if(!mounted.current)return false;
  const stored=decodePendingReceipt(sessionStorage.getItem(key));
  if(!stored||stored==='invalid'||stored.requestKey!==p.requestKey)throw Error('Номер сохранённой операции изменился. Обновите страницу для сверки.');
  sessionStorage.removeItem(key);editing.current=null;setPending(null);setAbsent(false);return true;
 }
 function finish(p:ReceiptIntent){if(forget(p)){setError('');onPosted(p)}}
 async function submit(p:ReceiptIntent,repeat=false){
  if(lock.current||(repeat?(!pending||pending==='invalid'||pending.requestKey!==p.requestKey||!absent):!!pending))return;
  if(!repeat&&editing.current)p={...p,requestKey:editing.current.requestKey};
  if(!validReceiptIntent(p)||p.receivedOn>new Date().toISOString().slice(0,10)){setError('Проверьте номер накладной, дату, количество и цены.');return}
  lock.current=true;setBusy(true);setError('');setAbsent(false);
  try{
   if(!repeat){
    try{
     if(!operatorId)throw Error();
     sessionStorage.setItem(key,JSON.stringify(p));
    }catch{setError(unavailable);return}
    setPending(p);
   }
   let result:unknown;
   try{result=await apiPost(receiptEndpoint,p)}
   catch(e){
    if(!mounted.current)return;
    const known=[400,403,404,409,422].includes((e as {status?:number}|null)?.status??0);
    const reason=verifiedReceiptRejection(p,e);
    if(reason){
     // A reverse proxy's generic 404/409 and a collision on another intent are not sufficient.
     const exact=await apiGet<unknown>(receiptEndpoint+'/submitted/'+encodeURIComponent(p.requestKey));
     if(!mounted.current)return;
     const state=lookupOutcome(p,exact);
     if(state==='posted'){finish(p);return}
     if(state==='absent'){
      // Keep the original key on disk: a reload while correcting cannot turn this into a new operation.
      editing.current=p;onEditable(p);setPending(null);setAbsent(false);setError(reason+' Исправьте данные и проведите накладную снова.');return;
     }
     setError(uncertain);return;
    }
    setError(known&&repeat?'Склад отклонил повтор. Сверьте номер накладной в журнале.':uncertain);
    return;
   }
   if(!mounted.current)return;
   if(matchesReceipt(p,result))finish(p);else setError(uncertain);
  }catch{if(mounted.current)setError(uncertain)}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function check(){
  if(!pending||pending==='invalid'||lock.current)return;
  lock.current=true;setBusy(true);setAbsent(false);setError('');
  try{
   const result=await apiGet<unknown>(receiptEndpoint+'/submitted/'+encodeURIComponent(pending.requestKey));
   if(!mounted.current)return;
   const state=lookupOutcome(pending,result);
   if(state==='posted')finish(pending);
   else if(state==='absent')setAbsent(true);
   else setError('Состав ответа не совпал с накладной. Сверьте журнал. Новой отправки не было.');
  }catch{if(mounted.current)setError('Не удалось сверить накладную. Данные сохранены, товар повторно не оприходован этой проверкой.')}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 return {pending,absent,busy,error,editing:Boolean(editing.current),check,submit};
}
