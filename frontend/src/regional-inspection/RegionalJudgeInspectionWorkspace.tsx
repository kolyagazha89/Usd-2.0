import {useLayoutEffect,useEffect,useRef,useState,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {AlertTriangle,CarFront,CheckCircle2,ClipboardCheck,Hash,RefreshCw,Search,XCircle} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {inspectionBase,inspectionCapabilityPath,normalizeSticker,stickerLookupPath,parseInspectionCapability,parseInspectionTarget,inspectionCreateBody,parseInspectionReceipt,parseInspectionOperation,validInspectionNotes,inspectionResultLabel,inspectionBlockerMessage,type JudgeScope,type InspectionTarget,type InspectionResult,type InspectionInput,type InspectionReceipt} from './inspection-recipient-model';
import './regional-inspection.css';
type Pending={input:InspectionInput;posted:InspectionReceipt|null};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const denied=(e:unknown)=>statusOf(e)===401||statusOf(e)===403;
const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const resultClass=(s:InspectionResult)=>s==='PASSED'?'is-passed':'is-failed';

export default function RegionalJudgeInspectionWorkspace({scope,accountId,stageName,assignmentId,onBusyChange,onCapabilityState}:{scope:JudgeScope;accountId:string;stageName:string;assignmentId?:string;onBusyChange?:(value:boolean)=>void;onCapabilityState?:(value:'checking'|'ready'|'denied'|'error')=>void}){
 const base=assignmentId?'/competition-contexts/judges/me/assignments/'+encodeURIComponent(assignmentId)+'/stages/'+encodeURIComponent(scope.stageId)+'/inspection':inspectionBase;
 const [capability,setCapability]=useState<'checking'|'ready'|'denied'|'error'>('checking'),[hadCapability,setHadCapability]=useState(false);
 const [number,setNumber]=useState(''),[target,setTarget]=useState<InspectionTarget|null>(null),[status,setStatus]=useState<InspectionResult|''>(''),[notes,setNotes]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[lookupBusy,setLookupBusy]=useState(false),[pendingUi,setPendingUi]=useState(false),[receipt,setReceipt]=useState<InspectionReceipt|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false),writeLock=useRef(false),pending=useRef<Pending|null>(null);
 useLayoutEffect(()=>{onBusyChange?.(busy||lookupBusy||pendingUi)},[busy,lookupBusy,pendingUi,onBusyChange]);
 useLayoutEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{onCapabilityState?.(capability)},[capability,onCapabilityState]);
 const current=(n:number)=>mounted.current&&!invalidated.current&&serial.current===n;
 function clearTarget(){setTarget(null);setStatus('');setNotes('');setConfirm(false);setReceipt(null);}
 function clearAll(){serial.current++;clearTarget();setNumber('');setNotice('');setError('');setLookupBusy(false);setBusy(false);setPendingUi(false);pending.current=null;writeLock.current=false;}
 function denyAccess(uncertain=false){clearAll();setCapability('denied');if(uncertain)setNotice('Результат записи не подтверждён. После восстановления доступа проверьте наклейку повторным поиском. Запись автоматически не повторялась.');}
 async function readCapability(){
  if(!mounted.current||invalidated.current||writeLock.current||pending.current)return;
  clearAll();const n=++serial.current;setCapability('checking');
  try{const projection=await apiGet<unknown>(assignmentId?base+'/capability':inspectionCapabilityPath);if(!parseInspectionCapability(projection,scope))throw Error('Invalid inspection capability');if(current(n)){setHadCapability(true);setCapability('ready')}}
  catch(e){if(current(n))setCapability(denied(e)||statusOf(e)===503?'denied':'error')}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;setHadCapability(false);void readCapability();
  let restoring=false;
  const clearPrivate=()=>{clearAll();setCapability(invalidated.current?'denied':'checking')};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clearPrivate)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clearPrivate);if(!invalidated.current&&document.visibilityState==='visible')void readCapability()}};
  const visibility=()=>{if(document.visibilityState==='hidden')clearPrivate();else if(!invalidated.current&&!restoring)void readCapability()};
  const expired=()=>{invalidated.current=true;denyAccess(!!pending.current)};
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);window.addEventListener('usd:session-expired',expired);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;pending.current=null;writeLock.current=false;window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);window.removeEventListener('usd:session-expired',expired);document.removeEventListener('visibilitychange',visibility)}
 },[accountId,scope.countryCode,scope.seriesCode,scope.stageId,assignmentId]);
 function changeNumber(value:string){if(writeLock.current||pending.current)return;serial.current++;setNumber(value);clearTarget();setLookupBusy(false);setError('');setNotice('');}
 async function lookup(event:FormEvent){
  event.preventDefault();const nSticker=normalizeSticker(number),path=nSticker===null?null:(assignmentId?base+'/number/'+nSticker:stickerLookupPath(nSticker));
  if(capability!=='ready'||lookupBusy||writeLock.current||pending.current||!path||nSticker===null||invalidated.current)return;
  const n=++serial.current;clearTarget();setLookupBusy(true);setError('');setNotice('');
  try{
   const next=parseInspectionTarget(await apiGet<unknown>(path),scope,nSticker,!!assignmentId);
   if(!next)throw Error('Invalid inspection target');if(current(n))setTarget(next);
  }catch(e){if(current(n)){
   if(denied(e)||statusOf(e)===503)denyAccess();
   else if(statusOf(e)===404)setError('Наклейка не найдена в назначенном этапе.');
   else if(statusOf(e)===429)setError('Слишком много запросов. Подождите и повторите поиск.');
   else setError('Не удалось подтвердить регистрацию. Повторите поиск.');
  }}finally{if(current(n))setLookupBusy(false)}
 }
 async function reconcile(n:number,record:Pending){
  try{
   const op=parseInspectionOperation(await apiGet<unknown>(base+'/operations/'+record.input.operationId),record.input,scope);
   if(!current(n))return;
   if(!op||op.status==='NOT_FOUND'&&record.posted||op.status==='COMMITTED'&&record.posted&&(record.posted.inspectionId!==op.inspection.inspectionId||record.posted.checkedAt!==op.inspection.checkedAt))throw Error('Inconsistent operation receipt');
   if(op.status==='COMMITTED'){
    pending.current=null;setPendingUi(false);setReceipt(op.inspection);setNotice('Инспекция подтверждена сервером. Внешнее уведомление не отправлялось.');setError('');
   }else{pending.current=null;setPendingUi(false);setError('Запись не подтверждена журналом. Выполните новый поиск наклейки, прежде чем решать, нужно ли повторное действие.');setNotice('');}
  }catch(e){if(current(n)){
   if(denied(e)||statusOf(e)===503&&((e as {responseBody?:{code?:unknown}}).responseBody?.code==='REGIONAL_JUDGE_INSPECTION_CREATE_DISABLED'))denyAccess(true);
   else{setError(statusOf(e)===429?'Слишком много запросов. Позже сверяйте операцию, не создавая новую.':'Сервер не подтвердил итог операции. Сверьте её повторно; повторной записи не было.');setNotice('');}
  }}
 }
 async function create(){
  if(capability!=='ready'||!confirm||writeLock.current||pending.current||invalidated.current||lookupBusy)return;
  let input:InspectionInput|null;
  try{input=inspectionCreateBody(target,status,notes,crypto.randomUUID())}catch{setError('Не удалось создать идентификатор операции.');return;}
  if(!input)return;
  const record={input,posted:null} as Pending;pending.current=record;writeLock.current=true;
  const n=++serial.current;setBusy(true);setPendingUi(true);clearTarget();setError('');setNotice('');
  try{
   try{record.posted=parseInspectionReceipt(await apiPostOnce<unknown>(base,input),input,scope,false);}
   catch(e){if(denied(e)){if(current(n))denyAccess(true);return;}}
   if(current(n))await reconcile(n,record);
  }finally{if(current(n)){writeLock.current=false;setBusy(false);}}
 }
 async function refreshReceipt(){
  const record=pending.current;if(!record||writeLock.current||invalidated.current||capability!=='ready')return;writeLock.current=true;const n=++serial.current;setBusy(true);setError('');
  try{await reconcile(n,record)}finally{if(current(n)){writeLock.current=false;setBusy(false)}}
 }
 // No write control is visible before a positive, exact current own-capability
 // response. Calendar access alone never authorizes this section.
 if(!hadCapability&&capability!=='ready')return null;
 const blocked=busy||pendingUi||confirm;
 return <section className="participant-section regional-inspection-workspace" aria-label="Первичная инспекция автомобиля" aria-busy={busy||lookupBusy||capability==='checking'}>
  <header className="regional-inspection-heading"><span className="regional-inspection-icon"><ClipboardCheck size={25} aria-hidden="true"/></span><div><span className="eyebrow">СУДЕЙСКОЕ МЕСТО · ТОЛЬКО СОЗДАНИЕ</span><h2>Инспекция автомобиля</h2><p>{stageName}</p></div></header>
  {capability==='checking'?<p role="status">Подтверждаем отдельный допуск…</p>:capability!=='ready'?<div className="regional-inspection-message" role="status"><p>{capability==='denied'?'Допуск к созданию инспекции не подтверждён.':'Не удалось проверить допуск к инспекции.'}</p>{notice&&<p>{notice}</p>}<button type="button" className="secondary-button compact" disabled={invalidated.current} onClick={()=>void readCapability()}><RefreshCw size={15}/>Проверить допуск</button></div>:<>
   <p className="regional-inspection-explainer">Найдите участника по номеру наклейки на назначенном этапе. Доступна только первая запись инспекции, без изменения классов, приёма платежей или спортивных результатов. Если предусмотрены взносы, факт оплаты подтверждает организатор.</p>
   <form className="regional-inspection-search" onSubmit={lookup}>
    <label htmlFor="regional-inspection-number"><span>Номер наклейки</span><div className="regional-inspection-input"><Hash size={20} aria-hidden="true"/><input id="regional-inspection-number" inputMode="numeric" type="text" autoComplete="off" maxLength={7} placeholder="Например, 125" value={number} disabled={blocked||lookupBusy} onChange={event=>changeNumber(event.target.value)} required/></div></label>
    <button className="primary-button" type="submit" disabled={blocked||lookupBusy||normalizeSticker(number)===null}><Search size={17} aria-hidden="true"/>{lookupBusy?'Ищем…':'Найти автомобиль'}</button>
   </form>
   {error&&<div className="regional-inspection-message is-error" role="alert"><AlertTriangle size={18} aria-hidden="true"/><p>{error}</p></div>}
   {busy&&<p role="status" className="regional-inspection-progress">Проверяем запись на сервере… Не повторяйте действие.</p>}
   {pendingUi&&!busy&&<div className="regional-inspection-message"><p>Операция ожидает подтверждения. Новая запись заблокирована.</p><button type="button" className="secondary-button" onClick={()=>void refreshReceipt()}><RefreshCw size={16}/>Сверить операцию</button></div>}
   {target&&<div className="regional-inspection-target" aria-label="Найденный автомобиль">
    {target.car&&<div className="regional-inspection-vehicle"><span><CarFront size={24} aria-hidden="true"/></span><div><small>НАКЛЕЙКА № {target.matchedNumber}{target.participantNumber!==target.matchedNumber?' · ОСНОВНОЙ № '+target.participantNumber:''}</small><h3>{target.car.brand} {target.car.model}</h3></div></div>}
    {!target.canCreate?<div className="regional-inspection-message" role="status">{target.inspection?<><span className={'regional-inspection-result '+resultClass(target.inspection.status)}>{target.inspection.status==='PASSED'?<CheckCircle2 size={18}/>:<XCircle size={18}/>} {inspectionResultLabel(target.inspection.status)}</span><p>Инспекция уже выполнена · <time dateTime={target.inspection.checkedAt}>{dateFormat.format(new Date(target.inspection.checkedAt))}</time></p><p>Повторная запись и редактирование недоступны.</p></>:<><AlertTriangle size={18} aria-hidden="true"/><p>{inspectionBlockerMessage(target.blocker)}</p></>}</div>:<>
     <fieldset disabled={blocked||busy}><legend>Решение судьи</legend><div className="regional-inspection-decisions">
      <label className={status==='PASSED'?'is-selected is-passed':''}><input type="radio" name="regional-inspection-status" checked={status==='PASSED'} onChange={()=>setStatus('PASSED')}/><CheckCircle2 size={22} aria-hidden="true"/><span>Допущен</span></label>
      <label className={status==='FAILED'?'is-selected is-failed':''}><input type="radio" name="regional-inspection-status" checked={status==='FAILED'} onChange={()=>setStatus('FAILED')}/><XCircle size={22} aria-hidden="true"/><span>Не допущен</span></label>
     </div><label className="regional-inspection-notes"><span>Комментарий {status==='FAILED'?'· обязательный':'· по желанию'}</span><textarea rows={3} maxLength={2000} value={notes} onChange={event=>setNotes(event.target.value)} required={status==='FAILED'} placeholder={status==='FAILED'?'Укажите причину отказа':'Добавьте только необходимые сведения по инспекции'}/><small>{notes.length} / 2000</small></label></fieldset>
     {confirm?<div className="regional-inspection-confirm" role="alert"><strong>Записать решение «{status&&inspectionResultLabel(status)}»?</strong><p>Наклейка № {target.matchedNumber} · {target.car?.brand} {target.car?.model}. После создания изменить или удалить инспекцию в этом разделе нельзя.</p><div><button type="button" className="primary-button" disabled={busy||!validInspectionNotes(status,notes)} onClick={()=>void create()}>Подтвердить запись инспекции</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Вернуться</button></div></div>:<button type="button" className="primary-button" disabled={!validInspectionNotes(status,notes)||blocked} onClick={()=>setConfirm(true)}>Проверить и записать</button>}
    </>}
   </div>}
   {receipt&&<div className="regional-inspection-receipt" role="status"><span className={'regional-inspection-result '+resultClass(receipt.status)}>{receipt.status==='PASSED'?<CheckCircle2 size={23}/>:<XCircle size={23}/>} {inspectionResultLabel(receipt.status)}</span><strong>Инспекция записана</strong><p>{notice} <time dateTime={receipt.checkedAt}>{dateFormat.format(new Date(receipt.checkedAt))}</time>.</p><button type="button" className="secondary-button compact" onClick={()=>changeNumber('')}>Следующий автомобиль</button></div>}
  </>}
 </section>;
}
