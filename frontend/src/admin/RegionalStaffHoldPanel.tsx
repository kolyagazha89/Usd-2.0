import {useEffect,useRef,useState} from 'react';
import {ClipboardCheck,ShieldCheck,RefreshCw,History} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {confirmsHoldReadback,confirmsHoldWrite,holdActionAvailable,holdRequest,isHoldUnavailable,matchesHoldScope,parseHoldProjection,type HoldKind,type HoldProjection} from './regional-staff-hold-model';
import type {RegionalStaffAssignment,RegionalStaffCountry,RegionalStaffTemplate} from './regional-staff-draft-model';
type Props={userId:string;assignment:RegionalStaffAssignment|null;countries:RegionalStaffCountry[];roles:RegionalStaffTemplate[];disabled:boolean;onBusyChange:(busy:boolean)=>void;onDraftRefresh:()=>void;onDenied:()=>void;authorityLocked?:boolean;onDurableChange?:()=>void};
const statusText={NONE:'Подготовка не записана',PREPARED_HOLD:'Подготовка записана · права не выданы',STALE_HOLD:'Подготовка устарела · права не выданы',CANCELLED_HOLD:'Подготовка отменена · права не выданы'} as const;
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;

export default function RegionalStaffHoldPanel({userId,assignment,countries,roles,disabled,onBusyChange,onDraftRefresh,onDenied,authorityLocked=false,onDurableChange}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/activation-hold';
 const [data,setData]=useState<HoldProjection|null>(null),[hidden,setHidden]=useState(false),[seen,setSeen]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<HoldKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),accessDenied=useRef(false),busyRef=useRef(onBusyChange);busyRef.current=onBusyChange;
 useEffect(()=>{mounted.current=true;accessDenied.current=false;void read();return()=>{mounted.current=false;serial.current++;if(lock.current)busyRef.current(false)}},[endpoint]);
 function deniedAccess(){
  if(!mounted.current||accessDenied.current)return;
  // A denial invalidates every private projection and any in-flight read,
  // not merely this panel. The parent removes the draft and edit controls.
  accessDenied.current=true;serial.current++;setData(null);setConfirm(null);setNotice('');setError('');setLoading(false);setHidden(true);onDenied();
 }
 const current=(n:number)=>mounted.current&&!accessDenied.current&&serial.current===n;
 async function read(preserveNotice=false){
  if(!mounted.current||accessDenied.current)return null;
  const n=++serial.current;
  setLoading(true);setData(null);setError('');setConfirm(null);setHidden(false);if(!preserveNotice)setNotice('');
  try{
   const next=parseHoldProjection(await apiGet<unknown>(endpoint),userId);
   if(!next||next.status!=='NONE'&&next.replayed)throw Error('Invalid projection');
   if(!current(n))return null;
   setData(next);setSeen(true);return next;
  }catch(e){
   if(current(n)){if(statusOf(e)===401||statusOf(e)===403)deniedAccess();else if(isHoldUnavailable(e))setHidden(true);else{setSeen(true);setError('Не удалось подтвердить журнал подготовки. Операции недоступны.');}}
   return null;
  }finally{if(current(n))setLoading(false)}
 }
 async function write(kind:HoldKind){
  if(disabled||authorityLocked||loading||lock.current||accessDenied.current||confirm!==kind||!data)return;
  let body:ReturnType<typeof holdRequest>;
  try{body=holdRequest(data,assignment,kind,crypto.randomUUID())}catch{setError('Не удалось создать безопасный идентификатор операции.');setConfirm(null);return;}
  if(!body)return;
  lock.current=true;setBusy(true);busyRef.current(true);setConfirm(null);setData(null);setError('');setNotice('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{
    const receipt=parseHoldProjection(await apiPostOnce<unknown>(endpoint,body),userId);
    confirmed=confirmsHoldWrite(receipt,body);
   }catch(e){
    // Explicit auth denial is not an ambiguous write. Clear the parent's
    // private data immediately; do not make a follow-up read on stale authority.
    if(statusOf(e)===401||statusOf(e)===403){if(current(n))deniedAccess();return;}
    // Other failures are ambiguous: authoritative GET only, never replay POST.
   }
   if(!current(n))return;
   setNotice(confirmed?'Сервер подтвердил запись. Проверяем последнюю версию журнала.':'Ответ о сохранении не подтверждён. Проверяем фактический журнал; повторной записи не было.');
   const readSerial=serial.current+1;const latest=await read(true);
   if(current(readSerial)){
    if(latest&&confirmsHoldReadback(latest,body)){
     setNotice(latest.status==='STALE_HOLD'?'Запись найдена, но подготовка уже устарела. Действующие права не изменены.':latest.status==='CANCELLED_HOLD'?'Отмена записана. Действующие права и сеансы не изменены.':'Подготовка записана. Действующие права и сеансы не изменены.');
    }else if(latest)setNotice(confirmed?'Запись была подтверждена, но текущая версия журнала уже изменилась. Показаны актуальные данные.':'Состояние сверено с сервером. Проверьте текущий журнал перед новым действием.');
    else setNotice('Результат не подтверждён. Сначала обновите журнал; повторной записи не было.');
    onDurableChange?.();
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);busyRef.current(false)}}
 }
 if(hidden||!seen)return null;
 const scope=data?.status==='NONE'?data.preparationCandidate:data??null;
 const candidate=data?.preparationCandidate;
 const candidateMismatch=!!candidate&&!matchesHoldScope(candidate,assignment);
 const historicalMismatch=!!data&&data.status!=='NONE'&&!matchesHoldScope(data,assignment);
 const canPrepare=!authorityLocked&&holdActionAvailable(data,assignment,'PREPARED_HOLD');
 const canCancel=!authorityLocked&&holdActionAvailable(data,assignment,'CANCELLED_HOLD');
 const controlsLocked=disabled||loading||busy;
 const role=scope&&roles.find(x=>x.role===scope.role);
 const country=scope&&countries.find(x=>x.countryCode===scope.countryCode&&x.seriesCode===scope.seriesCode);
 return <section className="regional-staff-hold" aria-label="Журнал подготовки регионального назначения" aria-busy={loading||busy}>
  <header className="regional-staff-heading"><div><h4><ClipboardCheck size={17} aria-hidden="true"/> Журнал подготовки доступа</h4><p className="regional-staff-muted">Запись предварительного решения, не выдача полномочий.</p></div><button type="button" className="secondary-button compact" onClick={()=>void read()} disabled={controlsLocked||!!confirm}><RefreshCw size={14} aria-hidden="true"/>Обновить журнал</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden="true"/><p>Даже подтверждённая подготовка <strong>не меняет права</strong>, роль, страну пользователя и его текущие сеансы. Применение полномочий в этой версии недоступно.</p></div>
  {loading?<p className="regional-staff-muted" role="status">Сверяем журнал подготовки…</p>:busy?<p role="status">Записываем решение…</p>:null}
  {error&&<p className="regional-staff-error" role="alert">{error}</p>}
  {notice&&<p className="regional-staff-muted" role="status">{notice}</p>}
  {data&&<div className="regional-staff-current">
   <span className="regional-staff-caption"><History size={14} aria-hidden="true"/> {data.status==='NONE'?'Текущая готовность':'Последняя запись в журнале'}</span>
   <strong>{statusText[data.status]}</strong>
   {scope&&<><span>{role?.label??(scope.role==='JUDGE'?'Судья':'Партнёр')} · {country?.countryName??scope.countryCode} ({scope.countryCode})</span><span>Серия: {scope.seriesCode}</span><span>{scope.stageId?<>Только этап · ID: <code>{scope.stageId}</code></>:'Вся национальная серия'}</span></>}
   {data.status!=='NONE'&&<><span>Версия записи: {data.generation} · <time dateTime={data.createdAt}>{new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(data.createdAt))}</time></span><span>Зафиксировано при подготовке: сеансов {data.observedSessionCount}, групп сеансов {data.observedFamilyCount}. Ни один не отозван.</span></>}
   {data.status==='STALE_HOLD'&&<p className="regional-staff-muted">Назначение, область доступа или состояние сеансов изменились. {authorityLocked?'Подготовка связана с журналом полномочий; используйте отдельное управление доступом.':'Старую подготовку можно только отменить.'}</p>}
   {historicalMismatch&&<p className="regional-staff-muted">Запись относится к прежнему черновику назначения. История сохранена.</p>}
   {data.status==='NONE'&&!candidate&&<p className="regional-staff-muted">Сервер не подтвердил готовность текущего черновика к подготовке.</p>}
   {data.status==='CANCELLED_HOLD'&&candidate&&<p className="regional-staff-muted">Новая подготовка возможна для текущего черновика: {candidate.role==='JUDGE'?'судья':'партнёр'}, {candidate.countryCode} · {candidate.seriesCode}{candidate.stageId?' · этап '+candidate.stageId:' · вся серия'}.</p>}
  </div>}
  {candidateMismatch&&<p className="regional-staff-muted" role="status">Сохранённое назначение отличается от последней серверной проверки. <button type="button" className="secondary-button compact" disabled={controlsLocked} onClick={onDraftRefresh}>Сверить назначение</button></p>}
  {confirm&&!authorityLocked&&<div className="regional-staff-hold-confirm" role="alert"><p><strong>{confirm==='PREPARED_HOLD'?'Записать подготовку для этого черновика?':'Отменить последнюю подготовку?'}</strong> Действующие полномочия пользователя и его сеансы останутся без изменений.</p><div className="regional-staff-actions"><button type="button" className="primary-button" disabled={controlsLocked} onClick={()=>void write(confirm)}>{confirm==='PREPARED_HOLD'?'Подтвердить подготовку':'Подтвердить отмену подготовки'}</button><button type="button" className="secondary-button" disabled={controlsLocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&data&&(canPrepare||canCancel)&&<div className="regional-staff-actions">{canPrepare&&<button type="button" className="primary-button" disabled={controlsLocked} onClick={()=>setConfirm('PREPARED_HOLD')}>Записать подготовку</button>}{canCancel&&<button type="button" className="secondary-button" disabled={controlsLocked} onClick={()=>setConfirm('CANCELLED_HOLD')}>Отменить подготовку</button>}</div>}
 </section>;
}
