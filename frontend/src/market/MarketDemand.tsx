import {usePublicResource} from '../public/use-public-resource';

type Demand={reservations:number;converted:number;awaiting:number;paidOrders:number;knownBuyers:number;
 repeatBuyers:number;conversionPct:number|null;repeatPct:number|null;simulation:true};
const percent=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
function share(value:number|null){return value===null?'Н/д':percent.format(value)+'%';}

export default function MarketDemand({from,to}:{from:string;to:string}){
 const query=new URLSearchParams({from,to});
 const resource=usePublicResource<Demand>('/market/admin/sandbox/settlement/demand?'+query);
 const demand=resource.data;
 return <section className="usd-market-event-summary" aria-label="Резервы и повторные покупки">
  <h3>Резервы и повторные покупки</h3>
  {resource.loading&&<p role="status">Загружаем данные по заказам…</p>}
  {resource.failed&&<p role="alert">Данные по заказам недоступны.{' '}
   <button type="button" className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {!resource.loading&&!resource.failed&&demand&&<>
   <dl className="usd-market-order-board-info">
    <div><dt>Резервы за период</dt><dd>{demand.reservations}</dd></div>
    <div><dt>Оплачено из этих резервов</dt><dd>{demand.converted} · {share(demand.conversionPct)}</dd></div>
    <div><dt>Ещё в резерве</dt><dd>{demand.awaiting}</dd></div>
    <div><dt>Все оплаченные заказы за период</dt><dd>{demand.paidOrders}</dd></div>
    <div><dt>Покупатели с аккаунтом</dt><dd>{demand.knownBuyers}</dd></div>
    <div><dt>Покупали повторно</dt><dd>{demand.repeatBuyers} · {share(demand.repeatPct)}</dd></div>
   </dl>
   <p>Доля оплат считается среди резервов, созданных в выбранные дни, а не среди посетителей сайта. Состояние берётся на конец периода или на текущий момент.</p>
   <p>Повторная покупка: два или больше оплаченных заказов к концу периода и хотя бы один в этом периоде. Это только тестовые заказы, без спортивных взносов.</p>
  </>}
 </section>;
}
