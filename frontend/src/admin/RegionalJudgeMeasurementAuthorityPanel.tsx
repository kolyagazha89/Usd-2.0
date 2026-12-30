import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {Gauge,ShieldCheck,RefreshCw,AlertTriangle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {measurementActionAvailable,measurementAuthorityBody,confirmsMeasurementAuthority,parseMeasurementAuthority,measurementPreparationMatches,type MeasurementAuthority,type MeasurementKind} from '../regional-measurement/measurement-authority-model';
import type {RegionalStaffAssignment} from './regional-staff-draft-model';
type Props={userId:string;assignment:RegionalStaffAssignment|null;grantEnabled:boolean;calendarActive:boolean;disabled:boolean;refreshSerial:number;onBusyChange:(busy:boolean)=>void;onDenied:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;

export default function RegionalJudgeMeasurementAuthorityPanel({userId,assignment,grantEnabled,calendarActive,disabled,refreshSerial,onBusyChange,onDenied}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/measurement-capture-authority';
 const [data,setData]=useState<MeasurementAuthority|null>(null),[resolvedSerial,setResolvedSerial]=useState<number|null>(null),[hidden,setHidden]=useState(true),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<MeasurementKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),suspended=useRef(false),deferredRead=useRef(false),lastReceipt=useRef<Extract<MeasurementAuthority,{status:MeasurementKind}>|null>(null);
 const callbacks=useRef({onBusyChange,onDenied});callbacks.current={onBusyChange,onDenied};
 const activate=grantEnabled&&calendarActive;
 useEffect(()=>{mounted.current=true;denied.current=false;void read();return()=>{mounted.current=false;serial.current++;if(lock.current)callbacks.current.onBusyChange(false)}},[endpoint,refreshSerial]);
 useEffect(()=>{const hide=(event:PageTransitionEvent)=>{if(!event.persisted)return;suspended.current=true;serial.current++;flushSync(()=>{setData(null);setConfirm(null);setNotice('');setError('');setReading(true)});};const show=(event:PageTransitionEvent)=>{if(!event.persisted||denied.current)return;suspended.current=false;if(lock.current)deferredRead.current=true;else void read();};const expired=()=>deny();window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('usd:session-expired',expired);return()=>{window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('usd:session-expired',expired)}},[endpoint,refreshSerial]);
 const current=(n:number)=>mounted.current&&!denied.current&&!suspended.current&&serial.current===n;
 function deny(){if(!mounted.current||denied.current)return;denied.current=true;serial.current++;setData(null);setConfirm(null);setNotice('');setError('');setReading(false);setHidden(true);callbacks.current.onDenied();}
 async function read(preserveNotice=false){
  if(!mounted.current||denied.current||suspended.current)return null;const n=++serial.current;
  setReading(true);setData(null);setConfirm(null);setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parseMeasurementAuthority(await apiGet<unknown>(endpoint),'GET',userId);
   if(!next)throw Error('Invalid measurement authority projection');
   if(!current(n))return null;
   const previous=lastReceipt.current;
   if(previous&&(next.status==='NONE'||next.generation<previous.generation||next.generation===previous.generation&&(next.operationId!==previous.operationId||next.receiptDigest!==previous.receiptDigest)||next.generation>previous.generation&&(next.generation!==previous.generation+1||next.previousOperationId!==previous.operationId||next.previousReceiptDigest!==previous.receiptDigest)))throw Error('Measurement authority history changed');
   if(next.status!=='NONE')lastReceipt.current=next;
   setData(next);setResolvedSerial(refreshSerial);setHidden(false);return next;
  }catch(e){if(current(n)){
   if(statusOf(e)===401||statusOf(e)===403)deny();
   else if(statusOf(e)===404&&!lastReceipt.current&&!grantEnabled)setHidden(true);
   else{setHidden(false);setError('Журнал допуска к черновым замерам недоступен. Новые действия заблокированы; для отзыва существующей записи обратитесь к администратору сервера.');}
  }return null;}
  finally{if(current(n))setReading(false)}
 }
 async function write(kind:MeasurementKind){
  if(disabled||reading||resolvedSerial!==refreshSerial||lock.current||denied.current||suspended.current||!data||confirm!==kind)return;
  const prior=data;let input:ReturnType<typeof measurementAuthorityBody>;
  try{input=measurementAuthorityBody(prior,assignment,kind,crypto.randomUUID(),activate)}catch{setConfirm(null);setError('Не удалось создать идентификатор операции.');return;}
  if(!input)return;
  lock.current=true;setBusy(true);callbacks.current.onBusyChange(true);setData(null);setConfirm(null);setError('');setNotice('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsMeasurementAuthority(parseMeasurementAuthority(await apiPostOnce<unknown>(endpoint,input),'POST',userId),input,prior)}
   catch(e){if(statusOf(e)===401||statusOf(e)===403){if(current(n))deny();return;}}
   if(!current(n))return;
   setNotice(confirmed?'Запись подтверждена сервером. Сверяем текущую запись.':'Ответ о записи не подтверждён. Сверяем журнал без повторной операции.');
   const readSerial=serial.current+1;const latest=await read(true);
   if(current(readSerial)){
    if(confirmsMeasurementAuthority(latest,input,prior)&&latest?.status!=='NONE')setNotice(latest?.status==='ACTIVE_MEASUREMENT_CAPTURE'?'Допуск к черновым замерам записан. Прежние сеансы судьи завершены; требуется вход заново.':'Допуск отозван. Прежние сеансы судьи завершены.');
    else if(latest)setNotice(confirmed?'Операция подтверждена, но журнал изменился. Показано текущее состояние.':'Журнал сверён с сервером. Проверьте текущее состояние перед новым действием.');
    else setNotice('Результат не подтверждён. Обновите журнал; повторной записи не было.');
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);callbacks.current.onBusyChange(false);if(deferredRead.current&&!suspended.current&&!denied.current){deferredRead.current=false;void read()}}}
 }
 const visible=resolvedSerial===refreshSerial?data:null;
 if(hidden||visible?.status==='NONE'&&assignment?.role!=='JUDGE')return null;
 const scope=visible?.status==='NONE'?visible.preparation:visible??null;
 const allowActivate=measurementActionAvailable(visible,assignment,'ACTIVE_MEASUREMENT_CAPTURE',activate);
 const allowRevoke=measurementActionAvailable(visible,assignment,'REVOKED_MEASUREMENT_CAPTURE',activate);
 const blocked=disabled||reading||busy||resolvedSerial!==refreshSerial;
 return <section className="regional-staff-hold regional-measurement-authority" aria-label="Полномочие записи чернового замера" aria-busy={reading||busy}>
  <header className="regional-staff-heading"><div><h4><Gauge size={17} aria-hidden="true"/> Допуск судьи к черновым замерам</h4><p className="regional-staff-muted">Отдельное полномочие · один этап · без публикации</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||!!confirm} onClick={()=>void read()}><RefreshCw size={14} aria-hidden="true"/>Обновить допуск</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden="true"/><p>Разрешается только один приватный черновой замер dB или м/с по классу автомобиля после успешно пройденной инспекции этого судьи на своём этапе без взносов. BassRace исключён. <strong>Не создаются</strong> официальный результат, рейтинг, рекорд, публикация или уведомление. Платежи и регистрация недоступны.</p></div>
  {reading&&<p role="status" className="regional-staff-muted">Сверяем журнал допуска…</p>}{busy&&!reading&&<p role="status">Записываем решение…</p>}
  {error&&<p role="alert" className="regional-staff-error">{error}</p>}{notice&&<p role="status" className="regional-staff-muted">{notice}</p>}
  {visible&&<div className="regional-staff-current">
   <span className="regional-staff-caption">Последняя проверенная запись</span>
   <strong>{visible.status==='NONE'?'Допуск не выдан':visible.status==='ACTIVE_MEASUREMENT_CAPTURE'?'Допуск к замерам записан':'Допуск отозван'}</strong>
   {scope&&<><span>Судья · {regionalCountryName(scope.countryCode)} ({scope.countryCode})</span><span>Серия: {scope.seriesCode}</span><span>Только этап · ID: <code>{scope.stageId}</code></span></>}
   {visible.status==='NONE'&&(!visible.releaseEnabled?<p className="regional-staff-muted">Серверный выпуск черновых замеров отключён.</p>:!grantEnabled?<p className="regional-staff-muted">Выдача новых допусков отключена в этой сборке. История и отзыв существующей записи доступны.</p>:!calendarActive?<p className="regional-staff-muted">Сначала требуется отдельное действующее полномочие календаря для судьи.</p>:!visible.preparation?<p className="regional-staff-muted">Подготовка не подтверждена: сервер проверяет отдельный действующий допуск к инспекции, назначенный опубликованный этап и юридические документы страны. До подтверждения выдача недоступна.</p>:!measurementPreparationMatches(visible.preparation,assignment)?<p className="regional-staff-muted">Подготовка не соответствует сохранённому назначению. Сверьте данные.</p>:<p className="regional-staff-muted">Сервер подтвердил подготовку. Допуск выдаётся отдельно; успешно пройденная инспекция, согласие, отсутствие взносов, санкции и класс проверяются при каждой записи.</p>)}
   {visible.status!=='NONE'&&<><span>Версия: {visible.generation} · <time dateTime={visible.createdAt}>{new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(visible.createdAt))}</time></span><span>Завершено сеансов при операции: {visible.revokedSessionCount}</span></>}
   {visible.status==='ACTIVE_MEASUREMENT_CAPTURE'&&<p className="regional-staff-muted">{visible.releaseEnabled===false?'Серверный выпуск выключен. Новые замеры недоступны; отзыв по-прежнему возможен.':'Это записанный допуск, не подтверждение текущей доступности замера. Сервер повторно проверяет полномочия, инспекцию, документы и цель при каждой операции.'}</p>}
   {visible.status==='REVOKED_MEASUREMENT_CAPTURE'&&<p className="regional-staff-muted">Повторная выдача этой записи недоступна. Полномочия календаря и инспекции не изменяются.</p>}
  </div>}
  {confirm&&<div className="regional-staff-hold-confirm" role="alert"><p><AlertTriangle size={17} aria-hidden="true"/> <strong>{confirm==='ACTIVE_MEASUREMENT_CAPTURE'?'Выдать отдельный допуск к черновым замерам?':'Отозвать допуск к черновым замерам?'}</strong></p><p>{confirm==='ACTIVE_MEASUREMENT_CAPTURE'?'Прежние сеансы судьи будут завершены. После входа заново сервер проверит назначение, отдельный допуск к инспекции и каждую цель замера. Допуск не создаёт официальные результаты, рейтинги, рекорды, публикации или уведомления.':'Новые черновые замеры по этому допуску станут недоступны. Прежние сеансы судьи будут завершены. Записанные черновики сохраняются; полномочия календаря и инспекции не меняются.'}</p><div className="regional-staff-actions"><button type="button" className={confirm==='ACTIVE_MEASUREMENT_CAPTURE'?'primary-button':'danger-button'} disabled={blocked||(confirm==='ACTIVE_MEASUREMENT_CAPTURE'&&!allowActivate)} onClick={()=>void write(confirm)}>{confirm==='ACTIVE_MEASUREMENT_CAPTURE'?'Подтвердить выдачу допуска и завершение сеансов':'Подтвердить отзыв допуска и завершение сеансов'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&(allowActivate||allowRevoke)&&<div className="regional-staff-actions">{allowActivate&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm('ACTIVE_MEASUREMENT_CAPTURE')}>Выдать допуск к замерам</button>}{allowRevoke&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm('REVOKED_MEASUREMENT_CAPTURE')}>Отозвать допуск к замерам</button>}</div>}
 </section>;
}
