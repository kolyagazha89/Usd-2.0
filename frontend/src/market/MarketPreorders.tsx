import {useId,useRef,useState,type FormEvent} from 'react';
import {marketSkuLabel,type Sku} from './market-model';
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

// The next delivery has its own limits. Physical stock disables the buy controls,
// never the independent preorder offer explicitly opened by the operator.
export function MarketProductPreorder({product,variants,account}:{product:string;variants:Sku[];account?:User|null}){
 const [pages,setPages]=useState<string[]>([]),cursor=pages.at(-1);
 const resource=usePublicResource<{items:Offer[];nextAfter?:string}>('/market/sandbox/products/'+encodeURIComponent(product)+'/preorders'+(cursor?'?after='+encodeURIComponent(cursor):''));
 const group=useId(),inFlight=useRef(false);
 const [offerId,setOfferId]=useState(''),[quantity,setQuantity]=useState('1'),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[receipts,setReceipts]=useState<string[]>([]),[attempt,setAttempt]=useState<{offerId:string;quantity:number;requestKey:string}|null>(null);
 const [notice,setNotice]=useState('');
 const skus=new Map(variants.map(sku=>[sku.id,sku]));
 const offers=(resource.data?.items??[]).flatMap(row=>{
  const sku=skus.get(row.skuId);
  return sku&&row.available>0&&!receipts.includes(row.id)?[{...row,variant:marketSkuLabel(sku)}]:[];
 });
 const selected=offers.find(row=>row.id===offerId)||(!offerId&&offers.length===1?offers[0]:undefined);
 const limit=attempt?.quantity??Math.min(5,selected?.available??0);
 const next=resource.data?.nextAfter;
 const turnPage=(nextPages:string[])=>{
  if(attempt||inFlight.current)return;
  setPages(nextPages);setOfferId('');setQuantity('1');setError('');
 };
 const amount=Number(quantity);
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(inFlight.current||!account)return;
  // A lost response must retry the exact original payload even if the remaining offer disappears.
  const body=attempt??(selected&&!resource.failed&&Number.isInteger(amount)&&amount>=1&&amount<=Math.min(selected.available,5)
   ?{offerId:selected.id,quantity:amount,requestKey:crypto.randomUUID()}:null);
  if(!body)return;
  inFlight.current=true;setBusy(true);setError('');setNotice('');setAttempt(body);
  try{
   const receipt=await apiPost<Partial<{id:string;offerId:string;quantity:number;state:string}>>(endpoint,body);
   if(!receipt||typeof receipt.id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(receipt.id)||receipt.offerId!==body.offerId||
    receipt.quantity!==body.quantity||(receipt.state!=='REQUESTED'&&receipt.state!=='CANCELLED'))throw new Error('Unconfirmed receipt');
   if(receipt.state==='REQUESTED'){setReceipts(old=>[...old,body.offerId]);setNotice('Заявка записана.')}
   else setNotice('Эта заявка уже отменена. Новый предзаказ не создавался.');
   setAttempt(null);setQuantity('1');resource.retry();
  }catch(e){
   const response=e as {status?:number;requestPath?:string;responseBody?:{statusCode?:number}};
   const definitive=response?.requestPath===endpoint&&(response.status===400||response.status===403||response.status===409)&&response.responseBody?.statusCode===response.status;
   if(definitive){setAttempt(null);resource.retry()}
   setError(definitive?(e instanceof Error?e.message:'Заявка отклонена. Проверьте доступность варианта.'):
    'Ответ не подтверждён. Проверьте эту же заявку повторно или откройте «Мои предзаказы».');
  }finally{inFlight.current=false;setBusy(false)}
 }
 if(!cursor&&!next&&!notice&&!attempt&&!error&&!offers.length&&!resource.failed)return null;
 return <section className="usd-retail-preorder" aria-label="Тестовый предзаказ">
  <h2>Следующая поставка</h2>
  {notice&&<p role="status">{notice} <Link className="u-text-link" to="/market/orders?view=preorders">Мои предзаказы</Link></p>}
   {(offers.length>0||attempt)&&<p className="usd-retail-muted">Тестовый предзаказ без оплаты и резерва на складе.</p>}
   {cursor&&resource.loading&&!resource.data&&<p role="status">Загружаем варианты…</p>}
   {cursor&&!offers.length&&!resource.loading&&!resource.failed&&!notice&&<p>На этой странице больше нет открытых вариантов.</p>}
   {resource.failed&&!attempt&&<p role="alert">Не удалось проверить предзаказы. <button className="usd-retail-text-action" type="button" onClick={resource.retry}>Повторить</button></p>}
   {offers.length>1&&<fieldset className="usd-retail-choices" disabled={busy||Boolean(attempt)}><legend>Вариант для предзаказа</legend>
    <div className="usd-retail-choice-list">{offers.map(offer=><label className="usd-retail-choice" key={offer.id}>
     <input type="radio" name={group} checked={selected?.id===offer.id} onChange={()=>{setOfferId(offer.id);setQuantity('1');setError('')}}/>
     <span><strong>{offer.variant}</strong></span></label>)}</div></fieldset>}
   {offers.length===1&&!selected&&!attempt&&<button type="button" className="usd-retail-text-action" onClick={()=>{setOfferId(offers[0].id);setQuantity('1');setError('')}}>
     Выбрать {offers[0].variant}</button>}
   {selected&&<p>{offers.length===1&&<><strong>{selected.variant}</strong><br/></>}Заявки до {displayDay(selected.closesOn)} · ожидаем {displayDay(selected.plannedOn)}</p>}
   {(selected||attempt)&&(account?<form className="usd-retail-preorder-form" aria-label="Заявка предзаказа" onSubmit={event=>void send(event)}>
    <label>Количество (до {limit})<input aria-label="Количество" type="number" step={1} min={1} max={limit} required value={quantity}
     disabled={busy||Boolean(attempt)} onChange={event=>{setQuantity(event.target.value);setError('')}}/></label>
    <button className="u-btn u-quiet" type="submit" disabled={busy||(!attempt&&resource.failed)}>{busy?'Проверяем…':attempt?'Проверить заявку':'Записать тестовую заявку'}</button>
   </form>:<Link className="u-btn u-quiet" to={'/login?next='+encodeURIComponent('/market/product/'+product)}>Войти для предзаказа</Link>)}
   {(cursor||next)&&<nav className="u-actions" aria-label="Страницы вариантов предзаказа">
    {cursor&&<button type="button" className="usd-retail-text-action" disabled={busy||Boolean(attempt)} onClick={()=>turnPage(pages.slice(0,-1))}>Предыдущие варианты</button>}
    {next&&<button type="button" className="usd-retail-text-action" disabled={busy||Boolean(attempt)||resource.failed} onClick={()=>turnPage([...pages,next])}>Следующие варианты</button>}
   </nav>}
   {error&&<p className="usd-retail-feedback" role="alert">{error} <Link className="u-text-link" to="/market/orders?view=preorders">Мои предзаказы</Link></p>}
 </section>;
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
