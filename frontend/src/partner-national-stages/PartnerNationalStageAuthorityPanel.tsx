import {useEffect,useRef,useState} from 'react';
import {CalendarPlus,RefreshCw,ShieldCheck,AlertTriangle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {regionalCountryName} from '../regional-calendar/regional-calendar-model';
import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model';
import type {AuthorityState} from '../admin/RegionalStaffCalendarAuthorityPanel';
import {partnerNationalStageUiAvailable} from './partner-national-stage-gate';
import {authorityActionAvailable,nationalAuthorityCommand,confirmsAuthorityCommand,confirmsAuthorityHistory,parseNationalStageAuthority,type NationalAuthorityKind,type NationalStageAuthority} from './partner-national-stage-authority-model';
type Props={userId:string;assignment:RegionalStaffAssignment|null;calendarState:AuthorityState;disabled:boolean;refreshSerial:number;onBusyChange:(busy:boolean)=>void;onDenied:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
export default function PartnerNationalStageAuthorityPanel({userId,assignment,calendarState,disabled,refreshSerial,onBusyChange,onDenied}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/national-stage-admin-authority';
 const [data,setData]=useState<NationalStageAuthority|null>(null),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[hidden,setHidden]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<NationalAuthorityKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),known=useRef<Exclude<NationalStageAuthority,{status:'NONE'}>|null>(null);
 const cb=useRef({onBusyChange,onDenied});cb.current={onBusyChange,onDenied};
 const gate=partnerNationalStageUiAvailable(),context=endpoint+':'+refreshSerial+':'+calendarState;
 const [resolved,setResolved]=useState('');
 const current=(n:number)=>mounted.current&&!denied.current&&serial.current===n;
 function deny(){if(denied.current)return;denied.current=true;serial.current++;setData(null);setConfirm(null);setError('');setNotice('');setHidden(true);setReading(false);cb.current.onDenied()}
 async function read(preserveNotice=false){
  if(!mounted.current||denied.current)return null;const n=++serial.current;
  setData(null);setReading(true);setError('');setConfirm(null);if(!preserveNotice)setNotice('');
  try{
   const next=parseNationalStageAuthority(await apiGet<unknown>(endpoint),userId,'GET');
   if(!next||!confirmsAuthorityHistory(known.current,next))throw Error('Invalid authority history');
   if(!current(n))return null;
   if(next.status!=='NONE')known.current=next;
   setData(next);setResolved(context);setHidden(next.status==='NONE'&&assignment?.role!=='PARTNER');return next;
  }catch(e){if(current(n)){
   if(statusOf(e)===401||statusOf(e)===403)deny();
   else if(!known.current&&!gate){setHidden(true);setResolved(context)}
   else{setHidden(false);setError('Не удалось сверить право управления этапами. Действия заблокированы; повторите проверку.')}
  }return null;}
  finally{if(current(n))setReading(false)}
 }
 useEffect(()=>{mounted.current=true;denied.current=false;void read();
  return()=>{mounted.current=false;serial.current++;if(lock.current)cb.current.onBusyChange(false)}
 },[context]);
 const visible=resolved===context?data:null;
 const blocked=disabled||reading||busy||lock.current||resolved!==context;
 const grant=calendarState==='active'&&authorityActionAvailable(visible,assignment,'ACTIVE_COUNTRY_ADMIN',gate);
 const revoke=authorityActionAvailable(visible,assignment,'REVOKED_COUNTRY_ADMIN',gate);
 async function write(kind:NationalAuthorityKind){
  if(blocked||!visible||confirm!==kind||(kind==='ACTIVE_COUNTRY_ADMIN'&&!grant)||(kind==='REVOKED_COUNTRY_ADMIN'&&!revoke))return;
  const prior=visible;let command:ReturnType<typeof nationalAuthorityCommand>;
  try{command=nationalAuthorityCommand(prior,assignment,kind,crypto.randomUUID(),gate)}catch{setError('Не удалось создать идентификатор операции.');setConfirm(null);return}
  if(!command)return;
  lock.current=true;setBusy(true);cb.current.onBusyChange(true);setData(null);setConfirm(null);setNotice('');setError('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsAuthorityCommand(parseNationalStageAuthority(await apiPostOnce<unknown>(endpoint,command),userId,'POST'),command,prior)}
   catch(e){if(statusOf(e)===401||statusOf(e)===403){if(current(n))deny();return}}
   if(!current(n))return;
   setNotice(confirmed?'Ответ о записи подтверждён. Сверяем текущую запись.':'Ответ о записи не подтверждён. Сверяем журнал без повторной операции.');
   const nextSerial=serial.current+1,next=await read(true);
   if(current(nextSerial)){
    if(confirmsAuthorityCommand(next,command,prior))setNotice(kind==='ACTIVE_COUNTRY_ADMIN'?'Право управления национальными этапами записано. Пользователю необходимо войти заново.':'Отзыв записан. Прежние сеансы пользователя завершены.');
    else if(next)setNotice('Показана последняя подтверждённая запись. Перед новым действием проверьте состояние журнала.');
    else setNotice('Результат не подтверждён. Повторите проверку; автоматической повторной записи не было.');
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);cb.current.onBusyChange(false)}}
 }
 if(hidden||visible?.status==='NONE'&&assignment?.role!=='PARTNER')return null;
 const scope=visible?.status==='NONE'?visible.preparation:visible;
 return <section className="regional-staff-hold" aria-label="Полномочие управления национальными этапами" aria-busy={reading||busy}>
  <header className="regional-staff-heading"><div><h4><CalendarPlus size={17} aria-hidden/> Управление этапами страны</h4><p className="regional-staff-muted">Партнёр · национальная серия</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||!!confirm} onClick={()=>void read()}><RefreshCw size={14} aria-hidden/>Сверить полномочие</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden/><p>Партнёр создаёт и редактирует этапы своей страны напрямую. В этом выпуске доступны черновики этапов; публикация, регистрация и финансовые операции пока отключены. Глобальные права не выдаются.</p></div>
  {reading&&<p role="status">Сверяем журнал полномочий…</p>}{busy&&!reading&&<p role="status">Записываем решение…</p>}
  {error&&<p role="alert" className="regional-staff-error">{error}</p>}{notice&&<p role="status" className="regional-staff-success">{notice}</p>}
  {visible&&<div className="regional-staff-current"><span className="regional-staff-caption">Последняя проверенная запись</span><strong>{visible.status==='NONE'?'Право не выдано':visible.status==='REVOKED_COUNTRY_ADMIN'?'Право отозвано':visible.currentAuthority==='ELIGIBLE'?'Управление этапами доступно':visible.currentAuthority==='DISABLED'?'Выпуск отключён':'Актуальность права не подтверждена'}</strong>
   {scope&&<><span>{regionalCountryName(scope.countryCode)} · {scope.seriesCode}</span><span>Только этапы назначенной национальной серии</span></>}
   {visible.status!=='ACTIVE_COUNTRY_ADMIN'&&<p className="regional-staff-muted">{!gate?'Новые выдачи отключены в этой сборке.':!visible.releaseEnabled?'Серверный выпуск отключён.':!visible.preparation||calendarState!=='active'?'Сначала необходимо действующее назначение на региональный календарь.':!grant?'Сохранённое назначение отличается от серверной подготовки. Сверьте его.':'Точное назначение подтверждено сервером.'}</p>}
   {visible.status!=='NONE'&&<span>Версия: {visible.generation} · завершено сеансов при операции: {visible.revokedSessionCount}</span>}
   {visible.status==='ACTIVE_COUNTRY_ADMIN'&&<p className="regional-staff-muted">Сервер перепроверяет назначение при каждом запросе. {visible.releaseEnabled?'':'Серверный выпуск отключён; отзыв доступен.'}</p>}
  </div>}
  {confirm&&<div className="regional-staff-hold-confirm" role="alert"><p><AlertTriangle size={17} aria-hidden/> <strong>{confirm==='ACTIVE_COUNTRY_ADMIN'?'Разрешить управление национальными этапами?':'Отозвать право?'}</strong></p><p>{confirm==='ACTIVE_COUNTRY_ADMIN'?'Пользователь сможет создавать и редактировать черновики этапов своей страны без согласования. Прежние сеансы будут завершены.':'Пользователь потеряет доступ к управлению этапами; созданные этапы и история сохранятся. Прежние сеансы будут завершены.'}</p><div className="regional-staff-actions"><button type="button" className={confirm==='ACTIVE_COUNTRY_ADMIN'?'primary-button':'danger-button'} disabled={blocked||(confirm==='ACTIVE_COUNTRY_ADMIN'&&!grant)} onClick={()=>void write(confirm)}>{confirm==='ACTIVE_COUNTRY_ADMIN'?'Подтвердить выдачу и завершение сеансов':'Подтвердить отзыв и завершение сеансов'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&(grant||revoke)&&<div className="regional-staff-actions">{grant&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm('ACTIVE_COUNTRY_ADMIN')}>Разрешить управление этапами</button>}{revoke&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm('REVOKED_COUNTRY_ADMIN')}>Отозвать право управления этапами</button>}</div>}
 </section>;
}
