import {useState} from 'react';
import {apiPatch} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';

type State='PACKED'|'SENT'|'DELIVERED';
type Shipment={state:State;revision:number;trackingCode:string;packedAt:string;sentAt:string|null;deliveredAt:string|null};
type Parcel={id:string;warehouse:string;location:string;createdAt:string;shipment:Shipment|null;items:{id:string;title:string;variant:string;quantity:number}[]};
type Filter='AWAITING'|State;
const states:Record<Filter,string>={AWAITING:'К сборке',PACKED:'Собрано',SENT:'В пути',DELIVERED:'Доставлено'};
const transitions={
 AWAITING:{action:'PACK',label:'Отметить сборку',next:'PACKED'},
 PACKED:{action:'SEND',label:'Отметить отправку',next:'SENT'},
 SENT:{action:'DELIVER',label:'Отметить получение',next:'DELIVERED'},
} as const;
const endpoint='/market/admin/sandbox/shipments';

export function MarketShipmentTrack({id,onRefresh}:{id:string;onRefresh:()=>void}){
 const row=usePublicResource<{courier:boolean;location?:string;shipment:Shipment|null}>('/market/sandbox/orders/'+encodeURIComponent(id)+'/shipment');
 if(row.loading&&!row.data)return null;
 if(row.failed&&!row.data)return null;
 if(!row.data?.courier)return null;
 const item=row.data.shipment,state=item?.state??'AWAITING';
 return <section className="u-panel usd-market-card" aria-label="Тестовая доставка заказа">
  <h3>Тестовая доставка</h3><span>{row.data.location}</span>
  <strong role="status">{state==='AWAITING'?'Готовим к сборке':states[state]}</strong>
  {item&&<><p>Тестовый трек: <code>{item.trackingCode}</code></p>
   <ol className="usd-market-return-list">
    <li>Собрано: {marketTime(item.packedAt)}</li>
    {item.sentAt&&<li>Отправлено: {marketTime(item.sentAt)}</li>}
    {item.deliveredAt&&<li>Вручено: {marketTime(item.deliveredAt)}</li>}
   </ol></>}
  <p>Посылку не передавали перевозчику. Трек работает только в USD Market.</p>
  <button type="button" className="u-btn u-quiet" onClick={()=>{row.retry();onRefresh()}}>Обновить статус доставки</button>
 </section>;
}

export function MarketShipmentDesk({onChange,orderId}:{orderId?:string;onChange:()=>void}){
 const [filter,setFilter]=useState<Filter>('AWAITING'),[page,setPage]=useState(0);
 const [selected,setSelected]=useState(''),[key,setKey]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const rows=usePublicResource<{items:Parcel[];hasMore:boolean}>(endpoint+(orderId?'?orderId='+encodeURIComponent(orderId):'?state='+filter)+'&page='+page);
 const parcels=rows.data?.items.filter(row=>!orderId||row.id===orderId);
 const current:Filter=orderId?parcels?.[0]?.shipment?.state??'AWAITING':filter;
 function view(next:Filter){setFilter(next);setPage(0);setSelected('');setKey('');setError('');setNotice('')}
 async function action(row:Parcel){
  if(busy||current==='DELIVERED'||selected!==row.id||rows.loading||rows.failed)return;
  const step=transitions[current],requestKey=key||crypto.randomUUID();
  setKey(requestKey);setBusy(true);setError('');setNotice('');
  try{
   await apiPatch(endpoint+'/'+encodeURIComponent(row.id),{action:step.action,revision:row.shipment?.revision??0,requestKey});
   view(step.next);if(orderId)rows.retry();setNotice('Тестовый заказ: '+states[step.next].toLowerCase()+'.');onChange();
  }catch(e){setError(e instanceof Error?e.message:'Действие с посылкой не выполнено.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Тестовые отправления">
  <h2>Тестовые отправления</h2>
  <p>Перевозчик не подключён. Сборка держит резерв. На тестовой отправке он списывается один раз. После получения покупатель может запросить тестовый возврат.</p>
  {orderId?<strong role="status">Статус: {parcels?.length?states[current]:'—'}</strong>:<nav className="garage-journal-actions" aria-label="Статус отправлений">
   {Object.entries(states).map(([id,label])=><button key={id} type="button" aria-pressed={id===filter} disabled={busy}
    className={id===filter?'primary-button':'secondary-button'} onClick={()=>view(id as Filter)}>{label}</button>)}
  </nav>}
  {notice&&!orderId&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {rows.loading&&!rows.data&&<p role="status">Загружаем отправления…</p>}
  {rows.failed&&<p role="alert">Отправления не загрузились. <button className="secondary-button" onClick={rows.retry}>Повторить</button></p>}
  {parcels&&!parcels.length&&<p>{orderId?'Доставка для этого заказа недоступна.':'В этом статусе отправлений пока нет.'}</p>}
  <div className="usd-market-admin-list">{parcels?.map(row=><article key={row.id}>
   <small>{row.warehouse} · {row.location}</small>{!orderId&&<h3>Заказ №{row.id.slice(0,8)}</h3>}
   {row.shipment&&<p>Тестовый трек: <code>{row.shipment.trackingCode}</code></p>}
   <ul>{row.items.map(item=><li key={item.id}>{item.title} · {item.variant} · {item.quantity} шт.</li>)}</ul>
   {!rows.loading&&!rows.failed&&current!=='DELIVERED'&&(selected===row.id?<div className="garage-journal-actions">
    <button className="primary-button" disabled={busy} onClick={()=>void action(row)}>Подтвердить: {transitions[current].label.toLowerCase()}</button>
    <button className="secondary-button" disabled={busy} onClick={()=>{setSelected('');setKey('');setError('')}}>Назад</button>
   </div>:<button className="secondary-button" disabled={busy} onClick={()=>{setSelected(row.id);setKey('');setError('')}}>{transitions[current].label}</button>)}
  </article>)}</div>
  {(page>0||rows.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы отправлений">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>{setPage(n=>n-1);setSelected('');setKey('')}}>Назад</button>
   <button className="secondary-button" disabled={!rows.data?.hasMore||busy} onClick={()=>{setPage(n=>n+1);setSelected('');setKey('')}}>Дальше</button>
  </nav>}
 </section>;
}
