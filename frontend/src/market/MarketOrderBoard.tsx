import {MarketProviderOperations} from './MarketProviderOperations';
import {MarketPaidCancellation} from './MarketPaidCancellation';
import {MarketShipmentDesk} from './MarketShipment';
import {MarketReturnDesk} from './MarketReturns';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {countLabel} from '../public/premium-model';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime,price} from './market-model';

const states={HELD:'Тестовый резерв',TEST_PAID:'Тестово оплачен',CANCELLED:'Отменён',EXPIRED:'Резерв истёк'} as const;
const methods={PICKUP:'Самовывоз',EVENT:'Выдача на этапе',COURIER:'Тестовая доставка',NONE:'Не выбран'} as const;
const status={NOT_READY:'Недоступно до оплаты',AT_TERMINAL:'У локального терминала',DELIVERED:'Доставлен',SENT:'В пути',PACKED:'Собран',
 AWAITING_PACK:'Ожидает сборки',ISSUED:'Выдан',PARTIAL:'Выдан частично',AT_POINT:'Ожидает выдачи',NO_PLAN:'Нет способа получения'} as const;
type Row={id:string;state:keyof typeof states;method:Exclude<keyof typeof methods,'NONE'>|null;grossMinor:number;createdAt:string;expiresAt:string|null;
 providerOrder?:boolean;cdekOrder?:boolean;paidCancellation?:{totalMinor:number;createdAt:string}|null;warehouse:string;pointLabel:string|null;eventId?:string|null;fulfillment:{status:keyof typeof status;handed:number;total:number};
 returns:{pending:number;posted:number;denied:number};
 items:{id:string;title:string;variant:string;quantity:number;issuedQuantity:number}[]};
type Filter={q:string;state:string;method:string;warehouse:string;event:string;unissued:string};
type BoardEvent={id:string;label:string;date?:string|null};
type EventSummary={paidOrders:number;unissuedOrders:number;orderedUnits:number;issuedUnits:number;remainingUnits:number};
const empty:Filter={q:'',state:'',method:'',warehouse:'',event:'',unissued:''};
const ordersLabel=(n:number)=>countLabel(n,'заказ','заказа','заказов');
const eventDate=new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const eventLabel=(item:BoardEvent)=>item.label+(item.date?' · '+eventDate.format(new Date(item.date)):'');

