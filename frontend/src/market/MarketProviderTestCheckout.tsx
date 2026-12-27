import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {providerAttempt,providerAvailability,providerCaption,providerFiscalCaption,confirmedProviderFulfillment,type ProviderAttempt,type ProviderAvailability} from './market-provider-test-model';

/** Only mounted for the authenticated, isolated provider capability. No real order is marked paid here. */
export function MarketProviderTestCheckout({orderId,version,available,canStart,onLock,onCanceled,onPresence,refreshAvailability,allowFulfillment=false,onFulfilled,fulfilled=false}:{
 orderId:string;version?:number;available:ProviderAvailability;canStart:boolean;onLock:(locked:boolean)=>void;onCanceled:(canceled:boolean)=>void;onPresence:()=>void;refreshAvailability:()=>void;allowFulfillment?:boolean;onFulfilled?:()=>void;fulfilled?:boolean;
}){
 const base='/market/sandbox/orders/'+encodeURIComponent(orderId)+'/provider-attempt';
 const local=usePublicResource<unknown>(available.existing?base:'');
 const [attempt,setAttempt]=useState<ProviderAttempt|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
 const [fulfillmentUnknown,setFulfillmentUnknown]=useState(false),[localFulfilled,setLocalFulfilled]=useState(false);
 const complete=fulfilled||localFulfilled;
 useEffect(()=>{if(complete){setFulfillmentUnknown(false);setError(e=>e.startsWith('Подтверждение заказа не получено.')?'':e.startsWith('Состояние заказа не подтверждено.')?'':e)}},[complete]);
 const key=useRef<string|null>(null),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const observed=attempt??(!local.loading&&!local.failed?providerAttempt(local.data,orderId,version):null);
 const existing=available.existing||!!observed;
 const canceled=observed?.state==='CANCELED'&&!busy&&!uncertain;
 useEffect(()=>{onLock(busy||uncertain||fulfillmentUnknown||existing&&!canceled);onCanceled(canceled)},[busy,uncertain,existing,canceled,onLock,onCanceled,fulfillmentUnknown]);
 async function start(){
  if(lock.current||!canStart||!available.available||existing||uncertain||!version)return;
  lock.current=true;setBusy(true);setError('');setUncertain(true);onLock(true);
  key.current??=crypto.randomUUID();
  try{
   const raw=await apiPost<unknown>(base,{version,requestKey:key.current});const next=providerAttempt(raw,orderId,version);
   if(!next)throw Error('Неполный ответ');if(!alive.current)return;
   onPresence();setAttempt(next);setUncertain(false);refreshAvailability();
  }catch{if(alive.current){setError('Результат запроса неизвестен. Сначала проверьте состояние, не начинать оплату повторно.');refreshAvailability();}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function check(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');onLock(true);
  try{
   const a=providerAvailability(await apiGet<unknown>(base+'/availability'));
   if(!a)throw Error('Ответ недоступен');
   if(!a.existing){
    // Only an authoritative absence enables an explicit repeat with the original key.
    if(existing||!a.available)throw Error('Попытка не подтверждена');
    if(alive.current){setUncertain(false);setError('Попытка не найдена. При действующем резерве можно запустить её снова.');refreshAvailability()}
    return;
   }
   const next=providerAttempt(await apiPost<unknown>(base+'/reconcile',{}),orderId,version);
   if(!next)throw Error('Неполный ответ');
   if(alive.current){onPresence();setAttempt(next);setUncertain(false);refreshAvailability()}
  }catch{if(alive.current){setUncertain(true);setError('Не удалось подтвердить результат. Повторите проверку, не оплату.')}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function fulfill(){
  if(lock.current||!allowFulfillment||!observed?.fulfillmentAvailable||fulfillmentUnknown||!version)return;
  lock.current=true;setBusy(true);setError('');setFulfillmentUnknown(true);onLock(true);
  try{
   const next=await apiPost<unknown>(base+'/confirm-fulfillment',{version,confirmed:true});
   if(!confirmedProviderFulfillment(next,orderId))throw Error();
   if(alive.current){setLocalFulfilled(true);setFulfillmentUnknown(false);onFulfilled?.();}
  }catch{if(alive.current){setError('Подтверждение заказа не получено. Сначала проверьте состояние заказа.');onFulfilled?.()}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function verifyFulfillment(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{
   const raw=await apiGet<unknown>('/market/orders/me/'+encodeURIComponent(orderId));
   if(!raw||typeof raw!=='object'||!('id' in raw)||raw.id!==orderId||!('state' in raw))throw Error();
   if(raw.state==='TEST_PAID'){if(alive.current){setLocalFulfilled(true);setFulfillmentUnknown(false);onFulfilled?.()}return;}
   // A current HELD order permits a deliberate idempotent retry of the same version; no automatic write.
   if(raw.state==='HELD'){setFulfillmentUnknown(false);setError('Заказ ещё не подтверждён. Можно повторить подтверждение.');return;}
   onFulfilled?.();throw Error();
  }catch{if(alive.current)setError('Состояние заказа не подтверждено. Повторите проверку.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <div className="usd-market-form usd-market-provider-test" aria-label="Тестовая оплата через ЮKassa">
  <h4>ЮKassa · тестовый магазин</h4>
  <p>Тестовая операция. Деньги не списываются.</p>
  {observed&&<div role="status"><p>{complete&&observed.state==='SUCCEEDED'?'Тестовый заказ подтверждён. Резерв передан на исполнение.':providerCaption(observed)}</p><p>{providerFiscalCaption(observed.fiscalState)}</p></div>}
  {available.existing&&local.loading&&!observed&&<p role="status">Проверяем сохранённую попытку…</p>}
  {available.existing&&local.failed&&!observed&&<p role="alert">Сохранённая попытка не загрузилась. Проверьте её состояние.</p>}
  {observed?.confirmationUrl&&!busy&&!uncertain&&<a className="u-btn u-primary" href={observed.confirmationUrl} rel="noreferrer">Перейти к тестовой оплате</a>}
  {!existing&&!uncertain&&available.available&&canStart&&<button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void start()}>Открыть тестовую оплату</button>}
  {!existing&&!uncertain&&!available.available&&<p>Тестовая оплата пока недоступна.</p>}
  {(existing||uncertain)&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>void check()}>{busy?'Проверяем…':'Проверить состояние оплаты и чека'}</button>}
  {allowFulfillment&&!complete&&observed?.fulfillmentAvailable&&!uncertain&&!fulfillmentUnknown&&<button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void fulfill()}>Подтвердить тестовый заказ</button>}
  {fulfillmentUnknown&&!complete&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>void verifyFulfillment()}>Проверить состояние заказа</button>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
