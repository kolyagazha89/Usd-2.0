import {useEffect,useRef,useState} from 'react';
import {CalendarDays,ShieldCheck,RefreshCw,AlertTriangle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {calendarAuthorityActionAvailable,calendarAuthorityBody,confirmsCalendarAuthority,parseCalendarAuthority,preparationMatchesAssignment,regionalCountryName,regionalRoleName,type CalendarAuthority,type CalendarAuthorityKind} from '../regional-calendar/regional-calendar-model';
import type {RegionalStaffAssignment} from './regional-staff-draft-model';
export type AuthorityState='unknown'|'absent'|'none'|'active'|'revoked';
type Props={userId:string;assignment:RegionalStaffAssignment|null;targetScoped:boolean;activateUiEnabled:boolean;canActivate:boolean;disabled:boolean;refreshSerial:number;onStateChange:(state:AuthorityState)=>void;onBusyChange:(busy:boolean)=>void;onDenied:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;

export default function RegionalStaffCalendarAuthorityPanel({userId,assignment,targetScoped,activateUiEnabled,canActivate,disabled,refreshSerial,onStateChange,onBusyChange,onDenied}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/calendar-authority';
 const [data,setData]=useState<CalendarAuthority|null>(null),[resolvedSerial,setResolvedSerial]=useState<number|null>(null),[hidden,setHidden]=useState(true),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<CalendarAuthorityKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),hadReceipt=useRef(false),lastReceipt=useRef<Extract<CalendarAuthority,{status:CalendarAuthorityKind}>|null>(null);
 const callbacks=useRef({onStateChange,onBusyChange,onDenied});callbacks.current={onStateChange,onBusyChange,onDenied};
 useEffect(()=>{mounted.current=true;denied.current=false;void read();
  return()=>{mounted.current=false;serial.current++;if(lock.current)callbacks.current.onBusyChange(false)}
 },[endpoint,refreshSerial]);
 const current=(n:number)=>mounted.current&&!denied.current&&serial.current===n;
 function deny(){if(!mounted.current||denied.current)return;denied.current=true;serial.current++;setData(null);setConfirm(null);setNotice('');setError('');setReading(false);setHidden(true);callbacks.current.onStateChange('unknown');callbacks.current.onDenied();}
 async function read(preserveNotice=false){
  if(!mounted.current||denied.current)return null;const n=++serial.current;
  callbacks.current.onStateChange('unknown');setReading(true);setData(null);setConfirm(null);setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parseCalendarAuthority(await apiGet<unknown>(endpoint),'GET');
   if(!next)throw Error('Invalid authority projection');
   if(!current(n))return null;
   const previous=lastReceipt.current;
   // A missing/regressed or replaced historical receipt is not evidence that
   // the target lacks authority. Keep lower mutations closed if a known head
   // disappears or no longer chains exactly.
   if(previous&&(next.status==='NONE'||next.generation<previous.generation||
    next.generation===previous.generation&&(next.operationId!==previous.operationId||next.receiptDigest!==previous.receiptDigest)||
    next.generation>previous.generation&&(next.generation!==previous.generation+1||next.previousOperationId!==previous.operationId||next.previousReceiptDigest!==previous.receiptDigest)))throw Error('Authority history changed unexpectedly');
   if(next.status!=='NONE'){hadReceipt.current=true;lastReceipt.current=next;}
   setData(next);setResolvedSerial(refreshSerial);setHidden(false);callbacks.current.onStateChange(next.status==='NONE'?'none':next.status==='ACTIVE_READ_ONLY'?'active':'revoked');return next;
  }catch(e){if(current(n)){
   if(statusOf(e)===401||statusOf(e)===403)deny();
   else if(statusOf(e)===404&&!targetScoped&&!hadReceipt.current){setHidden(true);callbacks.current.onStateChange('absent');}
   else{setHidden(false);setError('Не удалось подтвердить журнал полномочий. Изменения заблокированы; при действующем доступе обратитесь к администратору сервера для проверки и отзыва.');}
  }return null;}
  finally{if(current(n))setReading(false)}
 }
 async function write(kind:CalendarAuthorityKind){
  if(disabled||reading||resolvedSerial!==refreshSerial||lock.current||denied.current||!data||confirm!==kind||(kind==='ACTIVE_READ_ONLY'&&!canActivate))return;
  const prior=data;let input:ReturnType<typeof calendarAuthorityBody>;
  try{input=calendarAuthorityBody(prior,assignment,kind,crypto.randomUUID(),activateUiEnabled)}catch{setConfirm(null);setError('Не удалось создать идентификатор операции.');return;}
  if(!input)return;
  lock.current=true;setBusy(true);callbacks.current.onBusyChange(true);callbacks.current.onStateChange('unknown');setData(null);setConfirm(null);setError('');setNotice('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsCalendarAuthority(parseCalendarAuthority(await apiPostOnce<unknown>(endpoint,input),'POST'),input,prior)}
   catch(e){if(statusOf(e)===401||statusOf(e)===403){if(current(n))deny();return;}}
   if(!current(n))return;
   setNotice(confirmed?'Сервер подтвердил изменение. Проверяем текущую запись.':'Ответ о записи не подтверждён. Сверяем журнал без повторной операции.');
   const readSerial=serial.current+1;const latest=await read(true);
   if(current(readSerial)){
    if(confirmsCalendarAuthority(latest,input,prior)&&latest?.status!=='NONE'){
     setNotice(latest?.status==='ACTIVE_READ_ONLY'?'Включение календаря записано. Учётная запись переведена в SCOPED. Прежние сеансы завершены.':'Отзыв записан. Сеансы завершены; учётная запись остаётся SCOPED.');
    }else if(latest)setNotice(confirmed?'Операция подтверждена, но журнал уже изменился. Показано текущее состояние.':'Журнал сверён с сервером. Проверьте текущее состояние перед новым действием.');
    else setNotice('Результат не подтверждён. Обновите журнал; повторной записи не было.');
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);callbacks.current.onBusyChange(false)}}
 }
 if(hidden)return null;
 const visible=resolvedSerial===refreshSerial?data:null;
 const scope=visible?.status==='NONE'?visible.preparation:visible??null;
 const candidateMismatch=visible?.status==='NONE'&&!!visible.preparation&&!preparationMatchesAssignment(visible.preparation,assignment);
 const allowActivate=calendarAuthorityActionAvailable(visible,assignment,'ACTIVE_READ_ONLY',activateUiEnabled)&&canActivate;
 const allowRevoke=calendarAuthorityActionAvailable(visible,assignment,'REVOKED_READ_ONLY',activateUiEnabled);
 const blocked=disabled||reading||busy||resolvedSerial!==refreshSerial;
 return <section className="regional-staff-hold regional-calendar-authority" aria-label="Полномочие чтения регионального календаря" aria-busy={reading||busy}>
  <header className="regional-staff-heading"><div><h4><CalendarDays size={17} aria-hidden="true"/> Доступ к региональному календарю</h4><p className="regional-staff-muted">Отдельное действующее полномочие · только чтение</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||!!confirm} onClick={()=>void read()}><RefreshCw size={14} aria-hidden="true"/>Обновить полномочие</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden="true"/><p>Доступ ограничен календарём назначенной национальной серии или одного этапа. Он <strong>не включает</strong> регистрацию, инспекцию, результаты, цены, редактирование этапов и глобальную админ-панель.</p></div>
  {reading&&<p role="status" className="regional-staff-muted">Сверяем актуальный журнал полномочий…</p>}{busy&&!reading&&<p role="status">Записываем решение…</p>}
  {error&&<p role="alert" className="regional-staff-error">{error}</p>}{notice&&<p role="status" className="regional-staff-muted">{notice}</p>}
  {visible&&<div className="regional-staff-current">
   <span className="regional-staff-caption">Последняя проверенная запись</span>
   <strong>{visible.status==='NONE'?'Доступ не выдан':visible.status==='ACTIVE_READ_ONLY'?'Доступ к календарю записан':'Доступ к календарю отозван'}</strong>
   {scope&&<><span>{regionalRoleName(scope.role)} · {regionalCountryName(scope.countryCode)} ({scope.countryCode})</span><span>Серия: {scope.seriesCode}</span><span>{scope.stageId?<>Только этап · ID: <code>{scope.stageId}</code></>:'Вся национальная серия'}</span></>}
   {visible.status==='NONE'&&(!visible.releaseEnabled?<p className="regional-staff-muted">Серверный выпуск чтения отключён. Новую активацию выполнить нельзя.</p>:!activateUiEnabled?<p className="regional-staff-muted">Новые активации отключены в этой сборке. История и отзыв существующего доступа остаются доступными.</p>:!visible.preparation?<p className="regional-staff-muted">Сначала сохраните региональное назначение и запишите его подготовку в журнале выше. Затем обновите полномочие.</p>:candidateMismatch?<p className="regional-staff-muted">Сохранённое назначение отличается от серверной подготовки. Сверьте черновик.</p>:<p className="regional-staff-muted">Сервер подтвердил точную подготовку. Включение чтения требует отдельного решения.</p>)}
   {visible.status!=='NONE'&&<><span>Версия: {visible.generation} · <time dateTime={visible.createdAt}>{new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(visible.createdAt))}</time></span><span>Отозвано записей сеансов при операции: {visible.revokedSessionCount}</span></>}
   {visible.status==='ACTIVE_READ_ONLY'&&<p className="regional-staff-muted">{visible.currentReadAuthority==='ELIGIBLE'?'Сервер подтвердил действительность назначения для чтения. Конкретный сеанс проверяется при запросе календаря.':visible.currentReadAuthority==='DISABLED'?'Серверный выпуск выключен: календарь недоступен. Терминальный отзыв по-прежнему возможен.':'Назначение устарело или изменилось. Чтение не подтверждено; возможен терминальный отзыв.'}</p>}
   {visible.status==='REVOKED_READ_ONLY'&&<p className="regional-staff-muted">Повторное включение этой записи недоступно. Учётная запись остаётся SCOPED без глобальных прав; автоматического возврата прежнего режима нет.</p>}
  </div>}
  {confirm&&<div className="regional-staff-hold-confirm" role="alert"><p><AlertTriangle size={17} aria-hidden="true"/> <strong>{confirm==='ACTIVE_READ_ONLY'?'Включить реальное чтение календаря?':'Отозвать действующий доступ к календарю?'}</strong></p><p>{confirm==='ACTIVE_READ_ONLY'?'Учётная запись будет переведена в ограниченный режим SCOPED. Все её прежние сеансы будут отозваны; потребуется войти заново. Глобальные права и операции судейства не выдаются.':'Доступ к календарю прекратится. Все текущие сеансы пользователя будут отозваны. Учётная запись останется SCOPED, прежний режим не восстанавливается.'}</p><div className="regional-staff-actions"><button type="button" className={confirm==='ACTIVE_READ_ONLY'?'primary-button':'danger-button'} disabled={blocked||(confirm==='ACTIVE_READ_ONLY'&&!canActivate)} onClick={()=>void write(confirm)}>{confirm==='ACTIVE_READ_ONLY'?'Подтвердить включение чтения и завершение сеансов':'Подтвердить отзыв и завершение сеансов'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&(allowActivate||allowRevoke)&&<div className="regional-staff-actions">{allowActivate&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm('ACTIVE_READ_ONLY')}>Включить календарь (только просмотр)</button>}{allowRevoke&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm('REVOKED_READ_ONLY')}>Отозвать доступ к календарю</button>}</div>}
 </section>;
}
