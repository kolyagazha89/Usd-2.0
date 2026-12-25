import {MarketSplitSettlementIntents} from './MarketSplitSettlementIntents';
import {MarketPostIssueIntent} from './MarketPostIssueIntent';
import {MarketCarrierActions} from './MarketCarrierActions';
import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {marketTime,price} from './market-model';
import {canOperatorAct,coherentSnapshot,providerOperations,providerRefund,providerShipment,shipmentCandidate,type OperatorAction,type OperatorSnapshot} from './market-operator-provider-model';

const refundStates={SUBMITTED:'Запрос зарегистрирован',PENDING:'Ожидает подтверждения',SUCCEEDED:'Возврат подтверждён',CANCELED:'Возврат отменён',REVIEW:'Необходима ручная сверка'};
const fiscalStates={UNVERIFIED:'Чек не проверен',AWAITING:'Чек ожидает сверки',REGISTERED:'Чек подтверждён',REVIEW:'Чек требует проверки'};
const shipmentStates={SUBMITTED:'Запрос зарегистрирован',UNKNOWN:'Ответ не подтверждён',ACKNOWLEDGED:'СДЭК принял запрос',TRACKING:'Состояние сверено',REVIEW:'Необходима ручная сверка'};
const carrierStates={REGISTERED:'Создано',AT_PICKUP:'В пункте приёма',IN_TRANSIT:'В пути',DELIVERED:'Доставлено',NOT_DELIVERED:'Не доставлено',UNKNOWN:'Статус не определён'};

