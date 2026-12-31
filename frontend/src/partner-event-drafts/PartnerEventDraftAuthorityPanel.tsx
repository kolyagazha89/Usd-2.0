import {useEffect,useRef,useState} from 'react';
import {CalendarPlus,RefreshCw,ShieldCheck,AlertTriangle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {regionalCountryName} from '../regional-calendar/regional-calendar-model';
import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model';
import type {AuthorityState} from '../admin/RegionalStaffCalendarAuthorityPanel';
import {partnerEventDraftUiAvailable} from './partner-event-draft-gate';
import {authorityActionAvailable,authorityCommand,confirmsAuthorityCommand,confirmsAuthorityHistory,parsePartnerAuthority,type AuthorityKind,type PartnerAuthority} from './partner-event-draft-model';
type Props={historicalOnly?:boolean;userId:string;assignment:RegionalStaffAssignment|null;calendarState:AuthorityState;disabled:boolean;refreshSerial:number;onBusyChange:(busy:boolean)=>void;onDenied:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
export default function PartnerEventDraftAuthorityPanel({historicalOnly=false,userId,assignment,calendarState,disabled,refreshSerial,onBusyChange,onDenied}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/event-draft-authority';
 const [data,setData]=useState<PartnerAuthority|null>(null),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[hidden,setHidden]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<AuthorityKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),known=useRef<Exclude<PartnerAuthority,{status:'NONE'}>|null>(null);
 const cb=useRef({onBusyChange,onDenied});cb.current={onBusyChange,onDenied};
 const gate=!historicalOnly&&partnerEventDraftUiAvailable();
 const context=endpoint+':'+refreshSerial+':'+calendarState;
 const [resolved,setResolved]=useState('');
 const current=(n:number)=>mounted.current&&!denied.current&&serial.current===n;
 function deny(){if(denied.current)return;denied.current=true;serial.current++;setData(null);setConfirm(null);setError('');setNotice('');setHidden(true);setReading(false);cb.current.onDenied()}
 async function read(preserveNotice=false){
  if(!mounted.current||denied.current)return null;const n=++serial.current;
  setData(null);setReading(true);setError('');setConfirm(null);if(!preserveNotice)setNotice('');
  try{
   const next=parsePartnerAuthority(await apiGet<unknown>(endpoint),userId,'GET');
   if(!next||!confirmsAuthorityHistory(known.current,next))throw Error('Invalid authority history');
   if(!current(n))return null;
   if(next.status!=='NONE')known.current=next;
   setData(next);setResolved(context);setHidden(next.status==='NONE'&&(historicalOnly||!next.preparation&&assignment?.role!=='PARTNER'));return next;
  }catch(e){if(current(n)){
   if(statusOf(e)===401||statusOf(e)===403)deny();
   else if(statusOf(e)===404&&!known.current){setHidden(true);setResolved(context)}
   else {setHidden(false);setError('Не удалось сверить полномочие на черновики. Действия заблокированы; повторите проверку.')}
  }return null;}
  finally{if(current(n))setReading(false)}
 }
 useEffect(()=>{mounted.current=true;denied.current=false;void read();
  return()=>{mounted.current=false;serial.current++;if(lock.current)cb.current.onBusyChange(false)}
 },[context]);
 const visible=resolved===context?data:null;
 const blocked=disabled||reading||busy||lock.current||resolved!==context;
 const grant=calendarState==='active'&&authorityActionAvailable(visible,assignment,'ACTIVE_DRAFT_ONLY',gate);
 const revoke=authorityActionAvailable(visible,assignment,'REVOKED_DRAFT_ONLY',gate);
 async function write(kind:AuthorityKind){
  if(blocked||!visible||confirm!==kind||(kind==='ACTIVE_DRAFT_ONLY'&&!grant)||(kind==='REVOKED_DRAFT_ONLY'&&!revoke))return;
  const prior=visible;let command:ReturnType<typeof authorityCommand>;
  try{command=authorityCommand(prior,assignment,kind,crypto.randomUUID(),gate)}catch{setError('Не удалось создать идентификатор операции.');setConfirm(null);return}
  if(!command)return;
  lock.current=true;setBusy(true);cb.current.onBusyChange(true);setData(null);setConfirm(null);setNotice('');setError('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsAuthorityCommand(parsePartnerAuthority(await apiPostOnce<unknown>(endpoint,command),userId,'POST'),command,prior)}
   catch(e){if(statusOf(e)===401||statusOf(e)===403){if(current(n))deny();return}}
   if(!current(n))return;
   setNotice(confirmed?'Ответ о записи подтверждён. Сверяем текущую запись.':'Ответ о записи не подтверждён. Сверяем журнал без повторной операции.');
   const nextSerial=serial.current+1,next=await read(true);
   if(current(nextSerial)){
    if(confirmsAuthorityCommand(next,command,prior))setNotice(kind==='ACTIVE_DRAFT_ONLY'?'Право на собственные предложения записано. Прежние сеансы пользователя завершены.':'Отзыв записан. Прежние сеансы пользователя завершены.');
    else if(next)setNotice('Показана последняя подтверждённая запись. Перед новым действием проверьте состояние журнала.');
    else setNotice('Результат не подтверждён. Повторите проверку; автоматической повторной записи не было.');
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);cb.current.onBusyChange(false)}}
 }
 if(hidden||visible?.status==='NONE'&&(historicalOnly||assignment?.role!=='PARTNER'))return null;
 const scope=visible?.status==='NONE'?visible.preparation:visible;
 return <section className="regional-staff-hold" aria-label="Полномочие черновиков мероприятий" aria-busy={reading||busy}>
  <header className="regional-staff-heading"><div><h4><CalendarPlus size={17} aria-hidden/> {historicalOnly?'Архив полномочий предложений':'Предложения мероприятий'}</h4><p className="regional-staff-muted">{historicalOnly?'Прежний порядок · только отзыв':'Отдельное право партнёра · собственные черновики'}</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||!!confirm} onClick={()=>void read()}><RefreshCw size={14} aria-hidden/>Сверить полномочие</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden/><p>{historicalOnly?'Сохранены исторические записи. Новые полномочия предложений не выдаются. Действующие записи можно отозвать.':<>Партнёр может предложить название, город и дату для своего национального сезона. Это <strong>не создание этапа</strong>, не публикация, не регистрация и не финансовые права.</>}</p></div>
  {reading&&<p role="status">Сверяем журнал полномочий…</p>}{busy&&!reading&&<p role="status">Записываем решение…</p>}
  {error&&<p role="alert" className="regional-staff-error">{error}</p>}{notice&&<p role="status" className="regional-staff-success">{notice}</p>}
  {visible&&<div className="regional-staff-current"><span className="regional-staff-caption">Последняя проверенная запись</span><strong>{visible.status==='NONE'?'Отдельное право не выдано':visible.status==='ACTIVE_DRAFT_ONLY'?'Право записано в журнале':'Право терминально отозвано'}</strong>
   {scope&&<><span>{regionalCountryName(scope.countryCode)} · {scope.seriesCode}</span><span>Только собственные предложения национальной серии</span></>}
   {visible.status==='NONE'&&<p className="regional-staff-muted">{!gate?'Новые выдачи отключены в этой сборке.':!visible.releaseEnabled?'Серверный выпуск отключён.':!visible.preparation||calendarState!=='active'?'Сначала необходим действующий доступ партнёра к региональному календарю.':!grant?'Сохранённое назначение отличается от серверной подготовки. Сверьте его.':'Точное назначение подтверждено сервером. Выдача требует отдельного решения.'}</p>}
   {visible.status!=='NONE'&&<span>Версия: {visible.generation} · завершено сеансов при операции: {visible.revokedSessionCount}</span>}
   {visible.status==='ACTIVE_DRAFT_ONLY'&&<p className="regional-staff-muted">Запись не означает текущую доступность: сервер проверяет действующее полномочие при каждом запросе партнёра. {visible.releaseEnabled?'':'Серверный выпуск отключён; терминальный отзыв доступен.'}</p>}
   {visible.status==='REVOKED_DRAFT_ONLY'&&<p className="regional-staff-muted">Повторная выдача по этой записи не предусмотрена. Календарное и глобальное полномочия не изменяются.</p>}
  </div>}
  {confirm&&<div className="regional-staff-hold-confirm" role="alert"><p><AlertTriangle size={17} aria-hidden/> <strong>{confirm==='ACTIVE_DRAFT_ONLY'?'Выдать право на собственные предложения?':'Терминально отозвать право?'}</strong></p><p>{confirm==='ACTIVE_DRAFT_ONLY'?'Все прежние сеансы пользователя будут завершены. Потребуется войти заново. Управление настоящими этапами, публикация и финансовые права не выдаются.':'Пользователь потеряет доступ к предложениям, все текущие сеансы будут завершены. Повторная выдача по этой записи недоступна.'}</p><div className="regional-staff-actions"><button type="button" className={confirm==='ACTIVE_DRAFT_ONLY'?'primary-button':'danger-button'} disabled={blocked||(confirm==='ACTIVE_DRAFT_ONLY'&&!grant)} onClick={()=>void write(confirm)}>{confirm==='ACTIVE_DRAFT_ONLY'?'Подтвердить выдачу и завершение сеансов':'Подтвердить отзыв и завершение сеансов'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&(grant||revoke)&&<div className="regional-staff-actions">{grant&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm('ACTIVE_DRAFT_ONLY')}>Разрешить собственные предложения</button>}{revoke&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm('REVOKED_DRAFT_ONLY')}>Отозвать право на предложения</button>}</div>}
 </section>;
}
