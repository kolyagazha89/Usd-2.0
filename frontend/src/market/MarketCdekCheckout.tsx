import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {price,marketTime} from './market-model';
import {cdekAvailability,cdekPoints,cdekQuote,acceptedCdekPlan,savedCdekDelivery,type CdekMode,type CdekPoint,type CdekQuote} from './market-cdek-checkout-model';
import {checkoutChoices,type CheckoutPlan} from './market-provider-test-model';

/** No carrier request on initial render; a buyer must explicitly request points/price. */
export function MarketCdekCheckout({orderId,goodsMinor,version,accepted,disabled,onAccepted,onLock,onEditingChange,onRefresh}:{orderId:string;goodsMinor:number;version:number;accepted:unknown;disabled:boolean;onAccepted:(plan:CheckoutPlan)=>void;onLock:(pending:boolean)=>void;onEditingChange:(editing:boolean)=>void;onRefresh:()=>void}){
 const root='/market/sandbox/delivery/orders/'+encodeURIComponent(orderId),availability=usePublicResource<unknown>(root+'/availability');
 const [search,setSearch]=useState('');
 const [mode,setMode]=useState<CdekMode>('PICKUP_POINT'),[points,setPoints]=useState<CdekPoint[]|null>(null),[page,setPage]=useState(0),[point,setPoint]=useState(''),[quote,setQuote]=useState<CdekQuote|null>(null);
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[editing,setEditing]=useState(false),[tick,refreshClock]=useState(0);
 const locked=useRef(false),alive=useRef(true),attempt=useRef<{quote:CdekQuote;version:number}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useLayoutEffect(()=>{onLock(uncertain||busy)},[uncertain,busy,onLock]);
 useLayoutEffect(()=>()=>onLock(false),[onLock]);
 useLayoutEffect(()=>onEditingChange(editing||!!quote),[editing,quote,onEditingChange]);
 useLayoutEffect(()=>()=>onEditingChange(false),[onEditingChange]);
 const expiry=quote?.expiresAt??(typeof accepted==='object'&&accepted!==null&&'expiresAt' in accepted&&typeof accepted.expiresAt==='string'?accepted.expiresAt:undefined);
 useEffect(()=>{if(!expiry)return;const ms=Math.max(0,Date.parse(expiry)-Date.now());if(!Number.isFinite(ms)||ms<=0)return;const timer=window.setTimeout(()=>refreshClock(v=>v+1),Math.min(ms,300001));return()=>window.clearTimeout(timer)},[expiry,tick]);
 const saved=savedCdekDelivery(accepted,goodsMinor),open=editing||!saved;
 const available=cdekAvailability(availability.data),validQuote=quote&&Date.parse(quote.expiresAt)>Date.now();
 function choose(next:CdekMode){if(disabled||busy||uncertain)return;setEditing(true);setMode(next);setQuote(null);setPoint('');setPoints(null);setSearch('');setPage(0);setError('');}
 async function readPoints(nextPage:number){if(disabled||locked.current||uncertain||!available)return;locked.current=true;setEditing(true);setBusy(true);setError('');setQuote(null);setPoint('');setSearch('');try{const result=cdekPoints(await apiGet<unknown>(root+'/points?page='+nextPage));if(!result)throw Error();if(alive.current){setPoints(result);setPage(nextPage)}}catch{if(alive.current){setError('Не удалось получить пункты выдачи. Повторите поиск.');setPoints(null)}}finally{locked.current=false;if(alive.current)setBusy(false)}}
 async function calculate(){if(disabled||locked.current||uncertain||!available||mode==='PICKUP_POINT'&&!point)return;locked.current=true;setEditing(true);setBusy(true);setError('');setQuote(null);try{const result=cdekQuote(await apiPost<unknown>(root+'/quotes',{kind:mode,...(mode==='PICKUP_POINT'?{pointCode:point}:{})}),mode,goodsMinor,point);if(!result)throw Error();if(alive.current)setQuote(result)}catch{if(alive.current)setError('СДЭК не подтвердил цену и срок. Попробуйте ещё раз.')}finally{locked.current=false;if(alive.current)setBusy(false)}}
 function confirmed(plan:CheckoutPlan){attempt.current=null;setUncertain(false);setQuote(null);setEditing(false);setError('');onAccepted(plan);}
 async function accept(){if(disabled||locked.current||uncertain||!quote||!validQuote)return;locked.current=true;setBusy(true);setUncertain(true);setError('');attempt.current={quote,version};onLock(true);try{const plan=acceptedCdekPlan(await apiPost<unknown>(root+'/accept',{quoteId:quote.quoteId,expectedVersion:version,expectedTotalMinor:quote.totalMinor}),quote,version);if(!plan)throw Error();if(alive.current)confirmed(plan)}catch{if(alive.current){setError('Результат сохранения неизвестен. Сначала проверьте выбранную доставку.');onRefresh()}}finally{locked.current=false;if(alive.current)setBusy(false)}}
 async function check(){
  if(locked.current||!attempt.current)return;
  locked.current=true;setBusy(true);setError('');const expected=attempt.current;
  try{
   let raw:unknown=null,absent=false;
   try{raw=await apiGet<unknown>(root+'/accepted')}catch(e){if((e as {status?:number}|null)?.status!==404)throw e;absent=true}
   const exact=acceptedCdekPlan(raw,expected.quote,expected.version);
   if(exact){if(alive.current)confirmed(exact);return;}
   // If a write did not reach the server, an existing earlier quote still returns HTTP 200.
   // Require two consistent authoritative reads before permitting a new deliberate calculation.
   const fresh=checkoutChoices(await apiGet<unknown>('/market/sandbox/orders/'+encodeURIComponent(orderId)));
   if(!fresh?.enabled||fresh.state!=='HELD')throw Error();
   const current=savedCdekDelivery(fresh.acceptedDelivery,goodsMinor),observed=savedCdekDelivery(raw,goodsMinor);
   const samePlan=(a:CheckoutPlan,b:CheckoutPlan)=>a.id===b.id&&a.version===b.version&&a.totalMinor===b.totalMinor&&a.method===b.method&&a.destination===b.destination&&a.locationLabel===b.locationLabel&&a.feeMinor===b.feeMinor&&a.goodsMinor===b.goodsMinor;
   if(!alive.current)return;
   if(current&&observed&&fresh.plan&&current.quoteId===observed.quoteId&&current.expiresAt===observed.expiresAt&&samePlan(current.plan,observed.plan)&&samePlan(current.plan,fresh.plan)){
    confirmed(current.plan);setError('Сохранён другой действующий расчёт. Проверьте сумму перед оплатой.');onRefresh();return;
   }
   if(absent&&!fresh.acceptedDelivery&&fresh.plan?.method==='COURIER'&&fresh.plan.destination==='CDEK'&&fresh.plan.version>=expected.version){
    confirmed(fresh.plan);setEditing(true);setError('Срок сохранённого расчёта истёк. Рассчитайте доставку заново.');onRefresh();return;
   }
   if(absent&&!fresh.acceptedDelivery&&(fresh.plan?.version??0)===expected.version){
    attempt.current=null;setUncertain(false);setQuote(null);setError('Выбор не подтверждён. Можно заново рассчитать доставку, оплата не запускалась.');onRefresh();return;
   }
   throw Error();
  }catch{if(alive.current){setError('Расчёт не подтверждён. Проверьте сохранённый способ получения перед новым расчётом.');onRefresh()}}
  finally{locked.current=false;if(alive.current)setBusy(false)}
 }
 // A matching authoritative checkout readback is enough after a lost accept response.
 useEffect(()=>{if(!uncertain||!attempt.current||!saved)return;const a=attempt.current;const plan=acceptedCdekPlan(saved,a.quote,a.version);if(plan)confirmed(plan)},[saved?.quoteId,saved?.plan.version,uncertain]);
 return <section className="usd-market-form usd-market-provider-test" aria-label="Тестовая доставка СДЭК">
  <h4>Доставка СДЭК</h4>
  {saved&&!open?<><p role="status">{saved.point?saved.point.address:'Тестовый курьерский адрес'} · {saved.workingDays.min===saved.workingDays.max?saved.workingDays.min:`${saved.workingDays.min}–${saved.workingDays.max}`} раб. дн.</p><p><strong>{price(saved.plan.feeMinor)}</strong> · Расчёт действует до {marketTime(saved.expiresAt)}</p><button className="u-btn u-quiet" type="button" disabled={disabled||busy||uncertain} onClick={()=>setEditing(true)}>Изменить доставку</button></>:
  <>{availability.loading&&!availability.data?<p role="status">Проверяем доступность доставки…</p>:!available?<><p role="status">Тестовый расчёт доставки пока недоступен.</p><button className="u-btn u-quiet" type="button" onClick={availability.retry}>Проверить доступность</button></>:
   <><div className="u-actions" aria-label="Способ доставки СДЭК"><button className='u-btn u-quiet usd-cdek-mode' aria-pressed={mode==='PICKUP_POINT'} type="button" disabled={disabled||busy||uncertain} onClick={()=>choose('PICKUP_POINT')}>В пункт выдачи</button><button className='u-btn u-quiet usd-cdek-mode' aria-pressed={mode==='COURIER'} type="button" disabled={disabled||busy||uncertain} onClick={()=>choose('COURIER')}>Курьером</button></div>
   {mode==='PICKUP_POINT'?<>{points===null?<button className="u-btn u-quiet" type="button" disabled={disabled||busy||uncertain} onClick={()=>void readPoints(0)}>Найти пункты выдачи</button>:<><fieldset className="usd-cdek-points" disabled={disabled||busy||uncertain}><legend>Пункт выдачи</legend>{points.length>5&&<label className="usd-cdek-search">Поиск по адресу<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Улица или адрес"/></label>}<div className="usd-cdek-point-list">{points.filter(p=>p.address.toLowerCase().includes(search.trim().toLowerCase())).map(p=><label key={p.code} className="usd-cdek-point"><input type="radio" name={'cdek-point-'+orderId} checked={point===p.code} onChange={()=>{setPoint(p.code);setQuote(null)}}/><span>{p.address}</span></label>)}</div>{!points.filter(p=>p.address.toLowerCase().includes(search.trim().toLowerCase())).length&&<p>Подходящих пунктов нет.</p>}</fieldset>{(page>0||points.length>=50)&&<div className="u-actions"><button type="button" className="u-btn u-quiet" disabled={disabled||busy||uncertain||page===0} onClick={()=>void readPoints(page-1)}>Назад</button><button type="button" className="u-btn u-quiet" disabled={disabled||busy||uncertain||points.length<50||page>=1000} onClick={()=>void readPoints(page+1)}>Дальше</button></div>}</>}</>:<p>Курьерский адрес задан в тестовом стенде.</p>}
   {!quote&&!uncertain&&<button type="button" className="u-btn u-primary" disabled={disabled||busy||mode==='PICKUP_POINT'&&!point} onClick={()=>void calculate()}>Рассчитать доставку</button>}
   {quote&&<dl className="usd-market-quote usd-cdek-quote"><div><dt>Товары</dt><dd>{price(quote.goodsMinor)}</dd></div><div><dt>Доставка</dt><dd>{price(quote.deliveryMinor)}</dd></div><div><dt>Рабочие дни</dt><dd>{quote.workingDays.min}–{quote.workingDays.max}</dd></div><div><dt>Итого</dt><dd><strong>{price(quote.totalMinor)}</strong></dd></div></dl>}
   {quote&&validQuote&&!uncertain&&<button type="button" className="u-btn u-primary" disabled={disabled||busy} onClick={()=>void accept()}>Подтвердить доставку и сумму</button>}
   {quote&&!validQuote&&!uncertain&&<><p role="status">Срок расчёта истёк.</p><button type="button" className="u-btn u-quiet" disabled={disabled||busy} onClick={()=>void calculate()}>Пересчитать</button></>}
   </>}</>}
  {editing&&!busy&&!uncertain&&<button type="button" className="u-btn u-quiet" onClick={()=>{setEditing(false);setQuote(null);setPoints(null);setPoint('');setError('');onRefresh()}}>Отменить изменение доставки</button>}
  {uncertain&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>void check()}>Проверить сохранённый расчёт</button>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
