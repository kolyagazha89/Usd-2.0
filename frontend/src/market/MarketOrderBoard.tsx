import {useState,type FormEvent} from 'react';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime,price} from './market-model';

const states={HELD:'Тестовый резерв',TEST_PAID:'Тестово оплачен',CANCELLED:'Отменён',EXPIRED:'Резерв истёк'} as const;
const methods={PICKUP:'Самовывоз',EVENT:'Выдача на этапе',COURIER:'Тестовая доставка',NONE:'Не выбран'} as const;
const status={NOT_READY:'Недоступно до оплаты',AT_TERMINAL:'У локального терминала',DELIVERED:'Доставлен',SENT:'В пути',PACKED:'Собран',
 AWAITING_PACK:'Ожидает сборки',ISSUED:'Выдан',PARTIAL:'Выдан частично',AT_POINT:'Ожидает выдачи',NO_PLAN:'Нет способа получения'} as const;
type Row={id:string;state:keyof typeof states;method:Exclude<keyof typeof methods,'NONE'>|null;grossMinor:number;createdAt:string;expiresAt:string|null;
 warehouse:string;pointLabel:string|null;fulfillment:{status:keyof typeof status;handed:number;total:number};
 returns:{pending:number;posted:number;denied:number};
 items:{id:string;title:string;variant:string;quantity:number;issuedQuantity:number}[]};
type Filter={q:string;state:string;method:string;warehouse:string};
const empty:Filter={q:'',state:'',method:'',warehouse:''};

export default function MarketOrderBoard({points,onIssue}:{points:{id:string;name:string}[];onIssue:(id:string)=>void}){
 const [draft,setDraft]=useState<Filter>(empty),[filter,setFilter]=useState<Filter>(empty),[page,setPage]=useState(0);
 const query=new URLSearchParams(Object.entries(filter).filter(([,value])=>value));
 query.set('page',String(page));
 const data=usePublicResource<{items:Row[];total:number;hasMore:boolean}>('/market/admin/sandbox/order-board?'+query.toString());
 const valid=!draft.q.trim()||/^[a-z0-9-]{4,36}$/i.test(draft.q.trim());
 function apply(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid)return;
  setPage(0);setFilter({...draft,q:draft.q.trim()});
 }
 function reset(){setPage(0);setDraft(empty);setFilter(empty)}
 return <section className="usd-market-returns" aria-label="Тестовые заказы USD Market">
  <h2>Заказы</h2><p>Только песочница. Оплата, получение и возвраты показаны отдельно. Кодов выдачи и контактов покупателя здесь нет.</p>
  <form className="usd-market-admin-form" aria-label="Фильтры тестовых заказов" onSubmit={apply}>
   <div className="form-grid-2">
    <label>Номер заказа<input type="search" value={draft.q} maxLength={36} placeholder="Первые 4 символа" onChange={event=>setDraft({...draft,q:event.target.value})}/></label>
    <label>Оплата и резерв<select value={draft.state} onChange={event=>setDraft({...draft,state:event.target.value})}>
     <option value="">Все статусы</option>{Object.entries(states).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Способ получения<select value={draft.method} onChange={event=>setDraft({...draft,method:event.target.value})}>
     <option value="">Все способы</option>{Object.entries(methods).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Точка<select value={draft.warehouse} onChange={event=>setDraft({...draft,warehouse:event.target.value})}>
     <option value="">Все точки</option>{points.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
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
   {!data.data.items.length&&<p>Тестовых заказов по фильтрам нет.</p>}
   <div className="usd-market-admin-list">{data.data.items.map(row=><article key={row.id}>
    <small>{row.warehouse} · {marketTime(row.createdAt)}</small>
    <h3>Заказ №{row.id.slice(0,8)}</h3>
    <dl className="usd-market-order-board-info">
     <div><dt>Оплата</dt><dd>{states[row.state]} · {price(row.grossMinor)}</dd>{row.expiresAt&&<small>Резерв до {marketTime(row.expiresAt)}</small>}</div>
     <div><dt>Получение</dt><dd>{row.method?methods[row.method]:'Не выбран'} · {status[row.fulfillment.status]}</dd>
      {row.pointLabel&&<small>{row.pointLabel}</small>}
      {row.fulfillment.handed>0&&<small>{row.fulfillment.handed} из {row.fulfillment.total} шт.</small>}</div>
     <div><dt>Возвраты</dt><dd>В работе: {row.returns.pending} · Завершено: {row.returns.posted}</dd>
      {row.returns.denied>0&&<small>Отклонено: {row.returns.denied}</small>}</div>
    </dl>
    <details><summary>Состав заказа · {row.fulfillment.total} шт.</summary><ul>
     {row.items.map(item=><li key={item.id}>{item.title} · {item.variant} · {item.quantity} шт.</li>)}
    </ul></details>
    {['AT_POINT','PARTIAL'].includes(row.fulfillment.status)&&<button type="button" className="secondary-button"
     onClick={()=>onIssue(row.id)}>Открыть в выдаче</button>}
   </article>)}</div>
   {(page>0||data.data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы заказов">
    <button className="secondary-button" disabled={!page} onClick={()=>setPage(value=>value-1)}>Назад</button>
    <button className="secondary-button" disabled={!data.data?.hasMore} onClick={()=>setPage(value=>value+1)}>Дальше</button>
   </nav>}
  </>}
 </section>;
}
