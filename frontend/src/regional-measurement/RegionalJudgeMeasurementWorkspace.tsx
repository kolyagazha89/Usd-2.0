import {useLayoutEffect,useEffect,useRef,useState,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {AlertTriangle,CheckCircle2,Gauge,Hash,RefreshCw,Search} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {normalizeSticker,type JudgeScope} from '../regional-inspection/inspection-recipient-model';
import {measurementBase,measurementCapabilityPath,measurementStickerPath,parseMeasurementCapability,parseMeasurementTarget,measurementCaptureBody,canonicalMeasurementValue,parseMeasurementReceipt,parseMeasurementOperation,measurementTargetError,measurementUnitLabel,measurementValueLabel,type MeasurementTarget,type MeasurementCaptureInput,type MeasurementReceipt,type MeasurementUnit} from './measurement-recipient-model';
import '../regional-inspection/regional-inspection.css';
import './regional-measurement.css';
type Pending={input:MeasurementCaptureInput;posted:MeasurementReceipt|null;unit:MeasurementUnit;className:string;number:number};
type Confirmed={measurement:MeasurementReceipt;className:string;number:number};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const codeOf=(e:unknown)=>(e as {responseBody?:{code?:unknown}}|null)?.responseBody?.code;
const denied=(e:unknown)=>statusOf(e)===401||statusOf(e)===403;
const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});

