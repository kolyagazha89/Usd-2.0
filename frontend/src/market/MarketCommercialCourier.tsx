import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Download,PackageCheck,RefreshCw,Truck} from 'lucide-react';
import {apiGet,apiPostOnce,getCommercialMarketDocumentUrl,releasePrivateMediaUrl} from '../api';
import {commercialOrdersPath,selectCommercialReturnLines,type CommercialActionLine} from './market-commercial-operator-actions-model';
import {commercialCourierLabel,commercialCourierState,commercialCourierTracking,commercialCourierWeights,type CommercialCourierState} from './market-commercial-courier-model';
import type {useCommercialCustodyJournal} from './market-commercial-custody-client';
import type {CommercialOperatorOrderDetail} from './market-commercial-operator-wire';
import {responseStatus} from './market-pickup-proof-model';

type Editor='assemble'|'submit'|'cancel'|'dispatch'|'returnIntake'|'returnRefusal'|'requestRefusal'|'requestFullCustomerReturn';
type Document='waybill'|'barcode';
const label:Record<Editor,string>={assemble:'Зафиксировать сборку',submit:'Зарегистрировать отправление',cancel:'Запросить отмену СДЭК',dispatch:'Учесть передачу СДЭК',returnIntake:'Принять возврат СДЭК',returnRefusal:'Принять невручённый заказ',requestRefusal:'Запросить возврат невручённой посылки',requestFullCustomerReturn:'Оформить обратную доставку'};
const hint:Record<Editor,string>={assemble:'Укажите нетто одной единицы товара. Габариты и вес отправления в упаковке берутся из принятого расчёта.',submit:'СДЭК зарегистрирует отправление. Это не передача посылки и не вызов курьера.',cancel:'Запрос начнёт сверку отмены. Резерв и деньги не изменятся до отдельного подтверждения.',dispatch:'Передача должна уже состояться. Сверьте номер на накладной с номером отправления.',returnIntake:'Примите только фактически полученные товары с подтверждённой обратной накладной. Позиции попадут в карантин.',returnRefusal:'Подтвердите получение всего невручённого заказа. Это регистрирует складскую операцию, не перевод денег.',requestRefusal:'СДЭК получит запрос вернуть невручённую посылку. СДЭК должен подтвердить обработку; деньги и остатки пока не меняются.',requestFullCustomerReturn:'Запросите обратную доставку всего заказа. Возврат денег и фактическую приёмку оформляют отдельно после ответа перевозчика.'};
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
function displayTime(value:string|null){return value?date.format(new Date(value)):'—';}