export default function MarketOrderBoard({points,onIssue,onStockChange,operatorId}:{operatorId:string;onStockChange:()=>void;points:{id:string;name:string}[];onIssue:(id:string)=>void}){
 const [draft,setDraft]=useState<Filter>(empty),[filter,setFilter]=useState<Filter>(empty),[page,setPage]=useState(0);
 const [focus,setFocus]=useState<{id:string;desk:'shipment'|'returns'|'cancel'|'provider';grossMinor?:number}|null>(null);
 const back=useRef<HTMLButtonElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const previous=useRef('');
 const query=new URLSearchParams(Object.entries(filter).filter(([,value])=>value));
 query.set('page',String(page));
 const data=usePublicResource<{items:Row[];total:number;hasMore:boolean;events:BoardEvent[];eventSummary:EventSummary|null}>(focus?'':'/market/admin/sandbox/order-board?'+query.toString());
 useEffect(()=>{
  if(focus){previous.current=focus.id;back.current?.focus();back.current?.scrollIntoView({block:'center'})}
  else if(previous.current&&!data.loading){
   const target=document.getElementById('market-order-'+previous.current)??heading.current;
   target?.focus();target?.scrollIntoView({block:'center'});
   previous.current='';
  }
 },[focus,data.loading]);
 const [events,setEvents]=useState<BoardEvent[]>([]);
 useEffect(()=>{if(data.data?.events)setEvents(data.data.events)},[data.data?.events]);
 const event=events.find(item=>item.id===filter.event),summary=data.data?.eventSummary;
 const valid=!draft.q.trim()||/^[a-z0-9-]{4,36}$/i.test(draft.q.trim());
 function apply(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid)return;
  setPage(0);setFilter({...draft,q:draft.q.trim(),method:draft.event?'EVENT':draft.method,state:draft.unissued?'TEST_PAID':draft.state});
 }
 function reset(){setPage(0);setDraft(empty);setFilter(empty)}
 if(focus)return <section className="usd-market-returns" aria-label="Работа с заказом">
  <div className="garage-journal-actions">
   <button ref={back} type="button" className="secondary-button" onClick={()=>setFocus(null)}>К списку заказов</button>
   <strong>Заказ №{focus.id.slice(0,8)}</strong>
  </div>
  {focus.desk==='provider'?<MarketProviderOperations key={focus.id} operatorId={operatorId} orderId={focus.id} grossMinor={focus.grossMinor} onChange={onStockChange}/>:focus.desk==='cancel'?<MarketPaidCancellation key={focus.id} orderId={focus.id} onChange={onStockChange}/>:focus.desk==='shipment'?<MarketShipmentDesk orderId={focus.id} onChange={onStockChange}/>:<MarketReturnDesk operatorId={operatorId} orderId={focus.id} onStockChange={onStockChange}/>}
 </section>;
 return <section className="usd-market-returns" aria-label="Тестовые заказы USD Market">
  <h2 ref={heading} tabIndex={-1}>Заказы</h2><p>Только песочница. Оплата, получение и возвраты показаны отдельно. Кодов выдачи и контактов покупателя здесь нет.</p>
  <form className="usd-market-admin-form" aria-label="Фильтры тестовых заказов" onSubmit={apply}>
   <div className="form-grid-2">
    <label>Номер заказа<input type="search" value={draft.q} maxLength={36} placeholder="Первые 4 символа" onChange={event=>setDraft({...draft,q:event.target.value})}/></label>
    <label>Оплата и резерв<select value={draft.unissued?'TEST_PAID':draft.state} disabled={Boolean(draft.unissued)} onChange={event=>setDraft({...draft,state:event.target.value})}>
     <option value="">Все статусы</option>{Object.entries(states).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Способ получения<select value={draft.event?'EVENT':draft.method} disabled={Boolean(draft.event)} onChange={event=>setDraft({...draft,method:event.target.value})}>
     <option value="">Все способы</option>{Object.entries(methods).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Точка<select value={draft.warehouse} onChange={event=>setDraft({...draft,warehouse:event.target.value})}>
     <option value="">Все точки</option>{points.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Этап<select value={draft.event} onChange={change=>{
     const value=change.target.value;setDraft({...draft,event:value,unissued:value?draft.unissued:''});
    }}>
     <option value="">Все этапы</option>{events.map(item=><option key={item.id} value={item.id}>{eventLabel(item)}</option>)}
    </select></label>
    {draft.event&&<label>Выдача на этапе<select value={draft.unissued} onChange={event=>setDraft({...draft,unissued:event.target.value})}>
     <option value="">Все заказы</option><option value="1">Не выданы полностью</option>
    </select></label>}
   </div>
   {!valid&&<p role="status">Введите от четырёх символов номера. Поиск по контактам не используется.</p>}
   <div className="garage-journal-actions">
    <button className="primary-button" disabled={!valid||data.loading} type="submit">Найти заказы</button>
    <button className="secondary-button" type="button" onClick={reset}>Сбросить фильтры</button>
   </div>
  </form>
  {data.loading&&<p role="status">Загружаем заказы…</p>}
  {data.failed&&<p role="alert">Заказы не загружены. <button className="secondary-button" onClick={data.retry}>Повторить</button></p>}
  {!data.loading&&!data.failed&&data.data&&<>
   <p role="status">Найдено заказов: {data.data.total}</p>
   {filter.event&&summary&&<section className="usd-market-event-summary" aria-label="Сводка выдачи по этапу">
    <h3>{event?eventLabel(event):'Выбранный этап'}</h3>
    <dl className="usd-market-order-board-info">
     <div><dt>Тестово оплачено</dt><dd>{ordersLabel(summary.paidOrders)} · {summary.orderedUnits} шт.</dd></div>
     <div><dt>Выдача подтверждена</dt><dd>{summary.issuedUnits} шт.</dd></div>
     <div><dt>Выданы не полностью</dt><dd>{ordersLabel(summary.unissuedOrders)} · остаток {summary.remainingUnits} шт.</dd></div>
    </dl>
    <small>Итог по выбранным фильтрам за все страницы. Товар у локального терминала считается неподтверждённым до загрузки журнала.</small>
   </section>}
   {!data.data.items.length&&<p>Тестовых заказов по фильтрам нет.</p>}
   <div className="usd-market-admin-list">{data.data.items.map(row=><article key={row.id}>
    <small>{row.warehouse} · {marketTime(row.createdAt)}</small>
    <h3 id={'market-order-'+row.id} tabIndex={-1}>Заказ №{row.id.slice(0,8)}</h3>
    <dl className="usd-market-order-board-info">
     <div><dt>Оплата</dt><dd>{row.paidCancellation?'Отменён до отгрузки':states[row.state]} · {price(row.grossMinor)}</dd>{row.expiresAt&&<small>Резерв до {marketTime(row.expiresAt)}</small>}</div>
     <div><dt>Получение</dt><dd>{row.method?methods[row.method]:'Не выбран'} · {row.paidCancellation?'Отгрузки не было':status[row.fulfillment.status]}</dd>
      {row.pointLabel&&<small>{row.pointLabel}</small>}
      {row.fulfillment.handed>0&&<small>{row.fulfillment.handed} из {row.fulfillment.total} шт.</small>}</div>
     <div><dt>Возвраты</dt><dd>В работе: {row.returns.pending} · Завершено: {row.returns.posted}</dd>
      {row.returns.denied>0&&<small>Отклонено: {row.returns.denied}</small>}</div>
    </dl>
    <details><summary>Состав заказа · {row.fulfillment.total} шт.</summary><ul>
     {row.items.map(item=><li key={item.id}>{item.title} · {item.variant} · {item.quantity} шт.{row.method==='EVENT'&&item.issuedQuantity>0?' · подтверждено ' + item.issuedQuantity + ' шт.':''}</li>)}
    </ul></details>
    <div className="garage-journal-actions">
    {(row.providerOrder===true||row.cdekOrder===true)&&['TEST_PAID','CANCELLED'].includes(row.state)&&<button type="button" className="secondary-button" onClick={()=>setFocus({id:row.id,desk:'provider',grossMinor:row.grossMinor})}>Операции с заказом</button>}
    {(row.providerOrder===false||row.providerOrder===true)&&row.cdekOrder===false&&row.method==='COURIER'&&row.state==='TEST_PAID'&&<button type="button" className="secondary-button"
     onClick={()=>setFocus({id:row.id,desk:'shipment'})}>Открыть доставку</button>}
    {row.providerOrder===false&&row.cdekOrder===false&&(row.paidCancellation||row.state==='TEST_PAID'&&['AT_POINT','AWAITING_PACK','PACKED'].includes(row.fulfillment.status))&&<button type="button" className="secondary-button"
     onClick={()=>setFocus({id:row.id,desk:'cancel'})}>{row.paidCancellation?'Квитанция отмены':'Отменить до отгрузки'}</button>}
    {(row.providerOrder===true||row.providerOrder===false)&&row.cdekOrder===false&&row.returns.pending+row.returns.posted+row.returns.denied>0&&<button type="button" className="secondary-button"
     onClick={()=>setFocus({id:row.id,desk:'returns'})}>Открыть возвраты</button>}
    {['AT_POINT','PARTIAL'].includes(row.fulfillment.status)&&<button type="button" className="secondary-button"
     onClick={()=>onIssue(row.id)}>Открыть в выдаче</button>}
    </div>
   </article>)}</div>
   {(page>0||data.data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы заказов">
    <button className="secondary-button" disabled={!page} onClick={()=>setPage(value=>value-1)}>Назад</button>
    <button className="secondary-button" disabled={!data.data?.hasMore} onClick={()=>setPage(value=>value+1)}>Дальше</button>
   </nav>}
  </>}
 </section>;
}