export default function RegionalJudgeMeasurementWorkspace({scope,accountId,stageName,assignmentId,onBusyChange,onCapabilityState}:{scope:JudgeScope;accountId:string;stageName:string;assignmentId?:string;onBusyChange?:(value:boolean)=>void;onCapabilityState?:(value:'checking'|'ready'|'denied'|'error')=>void}){
 const base=assignmentId?'/competition-contexts/judges/me/assignments/'+encodeURIComponent(assignmentId)+'/stages/'+encodeURIComponent(scope.stageId)+'/measurements':measurementBase;
 const [capability,setCapability]=useState<'checking'|'ready'|'denied'|'error'>('checking'),[hadCapability,setHadCapability]=useState(false);
 const [number,setNumber]=useState(''),[target,setTarget]=useState<MeasurementTarget|null>(null),[selectedId,setSelectedId]=useState(''),[value,setValue]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[lookupBusy,setLookupBusy]=useState(false),[pendingUi,setPendingUi]=useState(false),[receipt,setReceipt]=useState<Confirmed|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false),writeLock=useRef(false),pending=useRef<Pending|null>(null);
 useLayoutEffect(()=>{onBusyChange?.(busy||lookupBusy||pendingUi)},[busy,lookupBusy,pendingUi,onBusyChange]);
 useLayoutEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{onCapabilityState?.(capability)},[capability,onCapabilityState]);
 const current=(n:number)=>mounted.current&&!invalidated.current&&serial.current===n;
 function clearTarget(){setTarget(null);setSelectedId('');setValue('');setConfirm(false);setReceipt(null);}
 function clearAll(){serial.current++;clearTarget();setNumber('');setNotice('');setError('');setLookupBusy(false);setBusy(false);setPendingUi(false);pending.current=null;writeLock.current=false;}
 function denyAccess(uncertain=false){clearAll();setCapability('denied');if(uncertain)setNotice('Итог записи не подтверждён. После восстановления доступа проверьте наклейку повторным поиском. Запись автоматически не повторялась.');}
 async function readCapability(){
  if(!mounted.current||invalidated.current||writeLock.current||pending.current)return;
  clearAll();const n=++serial.current;setCapability('checking');
  try{const projection=await apiGet<unknown>(assignmentId?base+'/capability':measurementCapabilityPath);if(!parseMeasurementCapability(projection,scope))throw Error('Invalid measurement capability');if(current(n)){setHadCapability(true);setCapability('ready')}}
  catch(e){if(current(n))setCapability(denied(e)||statusOf(e)===503?'denied':'error')}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;setHadCapability(false);void readCapability();let restoring=false;
  const clearPrivate=()=>{clearAll();setCapability(invalidated.current?'denied':'checking')};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clearPrivate)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clearPrivate);if(!invalidated.current&&document.visibilityState==='visible')void readCapability()}};
  const visibility=()=>{if(document.visibilityState==='hidden')clearPrivate();else if(!invalidated.current&&!restoring)void readCapability()};
  const expired=()=>{invalidated.current=true;denyAccess(!!pending.current)};
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);window.addEventListener('usd:session-expired',expired);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;pending.current=null;writeLock.current=false;window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);window.removeEventListener('usd:session-expired',expired);document.removeEventListener('visibilitychange',visibility)}
 },[accountId,scope.countryCode,scope.seriesCode,scope.stageId,assignmentId]);
 function changeNumber(newValue:string){if(writeLock.current||pending.current)return;serial.current++;setNumber(newValue);clearTarget();setLookupBusy(false);setError('');setNotice('');}
 async function lookup(event:FormEvent){
  event.preventDefault();const nSticker=normalizeSticker(number),path=nSticker===null?null:(assignmentId?base+'/number/'+nSticker:measurementStickerPath(nSticker));
  if(capability!=='ready'||lookupBusy||writeLock.current||pending.current||!path||nSticker===null||invalidated.current)return;
  const n=++serial.current;clearTarget();setLookupBusy(true);setError('');setNotice('');
  try{const next=parseMeasurementTarget(await apiGet<unknown>(path),scope,nSticker);if(!next)throw Error('Invalid measurement target');if(current(n)){setTarget(next);const available=next.classes.filter(row=>row.canCapture);if(available.length===1)setSelectedId(available[0].registrationClassId)}}
  catch(e){if(current(n)){
   if(denied(e)||statusOf(e)===503)denyAccess();
   else if(statusOf(e)===404)setError('Наклейка не найдена в назначенном этапе.');
   else if(statusOf(e)===429)setError('Слишком много запросов. Подождите и повторите поиск.');
   else if(statusOf(e)===409)setError(measurementTargetError(codeOf(e)));
   else setError('Не удалось подтвердить цель замера. Повторите поиск.');
  }}finally{if(current(n))setLookupBusy(false)}
 }
 async function reconcile(n:number,record:Pending){
  try{const op=parseMeasurementOperation(await apiGet<unknown>(base+'/operations/'+record.input.operationId),record.input,scope,record.unit);
   if(!current(n))return;
   if(!op||op.status==='NOT_FOUND'&&record.posted||op.status==='COMMITTED'&&record.posted&&(record.posted.receiptDigest!==op.measurement.receiptDigest||record.posted.createdAt!==op.measurement.createdAt))throw Error('Inconsistent measurement receipt');
   if(op.status==='COMMITTED'){pending.current=null;setPendingUi(false);setReceipt({measurement:op.measurement,className:record.className,number:record.number});setNotice('Сервер подтвердил черновик. Официальный результат не создан.');setError('');}
   else{pending.current=null;setPendingUi(false);setError('Запись не подтверждена журналом. Выполните новый поиск наклейки, прежде чем решать, нужно ли повторное действие.');setNotice('');}
  }catch(e){if(current(n)){
   if(denied(e)||statusOf(e)===503&&codeOf(e)==='REGIONAL_JUDGE_MEASUREMENT_DISABLED')denyAccess(true);
   else{setError(statusOf(e)===429?'Слишком много запросов. Позже сверяйте операцию, не создавая новую.':'Сервер не подтвердил итог операции. Сверьте её повторно; повторной записи не было.');setNotice('');}
  }}
 }
 async function create(){
  if(capability!=='ready'||!confirm||writeLock.current||pending.current||invalidated.current||lookupBusy||!target)return;
  const selected=target.classes.find(row=>row.registrationClassId===selectedId);if(!selected)return;
  let input:MeasurementCaptureInput|null;
  try{input=measurementCaptureBody(target,selectedId,value,crypto.randomUUID())}catch{setError('Не удалось создать идентификатор операции.');return;}
  if(!input)return;
  const record:Pending={input,posted:null,unit:selected.unit,className:selected.className,number:target.matchedNumber};pending.current=record;writeLock.current=true;
  const n=++serial.current;setBusy(true);setPendingUi(true);clearTarget();setError('');setNotice('');
  try{try{record.posted=parseMeasurementReceipt(await apiPostOnce<unknown>(base,input),input,scope,record.unit,false)}catch(e){if(denied(e)){if(current(n))denyAccess(true);return}}
   if(current(n))await reconcile(n,record);
  }finally{if(current(n)){writeLock.current=false;setBusy(false);}}
 }
 async function refreshReceipt(){const record=pending.current;if(!record||writeLock.current||invalidated.current||capability!=='ready')return;writeLock.current=true;const n=++serial.current;setBusy(true);setError('');try{await reconcile(n,record)}finally{if(current(n)){writeLock.current=false;setBusy(false)}}}
 if(!hadCapability&&capability!=='ready')return null;
 const blocked=busy||pendingUi||confirm,selected=target?.classes.find(row=>row.registrationClassId===selectedId&&row.canCapture),canonical=canonicalMeasurementValue(value);
 return <section className="participant-section regional-inspection-workspace regional-measurement-workspace" aria-label="Черновые замеры" aria-busy={busy||lookupBusy||capability==='checking'}>
  <header className="regional-inspection-heading"><span className="regional-inspection-icon"><Gauge size={25} aria-hidden="true"/></span><div><span className="eyebrow">СУДЕЙСКОЕ МЕСТО · ПРИВАТНЫЙ ЧЕРНОВИК</span><h2>Черновые замеры</h2><p>{stageName}</p></div></header>
  {capability==='checking'?<p role="status">Подтверждаем отдельный допуск…</p>:capability!=='ready'?<div className="regional-inspection-message" role="status"><p>{capability==='denied'?'Допуск к записи чернового замера не подтверждён.':'Не удалось проверить допуск к черновым замерам.'}</p>{notice&&<p>{notice}</p>}<button type="button" className="secondary-button compact" disabled={invalidated.current} onClick={()=>void readCapability()}><RefreshCw size={15}/>Проверить допуск</button></div>:<>
   <p className="regional-inspection-explainer">Введите номер наклейки автомобиля, успешно прошедшего вашу инспекцию. Один замер на класс, без платежей. Черновик не создаёт официальный результат, рейтинг, рекорд или публикацию.</p>
   <form className="regional-inspection-search" onSubmit={lookup}>
    <label htmlFor="regional-measurement-number"><span>Номер наклейки</span><div className="regional-inspection-input"><Hash size={20} aria-hidden="true"/><input id="regional-measurement-number" inputMode="numeric" type="text" autoComplete="off" maxLength={7} placeholder="Например, 125" value={number} disabled={blocked||lookupBusy} onChange={event=>changeNumber(event.target.value)} required/></div></label>
    <button className="primary-button" type="submit" disabled={blocked||lookupBusy||normalizeSticker(number)===null}><Search size={17} aria-hidden="true"/>{lookupBusy?'Ищем…':'Найти классы'}</button>
   </form>
   {error&&<div className="regional-inspection-message is-error" role="alert"><AlertTriangle size={18} aria-hidden="true"/><p>{error}</p></div>}
   {busy&&<p role="status" className="regional-inspection-progress">Проверяем запись на сервере… Не повторяйте действие.</p>}
   {pendingUi&&!busy&&<div className="regional-inspection-message"><p>Операция ожидает подтверждения. Новая запись заблокирована.</p><button type="button" className="secondary-button" onClick={()=>void refreshReceipt()}><RefreshCw size={16}/>Сверить операцию</button></div>}
   {target&&<div className="regional-inspection-target" aria-label="Классы точной наклейки"><div className="regional-measurement-target-head"><span className="eyebrow">ТОЧНАЯ НАКЛЕЙКА</span><h3>№ {target.matchedNumber}</h3></div>
    {!target.classes.length?<p role="status">Нет классов, подходящих для чернового замера dB или м/с.</p>:<fieldset disabled={blocked||busy}><legend>Класс замера</legend><div className="regional-measurement-classes">{target.classes.map(row=><label key={row.registrationClassId} className={selectedId===row.registrationClassId?'is-selected':undefined}><input type="radio" name="regional-measurement-class" checked={selectedId===row.registrationClassId} disabled={!row.canCapture} onChange={()=>{setSelectedId(row.registrationClassId);setValue('');setConfirm(false)}}/><span><strong>{row.className}</strong><small>{row.measurement?'Черновик записан · '+measurementValueLabel(row.measurement.value)+' '+measurementUnitLabel(row.unit):row.canCapture?'Доступен · '+measurementUnitLabel(row.unit):row.blockedReason==='REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED'?'Черновик уже записан':'Запись недоступна'}</small></span><span className="regional-measurement-unit">{measurementUnitLabel(row.unit)}</span></label>)}</div></fieldset>}
    {selected&&<><label className="regional-measurement-value" htmlFor="regional-measurement-value"><span>Значение замера · {measurementUnitLabel(selected.unit)}</span><div className="regional-inspection-input"><input id="regional-measurement-value" type="text" inputMode="decimal" autoComplete="off" maxLength={11} placeholder="0,000" value={value} disabled={blocked||busy} onChange={event=>setValue(event.target.value)}/><span>{measurementUnitLabel(selected.unit)}</span></div><small>До трёх знаков после запятой. Проверьте показание прибора.</small></label>
     {confirm?<div className="regional-inspection-confirm" role="alert"><strong>Записать приватный черновик {canonical&&measurementValueLabel(canonical)} {measurementUnitLabel(selected.unit)}?</strong><p>Наклейка № {target.matchedNumber} · {selected.className}. Изменение и повторная запись этого класса недоступны. Официальный результат и внешнее уведомление не создаются.</p><div><button type="button" className="primary-button" disabled={busy||canonical===null} onClick={()=>void create()}>Подтвердить запись замера</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Вернуться</button></div></div>:<button type="button" className="primary-button" disabled={canonical===null||blocked} onClick={()=>setConfirm(true)}>Проверить и записать</button>}
    </>}
   </div>}
   {receipt&&<div className="regional-inspection-receipt" role="status"><span className="regional-inspection-result is-passed"><CheckCircle2 size={23}/> Черновик записан</span><strong className="regional-measurement-reading">{measurementValueLabel(receipt.measurement.value)} {measurementUnitLabel(receipt.measurement.unit)}</strong><p>Наклейка № {receipt.number} · {receipt.className} · <time dateTime={receipt.measurement.createdAt}>{dateFormat.format(new Date(receipt.measurement.createdAt))}</time></p><p>{notice}</p><button type="button" className="secondary-button compact" onClick={()=>changeNumber('')}>Следующая наклейка</button></div>}
  </>}
 </section>;
}
