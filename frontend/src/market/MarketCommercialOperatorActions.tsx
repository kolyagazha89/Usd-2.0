import {useEffect,useRef,useState,type FormEvent} from 'react';
import {AlertCircle,ArrowRight,Check,ClipboardCheck,RefreshCw} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import MarketCommercialPickupDesk from './MarketCommercialPickupDesk';
import MarketCommercialCourier from './MarketCommercialCourier';
import {useCommercialCustodyJournal} from './market-commercial-custody-client';
import {commercialOrdersPath,readCommercialActionState,selectCommercialReturnLines,type CommercialActionState,type CustodyAction} from './market-commercial-operator-actions-model';
import {readExternalRefundDiagnosis,freshExternalRefundObservation,EXTERNAL_EVIDENCE_FRESH_MS,type ExactExternalRefundObservation} from './market-external-refund-evidence-model';
import type {CommercialOperatorOrderDetail} from './market-commercial-operator-wire';

const u=encodeURIComponent;
type ActionId='payment'|'prepayment'|'assemble'|'handover'|'settlementDispatch'|'settlementReconcile'|'cancel'|'return'|`refundDispatch:${string}`|`refundReconcile:${string}`|`externalEvidence:${string}`|`externalAdjudication:${string}`|`disposition:${string}`;
type Action={id:ActionId;label:string;description:string};
function availableActions(state:CommercialActionState,mayAdjudicate:(refundId:string)=>boolean):Action[]{
 const actions:Action[]=[];
 if(state.paymentReconcile)actions.push({id:'payment',label:'Сверить оплату',description:'Проверить существующий платёж. Сумма не списывается повторно.'});
 if(state.prepaymentRefresh)actions.push({id:'prepayment',label:'Проверить чек предоплаты',description:'Получить подтверждение регистрации чека.'});
 if(state.assemble)actions.push({id:'assemble',label:'Подтвердить сборку',description:'Отметить, что все позиции заказа собраны.'});
 if(state.handover)actions.push({id:'handover',label:'Выдать по USD ID',description:'Проверить свежий QR покупателя и подтвердить фактическую передачу.'});
 if(state.handoverId&&state.settlementReconcile)actions.push({id:'settlementReconcile',label:'Сверить чек передачи',description:'Проверить уже начатую операцию без повторной отправки.'});
 if(state.handoverId&&state.settlementDispatch)actions.push({id:'settlementDispatch',label:'Отправить чек передачи',description:'Начать фискальную операцию по записанной выдаче.'});
 for(const refund of state.refunds){
  if(refund.reconcile)actions.push({id:`refundReconcile:${refund.id}`,label:`Сверить возврат №${refund.sequence}`,description:'Проверить статус денег и фискального чека.'});
  if(refund.dispatch)actions.push({id:`refundDispatch:${refund.id}`,label:`Отправить возврат №${refund.sequence}`,description:'Передать подготовленный возврат в платёжную систему.'});
  if(refund.dispositionLines?.length)actions.push({id:`disposition:${refund.id}`,label:`Обработать карантин · №${refund.sequence}`,description:'Указать, какие позиции вернуть в остатки или списать.'});
 }
 if(state.returnIntake&&state.orderLines.some(line=>line.returnableQuantity>0))actions.push({id:'return',label:'Принять возврат',description:'Отметить физически принятые позиции. Они поступят в карантин.'});
 if(state.cancelBeforeIssue)actions.push({id:'cancel',label:'Оформить возврат до выдачи',description:'Подготовить полный возврат по невыданному заказу.'});
 for(const refund of state.refunds){
  if(refund.externalAdjudicationAvailable===true&&mayAdjudicate(refund.id))actions.push({id:`externalAdjudication:${refund.id}`,label:`Учесть подтверждённый возврат №${refund.sequence}`,description:'Зафиксировать уже совершённый внешний возврат и зарегистрированный чек в учёте USD. Новый платёж, перечисление или возврат товара на склад не выполняются.'});
  if(refund.externalEvidence===true)actions.push({id:`externalEvidence:${refund.id}`,label:`Сверить внешний возврат №${refund.sequence}`,description:'Только прочитать сведения ЮKassa о возврате и чеке. Деньги и товар не перемещаются.'});
 }
 return actions;
}
function isWrite(id:ActionId){return id!=='payment'&&id!=='prepayment'&&id!=='settlementReconcile'&&!id.startsWith('refundReconcile:')&&!id.startsWith('externalEvidence:');}
const nextCopy=(state:CommercialActionState)=>state.orderLines.length?'Нет доступных действий. Для операций на складе, оплаты и чеков действуют независимые условия.':'Операции с заказом недоступны.';

