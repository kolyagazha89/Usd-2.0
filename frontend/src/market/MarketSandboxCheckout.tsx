import {MarketCdekCheckout} from './MarketCdekCheckout';
import {useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketMethod,price,type Order} from './market-model';
import {MarketProviderTestCheckout} from './MarketProviderTestCheckout';
import {providerAvailability,checkoutChoices,checkoutPlan,type CheckoutQuote as Quote,type CheckoutPlan as Plan,type CheckoutChoices as Choices} from './market-provider-test-model';

type Event={id:string;outcome:'APPROVED'|'DECLINED';totalMinor:number;currency:'RUB';simulation:true};
const optionId=(quote:Quote)=>[quote.method,quote.destination??'',quote.eventId??''].join(':');

export function MarketSandboxCheckout({order,onApproved,onCheckingChange,allowNewActions=true}:{order:Order;onApproved:()=>void;allowNewActions?:boolean;onCheckingChange?:(pending:boolean)=>void}){
 const base='/market/sandbox/orders/'+encodeURIComponent(order.id),choices=usePublicResource<Choices>(base);
 const [selection,setSelection]=useState(''),[plan,setPlan]=useState<Plan|null>(null),[confirmed,setConfirmed]=useState(false);
 const [editingDestination,setEditingDestination]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<Event|null>(null);
 const [requestKeys,setRequestKeys]=useState<Partial<Record<'APPROVE'|'DECLINE',string>>>({});
 const [outcomeUncertain,setOutcomeUncertain]=useState(false),notified=useRef('');
 const knownProvider=useRef(order.providerAttemptExists===true);
 if(order.providerAttemptExists===true||choices.data?.providerTest===true)knownProvider.current=true;
 const checkedChoices=checkoutChoices(choices.data,knownProvider.current);
 const choicesValid=checkedChoices!==null;
 const providerMode=knownProvider.current||checkedChoices?.providerTest===true;
 const providerRead=usePublicResource<unknown>(providerMode?base+'/provider-attempt/availability':'');
 const [attemptExists,setAttemptExists]=useState(order.providerAttemptExists===true);
 const rawCapability=providerAvailability(providerRead.data);
 const durableAttempt=attemptExists||order.providerAttemptExists===true||rawCapability?.existing===true;
 useLayoutEffect(()=>{if(durableAttempt)setAttemptExists(true)},[durableAttempt]);
 const capability=durableAttempt&&rawCapability&&!rawCapability.existing?null:rawCapability;
 const providerUnavailable=providerRead.failed||(!providerRead.loading&&!capability);
 const [providerLock,setProviderLock]=useState(false),[providerCanceled,setProviderCanceled]=useState(false),[deliveryLock,setDeliveryLock]=useState(false),[deliveryEditing,setDeliveryEditing]=useState(false);
 const providerBlocked=providerMode&&(providerRead.loading||providerRead.failed||!capability||capability.existing&&!providerCanceled||providerLock);
 const providerPanel=providerMode?(capability?<MarketProviderTestCheckout orderId={order.id} version={undefined} available={capability} canStart={false} onLock={setProviderLock} onCanceled={setProviderCanceled} onPresence={()=>setAttemptExists(true)} refreshAvailability={providerRead.retry} fulfilled={order.state==='TEST_PAID'}/>:<p role={providerUnavailable?'alert':'status'}>{providerUnavailable?'Не удалось проверить доступность тестовой оплаты.':'Проверяем тестовую оплату…'} {providerUnavailable&&<button className="u-btn u-quiet" onClick={providerRead.retry}>Повторить</button>}</p>):null;
 // Forced pause may return the authenticated order status; an entirely disabled pilot deliberately returns no state.
 const observed=!choices.loading&&!choices.failed?checkedChoices?.state:undefined;
 const checkoutOpen=choicesValid&&allowNewActions&&checkedChoices?.enabled===true;
 const settled=order.state==='HELD'&&observed&&observed!=='HELD'?observed:undefined;
 const approved=receipt?.outcome==='APPROVED'||order.state==='TEST_PAID'||settled==='TEST_PAID',current=plan??checkedChoices?.plan;
 // Another tab can finish the checkout, or the simulation can commit before its reply is lost.
 // Refresh the parent from the authoritative GET, never by repeating a payment write.
 useEffect(()=>{
  if(!settled)return;
  const key=order.id+':'+settled;
  if(notified.current!==key){notified.current=key;onApproved()}
 },[settled,order.id,onApproved]);
 const awaitingOrder=order.state==='HELD'&&!!((busy&&confirmed)||approved||settled||(outcomeUncertain&&!observed)||providerBlocked||deliveryLock||!choicesValid);
 useLayoutEffect(()=>onCheckingChange?.(awaitingOrder),[awaitingOrder,onCheckingChange]);
 const options=!choices.loading&&!choices.failed?checkedChoices?.options??[]:[];
 // A confirmed plan may contain an explicit correction to the original basket.
 // Never substitute another stage, point or destination if that quote has gone.
 const review=order.receivingNeedsReview&&!plan;
 const saved=review?undefined:current?options.find(option=>optionId(option)===optionId(current)):
  options.find(option=>option.method===order.receivingMethod&&
   (option.method==='PICKUP'||(option.method==='EVENT'&&!!order.receivingStageId&&option.eventId===order.receivingStageId)));
 const destinations=options.filter(option=>option.method==='COURIER');
 const selected=selection?options.find(option=>optionId(option)===selection):saved;
 const canEditDestination=saved?.method==='COURIER'&&destinations.length>1;
 const destinationOnly=!review&&destinations.length>0&&(!selection||selected?.method==='COURIER')&&
  (current?canEditDestination&&editingDestination:order.receivingMethod==='COURIER');
 const alternatives=destinationOnly?destinations:saved&&!selection?[]:options;
 const unavailable=Boolean(!choices.loading&&!choices.failed&&!selected&&!destinationOnly&&
  (selection||current||order.receivingMethod));
 const matches=Boolean(!review&&current&&selected&&optionId(current)===optionId(selected)&&
  current.totalMinor===selected.totalMinor&&current.goodsMinor===selected.goodsMinor&&current.feeMinor===selected.feeMinor&&
  current.currency===selected.currency&&current.locationLabel===selected.locationLabel);
 const reset=()=>{setConfirmed(false);setReceipt(null);setRequestKeys({});setOutcomeUncertain(false);setError('')};
 async function planSelected(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!checkoutOpen||!selected||busy||matches||providerBlocked||deliveryLock||deliveryEditing)return;
  setBusy(true);setError('');setConfirmed(false);
  try{
   const next=checkoutPlan(await apiPost<unknown>(base+'/plan',{method:selected.method,...(selected.destination?{destination:selected.destination}:{}),
    ...(selected.eventId?{expectedEventId:selected.eventId}:{}),expectedTotalMinor:selected.totalMinor}));if(!next)throw Error('Не получено подтверждение способа получения.');setPlan(next);setSelection('');setEditingDestination(false);reset();
  }catch(e){setPlan(null);choices.retry();setError(e instanceof Error?e.message:'Не удалось сохранить тестовый способ получения.')}
  finally{setBusy(false)}
 }
 async function simulate(status:'APPROVE'|'DECLINE'){
  if(!checkoutOpen||!current||!confirmed||busy||!matches||approved||providerMode||deliveryLock||deliveryEditing)return;
  setBusy(true);setError('');setOutcomeUncertain(false);
  const requestKey=requestKeys[status]??crypto.randomUUID();
  setRequestKeys(keys=>({...keys,[status]:requestKey}));
  try{
   const next=await apiPost<Event>(base+'/simulate',{requestKey,status,confirmed:true,version:current.version,totalMinor:current.totalMinor,currency:current.currency});
   if(!next||typeof next.id!=='string'||next.simulation!==true||next.totalMinor!==current.totalMinor||next.currency!==current.currency||!['APPROVED','DECLINED'].includes(next.outcome))throw Error('Не получено подтверждение тестовой оплаты');
   setReceipt(next);setConfirmed(false);
   setRequestKeys(keys=>({...keys,[status]:undefined}));
   if(next.outcome==='APPROVED'){notified.current=order.id+':TEST_PAID';onApproved()}
  }catch(e){
   setConfirmed(false);setPlan(null);
   const status=(e as {status?:number}|null)?.status;
   if(status!==undefined&&status>=400&&status<500)setError(e instanceof Error?e.message:'Операция отклонена.');
   else setOutcomeUncertain(true);
   choices.retry();
  }
  finally{setBusy(false)}
 }
 if((choices.failed||!choices.loading)&&!choicesValid)return <p role="alert">Не удалось загрузить тестовое оформление. <button className="u-btn u-quiet" onClick={choices.retry}>Повторить</button></p>;
 if(choices.loading&&!choicesValid)return <p role="status">Загружаем тестовые способы получения…</p>;
 if(!checkoutOpen){
  if(providerPanel)return providerPanel;
  if(settled==='TEST_PAID'||approved)return <p role="status">Симуляция завершена. Реальные деньги не списаны.</p>;
  if(settled==='CANCELLED'||settled==='EXPIRED')return <p role="status">{settled==='CANCELLED'?'Резерв отменён.':'Срок резерва истёк.'}</p>;
  if(!outcomeUncertain)return null;
  if(observed==='HELD')return <p role="status">Резерв действует. Оформление временно недоступно.</p>;
  return <div className="usd-market-checkout-recovery">
   <p role="status">{choices.loading?'Уточняем результат операции…':'Оформление временно недоступно. Статус оплаты пока неизвестен.'}</p>
   <button className="u-btn u-quiet" disabled={choices.loading} onClick={choices.retry}>Проверить статус</button>
  </div>;
 }
 return <section className="usd-market-card usd-market-sandbox" aria-label="Тестовая оплата и получение">
  <h3>Получение и тестовая оплата</h3>
  {settled==='CANCELLED'&&<p role="status">Резерв отменён.</p>}
  {settled==='EXPIRED'&&<p role="status">Срок резерва истёк.</p>}
  {order.state==='HELD'&&!settled&&!approved&&!capability?.existing&&<>
   {outcomeUncertain&&choices.loading&&<p role="status">Уточняем результат операции…</p>}
   {outcomeUncertain&&choices.failed&&<div className="usd-market-checkout-recovery">
    <p role="status">Не удалось получить подтверждение. Проверьте статус, не повторяя оплату.</p>
    <button className="u-btn u-quiet" onClick={choices.retry}>Проверить статус</button>
   </div>}
   {outcomeUncertain&&!choices.loading&&!choices.failed&&observed==='HELD'&&<p role="status">Резерв действует. Тестовая оплата не подтверждена.</p>}
   {review&&!selected&&<p role="status">Не удалось восстановить сохранённый способ. Резерв сохранён. Выберите способ получения заново.</p>}
   {unavailable&&!review&&checkedChoices?.deliveryTest!==true&&<p role="status">Прежний способ недоступен. Резерв сохранён. Выберите другой способ получения.</p>}
   {choices.failed&&!outcomeUncertain&&<p role="alert">Не удалось обновить способы получения. <button className="u-btn u-quiet" onClick={choices.retry}>Повторить</button></p>}
   {!choices.loading&&!choices.failed&&!options.length&&checkedChoices?.deliveryTest!==true&&<p>Для этого резерва сейчас нет доступных способов получения.</p>}
   {options.length>0&&<>
   <form className="usd-market-form" onSubmit={event=>void planSelected(event)} aria-label="Способ получения">
    {alternatives.length>0?<fieldset className="usd-retail-receiving" disabled={busy||providerBlocked||deliveryLock||deliveryEditing}>
     <legend>{destinationOnly?'Куда доставить':'Как получить заказ'}</legend>
     {alternatives.map(option=><label key={optionId(option)} className="usd-retail-method">
      <input type="radio" name="market-quote" checked={option===selected} value={optionId(option)}
       onChange={()=>{setSelection(optionId(option));reset()}}/>
      <span><strong>{destinationOnly?option.locationLabel:marketMethod[option.method]+' · '+option.locationLabel}</strong></span>
      {option.method==='COURIER'&&<strong>{price(option.feeMinor)}</strong>}
     </label>)}
    </fieldset>:selected&&<p><strong>{marketMethod[selected.method]}</strong> · {selected.locationLabel}</p>}
    {selected&&<dl className="usd-market-quote" aria-live="polite">
     {selected.method==='COURIER'&&<>
      <div><dt>Товары</dt><dd>{price(selected.goodsMinor)}</dd></div>
      <div><dt>Тестовая доставка</dt><dd>{price(selected.feeMinor)}</dd></div>
     </>}
     <div><dt>Итого</dt><dd>{price(selected.totalMinor)}</dd></div></dl>}
    {!matches&&<button className="u-btn u-quiet" type="submit" disabled={busy||providerBlocked||deliveryLock||deliveryEditing||!selected}>Подтвердить способ и сумму</button>}
    {canEditDestination&&<button type="button" className="usd-retail-text-action" disabled={busy||providerBlocked||deliveryLock||deliveryEditing} aria-expanded={editingDestination}
     onClick={()=>{setEditingDestination(!editingDestination);setSelection('');reset()}}>
     {editingDestination?'Оставить направление':'Изменить направление'}
    </button>}
   </form>
   {matches&&!editingDestination&&!providerMode&&<div className="usd-market-form" role="group" aria-label="Симуляция оплаты">
    <label className="usd-market-sandbox-check"><input type="checkbox" checked={confirmed} disabled={busy}
     onChange={event=>setConfirmed(event.target.checked)}/> Подтверждаю тестовую операцию. Деньги не списываются.</label>
    <div className="u-actions"><button type="button" className="u-btn u-primary" disabled={busy||!confirmed||deliveryLock||deliveryEditing} onClick={()=>void simulate('APPROVE')}>
     Симулировать успех</button>
     <button type="button" className="u-btn u-quiet" disabled={busy||!confirmed||deliveryLock||deliveryEditing} onClick={()=>void simulate('DECLINE')}>Симулировать отказ</button></div>
   </div>}
   </>}
  </>}
  {checkedChoices?.deliveryTest===true&&order.state==='HELD'&&!settled&&!approved&&!durableAttempt&&<MarketCdekCheckout orderId={order.id} goodsMinor={order.totalMinor} version={current?.version??0} accepted={checkedChoices.acceptedDelivery} disabled={busy||providerBlocked} onLock={setDeliveryLock} onEditingChange={setDeliveryEditing} onAccepted={next=>{setPlan(next);setSelection('');setEditingDestination(false);reset();choices.retry();providerRead.retry()}} onRefresh={choices.retry}/>}
  {providerMode&&providerUnavailable&&<p role="alert">Не удалось проверить доступность тестовой оплаты. <button className="u-btn u-quiet" onClick={providerRead.retry}>Повторить</button></p>}
  {providerMode&&(capability?.existing||providerLock||matches&&!editingDestination)&&(capability?<MarketProviderTestCheckout orderId={order.id} version={current?.version} available={capability} canStart={!providerBlocked&&!deliveryLock&&!deliveryEditing&&checkoutOpen&&matches&&!editingDestination} onLock={setProviderLock} onCanceled={setProviderCanceled} onPresence={()=>setAttemptExists(true)} refreshAvailability={providerRead.retry} fulfilled={approved} allowFulfillment={checkoutOpen&&!settled&&!approved&&matches} onFulfilled={()=>{choices.retry();onApproved()}}/>:!providerUnavailable&&<p role="status">Проверяем доступность ЮKassa…</p>)}
  {receipt?.outcome==='DECLINED'&&<p role="status">Симуляция отклонена. Если резерв ещё действует, можно попробовать снова.</p>}
  {approved&&<><p role="status">Симуляция завершена. Реальные деньги не списаны.</p>
   {!order.testPayment&&current&&<p>{marketMethod[current.method]} · {current.locationLabel} · {price(current.totalMinor)}</p>}</>}
  {error&&!approved&&!settled&&<p role="alert">{error}</p>}
 </section>;
}