/** Only isolated provider operations. A lost write is never re-sent; authoritative local read first, external reconciliation by explicit action. */
export function MarketProviderOperations({orderId,onChange,operatorId,grossMinor}:{orderId:string;onChange:()=>void;operatorId:string;grossMinor?:number}){
 const orderPath='/market/admin/sandbox/orders/'+encodeURIComponent(orderId);
 const refundPath=orderPath+'/provider-refund',shipPath='/market/admin/sandbox/cdek/'+encodeURIComponent(orderId);
 const [carrierCancel,setCarrierCancel]=useState<{id:string;status:'NONE'|'PENDING'|'CONFIRMED'|'CONFLICT'}|null>(null);
 const cancelState=carrierCancel?.id===orderId?carrierCancel.status:'NONE';
 const latestCarrier=useRef({id:orderId,status:'NONE'}),carrierReadQueued=useRef(false);
 const [snapshot,setSnapshot]=useState<OperatorSnapshot|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const [unknown,setUnknown]=useState<OperatorAction|null>(null);
 const [reason,setReason]=useState(''),[refundConfirm,setRefundConfirm]=useState(false),[shipmentConfirm,setShipmentConfirm]=useState(false),[applyConfirm,setApplyConfirm]=useState(false),[candidate,setCandidate]=useState('');
 const active=useRef(false),locked=useRef(false),last=useRef<OperatorSnapshot|null>(null);
 async function read(){
  const capability=providerOperations(await apiGet<unknown>(orderPath+'/provider-operations'),orderId);
  if(!capability||!capability.providerOrder&&!capability.cdekOrder)throw Error();
  const refund=capability.refund?.existing?providerRefund(await apiGet<unknown>(refundPath),capability.refund.totalMinor):null;
  const shipment=capability.shipment?.existing?providerShipment(await apiGet<unknown>(shipPath),orderId):null;
  const next={capability,refund,shipment};
  if(!coherentSnapshot(next,last.current))throw Error();
  return next;
 }
 function accept(next:OperatorSnapshot){if(!active.current)return;last.current=next;setSnapshot(next)}
 function permitted(s:OperatorSnapshot,action:OperatorAction){
  return canOperatorAct(s,action)&&!((action==='refund-start'||action==='refund-apply')&&latestCarrier.current.id===orderId&&latestCarrier.current.status==='CONFLICT');
 }
 function rememberCarrier(status:'NONE'|'PENDING'|'CONFIRMED'|'CONFLICT'){
  const previous=latestCarrier.current;
  if(previous.id===orderId&&previous.status==='CONFLICT')return; // durable manual review is never cleared by an older local response
  latestCarrier.current={id:orderId,status};setCarrierCancel({id:orderId,status});
  if(previous.id===orderId&&previous.status===status)return;
  if(status==='CONFIRMED'&&snapshot?.capability.refund?.carrierCancellation!=='CONFIRMED'||status==='CONFLICT'){
   if(locked.current)carrierReadQueued.current=true;else void check();
  }
 }
 async function check(intent:OperatorAction|null=unknown){
  if(locked.current)return;locked.current=true;setBusy(true);setError('');
  try{
   const next=await read();if(!active.current)return;accept(next);
   // No repeat POST on uncertain start. Only an existing intent proves it is safe to switch to reconciliation.
   if(intent==='refund-start'&&!next.refund||intent==='shipment-start'&&!next.shipment){setError('Запрос пока не найден. Не отправляйте его повторно. Проверьте состояние ещё раз.');return;}
   setUnknown(null);
   if(intent==='refund-apply'&&!next.refund?.applied)setError('Складская отмена пока не подтверждена. Проверьте чек и подтвердите отмену отдельно.');
  }catch{if(active.current){setSnapshot(null);setError('Тестовые операции не доступны или состояние не подтверждено. Повторите проверку.');}}
  finally{locked.current=false;if(active.current){setBusy(false);if(carrierReadQueued.current){carrierReadQueued.current=false;void check(intent);}}}
 }
 useEffect(()=>{active.current=true;void check(null);return()=>{active.current=false}},[orderId]);
 async function act(action:OperatorAction){
  if(!snapshot||busy||unknown||locked.current||!permitted(snapshot,action))return;
  const c=snapshot.capability;
  if(action==='refund-start'&&(!refundConfirm||reason.trim().length<3||reason.trim().length>240||/[\u0000-\u001f]/.test(reason)))return;
  if(action==='shipment-start'&&!shipmentConfirm||action==='refund-apply'&&!applyConfirm)return;
  if(action==='shipment-reconcile'&&(!snapshot.shipment?.providerId&&!shipmentCandidate(candidate.trim())))return;
  locked.current=true;setBusy(true);setError('');
  let sent=false,definite=false;
  try{
   const fresh=await read();
   if(!active.current)return;
   if(!permitted(fresh,action)||fresh.capability.refund?.version!==c.refund?.version||fresh.capability.refund?.totalMinor!==c.refund?.totalMinor||fresh.capability.shipment?.version!==c.shipment?.version){accept(fresh);throw Error('Состояние изменилось. Проверьте данные заново.');}
   setUnknown(action);sent=true;
   let response:unknown;
   if(action==='refund-start')response=await apiPost<unknown>(refundPath,{confirmed:true,version:c.refund!.version,expectedTotalMinor:c.refund!.totalMinor,reason:reason.trim(),requestKey:crypto.randomUUID()});
   else if(action==='refund-apply')response=await apiPost<unknown>(refundPath+'/confirm-cancellation',{confirmed:true});
   else if(action==='refund-reconcile')response=await apiPost<unknown>(refundPath+'/reconcile',{});
   else if(action==='shipment-start')response=await apiPost<unknown>(shipPath,{confirmed:true,version:c.shipment!.version});
   else response=await apiPost<unknown>(shipPath+'/reconcile',snapshot.shipment?.providerId?{}:{candidate:candidate.trim()});
   if(action.startsWith('refund')?!providerRefund(response,c.refund!.totalMinor):!providerShipment(response,orderId))throw Error();
   definite=true;
  }catch(e){if(!sent&&active.current){if(!(e instanceof Error&&e.message==='Состояние изменилось. Проверьте данные заново.'))setSnapshot(null);setRefundConfirm(false);setShipmentConfirm(false);setApplyConfirm(false);setError(e instanceof Error&&e.message==='Состояние изменилось. Проверьте данные заново.'?e.message:'Состояние проверить не удалось. Операция не запускалась.');}}
  finally{
   locked.current=false;
   if(active.current){
    setBusy(false);setRefundConfirm(false);setShipmentConfirm(false);setApplyConfirm(false);
    if(sent){await check(action);if(definite||action==='refund-apply')onChange();}else if(carrierReadQueued.current){carrierReadQueued.current=false;void check();}
   }
  }
 }
 const c=snapshot?.capability,r=snapshot?.refund,h=snapshot?.shipment;
 const waiting=busy||!!unknown;
 const review=h?.state==='REVIEW'||cancelState==='CONFLICT';
 return <section className="usd-market-returns usd-market-admin-form" aria-label="Тестовые операции с заказом">
  <h3>Операции с заказом</h3>
  {c&&<p>Песочница: возврат и доставка только в тестовых контурах ЮKassa и СДЭК.</p>}
  {busy&&<p role="status">Проверяем состояние…</p>}
  {error&&<p role="alert">{error}</p>}
  {!c&&!busy&&<p>Нет подтверждённого доступа к операциям провайдера.</p>}
  {c&&<>
   <section aria-label="Полный тестовый возврат">
    <h4>Возврат ЮKassa</h4>
    {h&&(review||c.refund?.carrierCancellation==='BLOCKED')&&c.state==='TEST_PAID'&&<p role="status">Резерв заблокирован до подтверждённой СДЭК отмены без противоречий. Сверка платежа и чека не снимает резерв.</p>}
    {h&&!review&&c.refund?.carrierCancellation==='CONFIRMED'&&c.state==='TEST_PAID'&&<p>СДЭК подтвердил отмену отправления. Перед возвратом и снятием резерва подтверждение будет проверено заново.</p>}
    {r?<><p role="status"><strong>{refundStates[r.state]}</strong> · {price(r.totalMinor)}</p>
     <p>{fiscalStates[r.fiscalState]}.{r.applied?' Заказ отменён, складской резерв освобождён.':' Складской резерв не освобождён этой операцией.'}</p>
     <div className="garage-journal-actions"><button type="button" className="secondary-button" disabled={waiting} onClick={()=>void act('refund-reconcile')}>Сверить возврат и чек</button></div>
     {permitted(snapshot!,'refund-apply')&&<><label className="usd-market-check"><input type="checkbox" checked={applyConfirm} disabled={waiting} onChange={event=>setApplyConfirm(event.target.checked)}/> Подтверждаю отмену заказа и освобождение резерва</label>
      <button type="button" className="primary-button" disabled={waiting||!applyConfirm} onClick={()=>void act('refund-apply')}>Освободить складской резерв</button></>}
    </>:permitted(snapshot!,'refund-start')?<div className="usd-market-admin-form">
     <p>Полный возврат до отгрузки: <strong>{price(c.refund!.totalMinor)}</strong>. Резерв освободится только после отдельного подтверждения отмены.</p>
     <label>Причина<input type="text" value={reason} minLength={3} maxLength={240} disabled={waiting} onChange={event=>{setReason(event.target.value);setRefundConfirm(false)}}/></label>
     <label className="usd-market-check"><input type="checkbox" checked={refundConfirm} disabled={waiting} onChange={event=>setRefundConfirm(event.target.checked)}/> Подтверждаю полный тестовый возврат</label>
     <button type="button" className="secondary-button" disabled={waiting||!refundConfirm||reason.trim().length<3||reason.trim().length>240} onClick={()=>void act('refund-start')}>Начать тестовый возврат</button>
    </div>:<p>Новый возврат недоступен.</p>}
   </section>
   {c.providerOrder&&c.state==='TEST_PAID'&&Number.isSafeInteger(grossMinor)&&<MarketPostIssueIntent key={orderId} operatorId={operatorId} target={{kind:'SETTLEMENT',id:orderId,expectedTotalMinor:grossMinor}} disabled={waiting} onChange={onChange}/>}
   {c.providerOrder&&!c.cdekOrder&&c.state==='TEST_PAID'&&Number.isSafeInteger(grossMinor)&&<MarketSplitSettlementIntents key={orderId} orderId={orderId} grossMinor={grossMinor!} operatorId={operatorId} disabled={waiting} onChange={onChange}/>}
   {c.cdekOrder&&<section aria-label="Тестовое отправление СДЭК">
    <h4>Отправление СДЭК</h4>
    {h?<><p role="status">{review?'Конфликт статусов СДЭК · Ручная сверка':cancelState==='CONFIRMED'?'Отправление отменено':cancelState==='PENDING'?'Отмена на сверке':shipmentStates[h.state]+(h.carrierState?' · '+carrierStates[h.carrierState]:'' )}</p>
     {review&&h.carrierState&&<p>Последнее сохранённое наблюдение СДЭК: {carrierStates[h.carrierState]}.</p>}
     <p>Номер тестового запроса: <code style={{overflowWrap:'anywhere'}}>{h.sellerReference}</code></p>
     {h.trackingNumber&&<p>Тестовый трек: <strong>{h.trackingNumber}</strong></p>}
     {h.observedAt&&<small>Сверено: {marketTime(h.observedAt)}</small>}
     {h.carrierState==='DELIVERED'&&<small>Отметка перевозчика. Получение покупателем не подтверждено складским учётом.</small>}
     {h.documentsEnabled&&['TRACKING','REVIEW'].includes(h.state)&&<MarketCarrierActions key={orderId} id={orderId} shipmentReview={review} shipmentRevision={h.observedAt} onCancellation={rememberCarrier} handoverEnabled={h.handoverEnabled} onHandover={onChange} operatorId={operatorId} expectedTrack={h.trackingNumber} expectedVersion={c.shipment?.version??null}/>}
     {!h.providerId&&<label>UUID отправления из тестового кабинета СДЭК<input value={candidate} maxLength={36} disabled={waiting} onChange={event=>setCandidate(event.target.value.trim())} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"/></label>}
     {(cancelState==='NONE'||cancelState==='CONFIRMED'||review)&&<div className="garage-journal-actions"><button type="button" className="secondary-button" disabled={waiting||!h.providerId&&!shipmentCandidate(candidate.trim())} onClick={()=>void act('shipment-reconcile')}>{cancelState==='CONFIRMED'||review?'Сверить статус СДЭК':'Сверить отправление'}</button></div>}
    </>:canOperatorAct(snapshot!,'shipment-start')?<div className="usd-market-admin-form">
     <p>Отправление создаётся только для сохранённого расчёта и подтверждённой оплаты. Остатки не меняются.</p>
     <label className="usd-market-check"><input type="checkbox" checked={shipmentConfirm} disabled={waiting} onChange={event=>setShipmentConfirm(event.target.checked)}/> Подтверждаю создание тестового отправления</label>
     <button type="button" className="primary-button" disabled={waiting||!shipmentConfirm} onClick={()=>void act('shipment-start')}>Создать тестовое отправление</button>
    </div>:<p>Новое отправление недоступно.</p>}
   </section>}
  </>}
  <button type="button" className="secondary-button" disabled={busy} onClick={()=>void check()}>Проверить состояние заказа</button>
 </section>;
}
