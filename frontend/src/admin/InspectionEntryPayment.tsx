import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,RefreshCw,Wallet} from 'lucide-react';
import {apiGet,apiPost,type User} from '../api';
import {isVenueLan} from '../venue-runtime';
import {canEditCountryTariffs,formatMinor,validExponent} from './country-tariff-model';
import {buildInspectionOperation,inspectionConfirmationKey,receiptMatchesOperation,inspectionConflictMessage,collectionBlockMessage,localOccurrenceToIso,minor,parseInspectionSummary,type FeeOperation,type InspectionFee,type KnownFee,type Receipt} from './inspection-entry-fee-model';

type Cycle={cycleId:string;cycleNumber:number;cycleStatus:string};
type InspectionResponse={entryFee:InspectionFee;collectionAllowed:boolean;collectionBlockedReason?:string;cycles:Cycle[];receipts:Receipt[];nextBeforeReceiptId:string|null};
type Action={kind:FeeOperation;original?:Receipt};
type ScopedAction=Action&{scope:string};
type Pending={kind:FeeOperation;operationId:string;body:Record<string,unknown>};
const labels={UNPAID:'Не оплачено',PARTIALLY_PAID:'Частично оплачено',PAID:'Оплачено',CREDIT:'Переплата',NO_PAYMENT_REQUIRED:'Оплата не требуется',UNKNOWN:'Неизвестно'};
const actions={collect:'Фиксация полученной оплаты','correction-reversal':'Бухгалтерская корректировка записи',refund:'Фиксация фактического возврата'};
const tenders={CASH:'Наличные',CARD:'Карта',BANK_TRANSFER:'Банковский перевод',OTHER:'Другой способ'};
const kinds={COLLECTION:'Полученная оплата',CORRECTION_REVERSAL:'Корректировка записи',REFUND:'Фактический возврат'};
const statusOf=(error:unknown)=>(error as {status?:number}|null)?.status;
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось выполнить запрос';
const money=(fee:KnownFee,value:string)=>formatMinor(value,fee.currencyExponent,fee.currencyCode);
const localNow=()=>{const d=new Date();const p=(n:number)=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())};
function isReceipt(value:unknown,cycleId:string):value is Receipt{
 const r=value as Partial<Receipt>|null;return !!r&&typeof r.id==='string'&&r.cycleId===cycleId&&['COLLECTION','CORRECTION_REVERSAL','REFUND'].includes(String(r.kind))&&minor(r.amountMinor)&&typeof r.currencyCode==='string'&&/^[A-Z]{3}$/.test(r.currencyCode)&&validExponent(r.currencyExponent)&&typeof r.operationId==='string'&&(r.remainingAdjustableMinor===null||minor(r.remainingAdjustableMinor));
}
function parseResponse(raw:unknown,expectedCycleId:string):InspectionResponse|null{
 const value=raw as Record<string,unknown>|null;if(!value||typeof value!=='object')return null;
 const fee=parseInspectionSummary(value.entryFee);if(!fee||typeof value.collectionAllowed!=='boolean'||!Array.isArray(value.cycles)||!Array.isArray(value.receipts)||(value.nextBeforeReceiptId!==null&&typeof value.nextBeforeReceiptId!=='string'))return null;
 if(expectedCycleId&&(fee.status==='UNKNOWN'||fee.cycleId!==expectedCycleId))return null;
 const cycles=value.cycles as Cycle[];
 if(cycles.some(x=>!x||typeof x.cycleId!=='string'||!Number.isSafeInteger(x.cycleNumber)||typeof x.cycleStatus!=='string')||new Set(cycles.map(x=>x.cycleId)).size!==cycles.length)return null;
 if(fee.status!=='UNKNOWN'&&!cycles.some(c=>c.cycleId===fee.cycleId))return null;
 if(fee.status==='UNKNOWN'&&value.receipts.length)return null;
 if(fee.status!=='UNKNOWN'&&value.receipts.some(x=>!isReceipt(x,fee.cycleId)))return null;
 return {entryFee:fee,collectionAllowed:fee.status!=='UNKNOWN'&&value.collectionAllowed&&!collectionBlockMessage(value.collectionBlockedReason),collectionBlockedReason:typeof value.collectionBlockedReason==='string'?value.collectionBlockedReason:undefined,cycles,receipts:value.receipts as Receipt[],nextBeforeReceiptId:value.nextBeforeReceiptId as string|null};
}
function ReceiptRows({items,fee,locked,select}:{items:Receipt[];fee:KnownFee;locked:boolean;select:(action:Action)=>void}){
 return <div className="usd-inspection-fee-receipts">{items.map(row=><article key={row.id}><div><strong>{kinds[row.kind]}</strong><small>{row.occurredAt?new Date(row.occurredAt).toLocaleString('ru-RU'):row.recordedAt?new Date(row.recordedAt).toLocaleString('ru-RU'):''}{row.tender&&tenders[row.tender as keyof typeof tenders]?' · '+tenders[row.tender as keyof typeof tenders]:''}</small></div><strong>{formatMinor(row.amountMinor,row.currencyExponent,row.currencyCode)}</strong>
 {row.evidenceRef&&<small className="usd-inspection-fee-proof">Ссылка на подтверждение: {row.evidenceRef}</small>}
 {row.reason&&<small className="usd-inspection-fee-proof">{row.reason}</small>}
 {row.kind==='COLLECTION'&&row.remainingAdjustableMinor&&row.remainingAdjustableMinor!=='0'&&fee.collectedMinor!=='0'&&<div className="usd-inspection-fee-actions"><button type="button" className="secondary-button compact" disabled={locked} onClick={()=>select({kind:'correction-reversal',original:row})}>Корректировка записи</button><button type="button" className="secondary-button compact" disabled={locked} onClick={()=>select({kind:'refund',original:row})}>Фиксировать возврат</button></div>}</article>)}</div>;
}

