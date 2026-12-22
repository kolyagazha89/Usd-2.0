import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiGet,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime,price} from './market-model';
import './market-paid-cancel.css';

type Quote={goodsMinor:number;feeMinor:number;totalMinor:number;currency:string;units:number};
type Receipt=Quote&{orderId:string;createdAt:string;reason:string;operator:{id:string;name:string|null}|null};
type Status={receipt:Receipt|null;quote:Quote|null;blocked:string|null};
type Intent={confirmed:true;reason:string;expectedTotalMinor:number;requestKey:string};
export function MarketPaidCancellation({orderId,onChange}:{orderId:string;onChange:()=>void}){
 const path='/market/admin/sandbox/orders/'+encodeURIComponent(orderId)+'/paid-cancellation';
 const resource=usePublicResource<Status>(path),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [pending,setPending]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [outcome,setOutcome]=useState<Status|null>(null),[uncertain,setUncertain]=useState(false);
 const live=useRef(false),writing=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const status=outcome??resource.data;
 function show(receipt:Receipt){if(!live.current)return;setOutcome({receipt,quote:null,blocked:null});setError('');setUncertain(false);setPending(null);onChange();}
 async function reconcile(previous?:Intent|null){
  const now=await apiGet<Status>(path);if(!live.current)return;
  if(now.receipt){show(now.receipt);return;}
  setOutcome(now);setUncertain(false);
  if(now.blocked){setError('');setPending(null);}
  else if(previous&&now.quote&&now.quote.totalMinor!==previous.expectedTotalMinor){
   setPending(null);setConfirmed(false);setError('Сумма изменилась. Проверьте новый итог и подтвердите ещё раз.');
  }
 }
 async function check(){
  if(writing.current)return;writing.current=true;setBusy(true);
  try{await reconcile(pending)}catch{if(live.current)setError('Состояние проверить не удалось. Не отправляйте новую отмену.')}
  finally{writing.current=false;if(live.current)setBusy(false)}
 }
 async function submit(event:FormEvent){
  event.preventDefault();if(writing.current||uncertain||!status?.quote||!confirmed||reason.trim().length<3)return;
  const intent=pending??{requestKey:crypto.randomUUID(),expectedTotalMinor:status.quote.totalMinor,reason:reason.trim(),confirmed:true as const};
  writing.current=true;setBusy(true);setError('');setPending(intent);
  try{show(await apiPost<Receipt>(path,intent))}
  catch(e){if(live.current){setError(e instanceof Error?e.message:'Ответ не получен.');setUncertain(true);
    try{await reconcile(intent)}catch{/* A read-only retry is offered first; never resend an unknown write automatically. */}}}
  finally{writing.current=false;if(live.current)setBusy(false)}
 }
 if(!status)return <p role={resource.failed?'alert':'status'}>{resource.failed?'Не удалось загрузить состояние заказа.':'Проверяем заказ…'} {resource.failed&&<button type="button" className="secondary-button" onClick={resource.retry}>Проверить ещё раз</button>}</p>;
 if(status.receipt)return <section className="usd-market-paid-receipt" aria-label="Квитанция отмены"><h3>Отменён до отгрузки</h3><p role="status">Тестовая оплата отменена полностью: <strong>{price(status.receipt.totalMinor)}</strong>.</p>
  <dl className="usd-market-quote"><div><dt>Причина</dt><dd>{status.receipt.reason}</dd></div>
   <div><dt>Сотрудник</dt><dd>{status.receipt.operator?(status.receipt.operator.name||'Сотрудник')+' · '+status.receipt.operator.id.slice(-8):'Аккаунт удалён'}</dd></div></dl>
  <p>Освобождено из резерва: {status.receipt.units} шт. Физический остаток не менялся.</p><small>{marketTime(status.receipt.createdAt)} · Песочница</small></section>;
 if(!status.quote)return <p role="status">{status.blocked??'Состояние заказа недоступно.'}</p>;
 return <form className="usd-market-admin-form usd-market-paid-cancel" onSubmit={submit} aria-label="Полная отмена заказа">
  <h3>Отмена до отгрузки</h3>
  <p>Товар ещё не передан. Снимем резерв с {status.quote.units} шт. и отменим тестовую оплату. Это не возврат полученного товара.</p>
  <dl className="usd-market-quote"><div><dt>Товары</dt><dd>{price(status.quote.goodsMinor)}</dd></div>
   {status.quote.feeMinor>0&&<div><dt>Доставка</dt><dd>{price(status.quote.feeMinor)}</dd></div>}
   <div><dt>Всего к отмене</dt><dd><strong>{price(status.quote.totalMinor)}</strong></dd></div></dl>
  <label>Причина отмены<input value={reason} onChange={e=>setReason(e.target.value)} minLength={3} maxLength={240} required disabled={Boolean(pending)||busy}/></label>
  <label className="usd-market-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={Boolean(pending)||busy}/> Отмена всего заказа согласована с покупателем</label>
  {error&&<p role="alert">{uncertain?'Ответ не подтверждён. Сначала проверьте состояние заказа.':error}</p>}
  {uncertain?<button type="button" className="primary-button" disabled={busy} onClick={()=>void check()}>Проверить состояние заказа</button>:
   <button type="submit" className="primary-button" disabled={busy||!confirmed||reason.trim().length<3}>{busy?'Проверяем…':pending?'Повторить ту же отмену':'Подтвердить полную отмену'}</button>}
 </form>;
}
