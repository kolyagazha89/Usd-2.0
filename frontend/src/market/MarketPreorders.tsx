import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost,type User} from '../api';
import {Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';

type Offer={id:string;skuId:string;variant:string;available:number;closesOn:string;plannedOn:string};
type MemberRow={id:string;quantity:number;plannedOn:string;state:'REQUESTED'|'CANCELLED';
 offer:{closesOn:string;isActive:boolean;sku:{variant:string;product:{title:string}}}};
type AdminRow={id:string;skuId:string;limit:number;claimed:number;closesOn:string;plannedOn:string;isActive:boolean;
 sku:{code:string;variant:string;product:{title:string}}};
type Choice={sku:{id:string;code:string;variant:string};title:string};
const endpoint='/market/sandbox/preorders',adminEndpoint='/market/admin/sandbox/preorders';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
const displayDay=(value:string)=>date.format(new Date(value+'T00:00:00Z'));
const moscowDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

function SubmitInterest({offer,product,account,onChange,prioritize}:{offer:Offer;product:string;account?:User|null;onChange:()=>void;prioritize:boolean}){
 const [quantity,setQuantity]=useState('1'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[sent,setSent]=useState(false),[sync,setSync]=useState<string|null>(null);
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const amount=Number(quantity);
  if(!account||busy||sent||!Number.isInteger(amount)||amount<1||amount>Math.min(offer.available,5))return;
  setBusy(true);setError('');const requestKey=sync??crypto.randomUUID();setSync(requestKey);
  try{await apiPost(endpoint,{offerId:offer.id,quantity:amount,requestKey});setSent(true);onChange()}
  catch(e){setError(e instanceof Error?e.message:'Заявку не удалось записать.')}
  finally{setBusy(false)}
 }
 return <section className="usd-retail-preorder" aria-label="Тестовый предзаказ">
  <h2>Тестовый предзаказ</h2>
  <p>{offer.variant} · заявки до {displayDay(offer.closesOn)}. Ориентир поступления: {displayDay(offer.plannedOn)}. Для заявок доступно: {offer.available} шт.</p>
  <p>Это одна заявка на вариант товара. Оплаты, заказа и складского резерва нет.</p>
  {sent?<p role="status">Заявка записана. <Link className="u-text-link" to="/market/orders?view=preorders">Мои предзаказы</Link></p>:
   account?<form className="usd-market-form" aria-label="Заявка предзаказа" onSubmit={event=>void send(event)}>
    <label>Сколько нужно<input type="number" step={1} min={1} max={Math.min(5,offer.available)} required value={quantity}
     disabled={busy} onChange={event=>{setQuantity(event.target.value);setSync(null);setError('')}}/></label>
    <button className={prioritize?'usd-retail-cta':'usd-shop-quiet-action'} type="submit" disabled={busy}>Записать тестовую заявку</button>
   </form>:<Link className={prioritize?'usd-retail-cta':'usd-shop-quiet-action'} to={'/login?next='+encodeURIComponent('/market/product/'+product)}>Войти для предзаказа</Link>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
export function MarketProductPreorder({product,sku,account,prioritize}:{product:string;sku:string;account?:User|null;prioritize:boolean}){
 const resource=usePublicResource<{items:Offer[]}>('/market/sandbox/products/'+encodeURIComponent(product)+'/preorders');
 const available=resource.data?.items?.find(item=>item.skuId===sku);
 const [last,setLast]=useState<Offer|null>(null);
 const selected=available??(last?.skuId===sku?last:null);
 if(!selected)return null;
 return <SubmitInterest key={selected.id} offer={selected} product={product} account={account} prioritize={prioritize}
  onChange={()=>{setLast(selected);resource.retry()}}/>;
}

export function MarketMyPreorders(){
 const [page,setPage]=useState(0),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=usePublicResource<{items:MemberRow[];hasMore:boolean}>(endpoint+'/me?page='+page);
 async function remove(row:MemberRow){
  if(busy)return;
  setBusy(row.id);setError('');setNotice('');
  try{await apiPatch(endpoint+'/me/'+encodeURIComponent(row.id)+'/cancel',{});resource.retry();setNotice('Заявка отменена.')}
  catch(e){setError(e instanceof Error?e.message:'Отменить не удалось.')}
  finally{setBusy('')}
 }
 return <section className="p-section" aria-label="Мои тестовые предзаказы"><h2>Мои предзаказы</h2>
  <p>Заявки не являются оплатой и не резервируют фактический товар.</p>
  {resource.loading&&!resource.data&&<p role="status">Загружаем заявки…</p>}
  {resource.failed&&<p role="alert">Заявки не загрузились. <button className="u-btn u-quiet" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {resource.data?.items.length===0&&<p>Тестовых заявок пока нет.</p>}
  <ul className="usd-market-lines">{resource.data?.items.map(row=><li className="u-panel" key={row.id}><div>
   <h3>{row.offer.sku.product.title} · {row.offer.sku.variant}</h3>
   <p>{row.quantity} шт. · {row.state==='REQUESTED'?'Заявка записана':'Заявка отменена'}</p>
   <small>Ориентир поступления: {displayDay(row.plannedOn)}.</small></div>
   {row.state==='REQUESTED'&&<button className="u-btn u-quiet" disabled={Boolean(busy)} onClick={()=>void remove(row)}>Отозвать заявку</button>}
  </li>)}</ul>
  {(page>0||resource.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы предзаказов">
   <button className="u-btn u-quiet" onClick={()=>setPage(value=>value-1)} disabled={!page||Boolean(busy)}>Назад</button>
   <button className="u-btn u-quiet" onClick={()=>setPage(value=>value+1)} disabled={!resource.data?.hasMore||Boolean(busy)}>Дальше</button>
  </nav>}
 </section>;
}

export function MarketPreorderAdmin({variants}:{variants:Choice[]}){
 const [sku,setSku]=useState(''),[limit,setLimit]=useState(''),[closes,setCloses]=useState(''),[planned,setPlanned]=useState('');
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=usePublicResource<{items:AdminRow[];hasMore:boolean}>(adminEndpoint+'?page='+page);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();const quantity=Number(limit);
  if(busy||!sku||!closes||!planned||!Number.isInteger(quantity)||quantity<1||quantity>250)return;
  setBusy(true);setError('');setNotice('');
  try{
   await apiPost(adminEndpoint,{skuId:sku,limit:quantity,closesOn:closes,plannedOn:planned,isActive:true});
   setPage(0);setSku('');setLimit('');setNotice('Сбор тестовых заявок открыт. Остатки не изменились.');resource.retry();
  }catch(e){setError(e instanceof Error?e.message:'Предзаказ не сохранён.')}
  finally{setBusy(false)}
 }
 async function stop(row:AdminRow){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{await apiPatch(adminEndpoint+'/'+encodeURIComponent(row.id)+'/stop',{});setNotice('Сбор закрыт. Принятые заявки остались в истории.');resource.retry()}
  catch(e){setError(e instanceof Error?e.message:'Сбор не закрыт.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Тестовые предзаказы магазина">
  <h2>Предзаказы</h2><p>Лимит заявок отдельный. Склад, оплата и обычные заказы не меняются.</p>
  <form className="usd-market-admin-form" onSubmit={event=>void save(event)} aria-label="Настроить сбор предзаказов">
   <div className="form-grid-2">
    <label>Вариант для предзаказа<select value={sku} required onChange={event=>setSku(event.target.value)}>
     <option value="">Выберите товар</option>{variants.map(item=><option key={item.sku.id} value={item.sku.id}>{item.title} · {item.sku.variant} · {item.sku.code}</option>)}
    </select></label>
    <label>Лимит единиц под заявки, шт.<input type="number" step={1} min={1} max={250} required value={limit} onChange={event=>setLimit(event.target.value)}/></label>
    <label>Принимать заявки до<input type="date" required value={closes} onChange={event=>setCloses(event.target.value)}/></label>
    <label>Ориентир поступления<input type="date" required min={closes||undefined} value={planned} onChange={event=>setPlanned(event.target.value)}/></label>
   </div>
   <button className="primary-button" type="submit" disabled={busy||!sku||!closes||!planned||!limit}>Открыть сбор заявок</button>
  </form>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {resource.loading&&!resource.data&&<p role="status">Загружаем предзаказы…</p>}
  {resource.failed&&<p role="alert">Список предзаказов недоступен. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  <div className="usd-market-admin-list">{resource.data?.items.map(row=><article key={row.id}>
   <small>{row.sku.code} · {row.isActive&&row.closesOn>=moscowDay()?'Открыт':'Закрыт'}</small><h3>{row.sku.product.title} · {row.sku.variant}</h3>
   <p>Запрошено: {row.claimed} шт. из {row.limit}. До {displayDay(row.closesOn)}, ориентир {displayDay(row.plannedOn)}.</p>
   <div className="garage-journal-actions"><button className="secondary-button" type="button" disabled={busy} onClick={()=>{
    setSku(row.skuId);setLimit(String(row.limit));setCloses(row.closesOn);setPlanned(row.plannedOn);setError('');setNotice('');
   }}>Подставить настройки</button>
   {row.isActive&&<button className="secondary-button" type="button" disabled={busy} onClick={()=>void stop(row)}>Закрыть сбор заявок</button>}</div>
  </article>)}</div>
  {(page>0||resource.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы предложений предзаказа">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>setPage(value=>value-1)}>Назад</button>
   <button className="secondary-button" disabled={!resource.data?.hasMore||busy} onClick={()=>setPage(value=>value+1)}>Дальше</button>
  </nav>}
 </section>;
}