export default function MarketCommercialCourier({row,lines,blocked,journal,onReadback,onBusyChange}: {
 row:CommercialOperatorOrderDetail;lines:CommercialActionLine[];blocked:boolean;journal:ReturnType<typeof useCommercialCustodyJournal>;onReadback:()=>void;onBusyChange:(busy:boolean)=>void;
}){
 const path=commercialOrdersPath+'/'+encodeURIComponent(row.orderRef)+'/delivery';
 const [snapshot,setSnapshot]=useState<{row:typeof row;value:CommercialCourierState|null;error:boolean}|null>(null);
 const [revision,reload]=useState(0),[editor,setEditor]=useState<Editor|null>(null),[weights,setWeights]=useState<Record<string,string>>({}),[counts,setCounts]=useState<Record<string,string>>({});
 const [tracking,setTracking]=useState(''),[confirmed,setConfirmed]=useState(false),[reason,setReason]=useState<'CUSTOMER_RETURN'|'DAMAGED'>('CUSTOMER_RETURN');
 const [working,setWorking]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const mounted=useRef(false),session=useRef(true),send=useRef(false),formHeading=useRef<HTMLHeadingElement>(null);
 const read=snapshot?.row===row?snapshot:null,value=read?.value,shipment=value?.shipment,permitted=value?.actions;
 const unavailable=Boolean(read&&!read.value&&!read.error);
 const displayed=editor&&permitted?.[editor]?editor:null;
 const frozen=blocked||working||journal.busy||Boolean(journal.pending);
 const packing=commercialCourierWeights(lines,weights);
 const returning=selectCommercialReturnLines(lines,counts);
 const track=commercialCourierTracking(tracking);
 const names=new Map(row.lines.map(line=>[line.skuCode,[line.title,line.variant,line.skuCode].filter(Boolean).join(' · ')]));
 useEffect(()=>{
  mounted.current=true;session.current=true;
  const revoke=()=>{session.current=false;setSnapshot(null);setEditor(null);setTracking('');setError('Сеанс изменился. Откройте заказ заново.');};
  window.addEventListener('usd:auth-context-changed',revoke);
  return()=>{mounted.current=false;session.current=false;window.removeEventListener('usd:auth-context-changed',revoke);};
 },[]);
 useEffect(()=>{
  if(blocked)return;
  let current=true;
  apiGet<unknown>(path).then(value=>{if(current&&session.current){const parsed=commercialCourierState(value);setSnapshot({row,value:parsed,error:!parsed});}},e=>{if(current&&session.current)setSnapshot({row,value:null,error:![403,404].includes(responseStatus(e)??0)});});
  return()=>{current=false;};
 },[path,revision,row,blocked]);
 useEffect(()=>{onBusyChange(working);return()=>onBusyChange(false);},[onBusyChange,working]);
 useEffect(()=>{if(displayed)formHeading.current?.focus();},[displayed]);
 function recover(){setSnapshot(null);reload(n=>n+1);}
 function select(action:Editor|null){
  if(frozen)return;
  setEditor(action);setConfirmed(false);setWeights({});setCounts({});setTracking('');setReason('CUSTOMER_RETURN');setError('');setNotice('');
 }
 async function call(suffix:string,body:Record<string,unknown>,confirmedText:string){
  if(frozen||send.current||!session.current||document.hidden)return;
  send.current=true;setWorking(true);setError('');setNotice('');setEditor(null);setSnapshot(null);
  try{await apiPostOnce<unknown>(path+suffix,body);if(mounted.current&&session.current)setNotice(confirmedText);}
  catch{if(mounted.current&&session.current)setError('Результат не подтверждён. Сначала сверьте отправление; не повторяйте передачу, отмену или создание накладной.');}
  finally{send.current=false;if(mounted.current&&session.current){setWorking(false);recover();onReadback();}}
 }
 async function download(kind:Document){
  if(frozen||send.current||!session.current||(kind==='waybill'?!permitted?.downloadWaybill:!permitted?.downloadBarcode))return;
  send.current=true;setWorking(true);setError('');setNotice('');
  try{
   const url=await getCommercialMarketDocumentUrl(row.orderRef,kind);
   if(!mounted.current||!session.current){releasePrivateMediaUrl(url);return;}
   const link=document.createElement('a');link.href=url;link.download=kind==='waybill'?'USD-CDEK-waybill.pdf':'USD-CDEK-barcode.pdf';document.body.appendChild(link);
   try{link.click();}finally{link.remove();window.setTimeout(()=>releasePrivateMediaUrl(url),1500);}
  }catch{if(mounted.current&&session.current)setError('Документ ещё не готов или доступ закрыт. Проверьте отправление и повторите скачивание.');}
  finally{send.current=false;if(mounted.current&&session.current)setWorking(false);}
 }
 function submit(event:FormEvent){
  event.preventDefault();
  if(!displayed||frozen||!confirmed||!session.current||document.hidden)return;
  if(displayed==='assemble'&&packing){void call('/assemble',{warehouseId:row.warehouse.id,lines:packing},'Сборка записана. Проверьте следующий доступный шаг.');return;}
  if(displayed==='submit'){void call('/submit',{},'Запрос отправлен. Подтверждение регистрации появится после сверки.');return;}
  if(displayed==='cancel'){void call('/cancel',{},'Состояние отмены будет показано по данным перевозчика.');return;}
  if(displayed==='requestRefusal'){void call('/request-refusal',{},'Запрос возврата посылки сохранён. Проверьте ответ СДЭК.');return;}
  if(displayed==='requestFullCustomerReturn'){void call('/request-customer-return',{},'Запрос обратной доставки сохранён. Проверьте ответ СДЭК.');return;}
  if(displayed==='dispatch'&&track&&track===shipment?.tracking){
   setEditor(null);setTracking('');setConfirmed(false);
   void journal.run({orderRef:row.orderRef,action:'CARRIER_DISPATCH',requestKey:crypto.randomUUID()},path+'/dispatch',{warehouseId:row.warehouse.id,tracking:track,physicalTransferred:true});
   return;
  }
  if((displayed==='returnIntake'&&returning?.length||displayed==='returnRefusal'&&lines.length)&&track&&track!==shipment?.tracking){
   const refusal=displayed==='returnRefusal';
   setEditor(null);setTracking('');setConfirmed(false);
   void journal.run({orderRef:row.orderRef,action:refusal?'CANCEL_BEFORE_ISSUE':'RETURN_INTAKE',requestKey:crypto.randomUUID()},path+'/return-intake',{
    warehouseId:row.warehouse.id,reverseTracking:track,physicalReceived:true,reason:refusal?'REFUSAL':reason,
    lines:refusal?lines.map(({lineId,quantity})=>({lineId,quantity})):returning,
   });
  }
 }
 const next=permitted&&(['assemble','submit','dispatch','returnIntake','returnRefusal'] as const).find(action=>permitted[action]&&(action!=='returnIntake'||lines.some(line=>line.returnableQuantity>0)));
 const docControls=permitted&&(['waybill','barcode'] as const).map(kind=>({kind,name:kind==='waybill'?'накладную':'этикетку',request:kind==='waybill'?permitted.requestWaybill:permitted.requestBarcode,download:kind==='waybill'?permitted.downloadWaybill:permitted.downloadBarcode,state:shipment?.[kind]}));
 return <section className="usd-co-action-panel" aria-labelledby="usd-co-courier-heading">
  <div className="usd-co-action-heading"><Truck size={19} aria-hidden="true"/><h3 id="usd-co-courier-heading">Доставка СДЭК</h3></div>
  {error&&<p role="alert" className="usd-co-action-warning">{error}</p>}
  {notice&&<p role="status" className="usd-co-action-result">{notice}</p>}
  {working?<p role="status">Проверяем операцию СДЭК…</p>:
   read?.error?<div className="usd-co-action-warning"><div><p role="alert">Состояние отправления не загружено.</p><button className="usd-co-button" type="button" disabled={frozen} onClick={recover}>Проверить снова</button></div></div>:
   unavailable?<p>Доставка СДЭК недоступна для этого заказа.</p>:
   !permitted?<p role="status">Проверяем отправление…</p>:<>
    {shipment?<dl className="usd-co-detail-grid"><div className="usd-co-state"><dt>Статус доставки</dt><dd>{commercialCourierLabel(shipment.state)}</dd></div>
     <div className="usd-co-state"><dt>Номер СДЭК</dt><dd>{shipment.tracking??'Не подтверждён'}</dd></div>
     <div className="usd-co-state"><dt>Перевозчик проверен</dt><dd>{displayTime(shipment.carrierCheckedAt)}</dd></div>
     <div className="usd-co-state"><dt>Подтверждена передача</dt><dd>{displayTime(shipment.dispatchedAt)}</dd></div>
    </dl>:<p>Отправление ещё не собрано.</p>}
    {(shipment?.refusalRequested||shipment?.clientReturnRequested)&&<p role="status">Запрос обратной доставки зарегистрирован. Дождитесь подтверждения перевозчика.</p>}
    {shipment?.confirmedRemoval&&<p>СДЭК подтвердил отмену. Возврат денег и изменение резерва проверяются отдельно.</p>}
    {!displayed&&!frozen&&<div className="usd-co-action-controls">
     {next&&<button type="button" className="usd-co-button usd-co-primary" onClick={()=>select(next)}>{label[next]}</button>}
     {permitted.reconcile&&<button type="button" className={'usd-co-button'+(!next?' usd-co-primary':'')} onClick={()=>void call('/reconcile',{},'Состояние отправления обновлено.')}><RefreshCw size={16}/>Сверить отправление</button>}
     {permitted.requestRefusal&&<button type="button" className="usd-co-button" onClick={()=>select('requestRefusal')}>{label.requestRefusal}</button>}
     {permitted.requestFullCustomerReturn&&<button type="button" className="usd-co-button" onClick={()=>select('requestFullCustomerReturn')}>{label.requestFullCustomerReturn}</button>}
     {permitted.cancel&&<button type="button" className="usd-co-button" onClick={()=>select('cancel')}>{label.cancel}</button>}
    </div>}
    {!displayed&&!frozen&&docControls?.some(doc=>doc.request||doc.download||doc.state==='CHECK_REQUIRED')&&<div className="usd-co-action-controls" aria-label="Документы СДЭК">
     {docControls.map(doc=>doc.download?<button className="usd-co-button" type="button" key={doc.kind} onClick={()=>void download(doc.kind)}><Download size={16}/>Скачать {doc.name} PDF</button>:doc.request?<button className="usd-co-button" type="button" key={doc.kind} onClick={()=>void call('/documents/'+doc.kind,{},'Проверяем готовность PDF.')}>Подготовить {doc.name}</button>:doc.state==='CHECK_REQUIRED'?<p key={doc.kind}>Документ ожидает проверки у СДЭК.</p>:null)}
    </div>}
    {displayed&&!frozen&&<form className="usd-co-action-form" onSubmit={submit}>
     <div className="usd-co-action-editor"><h4 ref={formHeading} tabIndex={-1}>{label[displayed]}</h4><p>{hint[displayed]}</p></div>
     {displayed==='assemble'&&<fieldset className="usd-co-action-lines"><legend>Вес без упаковки · граммы</legend>
      {lines.map(line=><label key={line.lineId}><span>{names.get(line.skuCode)??line.skuCode}<small>{line.quantity} шт. · один вес на единицу</small></span><input type="number" min="1" max="2000000" step="1" inputMode="numeric" value={weights[line.lineId]??''} onChange={event=>{setConfirmed(false);setWeights(old=>({...old,[line.lineId]:event.target.value}));}} required/></label>)}
     </fieldset>}
     {displayed==='returnIntake'&&<fieldset className="usd-co-action-lines"><legend>Количество принятых единиц</legend>
      {lines.filter(line=>line.returnableQuantity>0).map(line=><label key={line.lineId}><span>{names.get(line.skuCode)??line.skuCode}<small>Можно принять: {line.returnableQuantity} шт.</small></span><input type="number" min="0" max={line.returnableQuantity} step="1" inputMode="numeric" value={counts[line.lineId]??''} onChange={event=>{setConfirmed(false);setCounts(old=>({...old,[line.lineId]:event.target.value}));}}/></label>)}
      <label>Причина<select value={reason} onChange={event=>{setConfirmed(false);setReason(event.target.value as typeof reason);}}><option value="CUSTOMER_RETURN">Возврат покупателя</option><option value="DAMAGED">Повреждение товара</option></select></label>
     </fieldset>}
     {displayed==='returnRefusal'&&<ul className="usd-co-handover-items">{lines.map(line=><li key={line.lineId}><span>{names.get(line.skuCode)??line.skuCode}</span><strong>{line.quantity} шт.</strong></li>)}</ul>}
     {(displayed==='dispatch'||displayed==='returnIntake'||displayed==='returnRefusal')&&<label className="usd-co-tracking-field">{displayed==='dispatch'?'Номер с накладной СДЭК':'Номер обратной накладной'}<input type="text" inputMode="numeric" autoComplete="off" maxLength={24} value={tracking} onChange={event=>{setConfirmed(false);setTracking(event.target.value);}} required/></label>}
     <label className="usd-co-confirm-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{displayed==='assemble'?'Посылки собраны, товар и вес сверены.':displayed==='dispatch'?'Все посылки фактически переданы СДЭК.':displayed==='returnIntake'||displayed==='returnRefusal'?'Указанные позиции фактически получены.':'Подтверждаю операцию по этому отправлению.'}</label>
     <div className="usd-co-action-controls"><button type="submit" className="usd-co-button usd-co-primary" disabled={!confirmed||displayed==='assemble'&&!packing||displayed==='dispatch'&&(!track||track!==shipment?.tracking)||displayed==='returnIntake'&&(!track||track===shipment?.tracking||!returning?.length)||displayed==='returnRefusal'&&(!track||track===shipment?.tracking||!lines.length)}><PackageCheck size={17}/>{label[displayed]}</button><button type="button" className="usd-co-button" onClick={()=>select(null)}>Назад</button></div>
    </form>}
   </>}
 </section>;
}
