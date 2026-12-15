import {useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketMethod,price,type Order} from './market-model';

type Quote={method:'PICKUP'|'EVENT'|'COURIER';destination:string|null;eventId?:string|null;locationLabel:string;goodsMinor:number;feeMinor:number;totalMinor:number;currency:'RUB'};
type Plan=Quote&{id:string;version:number};
type Choices={enabled:boolean;options:Quote[];plan:Plan|null;state:Order['state']};
type Event={id:string;outcome:'APPROVED'|'DECLINED';totalMinor:number;currency:'RUB';simulation:true};
const optionId=(quote:Quote)=>[quote.method,quote.destination??''].join(':');

export function MarketSandboxCheckout({order,onApproved}:{order:Order;onApproved:()=>void}){
 const base='/market/sandbox/orders/'+encodeURIComponent(order.id),choices=usePublicResource<Choices>(base);
 const [selection,setSelection]=useState(''),[plan,setPlan]=useState<Plan|null>(null),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<Event|null>(null);
 const [requestKeys,setRequestKeys]=useState<Partial<Record<'APPROVE'|'DECLINE',string>>>({});
 const current=plan??choices.data?.plan,approved=receipt?.outcome==='APPROVED'||order.state==='TEST_PAID';
 const selected=choices.data?.options.find(option=>optionId(option)===(selection||(current?optionId(current):'')))??choices.data?.options[0];
 const matches=Boolean(current&&selected&&optionId(current)===optionId(selected)&&current.totalMinor===selected.totalMinor&&
  current.locationLabel===selected.locationLabel&&(current.eventId??null)===(selected.eventId??null));
 const reset=()=>{setConfirmed(false);setReceipt(null);setRequestKeys({});setError('')};
 async function planSelected(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!selected||busy)return;
  setBusy(true);setError('');setConfirmed(false);
  try{
   setPlan(await apiPost<Plan>(base+'/plan',{method:selected.method,...(selected.destination?{destination:selected.destination}:{}),
    ...(selected.eventId?{expectedEventId:selected.eventId}:{}),expectedTotalMinor:selected.totalMinor}));setReceipt(null);setRequestKeys({});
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
  }catch(e){setError(e instanceof Error?e.message:'Не удалось завершить симуляцию.')}
  finally{setBusy(false)}
 }
 if(choices.failed&&!choices.data)return <p role="alert">Не удалось загрузить тестовое оформление. <button className="u-btn u-quiet" onClick={choices.retry}>Повторить</button></p>;
 if(choices.loading&&!choices.data)return <p role="status">Загружаем тестовые способы получения…</p>;
 if(!choices.data?.enabled)return null;
 return <section className="u-panel usd-market-card usd-market-sandbox" aria-label="Тестовая оплата и получение">
  <h3>Получение и тестовая оплата</h3>
  <p>Песочница: банк и перевозчик не подключены. Реальный адрес или реквизиты не нужны.</p>
  {order.state==='HELD'&&!approved&&selected&&<>
   <form className="usd-market-form" onSubmit={event=>void planSelected(event)} aria-label="Способ получения">
    <label>Как получить тестовый заказ<select value={optionId(selected)} disabled={busy} onChange={event=>{setSelection(event.target.value);reset()}}>
     {choices.data.options.map(option=><option key={optionId(option)} value={optionId(option)}>
      {marketMethod[option.method]} · {option.locationLabel}
     </option>)}
    </select></label>
    <dl className="usd-market-quote"><div><dt>Товары</dt><dd>{price(selected.goodsMinor)}</dd></div>
     <div><dt>Тестовая доставка</dt><dd>{price(selected.feeMinor)}</dd></div>
     <div><dt>Сумма симуляции</dt><dd>{price(selected.totalMinor)}</dd></div></dl>
    <button className="u-btn u-quiet" type="submit" disabled={busy}>Подтвердить способ и сумму</button>
   </form>
   {matches&&<div className="usd-market-form" role="group" aria-label="Симуляция оплаты">
    <label className="usd-market-sandbox-check"><input type="checkbox" checked={confirmed} disabled={busy}
     onChange={event=>setConfirmed(event.target.checked)}/> Подтверждаю тестовую операцию. Деньги не списываются.</label>
    <div className="u-actions"><button type="button" className="u-btn u-primary" disabled={busy||!confirmed} onClick={()=>void simulate('APPROVE')}>
     Симулировать успех</button>
     <button type="button" className="u-btn u-quiet" disabled={busy||!confirmed} onClick={()=>void simulate('DECLINE')}>Симулировать отказ</button></div>
   </div>}
  </>}
  {receipt?.outcome==='DECLINED'&&<p role="status">Симуляция отклонена. Если резерв ещё действует, можно попробовать снова.</p>}
  {approved&&<><p role="status">Симуляция завершена. Реальные деньги не списаны.</p>
   {!order.testPayment&&current&&<p>{marketMethod[current.method]} · {current.locationLabel} · {price(current.totalMinor)}</p>}</>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
