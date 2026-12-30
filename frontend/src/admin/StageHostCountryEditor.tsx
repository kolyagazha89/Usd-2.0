import {useEffect,useRef,useState} from 'react';
import {Clock3,Globe2,RefreshCw,Save} from 'lucide-react';
import {tariffStageScheduleAdminView} from './stage-schedule-admin-view';
import type {StageScheduleFields} from '../public/stage-schedule-view';
import {apiGet,apiPut} from '../api';
import {hostCountryReason,hostCountryReceiptMatches,hostCountryWriteBody,parseHostCountry,type HostCountryRead} from './stage-host-country-model';
const endpoint=(id:string)=>'/competition-contexts/admin/stages/'+encodeURIComponent(id)+'/host-country';
const contextError='Не удалось подтвердить доступность изменения страны проведения.';
function errorCode(error:unknown):unknown{const e=error as {responseBody?:{code?:unknown;message?:unknown};message?:unknown}|null;return e?.responseBody?.code??e?.responseBody?.message??e?.message;}
function ScheduleReadback({stage}:{stage:StageScheduleFields}){
 const view=tariffStageScheduleAdminView(stage);
 return <div className="usd-fee-schedule" aria-label="Расписание этапа"><Clock3 size={20} aria-hidden="true"/><div><h3>{view.title}</h3>{view.time&&view.instant?<time dateTime={view.instant}><span>{view.date}</span><strong>{view.time}</strong></time>:view.date?<p>{view.date}</p>:null}{view.zone&&<p className="usd-fee-muted usd-fee-zone">{view.zone}</p>}<p className="usd-fee-muted">{view.description}</p></div></div>;
}
export default function StageHostCountryEditor({stageId,revision,onRefresh,scheduleStage}:{stageId:string;revision:number;onRefresh:()=>void;scheduleStage:StageScheduleFields|null}){
 const [read,setRead]=useState<{revision:number;data:HostCountryRead|null;error:string}|null>(null);
 const [choice,setChoice]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState('');
 const active=useRef(true),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{let live=true;setChoice('');setConfirmed(false);void apiGet<unknown>(endpoint(stageId)).then(raw=>{if(!live)return;const data=parseHostCountry(raw,stageId);setRead({revision,data,error:data?'':contextError})}).catch(()=>{if(live)setRead({revision,data:null,error:contextError})});return()=>{live=false}},[stageId,revision]);
 const current=revision===read?.revision?read:null,data=current?.data??null;
 const body=hostCountryWriteBody(data,choice,confirmed);
 function refresh(){if(lock.current)return;setChoice('');setConfirmed(false);setProblem('');setMessage('');onRefresh();}
 async function save(){if(!body||lock.current)return;lock.current=true;setBusy(true);setProblem('');setMessage('');setConfirmed(false);setChoice('');
  let responseConfirmed=false,error='';
  try{const receipt=await apiPut<unknown>(endpoint(stageId),body);responseConfirmed=hostCountryReceiptMatches(receipt,stageId,body);if(!responseConfirmed)error='Ответ сервера не подтвердил точный контекст.';}
  catch(e){const status=(e as {status?:number}|null)?.status;error=status===409?hostCountryReason(errorCode(e)):'Не удалось подтвердить сохранение страны проведения.';}
  try{const raw=await apiGet<unknown>(endpoint(stageId));const authoritative=parseHostCountry(raw,stageId);if(!active.current)return;if(authoritative&&hostCountryReceiptMatches(authoritative,stageId,body))setMessage('Страна проведения подтверждена актуальной карточкой сервера. Публикация страны и регистрация не изменены.');else setProblem((error|| (responseConfirmed?'Сервер подтвердил запись, но актуальная карточка отличается.':'Запись не подтверждена.'))+' Проверьте обновлённые данные перед новой операцией.');}
  catch{if(active.current)setProblem((error||'Не удалось проверить сохранение.')+' Обновите карточку. Не повторяйте операцию без сверки с сервером.');}
  finally{lock.current=false;if(active.current){setBusy(false);onRefresh();}}
 }
 return <section className="panel usd-fee-card" aria-label="Страна проведения"><div className="usd-fee-actions"><h2><Globe2 size={18} aria-hidden="true"/> Страна проведения</h2><button className="secondary-button compact" type="button" disabled={busy} onClick={refresh}><RefreshCw size={15}/>Обновить контекст</button></div>
  {!current?<div role="status" className="usd-fee-empty">Проверяем контекст этапа…</div>:current.error?<p className="usd-fee-error" role="alert">{current.error} Обновите контекст.</p>:null}
  {data&&<><p className="usd-fee-muted">Серия: <strong>{data.seriesCode}</strong> · Текущая страна проведения: <strong>{data.hostCountryCode??'Не указана'}</strong></p>
  {!data.canChange||!data.eligibleCountry?<p className="usd-fee-note" role="status">{hostCountryReason(data.reasonCode)}</p>:<><p className="usd-fee-muted">Допустимую страну определяет сервер. Указание страны не меняет сезон, серию, публикацию или открытие регистрации.</p>
   <fieldset className="usd-fee-fields" disabled={busy}><legend className="sr-only">Подтверждение страны проведения</legend><label>Подтверждённая страна<select value={choice} onChange={event=>{setChoice(event.target.value);setConfirmed(false);setMessage('');setProblem('')}}><option value="">Выберите страну</option><option value={data.eligibleCountry.code}>{data.eligibleCountry.name} · {data.eligibleCountry.code}{data.eligibleCountry.isEnabled?'':' · Черновик'}</option></select></label>
   <label className="usd-fee-check"><input type="checkbox" checked={confirmed} disabled={!choice} onChange={event=>setConfirmed(event.target.checked)}/>Подтверждаю страну фактического проведения этапа</label></fieldset>
   <button className="primary-button" type="button" disabled={!body||busy} onClick={()=>void save()}><Save size={16}/>{busy?'Сверяем данные…':'Сохранить страну проведения'}</button></>}</>}
  {scheduleStage&&<ScheduleReadback stage={scheduleStage}/>}
  {message&&<p role="status" className="usd-fee-note">{message}</p>}{problem&&<p role="alert" className="usd-fee-error">{problem}</p>}
 </section>;
}