export default function InspectionEntryPayment({registrationId,user,readOnly,registrationRevision}:{registrationId:string;user:User;readOnly:boolean;registrationRevision:string}){
 const venue=isVenueLan(),eligible=canEditCountryTariffs(user,venue)&&(user as User&{sportAuthorityMode?:string}).sportAuthorityMode==='LEGACY_RU'&&typeof user.emailVerifiedAt==='string'&&user.emailVerifiedAt.trim().length>0;
 const [access,setAccess]=useState<'loading'|'enabled'|'disabled'|'error'>('loading'),[accessRefresh,setAccessRefresh]=useState(0);
 const [selectedCycle,setSelectedCycle]=useState(''),[refresh,setRefresh]=useState(0),[read,setRead]=useState<{key:string;data:InspectionResponse|null;error:string}|null>(null);
 const [action,setAction]=useState<ScopedAction|null>(null),[tender,setTender]=useState(''),[occurred,setOccurred]=useState(''),[evidence,setEvidence]=useState(''),[reason,setReason]=useState(''),[amount,setAmount]=useState(''),[confirmationKey,setConfirmationKey]=useState('');
 const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reconcile,setReconcile]=useState(false),[receiptMismatch,setReceiptMismatch]=useState(false),[reconcileReason,setReconcileReason]=useState(''),[extra,setExtra]=useState<Receipt[]>([]),[next,setNext]=useState<string|null>(null),[historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState('');
 const lock=useRef(false),historyLock=useRef(false),historyKey=useRef(''),pendingRef=useRef<Pending|null>(null);
 useEffect(()=>{if(!eligible)return;let active=true;setAccess('loading');void apiGet<unknown>('/entry-fees/inspection/access').then(raw=>{if(active)setAccess((raw as {enabled?:unknown})?.enabled===true?'enabled':(raw as {enabled?:unknown})?.enabled===false?'disabled':'error')}).catch(()=>{if(active)setAccess('error')});return()=>{active=false}},[eligible,accessRefresh]);
 const endpoint='/entry-fees/inspection/registrations/'+encodeURIComponent(registrationId);
 const query=selectedCycle?'?cycleId='+encodeURIComponent(selectedCycle):'';
 const key=JSON.stringify([registrationId,selectedCycle,registrationRevision,refresh]);historyKey.current=key;
 const current=key===read?.key?read:null;
 useEffect(()=>{if(!eligible||access!=='enabled'||!registrationId)return;let active=true;setExtra([]);setNext(null);setHistoryError('');
  void apiGet<unknown>(endpoint+query).then(raw=>{if(!active)return;const data=parseResponse(raw,selectedCycle);setRead({key,data,error:data?'':'Сервер не подтвердил данные о взносе.'});if(data){setNext(data.nextBeforeReceiptId);const attempt=pendingRef.current;
    if(attempt&&data.receipts.some(x=>receiptMatchesOperation(x,attempt.kind,attempt.body))){pendingRef.current=null;setPending(null);setAction(null);setReconcile(false);setReceiptMismatch(false);setError('');setNotice('Операция найдена в журнале. Повторять запись не нужно.');}
    else if(attempt&&data.receipts.some(x=>x.operationId===attempt.operationId)){setReceiptMismatch(true);setAction(null);setConfirmationKey('');setReconcile(true);setError('Запись с таким идентификатором отличается от ожидаемой. Не повторяйте оплату, проверьте журнал вручную.');}
    else if(reconcile&&!receiptMismatch){pendingRef.current=null;setPending(null);setReconcile(false);setAction(null);setError(reconcileReason||'Состояние взноса обновлено. Проверьте сумму перед новой операцией.');}
  }}).catch(e=>{if(active)setRead({key,data:null,error:message(e)})});return()=>{active=false};
 },[eligible,access,key]);
 const data=current?.data,fee=data?.entryFee;
 const closeDraft=()=>{setAction(null);setConfirmationKey('')};
 const refreshData=()=>{if(!pendingRef.current)closeDraft();setRefresh(x=>x+1)};
 useEffect(()=>{if(!pendingRef.current)closeDraft()},[key]);
 function open(nextAction:Action){if(pendingRef.current||lock.current)return;setAction({...nextAction,scope:key});setConfirmationKey('');setTender('');setOccurred('');setEvidence('');setReason('');setError('');setNotice('');setAmount('');}
 async function send(request:Pending){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');pendingRef.current=request;setPending(request);
  try{const receipt=await apiPost<unknown>(endpoint+'/'+request.kind,request.body);if(!receiptMatchesOperation(receipt,request.kind,request.body))throw Error('Сервер не подтвердил точную операцию.');
   pendingRef.current=null;setPending(null);setAction(null);setConfirmationKey('');setNotice('Запись принята сервером. Сверяем журнал.');refreshData();
  }catch(e){if(statusOf(e)===409){const warning=inspectionConflictMessage(e);setReconcileReason(warning);setReconcile(true);setConfirmationKey('');setError(warning||'Сумма, редакция или статус изменились. Сверяем журнал перед новой операцией.');refreshData();}
    else if(statusOf(e)&&statusOf(e)!<500&&statusOf(e)!==408&&statusOf(e)!==429){pendingRef.current=null;setPending(null);setConfirmationKey('');setError(message(e));}
    else setError('Не удалось подтвердить запись. Повторите тот же запрос или сверьте журнал, не проводите оплату повторно. '+message(e));}
  finally{lock.current=false;setBusy(false)}
 }
 async function loadHistory(){if(!next||!fee||fee.status==='UNKNOWN'||historyLock.current)return;historyLock.current=true;setHistoryBusy(true);setHistoryError('');
  try{const raw=await apiGet<unknown>(endpoint+'?cycleId='+encodeURIComponent(fee.cycleId)+'&beforeReceiptId='+encodeURIComponent(next));const page=parseResponse(raw,fee.cycleId);if(!page)throw Error('Неверные данные журнала');if(historyKey.current!==key)return;setExtra(old=>[...old,...page.receipts]);setNext(page.nextBeforeReceiptId);}
  catch(e){setHistoryError(message(e))}finally{historyLock.current=false;setHistoryBusy(false)}
 }
 if(venue)return <section className="usd-inspection-fee-note" aria-label="Оплата участия"><strong>Оплата участия</strong><span>В локальном режиме запись платежей недоступна.</span></section>;
 if(!eligible)return null;
 if(access==='loading')return <section className="usd-inspection-fee-note" role="status">Проверяем доступ к оплате участия…</section>;
 if(access==='disabled')return <section className="usd-inspection-fee-note" role="status"><strong>Оплата участия</strong><span>Учёт оплаты пока отключён. Статус инспекции не подтверждает оплату.</span></section>;
 if(access==='error')return <section className="usd-inspection-fee-note" role="alert"><span>Не удалось проверить доступ к оплате. Ничего не зафиксировано.</span><button type="button" className="secondary-button compact" onClick={()=>setAccessRefresh(x=>x+1)}>Обновить</button></section>;
 const known=fee&&fee.status!=='UNKNOWN'?fee:null;
 const locked=busy||!!pending||receiptMismatch||!current||!!current.error;
 const draft={confirmed:false,evidenceRef:evidence,tender,occurredAt:localOccurrenceToIso(occurred)??undefined,amount,reason,originalCollection:action?.original};
 const expectedConfirmation=action?.scope===key&&known?inspectionConfirmationKey(known,action.kind,draft,key):null;
 const confirmed=!!expectedConfirmation&&confirmationKey===expectedConfirmation;
 const validBody=action&&known&&confirmed?buildInspectionOperation(known,'preview',action.kind,{...draft,confirmed:true}):null;
 const collectAvailable=data?.collectionAllowed===true&&!!known&&known.cycleStatus==='ACTIVE'&&known.dueMinor!=='0'&&!readOnly;
 const items=[...new Map([...extra,...(data?.receipts??[])].map(x=>[x.id,x])).values()].sort((a,b)=>String(b.recordedAt).localeCompare(String(a.recordedAt))||b.id.localeCompare(a.id));
 return <section className="operation-detail-section usd-inspection-fee-card" aria-label="Оплата участия">
  <header className="usd-inspection-fee-heading"><div><h3><Wallet size={19}/> Оплата участия</h3><p className="field-help">Запись фактически полученных средств. Не меняет решение инспекции, не создаёт платёж и не заменяет кассовый документ.</p></div><button type="button" className="secondary-button compact" disabled={busy||historyBusy} onClick={refreshData}><RefreshCw size={15}/>Обновить</button></header>
  {!current?<div role="status">Загружаем данные взноса…</div>:current.error?<p className="form-error" role="alert">{current.error}</p>:null}
  {data&&data.cycles.length>0&&<label>Цикл регистрации<select value={known?.cycleId??selectedCycle} disabled={locked||historyBusy} onChange={event=>{setSelectedCycle(event.target.value);closeDraft();setNotice('');setError('')}}>{!known&&<option value="">Текущий цикл не задан</option>}{data.cycles.map(c=><option key={c.cycleId} value={c.cycleId}>Цикл №{c.cycleNumber} · {c.cycleStatus==='ACTIVE'?'Активен':'Закрыт'}</option>)}</select></label>}
  {fee?.status==='UNKNOWN'&&<p className="usd-inspection-fee-note" role="status">Подтверждённое начисление для этой регистрации отсутствует. Нельзя считать оплату полученной или нулевой.</p>}
  {!collectAvailable&&collectionBlockMessage(data?.collectionBlockedReason)&&<p className="usd-inspection-fee-note" role="status">{collectionBlockMessage(data?.collectionBlockedReason)}</p>}
  {known&&<><div className="usd-inspection-fee-state"><span className={'badge '+(known.status==='PAID'||known.status==='NO_PAYMENT_REQUIRED'?'good':'')}>{labels[known.status]}</span><span className="field-help">Начисление · редакция {known.revision}</span></div><dl className="usd-inspection-fee-metrics">{([{label:'Начислено',value:known.assessedMinor},{label:'Зафиксировано',value:known.collectedMinor},{label:'К доплате',value:known.dueMinor},{label:'Переплата',value:known.creditMinor}]).map(x=><div key={x.label}><dt>{x.label}</dt><dd>{money(known,x.value)}</dd></div>)}</dl>
  {collectAvailable&&!action&&<button type="button" className="primary-button" disabled={locked} onClick={()=>open({kind:'collect'})}>Зафиксировать полученную оплату</button>}
  {!collectAvailable&&!collectionBlockMessage(data?.collectionBlockedReason)&&known.dueMinor!=='0'&&<p className="field-help">Для закрытого или недоступного цикла приём новой оплаты запрещён.</p>}
  {action&&<div className="usd-inspection-fee-operation" aria-label={actions[action.kind]}><h4>{actions[action.kind]}</h4>
   {action.kind==='collect'?<p>Полная сумма к доплате: <strong>{money(known,known.dueMinor)}</strong></p>:<><p>{action.kind==='correction-reversal'?'Это исправление записи, не возврат средств участнику.':'Запись уже выполненного возврата средств, не команда платёжному сервису.'}</p><p>Исходная оплата: <strong>{action.original?formatMinor(action.original.amountMinor,action.original.currencyExponent,action.original.currencyCode):'—'}</strong></p><label>Сумма {known.currencyCode}<input inputMode="decimal" value={amount} disabled={locked} onChange={e=>{setAmount(e.target.value);setConfirmationKey('')}}/></label><label>Причина<textarea rows={2} maxLength={500} value={reason} disabled={locked} onChange={e=>{setReason(e.target.value);setConfirmationKey('')}}/></label></>}
   {action.kind!=='correction-reversal'&&<><label>Способ фактической операции<select value={tender} disabled={locked} onChange={e=>{setTender(e.target.value);setConfirmationKey('')}}><option value="">Выберите способ</option>{Object.entries(tenders).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label>Дата и время фактической операции (местное время)<input type="datetime-local" value={occurred} disabled={locked} onChange={e=>{setOccurred(e.target.value);setConfirmationKey('')}}/></label><button type="button" className="secondary-button compact" disabled={locked} onClick={()=>{setOccurred(localNow());setConfirmationKey('')}}>Указать текущее время</button>{occurred&&localOccurrenceToIso(occurred)&&<small className="field-help">В журнале UTC: {localOccurrenceToIso(occurred)}</small>}</>}
   <label>Номер или ссылка на подтверждение<input value={evidence} maxLength={128} placeholder="receipt-001" disabled={locked} onChange={e=>{setEvidence(e.target.value);setConfirmationKey('')}}/></label>
   <small className="field-help">Только непрозрачный идентификатор: буквы латиницей, цифры и . _ : / -. Не указывайте данные карты, счета или участника.</small>
   <label className="checkbox-row"><input type="checkbox" checked={confirmed} disabled={locked||!expectedConfirmation} onChange={e=>setConfirmationKey(e.target.checked&&expectedConfirmation?expectedConfirmation:'')}/><span>{action.kind==='correction-reversal'?'Подтверждаю, что это корректировка учётной записи, а не фактический возврат.':action.kind==='refund'?'Подтверждаю, что указанная сумма уже фактически возвращена.':'Подтверждаю, что указанная сумма уже фактически получена.'}</span></label>
   <div className="usd-inspection-fee-actions"><button type="button" className="secondary-button" disabled={locked} onClick={closeDraft}>Отмена</button><button type="button" className="primary-button" disabled={locked||!validBody||(action.kind==='collect'&&!collectAvailable)} onClick={()=>{if(!known||!action||action.scope!==key||!confirmed||lock.current||pendingRef.current)return;const operationId=crypto.randomUUID();const body=buildInspectionOperation(known,operationId,action.kind,{...draft,confirmed:true});if(body)void send({kind:action.kind,operationId,body})}}>{busy?'Сохраняем…':action.kind==='collect'?'Записать полученную оплату':action.kind==='refund'?'Записать фактический возврат':'Записать корректировку'}</button></div>
  </div>}
  <h4>Журнал операций</h4>{items.length?<ReceiptRows items={items} fee={known} locked={locked} select={open}/>:<p className="field-help">Денежные операции ещё не зафиксированы.</p>}
  {historyError&&<p className="form-error" role="alert">{historyError}</p>}{next&&<button type="button" className="secondary-button compact" disabled={historyBusy||locked} onClick={()=>void loadHistory()}>{historyBusy?'Загрузка…':'Показать предыдущие операции'}</button>}</>}
  {notice&&<p role="status" className="usd-inspection-fee-note"><CheckCircle2 size={16}/>{notice}</p>}
  {error&&<p role="alert" className="form-error">{error}</p>}
  {pending&&!busy&&!reconcile&&<div className="usd-inspection-fee-actions"><button type="button" className="primary-button" onClick={()=>void send(pending)}>Повторить тот же запрос</button><button type="button" className="secondary-button" onClick={refreshData}>Сверить журнал</button></div>}
  {reconcile&&current?.error&&<button type="button" className="secondary-button" onClick={refreshData}>Повторить сверку</button>}
 </section>;
}
