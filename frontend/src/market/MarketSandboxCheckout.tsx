import {useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketMethod,price,type Order} from './market-model';

type Quote={method:'PICKUP'|'EVENT'|'COURIER';destination:string|null;eventId?:string|null;locationLabel:string;goodsMinor:number;feeMinor:number;totalMinor:number;currency:'RUB'};
type Plan=Quote&{id:string;version:number};
type Choices={enabled:boolean;options:Quote[];plan:Plan|null;state:Order['state']};
type Event={id:string;outcome:'APPROVED'|'DECLINED';totalMinor:number;currency:'RUB';simulation:true};
const optionId=(quote:Quote)=>[quote.method,quote.destination??'',quote.eventId??''].join(':');

export function MarketSandboxCheckout({order,onApproved}:{order:Order;onApproved:()=>void}){
 const base='/market/sandbox/orders/'+encodeURIComponent(order.id),choices=usePublicResource<Choices>(base);
 const [selection,setSelection]=useState(''),[plan,setPlan]=useState<Plan|null>(null),[confirmed,setConfirmed]=useState(false);
 const [editingDestination,setEditingDestination]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<Event|null>(null);
 const [requestKeys,setRequestKeys]=useState<Partial<Record<'APPROVE'|'DECLINE',string>>>({});
 const current=plan??choices.data?.plan,approved=receipt?.outcome==='APPROVED'||order.state==='TEST_PAID';
 const options=!choices.loading&&!choices.failed?choices.data?.options??[]:[];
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
 const reset=()=>{setConfirmed(false);setReceipt(null);setRequestKeys({});setError('')};
 async function planSelected(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!selected||busy||matches)return;
  setBusy(true);setError('');setConfirmed(false);
  try{
   setPlan(await apiPost<Plan>(base+'/plan',{method:selected.method,...(selected.destination?{destination:selected.destination}:{}),
    ...(selected.eventId?{expectedEventId:selected.eventId}:{}),expectedTotalMinor:selected.totalMinor}));setSelection('');setEditingDestination(false);reset();
  }catch(e){setPlan(null);choices.retry();setError(e instanceof Error?e.message:'Не удалось сохранить тестовый способ получения.')}
  finally{setBusy(false)}
 }
 async function simulate(status:'APPROVE'|'DECLINE'){
  if(!current||!confirmed||busy||!matches||approved)return;
  setBusy(true);setError('');
  const requestKey=requestKeys[status]??crypto.randomUUID();
  setRequestKeys(keys=>({...keys,[status]:requestKey}));
  try{
   const next=await apiPost<Event>(base+'/simulate',{requestKey,status,confirmed:true,version:current.version,totalMinor:current.totalMinor,currency:current.currency});
   setReceipt(next);setConfirmed(false);
   setRequestKeys(keys=>({...keys,[status]:undefined}));
   if(next.outcome==='APPROVED')onApproved();
  }catch(e){setConfirmed(false);setPlan(null);choices.retry();setError(e instanceof Error?e.message:'Не удалось завершить симуляцию.')}
  finally{setBusy(false)}
 }
 if(choices.failed&&!choices.data)return <p role="alert">Не удалось загрузить тестовое оформление. <button className="u-btn u-quiet" onClick={choices.retry}>Повторить</button></p>;
 if(choices.loading&&!choices.data)return <p role="status">Загружаем тестовые способы получения…</p>;
 if(!choices.data?.enabled)return null;
 return <section className="usd-market-card usd-market-sandbox" aria-label="Тестовая оплата и получение">
  <h3>Получение и тестовая оплата</h3>
  {order.state==='HELD'&&!approved&&<>
   {review&&!selected&&<p role="status">Не удалось восстановить сохранённый способ. Резерв сохранён. Выберите способ получения заново.</p>}
   {unavailable&&!review&&<p role="status">Прежний способ недоступен. Резерв сохранён. Выберите другой способ получения.</p>}
   {choices.failed&&<p role="alert">Не удалось обновить способы получения. <button className="u-btn u-quiet" onClick={choices.retry}>Повторить</button></p>}
   {!choices.loading&&!choices.failed&&!options.length&&<p>Для этого резерва сейчас нет доступных способов получения.</p>}
   {options.length>0&&<>
   <form className="usd-market-form" onSubmit={event=>void planSelected(event)} aria-label="Способ получения">
    {alternatives.length>0?<fieldset className="usd-retail-receiving" disabled={busy}>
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
     <div><dt>Сумма симуляции</dt><dd>{price(selected.totalMinor)}</dd></div></dl>}
    {!matches&&<button className="u-btn u-quiet" type="submit" disabled={busy||!selected}>Подтвердить способ и сумму</button>}
    {canEditDestination&&<button type="button" className="usd-retail-text-action" disabled={busy} aria-expanded={editingDestination}
     onClick={()=>{setEditingDestination(!editingDestination);setSelection('');reset()}}>
     {editingDestination?'Оставить направление':'Изменить направление'}
    </button>}
   </form>
   {matches&&!editingDestination&&<div className="usd-market-form" role="group" aria-label="Симуляция оплаты">
    <label className="usd-market-sandbox-check"><input type="checkbox" checked={confirmed} disabled={busy}
     onChange={event=>setConfirmed(event.target.checked)}/> Подтверждаю тестовую операцию. Деньги не списываются.</label>
    <div className="u-actions"><button type="button" className="u-btn u-primary" disabled={busy||!confirmed} onClick={()=>void simulate('APPROVE')}>
     Симулировать успех</button>
     <button type="button" className="u-btn u-quiet" disabled={busy||!confirmed} onClick={()=>void simulate('DECLINE')}>Симулировать отказ</button></div>
   </div>}
   </>}
  </>}
  {receipt?.outcome==='DECLINED'&&<p role="status">Симуляция отклонена. Если резерв ещё действует, можно попробовать снова.</p>}
  {approved&&<><p role="status">Симуляция завершена. Реальные деньги не списаны.</p>
   {!order.testPayment&&current&&<p>{marketMethod[current.method]} · {current.locationLabel} · {price(current.totalMinor)}</p>}</>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
