import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiGet,apiPostTestPostIssue} from '../api';
import {price} from './market-model';
import {coherentPostIssue,matchesLocalPostIssue,postIssueCapability,postIssueReceipt,samePostIssueTerms,type PostIssueCapability,type PostIssueTarget} from './market-post-issue-intent-model';

const unavailable='Состояние проверить не удалось. Не отправляйте новую операцию.';
const unknown='Запрос мог быть отправлен. Повторно его не отправляйте; сначала проверьте состояние. Если запись не появилась, нужна ручная сверка тестового контура.';
const states={SUBMITTED:'Запрос сохранён, подтверждение ещё не получено',OBSERVED:'Совпадающий чек найден. Кто его отправил, не установлено',REGISTERED:'Чек подтверждён ЮKassa',VERIFIED:'Возврат и чеки подтверждены'} as const;

/** A single selected target. No list fan-out, automatic writes, real payment controls or implicit retries. */
export function MarketPostIssueIntent({target,operatorId,onChange,onBusyChange,disabled=false,showUnavailable=false}:{target:PostIssueTarget;operatorId:string;onChange:()=>void;onBusyChange?:(busy:boolean)=>void;disabled?:boolean;showUnavailable?:boolean}){
 const settlement=target.kind==='SETTLEMENT';
 const path='/market/admin/sandbox/'+(settlement?'orders/':'returns/')+encodeURIComponent(target.id)+(settlement?'/settlement-intent':'/partial-refund-intent');
 const storageKey='usd-market-post-issue-v1:'+operatorId+':'+target.kind+':'+target.id;
 const [snapshot,setSnapshot]=useState<PostIssueCapability|null>(null),[busy,setBusy]=useState(true),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [sent,setSent]=useState(false),[seen,setSeen]=useState(false);
 const locked=useRef(false),active=useRef(false),attempted=useRef(false),prior=useRef<PostIssueCapability|null>(null);
 const blocked=useRef(disabled);blocked.current=disabled;
 useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false)},[busy,onBusyChange]);
 function rememberAttempt(){
  // Preserve uncertainty across back/forward and reload of this operator's page. No tokens,
  // amounts or provider identifiers are stored. No write when the browser cannot keep the marker.
  try{sessionStorage.setItem(storageKey,'attempted');if(sessionStorage.getItem(storageKey)!=='attempted')return false;}
  catch{return false}
  attempted.current=true;setSent(true);return true;
 }
 function clearAttempt(){
  try{sessionStorage.removeItem(storageKey)}catch{/* a remaining marker is fail-closed */}
  attempted.current=false;setSent(false);
 }
 async function read(){
  const capability=postIssueCapability(await apiGet<unknown>(path+'/availability'),target);
  if(!capability||!coherentPostIssue(prior.current,capability))throw Error();
  if(capability.existing){
   const receipt=postIssueReceipt(await apiGet<unknown>(path),target,capability.terms!.totalMinor,'local');
   if(!receipt||!matchesLocalPostIssue(capability,receipt))throw Error();
  }
  return capability;
 }
 function accept(next:PostIssueCapability){
  if(!active.current)return;
  if(next.state!=='BLOCKED')setSeen(true);
  prior.current=next;setSnapshot(next);
  if(attempted.current&&(next.existing||next.state==='OBSERVED'||next.state==='VERIFIED'))clearAttempt();
 }
 async function check(){
  if(locked.current)return;locked.current=true;setBusy(true);setError('');setNotice('');setConfirmed(false);
  try{
   const next=await read();if(!active.current)return;accept(next);
   if(attempted.current&&!next.existing&&next.state!=='OBSERVED'&&next.state!=='VERIFIED')setError(unknown);
  }catch{if(active.current){setSnapshot(null);setError(attempted.current?unknown:unavailable)}}
  finally{locked.current=false;if(active.current)setBusy(false)}
 }
 useEffect(()=>{
  active.current=true;
  try{attempted.current=sessionStorage.getItem(storageKey)!==null;setSent(attempted.current)}catch{/* a new write requires successful storage */}
  // For a changed operator, the parent unmounts immediately; this also shuts down in-flight preflights.
  const close=()=>{active.current=false;setSnapshot(null);setConfirmed(false);setError('');setNotice('');};
  window.addEventListener('usd:auth-context-changed',close);window.addEventListener('usd:session-expired',close);
  // The promise is not cancelled because the API read is harmless; no result is accepted after unmount.
  void check();return()=>{active.current=false;window.removeEventListener('usd:auth-context-changed',close);window.removeEventListener('usd:session-expired',close)};
 },[storageKey]);
 async function act(event:FormEvent<HTMLFormElement>|null,mode:'start'|'reconcile'){
  event?.preventDefault();if(!active.current||locked.current||busy||disabled||!snapshot?.terms)return;
  const expected=snapshot;
  if(mode==='start'&&(!confirmed||attempted.current||!expected.eligible||expected.state!=='READY')||mode==='reconcile'&&!expected.canReconcile)return;
  locked.current=true;setBusy(true);setError('');setNotice('');setConfirmed(false);
  let requested=false,writeStatus:number|undefined;
  try{
   const fresh=await read();if(!active.current)return;accept(fresh);
   if(blocked.current){setError('Состояние заказа обновляется. Запрос не отправлен.');return;}
   if(!samePostIssueTerms(expected,fresh)||fresh.state!==expected.state||fresh.existing!==expected.existing||fresh.hintReceived!==expected.hintReceived||mode==='start'&&!fresh.eligible||mode==='reconcile'&&!fresh.canReconcile){
    setError('Состояние изменилось. Проверьте сумму и подтвердите действие заново.');return;
   }
   if(mode==='start'){
    // Never re-send this action after any uncertain result, including after reload.
    try{if(sessionStorage.getItem(storageKey)!==null){attempted.current=true;setSent(true);setError(unknown);return;}}catch{setError('Хранилище вкладки недоступно. Запрос не отправлен.');return;}
    if(!rememberAttempt()){setError('Не удалось сохранить защиту от повторной отправки. Запрос не отправлен.');return;}
   }
   requested=true;
   const body=mode==='start'?{confirmed:true,version:fresh.terms!.version,expectedTotalMinor:fresh.terms!.totalMinor}:{};
   let response:unknown;
   try{response=await apiPostTestPostIssue<unknown>(path+(mode==='reconcile'?'/reconcile':''),body)}
   catch(failure){writeStatus=(failure as {status?:number}|null)?.status;throw failure;}
   const reply=postIssueReceipt(response,target,fresh.terms!.totalMinor,mode);
   if(!reply)throw Error();
   if(!active.current)return;
   const after=await read();if(!active.current)return;accept(after);
   if(!samePostIssueTerms(fresh,after))throw Error();
   if(reply.state==='AWAITING'&&after.state==='SUBMITTED')setNotice('Провайдер ещё не подтвердил операцию. Можно повторить сверку.');
   else if(reply.state===after.state&&reply.hintReceived===after.hintReceived&&(after.existing||after.state==='OBSERVED'||after.state==='VERIFIED')){
    if(mode==='reconcile'&&['REGISTERED','OBSERVED','VERIFIED'].includes(reply.state))onChange();
   }else throw Error();
  }catch{
   if(!active.current)return;
   const rejectedBeforeWrite=mode==='start'&&requested&&[403,404,409].includes(writeStatus??0);
   setError(requested?(mode==='start'?unknown:'Не удалось подтвердить результат сверки. Новый возврат или чек не отправлен.'):unavailable);
   // A bad write receipt is never trusted. Only independently bound local state can recover it.
   try{
    const after=await read();if(active.current){
     accept(after);
     if(rejectedBeforeWrite&&!after.existing&&after.state==='READY'){
      // A definitive server rejection plus a fresh, exact empty slot permits a new explicit confirmation.
      clearAttempt();setError('Запрос отклонён до отправки. Проверьте сумму и подтвердите действие заново.');
     }
     if(requested&&(after.existing||after.state==='OBSERVED'||after.state==='VERIFIED')){
      setError('');setNotice(mode==='start'?'Ответ операции не принят. Показано сохранённое состояние.':'Ответ сверки не принят. Показано сохранённое состояние.');
      if(['REGISTERED','OBSERVED','VERIFIED'].includes(after.state))onChange();
     }
    }
   }catch(readFailure){if(active.current){
    const readCode=(readFailure as {status?:number}|null)?.status;
    if(rejectedBeforeWrite&&(writeStatus===403||writeStatus===404)&&(readCode===403||readCode===404))clearAttempt();
    setSnapshot(null);
   }}
  }finally{locked.current=false;if(active.current)setBusy(false)}
 }
 const ready=snapshot?.state==='READY'&&!sent;
 const visible=Boolean(snapshot&&snapshot.state!=='BLOCKED'||seen||sent);
 if(!visible){return showUnavailable?<p className="usd-market-intent-muted" role="status">{busy?'Проверяем доступность тестового контура…':'Дополнительные тестовые операции недоступны.'}</p>:null;}
 return <section className="usd-market-post-issue" aria-label={settlement?'Тестовый чек зачёта':'Частичный тестовый возврат'} aria-busy={busy}>
  <div className="usd-market-post-issue-head"><h4>{settlement?'Чек зачёта':'Частичный возврат'}</h4><small>Песочница ЮKassa</small></div>
  {snapshot?.terms&&<div className="usd-market-post-issue-amount"><span>{settlement?'Сумма чека':'Сумма возврата'}</span><strong>{price(snapshot.terms.totalMinor)}</strong></div>}
  {snapshot?.state==='SUBMITTED'||snapshot?.state==='OBSERVED'||snapshot?.state==='REGISTERED'||snapshot?.state==='VERIFIED'?<p className="usd-market-post-issue-status" role="status">{states[snapshot.state]}</p>:null}
  {ready&&<p>{settlement?'Только для одной полной выдачи. Перед отправкой ЮKassa должна подтвердить оплату и исходный чек.':'Только за принятую в карантин позицию. Перед отправкой ЮKassa должна подтвердить оплату и чек зачёта.'}</p>}
  <p className="usd-market-intent-muted">{settlement?'Чек не меняет складские остатки.':'Деньги и чек сверяются отдельно. Товар остаётся в карантине.'}</p>
  {busy&&<p role="status">Проверяем состояние…</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {ready&&<form onSubmit={event=>void act(event,'start')} className="usd-market-post-issue-form">
   <label className="usd-market-post-issue-confirm"><input type="checkbox" checked={confirmed} disabled={disabled||busy} onChange={event=>setConfirmed(event.target.checked)}/>Подтверждаю {settlement?'отправку тестового чека':'частичный тестовый возврат'}</label>
   <button type="submit" className="primary-button" disabled={disabled||busy||!confirmed}>{settlement?'Отправить тестовый чек':'Начать частичный тестовый возврат'}</button>
  </form>}
  <div className="usd-market-post-issue-actions">
   {snapshot?.canReconcile&&<button type="button" className="secondary-button" disabled={disabled||busy} onClick={()=>void act(null,'reconcile')}>{settlement?'Сверить чек зачёта':'Сверить частичный возврат и чек'}</button>}
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>void check()}>Проверить сохранённое состояние</button>
  </div>
 </section>;
}