export default function MarketCommercialOperatorActions({operatorId,row,blocked,onReadback,onBusyChange}: {
 operatorId:string;row:CommercialOperatorOrderDetail;blocked:boolean;onReadback:()=>void;onBusyChange:(value:boolean)=>void;
}){
 const path=commercialOrdersPath+'/'+u(row.orderRef);
 const [snapshot,setSnapshot]=useState<{row:typeof row;state:CommercialActionState|null}|null>(null);
 const [loadError,setLoadError]=useState(false),[revision,reload]=useState(0);
 const [selected,setSelected]=useState<ActionId|null>(null),[confirmed,setConfirmed]=useState(false),[values,setValues]=useState<Record<string,string>>({});
 const [reason,setReason]=useState<'CUSTOMER_RETURN'|'DAMAGED'>('CUSTOMER_RETURN');
 const [disposition,setDisposition]=useState<{lineId:string;action:'RESTOCK'|'SCRAP'}|null>(null);
 const [working,setWorking]=useState(false),[feedback,setFeedback]=useState<{kind:'info'|'warning';text:string}|null>(null);
 const [observation,setObservation]=useState<ExactExternalRefundObservation|null>(null),[retryConfirmed,setRetryConfirmed]=useState(false);
 const [handoverLock,setHandoverLock]=useState(false),[courierBusy,setCourierBusy]=useState(false);
 const toast=useRef<HTMLParagraphElement>(null),formTitle=useRef<HTMLHeadingElement>(null),alive=useRef(false),active=useRef(false),busy=useRef(false);
 const journal=useCommercialCustodyJournal(operatorId,row.orderRef,()=>{onReadback();reload(n=>n+1);});
 const state=snapshot?.row===row?snapshot.state:null;
 const mayAdjudicate=(refundId:string)=>freshExternalRefundObservation(observation,row.orderRef,refundId,row.amounts.totalMinor,Date.now());
 const actions=state?availableActions(state,mayAdjudicate):[];
 const externalPending=journal.pending?.action==='EXTERNAL_REFUND_ADJUDICATION'?journal.pending:null;
 const retryEligible=Boolean(externalPending&&journal.externalRetryable&&state?.refunds.some(item=>item.id===externalPending.refundId&&item.externalAdjudicationAvailable===true));
 const retryObserved=Boolean(externalPending&&externalPending.amountMinor===row.amounts.totalMinor&&mayAdjudicate(externalPending.refundId!));
 const action=actions.find(a=>a.id===selected),lock=working||journal.busy||Boolean(journal.pending)||handoverLock||courierBusy;
 const showEditor=Boolean(action)&&!journal.pending;
 const lineLabels=new Map(row.lines.map(line=>[line.skuCode,[line.title,line.variant,line.skuCode].filter(Boolean).join(' · ')]));
 useEffect(()=>{
  alive.current=true;active.current=true;
  const end=()=>{active.current=false;setSelected(null);setSnapshot(null);setLoadError(false);setFeedback(null);setObservation(null);setRetryConfirmed(false);};
  window.addEventListener('usd:auth-context-changed',end);
  return()=>{alive.current=false;active.current=false;window.removeEventListener('usd:auth-context-changed',end);};
 },[]);
 useEffect(()=>{
  if(blocked)return;
  let current=true;setLoadError(false);
  apiGet<unknown>(path+'/actions').then(value=>{if(current&&active.current){const fresh=readCommercialActionState(value);setSnapshot({row,state:fresh});setLoadError(!fresh);}},()=>{if(current&&active.current){setSnapshot({row,state:null});setLoadError(true);}});
  return()=>{current=false;};
 },[path,row,revision,blocked]);
 // A new order snapshot or a 60-second timeout invalidates the observed evidence.
 useEffect(()=>{setObservation(null);setRetryConfirmed(false);},[row]);
 useEffect(()=>{if(!observation)return;const timeout=window.setTimeout(()=>{setObservation(null);setConfirmed(false);setRetryConfirmed(false);},Math.max(0,EXTERNAL_EVIDENCE_FRESH_MS-(Date.now()-observation.observedAt)));return()=>window.clearTimeout(timeout);},[observation]);
 useEffect(()=>{onBusyChange(lock);return()=>onBusyChange(false);},[lock,onBusyChange]);
 useEffect(()=>{if(showEditor)formTitle.current?.focus();},[selected,showEditor]);
 useEffect(()=>{if(feedback)toast.current?.focus();},[feedback]);
 const nextFocus=useRef<HTMLButtonElement>(null);
 function choose(id:ActionId|null){
  if(blocked||lock)return;
  if(id==='payment'){void sendSimple('/payment/reconcile',{},false);return;}
  if(id==='prepayment'){void sendSimple('/prepayment/refresh',{},false);return;}
  if(id==='settlementReconcile'&&state?.handoverId){void sendSimple('/settlement/'+u(state.handoverId)+'/reconcile',{},false);return;}
  const auditRefund=state?.refunds.find(item=>id===`refundReconcile:${item.id}`&&item.reconcile);
  if(auditRefund){void sendSimple('/refunds/'+u(auditRefund.id)+'/reconcile',{},false);return;}
  const externalRefund=state?.refunds.find(item=>id===`externalEvidence:${item.id}`&&item.externalEvidence===true);
  if(externalRefund){void readExternal(externalRefund.id);return;}
  setSelected(id);setConfirmed(false);setValues({});setReason('CUSTOMER_RETURN');setDisposition(null);setFeedback(null);
  if(!id)requestAnimationFrame(()=>nextFocus.current?.focus());
 }
 async function readExternal(refundId:string){
  if(busy.current||journal.busy||!active.current||blocked||document.hidden)return;
  busy.current=true;setWorking(true);setFeedback(null);setSelected(null);setSnapshot(null);setObservation(null);setConfirmed(false);setRetryConfirmed(false);
  try{
   const raw=await apiGet<unknown>(path+'/refunds/'+u(refundId)+'/external-evidence');
   const result=readExternalRefundDiagnosis(raw,row.orderRef,refundId);
   if(alive.current&&active.current){
    if(result?.exact===true&&result.amountMinor===row.amounts.totalMinor){setObservation({orderId:row.orderRef,refundId,amountMinor:result.amountMinor,observedAt:Date.now()});setFeedback(result);}
    else setFeedback(result?.exact===false?result:{kind:'warning',text:'Внешнее доказательство не подтверждено для полной суммы заказа. Карантин и состояние возврата в USD не изменены.'});
   }
  }catch{
   if(alive.current&&active.current)setFeedback({kind:'warning',text:'Внешняя сверка недоступна. Карантин и состояние возврата в USD не изменены.'});
  }finally{
   busy.current=false;
   if(alive.current&&active.current){setWorking(false);reload(n=>n+1);}
  }
 }
 async function sendSimple(url:string,body:Record<string,unknown>,write:boolean){
  if(busy.current||!active.current||blocked||document.hidden)return;
  busy.current=true;setWorking(true);setFeedback(null);setConfirmed(false);setSnapshot(null);setObservation(null);setRetryConfirmed(false);
  try{
   await apiPostOnce<unknown>(path+url,body);
   if(alive.current&&active.current)setFeedback({kind:'info',text:'Запрос обработан. Проверяем актуальное состояние заказа.'});
  }catch{
   if(alive.current&&active.current)setFeedback({kind:'warning',text:write?'Результат не подтверждён. Не отправляйте запрос повторно; сначала используйте доступную сверку.':'Сверка недоступна. Данные заказа не изменены в интерфейсе.'});
  }finally{
   busy.current=false;
   if(alive.current&&active.current){setWorking(false);setSelected(null);onReadback();reload(n=>n+1);}
  }
 }
 const returnLines=state?selectCommercialReturnLines(state.orderLines,values):null;
 const refund=state?.refunds.find(item=>selected?.endsWith(':'+item.id));
 function perform(event:FormEvent){
  event.preventDefault();
  if(!state||!action||blocked||lock||document.hidden||!active.current||isWrite(action.id)&&!confirmed)return;
  const id=action.id;
  if(id==='assemble'&&state.orderLines.length){void sendSimple('/assemble',{warehouseId:row.warehouse.id,stageId:row.receiving.stageId,lines:state.orderLines.map(line=>({lineId:line.lineId,quantity:line.quantity}))},true);return;}
  if(id==='settlementDispatch'&&state.handoverId){void sendSimple('/settlement/'+u(state.handoverId)+'/dispatch',{},true);return;}
  if(refund&&id.startsWith('refundDispatch:')){void sendSimple('/refunds/'+u(refund.id)+'/dispatch',{},true);return;}
  if(refund&&id.startsWith('externalAdjudication:')&&refund.externalAdjudicationAvailable===true&&mayAdjudicate(refund.id)){
   setSelected(null);setConfirmed(false);setObservation(null);setFeedback(null);
   void journal.run({orderRef:row.orderRef,refundId:refund.id,amountMinor:row.amounts.totalMinor,requestKey:crypto.randomUUID(),action:'EXTERNAL_REFUND_ADJUDICATION'},path+'/refunds/'+u(refund.id)+'/external-evidence',{});return;
  }
  const custody=(kind:CustodyAction,suffix:string,body:Record<string,unknown>,keys?:{refundId:string;lineId:string})=>{
   setSelected(null);setConfirmed(false);
   void journal.run({orderRef:row.orderRef,requestKey:crypto.randomUUID(),action:kind,...keys},path+suffix,body);
  };
  if(id==='cancel')custody('CANCEL_BEFORE_ISSUE','/refunds/cancel',{reason:row.reconciliation.some(item=>item.code==='LATE_PAYMENT')?'LATE_PAYMENT':'CUSTOMER_CANCEL'});
  if(id==='return'&&returnLines?.length)custody('RETURN_INTAKE','/refunds/intake',{lines:returnLines,reason,physicalReceived:true});
  if(id.startsWith('disposition:')&&disposition&&refund?.dispositionLines?.some(line=>line.lineId===disposition.lineId)){
   custody(disposition.action,'/refunds/'+u(refund.id)+'/lines/'+u(disposition.lineId)+'/disposition',{action:disposition.action},{refundId:refund.id,lineId:disposition.lineId});
  }
 }
 const primary=actions[0],secondary=actions.slice(1);
 const courier=row.receiving.code==='COURIER'||row.receiving.code==='PVZ';
 const showGeneral=!courier||!state||blocked||loadError||Boolean(primary||feedback||journal.pending||journal.message);
 return <>{showGeneral&&<section className="usd-co-action-panel" aria-labelledby="usd-co-next-heading">
  <div className="usd-co-action-heading"><ClipboardCheck size={19} aria-hidden="true"/><h3 id="usd-co-next-heading">Работа с заказом</h3></div>
  {feedback&&<p ref={toast} tabIndex={-1} role={feedback.kind==='warning'?'alert':'status'} className={feedback.kind==='warning'?'usd-co-action-warning':'usd-co-action-result'}>{feedback.text}</p>}
  {journal.pending?<div className="usd-co-action-warning"><AlertCircle size={18} aria-hidden="true"/><div><strong>Операция ожидает сверки</strong><p role="status">{journal.message||'Запись ещё не подтверждена. Не повторяйте операцию.'}</p><button type="button" className="usd-co-button" disabled={blocked||working||journal.busy} onClick={()=>{setObservation(null);setRetryConfirmed(false);void journal.reconcile();}}><RefreshCw size={16}/>Сверить запись</button>
   {retryEligible&&externalPending&&<div className="usd-co-action-editor"><p>Запись с этим номером пока не найдена. Если сверка снова совпадёт, можно повторить только этот же запрос.</p><button type="button" className="usd-co-button" disabled={blocked||working||journal.busy} onClick={()=>void readExternal(externalPending.refundId!)}>Снова сверить внешние сведения</button>
   {retryObserved&&<><label className="usd-co-confirm-check"><input type="checkbox" checked={retryConfirmed} onChange={e=>setRetryConfirmed(e.target.checked)}/>Подтверждаю повтор учёта с прежним номером. Деньги и товар не перемещаются.</label><button type="button" className="usd-co-button" disabled={blocked||working||journal.busy||!retryConfirmed} onClick={()=>{if(!retryEligible||!mayAdjudicate(externalPending.refundId!)||!retryConfirmed)return;setRetryConfirmed(false);setObservation(null);setFeedback(null);void journal.retryExternal(externalPending);}}>Повторить учёт с тем же номером</button></>}
   </div>}</div></div>:
   working?<p role="status">Проверяем запрос…</p>:
   blocked?<p role="status">Обновляем заказ…</p>:
   loadError?<div className="usd-co-action-warning"><AlertCircle size={18} aria-hidden="true"/><div><p role="alert">Доступные операции не подтверждены.</p><button type="button" className="usd-co-button" onClick={()=>{setLoadError(false);reload(n=>n+1);}}>Проверить снова</button></div></div>:
   !state?<p role="status">Проверяем доступные операции…</p>:
   !primary?<p>{nextCopy(state)}</p>:
   !showEditor?<>
    <div className="usd-co-action-next"><div><p>{primary.description}</p></div><button type="button" className={primary.id.startsWith('externalEvidence:')?'usd-co-button':'usd-co-button usd-co-primary'} ref={nextFocus} disabled={lock} onClick={()=>choose(primary.id)}>{primary.label}<ArrowRight size={16} aria-hidden="true"/></button></div>
    {secondary.length>0&&<details className="usd-co-more-actions"><summary>Другие доступные действия</summary><ul>{secondary.map(item=><li key={item.id}><div><strong>{item.label}</strong><p>{item.description}</p></div><button type="button" className="usd-co-button" disabled={lock} onClick={()=>choose(item.id)}>{item.label}</button></li>)}</ul></details>}
   </>:action&&<div className="usd-co-action-editor">
    <h4 tabIndex={-1} ref={formTitle}>{action.label}</h4>
    <p>{action.description}</p>
    {action.id==='handover'?<MarketCommercialPickupDesk operatorId={operatorId} expectedOrderRef={row.orderRef} scope={{warehouseId:row.warehouse.id,stageId:row.receiving.stageId}} blocked={blocked} onBusyChange={setHandoverLock} onIssued={()=>{setSelected(null);setFeedback({kind:'info',text:'Передача подтверждена. Не выдавайте эти позиции повторно.'});onReadback();}}/>:
    <form className="usd-co-action-form" onSubmit={perform}>
     {action.id==='return'&&<fieldset className="usd-co-action-lines"><legend>Количество фактически полученных позиций</legend>
      {state.orderLines.filter(line=>line.returnableQuantity>0).map(line=><label key={line.lineId}><span>{lineLabels.get(line.skuCode)??line.skuCode}<small>Можно принять: {line.returnableQuantity} шт.</small></span><input type="number" min="0" max={line.returnableQuantity} step="1" inputMode="numeric" value={values[line.lineId]??''} onChange={event=>{setConfirmed(false);setValues(old=>({...old,[line.lineId]:event.target.value}));}}/></label>)}
      <label>Причина<select value={reason} onChange={e=>{setConfirmed(false);setReason(e.target.value as typeof reason);}}><option value="CUSTOMER_RETURN">Возврат покупателя</option><option value="DAMAGED">Повреждение товара</option></select></label>
     </fieldset>}
     {action.id.startsWith('disposition:')&&<fieldset className="usd-co-action-lines"><legend>Позиция в карантине</legend>
      {refund?.dispositionLines?.map(line=><label key={line.lineId}><span>{lineLabels.get(line.skuCode)??line.skuCode}<small>{line.quantity} шт.</small></span><select aria-label={'Решение по '+line.skuCode} value={disposition?.lineId===line.lineId?disposition.action:''} onChange={event=>{
       const value=event.target.value;setConfirmed(false);setDisposition(value==='RESTOCK'||value==='SCRAP'?{lineId:line.lineId,action:value}:null);
      }}><option value="">Решение…</option><option value="RESTOCK">Вернуть на склад</option><option value="SCRAP">Списать</option></select></label>)}
     </fieldset>}
     {isWrite(action.id)&&<label className="usd-co-confirm-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{action.id==='assemble'?'Все позиции собраны и сверены.':action.id==='return'?'Эти позиции действительно приняты от покупателя.':action.id.startsWith('disposition:')?'Я проверил состояние товара.':action.id.startsWith('externalAdjudication:')?'Подтверждаю учёт уже совершённого возврата и зарегистрированного чека. Деньги и товар не перемещаются.':'Подтверждаю операцию по этому заказу.'}</label>}
     <div className="usd-co-action-controls"><button type="submit" className="usd-co-button usd-co-primary" disabled={blocked||lock||isWrite(action.id)&&!confirmed||action.id==='return'&&!returnLines?.length||action.id.startsWith('disposition:')&&!disposition}>{isWrite(action.id)?<Check size={17} aria-hidden="true"/>:<RefreshCw size={17} aria-hidden="true"/>}{action.label}</button><button type="button" className="usd-co-button" disabled={lock} onClick={()=>choose(null)}>Отмена</button></div>
    </form>}
    {action.id==='handover'&&<button type="button" className="usd-co-button" disabled={lock} onClick={()=>choose(null)}>Закрыть выдачу</button>}
   </div>}
  {!journal.pending&&journal.message&&!feedback&&<p role="status" className="usd-co-action-result">{journal.message}</p>}
 </section>}
 {courier&&state&&<MarketCommercialCourier key={row.orderRef} row={row} lines={state.orderLines} blocked={blocked||working||handoverLock} journal={journal} onReadback={onReadback} onBusyChange={setCourierBusy}/>}
 </>;
}
