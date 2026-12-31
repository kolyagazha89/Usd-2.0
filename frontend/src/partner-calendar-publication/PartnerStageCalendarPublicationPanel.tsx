import {useEffect,useRef,useState,type FormEvent} from 'react';
import {CalendarCheck,Clock3,Globe2,RefreshCw,ShieldCheck} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import type {NationalStage} from '../partner-national-stages/partner-national-stage-model';
import {calendarPublicationPath,calendarPublicationOptionsPath,parsePublicationPreview,previewMatchesStage,publicationOptionsBody,parsePublicationOptions,publicationCommand,confirmsPublicationReceipt,confirmsPublicationReadback,formatUtcOffset,publicationBlockerText,type PublicationPreview,type PublicationOptions,type PublicationCommand,type CalendarPublicationReceipt} from './partner-calendar-publication-model';
import './partner-calendar-publication.css';

type Props={stage:NationalStage;disabled:boolean;onClose:()=>void;onBusyChange:(busy:boolean)=>void;onRefresh:(notice?:string)=>void;onDenied:()=>void};
type Pending={prior:PublicationPreview;command:PublicationCommand;ack:CalendarPublicationReceipt|null};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const denied=(e:unknown)=>[401,403].includes(statusOf(e)??0);
const formatDate=(day:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
const utcLabel=(instant:string)=>formatDate(instant.slice(0,10))+' · '+instant.slice(11,16)+' UTC';
const normalizeLocalTime=(value:string)=>{const digits=value.replace(/[^0-9]/g,'').slice(0,4);return digits.length>2?digits.slice(0,2)+':'+digits.slice(2):digits};
const sampleOperation='00000000-0000-4000-8000-000000000001';
export default function PartnerStageCalendarPublicationPanel({stage,disabled,onClose,onBusyChange,onRefresh,onDenied}:Props){
 const endpoint=calendarPublicationPath(stage.id);
 const [preview,setPreview]=useState<PublicationPreview|null>(null),[loading,setLoading]=useState(true),[checking,setChecking]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[zone,setZone]=useState(''),[localTime,setLocalTime]=useState(''),[options,setOptions]=useState<PublicationOptions|null>(null),[selected,setSelected]=useState(''),[confirm,setConfirm]=useState(false),[uncertain,setUncertain]=useState(false),[needsStageRefresh,setNeedsStageRefresh]=useState(false);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),pending=useRef<Pending|null>(null),panelRef=useRef<HTMLElement>(null),confirmRef=useRef<HTMLDivElement>(null);
 const cb=useRef({onBusyChange,onRefresh,onDenied});cb.current={onBusyChange,onRefresh,onDenied};
 const current=(n:number)=>mounted.current&&serial.current===n;
 function resetOptions(){setOptions(null);setSelected('');setConfirm(false)}
 async function read(){
  if(!mounted.current||lock.current)return;const n=++serial.current;
  setPreview(null);setLoading(true);setError('');setNotice('');setChecking(false);setNeedsStageRefresh(false);resetOptions();
  try{
   const next=parsePublicationPreview(await apiGet<unknown>(endpoint),stage.id);if(!next)throw Error('Invalid publication preview');
   if(!current(n))return;
   const op=pending.current;
   if(op){
    if(confirmsPublicationReadback(next,op.command,op.prior,op.ack)){pending.current=null;setUncertain(false);cb.current.onRefresh('Этап опубликован в календаре. Регистрация закрыта.');return;}
    setUncertain(true);setNotice('Ответ о публикации не подтверждён. Показано текущее состояние; автоматического повторного запроса не было.');
    if(next.status!=='DRAFT'||next.revision!==op.prior.revision)setNeedsStageRefresh(true);
   }else if(!previewMatchesStage(next,stage)){setNeedsStageRefresh(true);setNotice('Этап изменился. Обновите список этапов перед новым действием.');}
   setPreview(next);
   if(!next.zones.includes(zone))setZone(next.zones.length===1?next.zones[0]:'');
  }catch(e){if(current(n)){
   if(denied(e)){cb.current.onDenied();return}
   setError(statusOf(e)===503||statusOf(e)===404?'Публикация календаря пока недоступна на сервере.':'Не удалось сверить статус публикации. Повторите проверку.');
  }}finally{if(current(n))setLoading(false)}
 }
 useEffect(()=>{mounted.current=true;void read();const frame=requestAnimationFrame(()=>{
  panelRef.current?.focus({preventScroll:true});panelRef.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 });return()=>{mounted.current=false;serial.current++;cancelAnimationFrame(frame)}},[endpoint,stage.revision]);
 useEffect(()=>{if(confirm){confirmRef.current?.focus({preventScroll:true});confirmRef.current?.scrollIntoView({block:'nearest'});}},[confirm]);
 const readyBody=preview&&!uncertain&&!needsStageRefresh?publicationOptionsBody(preview,zone,localTime):null;
 const exactCommand=preview&&options&&!uncertain&&!needsStageRefresh?publicationCommand(preview,options,selected,sampleOperation):null;
 const blocked=disabled||loading||checking||busy||lock.current;
 async function check(event:FormEvent){
  event.preventDefault();if(!preview||!readyBody||blocked)return;
  const snapshot=preview,body=readyBody,n=++serial.current;resetOptions();setError('');setNotice('');setChecking(true);
  try{
   const next=parsePublicationOptions(await apiPostOnce<unknown>(calendarPublicationOptionsPath(stage.id),body),snapshot,body);
   if(!next)throw Error('Invalid timezone options');if(!current(n))return;
   setOptions(next);setSelected(next.options.length===1?next.options[0].startsAt:'');
  }catch(e){if(current(n)){
   if(denied(e)){cb.current.onDenied();return}
   if(statusOf(e)===409){setError('Настройки времени или этап изменились. Сверьте данные перед повторной проверкой.');setNeedsStageRefresh(true)}
   else if(statusOf(e)===429)setError('Слишком много проверок времени. Подождите и повторите.');
   else setError('Не удалось подтвердить местное время. Публикация заблокирована.');
  }}finally{if(current(n))setChecking(false)}
 }
 async function publish(){
  if(!preview||!options||!exactCommand||!confirm||blocked||uncertain||needsStageRefresh)return;
  const snapshot=preview;let command:PublicationCommand|null;try{command=publicationCommand(snapshot,options,selected,crypto.randomUUID())}catch{setError('Не удалось подготовить безопасную операцию.');return}
  if(!command)return;
  lock.current=true;setBusy(true);setUncertain(true);setConfirm(false);setError('');setNotice('');cb.current.onBusyChange(true);
  const op:Pending={prior:snapshot,command,ack:null};pending.current=op;
  const n=++serial.current;
  try{
   const raw=await apiPostOnce<unknown>(endpoint,command);op.ack=confirmsPublicationReceipt(raw,stage.id,command,snapshot);
  }catch(e){if(current(n)&&denied(e)){pending.current=null;cb.current.onDenied();return}}
  finally{
   lock.current=false;cb.current.onBusyChange(false);
   if(mounted.current){setBusy(false);if(pending.current===op)void read();}
  }
 }
 const chosen=options?.options.find(x=>x.startsAt===selected);
 return <section ref={panelRef} tabIndex={-1} className="partner-draft-form calendar-publication-panel" aria-label="Публикация этапа в календаре" aria-busy={loading||checking||busy}>
  <header className="calendar-publication-head"><div className="partner-draft-form-heading"><CalendarCheck size={18} aria-hidden/><h3>{stage.status==='CANCELLED'?'История расписания':stage.status==='PUBLISHED'?'Расписание этапа':'Публикация в календаре'}</h3></div><button type="button" className="secondary-button compact" disabled={busy} onClick={onClose}>Закрыть</button></header>
  <div className="calendar-publication-stage"><strong>{stage.name}</strong><span>{formatDate(stage.calendarDate)}</span></div>
  <p className="national-stage-notice"><ShieldCheck size={16} aria-hidden/><span>{stage.status==='CANCELLED'?'Этап окончательно отменён. Доступна только сохранённая история расписания.':'Публикация добавит этап в национальный календарь. Регистрация останется закрытой; оплата и результаты не изменяются.'}</span></p>
  {loading&&<p role="status">Сверяем полномочие и состояние этапа…</p>}{busy&&<p role="status">Публикуем этап…</p>}
  {notice&&<p role="status" className="partner-draft-message">{notice}</p>}{error&&<p role="alert" className="partner-draft-message">{error}</p>}
  {preview?.publication&&<div className="calendar-publication-result"><strong>{preview.status==='CANCELLED'?'История публикации отменённого этапа':'Опубликовано в календаре'}</strong><span><Clock3 size={15} aria-hidden/> {formatDate(preview.publication.calendarDate)} · {preview.publication.localTime} местное время</span><span><Globe2 size={15} aria-hidden/> {preview.publication.timeZone} · {utcLabel(preview.publication.startsAt)}</span><span>При первоначальной публикации регистрация была закрыта.</span></div>}
  {preview?.blocker&&<p role="status" className="partner-draft-message">{publicationBlockerText[preview.blocker]}</p>}
  {needsStageRefresh&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>cb.current.onRefresh('Список этапов сверяется с сервером.')}>Обновить список этапов</button>}
  {!needsStageRefresh&&!preview&&!busy&&!loading&&<button type="button" className="secondary-button" onClick={()=>void read()}><RefreshCw size={15} aria-hidden/>Сверить статус</button>}
  {uncertain&&preview&&!needsStageRefresh&&!loading&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void read()}><RefreshCw size={15} aria-hidden/>Сверить публикацию ещё раз</button>}
  {preview?.publishAuthorized&&!uncertain&&!needsStageRefresh&&<>
   <form onSubmit={check} aria-label="Проверка местного времени">
    <fieldset disabled={blocked||confirm}><legend className="sr-only">Местное время этапа</legend>
     <label>Часовой пояс<select value={zone} required onChange={event=>{setZone(event.target.value);resetOptions();setError('')}}><option value="">Выберите часовой пояс</option>{preview.zones.map(z=><option key={z} value={z}>{z}</option>)}</select></label>
     <label>Местное время<input type="text" inputMode="numeric" placeholder="10:00" maxLength={5} pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]" required value={localTime} onChange={event=>{setLocalTime(normalizeLocalTime(event.target.value));resetOptions();setError('')}}/></label>
    </fieldset>
    <div className="calendar-publication-actions"><button type="submit" className="secondary-button" disabled={!readyBody||blocked||confirm}><Clock3 size={16} aria-hidden/>{checking?'Проверяем время…':'Проверить время на сервере'}</button></div>
   </form>
   {options&&options.options.length===0&&<p role="alert" className="partner-draft-message">Такого местного времени в выбранном часовом поясе нет из-за перевода часов. Выберите другое время.</p>}
   {options&&options.options.length>0&&<div className="calendar-publication-result"><strong>{options.options.length===2?'Это время встречается дважды. Выберите точное смещение.':'Время подтверждено сервером'}</strong>
    {options.options.length===2?<fieldset disabled={blocked||confirm} className="calendar-offset-options"><legend className="sr-only">Выбор смещения времени</legend>{options.options.map(row=><label key={row.startsAt}><input type="radio" name="calendar-offset" value={row.startsAt} checked={selected===row.startsAt} onChange={()=>{setSelected(row.startsAt);setConfirm(false)}}/><span>{formatUtcOffset(row.utcOffsetSeconds)} · {utcLabel(row.utcInstant)}</span></label>)}</fieldset>:chosen&&<span>{formatUtcOffset(chosen.utcOffsetSeconds)} · {utcLabel(chosen.utcInstant)}</span>}
   </div>}
   {chosen&&exactCommand&&!confirm&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm(true)}><CalendarCheck size={17} aria-hidden/>Опубликовать в календаре</button>}
   {confirm&&chosen&&<div ref={confirmRef} tabIndex={-1} className="calendar-publication-confirm" role="alert"><strong>Подтвердить публикацию этапа?</strong><p>{formatDate(preview.calendarDate)} · {localTime} · {zone} · {formatUtcOffset(chosen.utcOffsetSeconds)}.</p><p>Этап станет виден в календаре своей страны. Регистрация останется закрытой.</p><div className="partner-draft-actions"><button type="button" className="primary-button" disabled={!exactCommand||blocked} onClick={()=>void publish()}>Подтвердить публикацию</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Отмена</button></div></div>}
  </>}
 </section>;
}
