import {useEffect,useId,useRef,useState} from 'react';
import {PackageCheck} from 'lucide-react';
import {apiPost} from '../api';
import {PublicReadError} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {price} from './market-model';

type Point={pointCode:string;label:string};
type Quote=Point&{revision:string;goodsMinor:number;feeMinor:number;totalMinor:number;minDays:number;maxDays:number;expiresAt:string;valid:boolean;source?:'CDEK_EDU'|'FIXTURE'};
type Preview={points:Point[];quote:Quote|null;selection:Quote|null};
const prices=(quote:Quote)=><dl className="usd-market-quote" aria-live="polite">
 {quote.source==='CDEK_EDU'&&<div><dt>Расчёт</dt><dd>Учебный API СДЭК</dd></div>}
 <div><dt>Товары</dt><dd>{price(quote.goodsMinor)}</dd></div>
 <div><dt>Доставка</dt><dd>{price(quote.feeMinor)}</dd></div>
 <div><dt>Итого с доставкой на стенде</dt><dd>{price(quote.totalMinor)}</dd></div>
 <div><dt>Срок доставки</dt><dd>{quote.minDays===quote.maxDays?quote.minDays:quote.minDays+'–'+quote.maxDays} дн.</dd></div>
</dl>;

export function MarketDeliveryPreview({orderId,onSelectionChange}:{orderId:string;onSelectionChange:()=>void}){
 const title=useId();
 const url='/market/delivery-preview/orders/'+encodeURIComponent(orderId);
 const read=usePublicResource<Preview>(url);
 const [fresh,setFresh]=useState<Preview|null>(null);
 const [selection,setSelection]=useState('');
 const [busy,setBusy]=useState(false);
 const [failure,setFailure]=useState(false);
 const [expired,setExpired]=useState(false);
 const pending=useRef(false);
 const data=fresh??read.data;
 const quote=data?.quote;
 const chosen=data?.selection;
 const expiresAt=(chosen??quote)?.expiresAt;
 useEffect(()=>{
  setExpired(false);
  if(!expiresAt)return;
  const delay=Date.parse(expiresAt)-Date.now();
  if(delay<=0){setExpired(true);return}
  const timer=window.setTimeout(()=>setExpired(true),delay);
  return ()=>window.clearTimeout(timer);
 },[expiresAt]);
 const selected=selection||quote?.pointCode||'';

 function refresh(){setFresh(null);setFailure(false);read.retry();onSelectionChange()}
 async function submit(action:'quote'|'confirm'|'clear',payload:object){
  if(pending.current)return;
  pending.current=true;
  setBusy(true);
  try{
   setFresh(await apiPost<Preview>(url+'/'+action,payload));
   if(action!=='quote'){if(action==='clear')setSelection('');onSelectionChange()}
  }catch{setFailure(true)}
  finally{pending.current=false;setBusy(false)}
 }
 return <section className="u-panel usd-market-card usd-market-provider" aria-labelledby={title} aria-busy={busy||read.loading}>
  <p className="usd-market-notice"><PackageCheck size={16} aria-hidden="true"/> Стенд USD Market · без отправлений</p>
  <h3 id={title}>Доставка в пункт выдачи</h3>
  <p>Показываем учебный расчёт. Оплата и отправка с доставкой пока недоступны.</p>
  {read.failed||failure?<PublicReadError retry={refresh}>Не удалось проверить предложение. Обновите расчёт.</PublicReadError>:
   read.loading&&!data?<p role="status">Загружаем пункты выдачи…</p>:
   chosen?<div>
    <p role="status">{chosen.valid&&!expired?'Пункт выдачи подтверждён':'Расчёт больше не действует. Отмените выбор и рассчитайте доставку заново.'}</p>
    <p>{chosen.label}</p>
    {chosen.valid&&!expired&&prices(chosen)}
    <button className="u-btn u-quiet" type="button" disabled={busy||read.loading}
     onClick={()=>void submit('clear',{revision:chosen.revision})}>Отменить выбор доставки</button>
   </div>:
   data&&!data.points.length?<p role="status">Для этого заказа расчёт доставки недоступен.</p>:data&&<>
    <fieldset className="usd-market-provider-options">
     <legend>Выберите пункт выдачи</legend>
     {data.points.map(point=><label key={point.pointCode}>
      <input type="radio" name={title+'-point'} value={point.pointCode} checked={selected===point.pointCode} disabled={busy}
       onChange={()=>setSelection(point.pointCode)}/>
      <span>{point.label}</span>
     </label>)}
    </fieldset>
    <button className="u-btn u-primary" type="button" disabled={!selected||busy||read.loading}
     onClick={()=>void submit('quote',{pointCode:selected})}>{busy?'Проверяем…':'Рассчитать доставку'}</button>
    {quote&&selected===quote.pointCode&&(expired?<p role="status">Срок расчёта истёк. Рассчитайте доставку заново.</p>:
     <>
      {quote.source==='CDEK_EDU'&&<p>{quote.label}</p>}
      {prices(quote)}
      <button className="u-btn u-quiet" type="button" disabled={busy||read.loading}
       onClick={()=>void submit('confirm',{revision:quote.revision,expectedTotalMinor:quote.totalMinor})}>Подтвердить пункт и сумму</button>
     </>)}
   </>}
 </section>;
}
