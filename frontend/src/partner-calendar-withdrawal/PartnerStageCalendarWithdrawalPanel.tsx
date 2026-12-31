import {useEffect,useRef,useState,type FormEvent} from 'react';
import {CalendarX,RefreshCw,ShieldCheck} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import type {NationalStage} from '../partner-national-stages/partner-national-stage-model';
import {calendarWithdrawalPath,parseWithdrawalPreview,withdrawalPreviewMatchesStage,withdrawalReason,withdrawalCommand,confirmsWithdrawalReceipt,confirmsWithdrawalReadback,withdrawalBlockerText,type WithdrawalPreview,type WithdrawalCommand,type WithdrawalReceipt} from './partner-calendar-withdrawal-model';
import '../partner-calendar-publication/partner-calendar-publication.css';
import './partner-calendar-withdrawal.css';

type Props={stage:NationalStage;disabled:boolean;onClose:()=>void;onBusyChange:(busy:boolean)=>void;onRefresh:(notice?:string)=>void;onDenied:()=>void};
type Pending={command:WithdrawalCommand;ack:WithdrawalReceipt|null};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const denied=(e:unknown)=>[401,403].includes(statusOf(e)??0);
const formatDate=(day:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
const sampleOperation='00000000-0000-4000-8000-000000000001';
export default function PartnerStageCalendarWithdrawalPanel({stage,disabled,onClose,onBusyChange,onRefresh,onDenied}:Props){
 const endpoint=calendarWithdrawalPath(stage.id);
 const [preview,setPreview]=useState<WithdrawalPreview|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[uncertain,setUncertain]=useState(false),[needsStageRefresh,setNeedsStageRefresh]=useState(false);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),pending=useRef<Pending|null>(null),panelRef=useRef<HTMLElement>(null),confirmRef=useRef<HTMLDivElement>(null);
 const cb=useRef({onBusyChange,onRefresh,onDenied});cb.current={onBusyChange,onRefresh,onDenied};
 const current=(n:number)=>mounted.current&&serial.current===n;
 async function read(){
  if(!mounted.current||lock.current)return;const n=++serial.current;
  setPreview(null);setLoading(true);setError('');setNotice('');setConfirm(false);setNeedsStageRefresh(false);
  try{
   const next=parseWithdrawalPreview(await apiGet<unknown>(endpoint),stage.id);if(!next)throw Error('Invalid calendar withdrawal preview');
   if(!current(n))return;
   const op=pending.current;
   if(op){
    if(confirmsWithdrawalReadback(next,stage.id,op.command,op.ack)){pending.current=null;setUncertain(false);cb.current.onRefresh('Этап окончательно отменён. История сохранена.');return;}
    setUncertain(true);setNotice('Ответ об отмене не подтверждён. Показано текущее состояние; автоматического повторного запроса не было.');
    if(next.status!=='PUBLISHED'||next.revision!==op.command.expectedRevision)setNeedsStageRefresh(true);
   }else if(!withdrawalPreviewMatchesStage(next,stage)){setNeedsStageRefresh(true);setNotice('Этап изменился. Обновите список перед новым действием.');}
   setPreview(next);
  }catch(e){if(current(n)){
   if(denied(e)){cb.current.onDenied();return}
   setError(statusOf(e)===503||statusOf(e)===404?'Отмена календарного этапа пока недоступна на сервере.':'Не удалось сверить состояние этапа. Повторите проверку.');
  }}finally{if(current(n))setLoading(false)}
 }
 useEffect(()=>{mounted.current=true;void read();const frame=requestAnimationFrame(()=>{
  panelRef.current?.focus({preventScroll:true});panelRef.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 });return()=>{mounted.current=false;serial.current++;cancelAnimationFrame(frame)}},[endpoint,stage.revision]);
 useEffect(()=>{if(confirm){confirmRef.current?.focus({preventScroll:true});confirmRef.current?.scrollIntoView({block:'nearest'});}},[confirm]);
 const candidate=preview&&!uncertain&&!needsStageRefresh?withdrawalCommand(preview,reason,sampleOperation):null;
 const blocked=disabled||loading||busy||lock.current;
 function prepare(event:FormEvent){event.preventDefault();if(!candidate||blocked)return;setConfirm(true);setError('');setNotice('')}
 async function withdraw(){
  if(!preview||!candidate||!confirm||blocked||uncertain||needsStageRefresh)return;
  let command:WithdrawalCommand|null;try{command=withdrawalCommand(preview,reason,crypto.randomUUID())}catch{setError('Не удалось подготовить безопасную операцию.');return}
  if(!command)return;
  lock.current=true;setBusy(true);setUncertain(true);setConfirm(false);setError('');setNotice('');cb.current.onBusyChange(true);
  const op:Pending={command,ack:null};pending.current=op;
  const n=++serial.current;
  try{
   const raw=await apiPostOnce<unknown>(endpoint,command);op.ack=confirmsWithdrawalReceipt(raw,stage.id,command);
  }catch(e){if(current(n)&&denied(e)){pending.current=null;cb.current.onDenied();return}}
  finally{
   lock.current=false;cb.current.onBusyChange(false);
   if(mounted.current){setBusy(false);if(pending.current===op)void read();}
  }
 }
 function close(){if(busy||lock.current)return;if(uncertain||needsStageRefresh)cb.current.onRefresh('Список этапов сверяется с сервером.');else onClose()}
 const canonical=withdrawalReason(reason);
 return <section ref={panelRef} tabIndex={-1} className="partner-draft-form calendar-publication-panel calendar-withdrawal-panel" aria-label="Отмена календарного этапа" aria-busy={loading||busy}>
  <header className="calendar-publication-head"><div className="partner-draft-form-heading"><CalendarX size={18} aria-hidden/><h3>{stage.status==='CANCELLED'?'История отмены':'Отмена этапа в календаре'}</h3></div><button type="button" className="secondary-button compact" disabled={busy} onClick={close}>Закрыть</button></header>
  <div className="calendar-publication-stage"><strong>{stage.name}</strong><span>{formatDate(stage.calendarDate)}</span></div>
  <p className="national-stage-notice"><ShieldCheck size={16} aria-hidden/><span>{stage.status==='CANCELLED'?'Этап исключён из активного календаря; восстановление не предусмотрено.':'Отмена уберёт этап из активного календаря. Это окончательное действие, а не удаление этапа или возврат в черновик.'}</span></p>
  {loading&&<p role="status">Сверяем полномочие и историю этапа…</p>}{busy&&<p role="status">Отменяем этап…</p>}
  {notice&&<p role="status" className="partner-draft-message">{notice}</p>}{error&&<p role="alert" className="partner-draft-message">{error}</p>}
  {preview?.withdrawal&&<div className="calendar-publication-result"><strong>Окончательно отменён</strong><span>Причина: {preview.withdrawal.reason}</span></div>}
  {preview?.blocker&&!(preview.withdrawal&&preview.blocker==='ALREADY_WITHDRAWN')&&<p role="status" className="partner-draft-message">{withdrawalBlockerText[preview.blocker]}</p>}
  {needsStageRefresh&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>cb.current.onRefresh('Список этапов сверяется с сервером.')}>Обновить список этапов</button>}
  {!needsStageRefresh&&!preview&&!busy&&!loading&&<button type="button" className="secondary-button" onClick={()=>void read()}><RefreshCw size={15} aria-hidden/>Сверить статус</button>}
  {uncertain&&preview&&!needsStageRefresh&&!loading&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void read()}><RefreshCw size={15} aria-hidden/>Сверить отмену ещё раз</button>}
  {preview?.withdrawAuthorized&&!uncertain&&!needsStageRefresh&&<>
   <form onSubmit={prepare} aria-label="Окончательная отмена">
    <fieldset disabled={blocked||confirm} className="calendar-withdrawal-form"><legend className="sr-only">Причина окончательной отмены</legend>
     <label>Причина отмены<textarea aria-label="Причина отмены" required rows={3} maxLength={240} value={reason} onChange={event=>{setReason(event.target.value);setConfirm(false);setError('')}} placeholder="Например, площадка недоступна" aria-describedby="withdrawal-reason-hint"/><small id="withdrawal-reason-hint">Укажите причину одной строкой. Она сохранится в истории этапа. {canonical?.length??0}/240</small></label>
    </fieldset>
    {reason&&!canonical&&<p role="alert" className="partner-draft-message">Причина должна содержать от 1 до 240 символов без переносов строк и управляющих символов.</p>}
    {!confirm&&<div className="calendar-publication-actions"><button type="submit" className="danger-button calendar-withdrawal-primary" disabled={!candidate||blocked}><CalendarX size={16} aria-hidden/>Отменить этап</button></div>}
   </form>
   {confirm&&candidate&&<div ref={confirmRef} tabIndex={-1} className="calendar-publication-confirm calendar-withdrawal-confirm" role="alert"><strong>Подтвердить окончательную отмену?</strong><p>Причина: {candidate.reason}.</p><p>Этап будет отменён без возможности возвращения в черновик. Его дата, номер и история сохранятся. Регистрация останется закрытой; оплата и результаты не изменятся.</p><div className="partner-draft-actions"><button type="button" className="danger-button calendar-withdrawal-primary" disabled={!candidate||blocked} onClick={()=>void withdraw()}>Подтвердить отмену этапа</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Вернуться</button></div></div>}
  </>}
 </section>;
}
