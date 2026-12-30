import {useEffect,useRef,useState} from 'react';
import {ClipboardCheck,ShieldCheck,RefreshCw,AlertTriangle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {inspectionActionAvailable,inspectionAuthorityBody,confirmsInspectionAuthority,parseInspectionAuthority,inspectionPreparationMatches,type InspectionAuthority,type InspectionKind} from '../regional-inspection/inspection-authority-model';
import type {RegionalStaffAssignment} from './regional-staff-draft-model';
type Props={userId:string;assignment:RegionalStaffAssignment|null;grantEnabled:boolean;calendarActive:boolean;disabled:boolean;refreshSerial:number;onBusyChange:(busy:boolean)=>void;onDenied:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;

export default function RegionalJudgeInspectionAuthorityPanel({userId,assignment,grantEnabled,calendarActive,disabled,refreshSerial,onBusyChange,onDenied}:Props){
 const endpoint='/competition-contexts/admin/regional-staff/users/'+encodeURIComponent(userId)+'/inspection-create-authority';
 const [data,setData]=useState<InspectionAuthority|null>(null),[resolvedSerial,setResolvedSerial]=useState<number|null>(null),[hidden,setHidden]=useState(true),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<InspectionKind|null>(null);
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),lastReceipt=useRef<Extract<InspectionAuthority,{status:InspectionKind}>|null>(null);
 const callbacks=useRef({onBusyChange,onDenied});callbacks.current={onBusyChange,onDenied};
 const activate=grantEnabled&&calendarActive;
 useEffect(()=>{mounted.current=true;denied.current=false;void read();
  return()=>{mounted.current=false;serial.current++;if(lock.current)callbacks.current.onBusyChange(false)}
 },[endpoint,refreshSerial]);
 const current=(n:number)=>mounted.current&&!denied.current&&serial.current===n;
 function deny(){if(!mounted.current||denied.current)return;denied.current=true;serial.current++;setData(null);setConfirm(null);setNotice('');setError('');setReading(false);setHidden(true);callbacks.current.onDenied();}
 async function read(preserveNotice=false){
  if(!mounted.current||denied.current)return null;const n=++serial.current;
  setReading(true);setData(null);setConfirm(null);setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parseInspectionAuthority(await apiGet<unknown>(endpoint),'GET');
   if(!next)throw Error('Invalid inspection authority projection');
   if(!current(n))return null;
   const previous=lastReceipt.current;
   if(previous&&(next.status==='NONE'||next.generation<previous.generation||
    next.generation===previous.generation&&(next.operationId!==previous.operationId||next.receiptDigest!==previous.receiptDigest)||
    next.generation>previous.generation&&(next.generation!==previous.generation+1||next.previousOperationId!==previous.operationId||next.previousReceiptDigest!==previous.receiptDigest)))throw Error('Inspection authority history changed');
   if(next.status!=='NONE')lastReceipt.current=next;
   setData(next);setResolvedSerial(refreshSerial);setHidden(false);return next;
  }catch(e){if(current(n)){
   if(statusOf(e)===401||statusOf(e)===403)deny();
   else if(statusOf(e)===404&&!lastReceipt.current&&!grantEnabled)setHidden(true);
   else{setHidden(false);setError('Журнал допуска к инспекции недоступен. Новые действия заблокированы; для отзыва существующего допуска обратитесь к администратору сервера.');}
  }return null;}
  finally{if(current(n))setReading(false)}
 }
 async function write(kind:InspectionKind){
  if(disabled||reading||resolvedSerial!==refreshSerial||lock.current||denied.current||!data||confirm!==kind)return;
  const prior=data;let input:ReturnType<typeof inspectionAuthorityBody>;
  try{input=inspectionAuthorityBody(prior,assignment,kind,crypto.randomUUID(),activate)}catch{setConfirm(null);setError('Не удалось создать идентификатор операции.');return;}
  if(!input)return;
  lock.current=true;setBusy(true);callbacks.current.onBusyChange(true);setData(null);setConfirm(null);setError('');setNotice('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsInspectionAuthority(parseInspectionAuthority(await apiPostOnce<unknown>(endpoint,input),'POST'),input,prior)}
   catch(e){if(statusOf(e)===401||statusOf(e)===403){if(current(n))deny();return;}}
   if(!current(n))return;
   setNotice(confirmed?'Запись подтверждена сервером. Сверяем текущую запись.':'Ответ о записи не подтверждён. Сверяем журнал без повторной операции.');
   const readSerial=serial.current+1;const latest=await read(true);
   if(current(readSerial)){
    if(confirmsInspectionAuthority(latest,input,prior)&&latest?.status!=='NONE'){
     setNotice(latest?.status==='ACTIVE_INSPECTION_CREATE'?'Допуск записан. Прежние сеансы судьи завершены; требуется вход заново.':'Допуск отозван. Прежние сеансы судьи завершены.');
    }else if(latest)setNotice(confirmed?'Операция подтверждена, но журнал изменился. Показано текущее состояние.':'Журнал сверён с сервером. Проверьте текущее состояние перед новым действием.');
    else setNotice('Результат не подтверждён. Обновите журнал; повторной записи не было.');
   }
  }finally{lock.current=false;if(mounted.current){setBusy(false);callbacks.current.onBusyChange(false)}}
 }
 const visible=resolvedSerial===refreshSerial?data:null;
 if(hidden||visible?.status==='NONE'&&assignment?.role!=='JUDGE')return null;
 const scope=visible?.status==='NONE'?visible.preparation:visible??null;
 const allowActivate=inspectionActionAvailable(visible,assignment,'ACTIVE_INSPECTION_CREATE',activate);
 const allowRevoke=inspectionActionAvailable(visible,assignment,'REVOKED_INSPECTION_CREATE',activate);
 const blocked=disabled||reading||busy||resolvedSerial!==refreshSerial;
 return <section className="regional-staff-hold regional-inspection-authority" aria-label="Полномочие создания инспекции автомобиля" aria-busy={reading||busy}>
  <header className="regional-staff-heading"><div><h4><ClipboardCheck size={17} aria-hidden="true"/> Допуск судьи к инспекции</h4><p className="regional-staff-muted">Отдельное полномочие · один этап · только создание</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||!!confirm} onClick={()=>void read()}><RefreshCw size={14} aria-hidden="true"/>Обновить допуск</button></header>
  <div className="regional-staff-note"><ShieldCheck size={17} aria-hidden="true"/><p>Разрешается только первичная запись результата инспекции автомобиля на назначенном национальном этапе без взносов. <strong>Не разрешаются</strong> изменение и удаление инспекции, классы, спортивные результаты, платежи, регистрация и глобальная админ-панель.</p></div>
  {reading&&<p role="status" className="regional-staff-muted">Сверяем журнал допуска…</p>}{busy&&!reading&&<p role="status">Записываем решение…</p>}
  {error&&<p role="alert" className="regional-staff-error">{error}</p>}{notice&&<p role="status" className="regional-staff-muted">{notice}</p>}
  {visible&&<div className="regional-staff-current">
   <span className="regional-staff-caption">Последняя проверенная запись</span>
   <strong>{visible.status==='NONE'?'Допуск не выдан':visible.status==='ACTIVE_INSPECTION_CREATE'?'Допуск к созданию записан':'Допуск отозван'}</strong>
   {scope&&<><span>Судья · {regionalCountryName(scope.countryCode)} ({scope.countryCode})</span><span>Серия: {scope.seriesCode}</span><span>Только этап · ID: <code>{scope.stageId}</code></span></>}
   {visible.status==='NONE'&&(!visible.releaseEnabled?<p className="regional-staff-muted">Серверный выпуск создания инспекции отключён.</p>:!grantEnabled?<p className="regional-staff-muted">Выдача новых допусков отключена в этой сборке. История и отзыв существующей записи доступны.</p>:!calendarActive?<p className="regional-staff-muted">Сначала требуется отдельное действующее полномочие календаря для судьи.</p>:!visible.preparation?<p className="regional-staff-muted">Подготовка не подтверждена: сервер проверяет назначение, опубликованный этап и юридические документы страны. До подтверждения выдача недоступна.</p>:!inspectionPreparationMatches(visible.preparation,assignment)?<p className="regional-staff-muted">Подготовка не соответствует сохранённому назначению. Сверьте данные.</p>:<p className="regional-staff-muted">Сервер подтвердил подготовку. Допуск выдаётся отдельным решением, условия конкретной регистрации проверяются при каждой операции.</p>)}
   {visible.status!=='NONE'&&<><span>Версия: {visible.generation} · <time dateTime={visible.createdAt}>{new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(visible.createdAt))}</time></span><span>Завершено сеансов при операции: {visible.revokedSessionCount}</span></>}
   {visible.status==='ACTIVE_INSPECTION_CREATE'&&<p className="regional-staff-muted">{visible.currentInspectionAuthority==='DISABLED'?'Серверный выпуск выключен. Новая инспекция недоступна; отзыв по-прежнему возможен.':visible.currentInspectionAuthority==='ELIGIBLE'?'Сервер подтвердил текущую пригодность назначения. Условия сеанса и регистрации проверяются отдельно при каждой операции.':'Назначение или документы изменились. Создание инспекции не подтверждено; терминальный отзыв доступен.'}</p>}
   {visible.status==='REVOKED_INSPECTION_CREATE'&&<p className="regional-staff-muted">Повторная выдача этой записи недоступна. Полномочие календаря не изменяется.</p>}
  </div>}
  {confirm&&<div className="regional-staff-hold-confirm" role="alert"><p><AlertTriangle size={17} aria-hidden="true"/> <strong>{confirm==='ACTIVE_INSPECTION_CREATE'?'Выдать отдельный допуск к созданию инспекции?':'Отозвать допуск к созданию инспекции?'}</strong></p><p>{confirm==='ACTIVE_INSPECTION_CREATE'?'Прежние сеансы судьи будут завершены. После входа заново сервер проверит точное назначение, правила и каждую регистрацию. Доступ не включает оплату, регистрацию, правки или результаты соревнований.':'Новые инспекции по этому допуску станут недоступны. Прежние сеансы судьи будут завершены. Существующие инспекции сохраняются; полномочие календаря не изменяется.'}</p><div className="regional-staff-actions"><button type="button" className={confirm==='ACTIVE_INSPECTION_CREATE'?'primary-button':'danger-button'} disabled={blocked||(confirm==='ACTIVE_INSPECTION_CREATE'&&!allowActivate)} onClick={()=>void write(confirm)}>{confirm==='ACTIVE_INSPECTION_CREATE'?'Подтвердить выдачу допуска и завершение сеансов':'Подтвердить отзыв допуска и завершение сеансов'}</button><button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm(null)}>Вернуться</button></div></div>}
  {!confirm&&(allowActivate||allowRevoke)&&<div className="regional-staff-actions">{allowActivate&&<button type="button" className="primary-button" disabled={blocked} onClick={()=>setConfirm('ACTIVE_INSPECTION_CREATE')}>Выдать допуск к инспекции</button>}{allowRevoke&&<button type="button" className="secondary-button" disabled={blocked} onClick={()=>setConfirm('REVOKED_INSPECTION_CREATE')}>Отозвать допуск к инспекции</button>}</div>}
 </section>;
}
