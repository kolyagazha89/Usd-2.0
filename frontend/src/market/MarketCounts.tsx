import {useStockBase,useRealStock} from './market-stock-context';
import {useEffect,useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import MarketStockProductScan from './MarketStockProductScan';
import {SearchableSelect} from '../admin/FormComponents';
import {usePublicResource} from '../public/use-public-resource';

type Stock={id:string;onHand:number;reserved:number;version:string};
type Count={id:string;actorLabel:string;expectedOnHand:number;reserved:number;countedOnHand:number;reason:string;createdAt:string};
type Sheet={stock:Stock;counts:Count[];hasMore:boolean};
type Point={id:string;name:string;isActive:boolean};
type Choice={sku:{id:string;code:string;variant:string};title:string};
type CatalogSku={id:string;code:string;variant:string;title:string;isActive:boolean};
type ProductOption={id:string;label:string};
const toOption=({id,code,variant,title,isActive}:CatalogSku):ProductOption=>({id,label:[title,variant,code,...(!isActive?['Не продаётся']:[])].filter(Boolean).join(' · ')});

const format=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
const variance=(value:number)=>value>0?'+'+value:String(value);

function CountSheet({point,sku,productLabel,pointLabel,onChange,onNext}:{point:string;sku:string;productLabel:string;pointLabel:string;onChange:()=>void;onNext:()=>void}){
 const endpoint=useStockBase()+'/counts';
 const [page,setPage]=useState(0),[stamp,setStamp]=useState(0);
 const route=endpoint+'/'+encodeURIComponent(point)+'/'+encodeURIComponent(sku)+'?page='+page;
 const data=usePublicResource<Sheet>(route);
 const [notice,setNotice]=useState('');
 const reset=()=>{setNotice('');setStamp(n=>n+1);data.retry()};
 return <>
  {notice&&<><p role="status">{notice}</p><button type="button" className="secondary-button" onClick={onNext}>Выбрать другой товар</button></>}
  {data.loading&&<p role="status">Загружаем остаток…</p>}
  {data.failed&&<p role="alert">Остаток не загружен. Убедитесь, что для товара на этой точке был приход.{' '}
   <button className="secondary-button" onClick={reset}>Повторить</button></p>}
  {!data.loading&&!data.failed&&data.data&&<>
   <CountForm key={data.data.stock.version+':'+stamp} stock={data.data.stock} productLabel={productLabel} pointLabel={pointLabel} onReload={reset} onRecorded={record=>{
    const delta=record.countedOnHand-record.expectedOnHand;
    setNotice(delta===0?'Сверка записана. Расхождений нет.':'Сверка записана. Изменение на полке: '+variance(delta)+' шт.');
    setPage(0);setStamp(n=>n+1);data.retry();onChange();
   }}/>
   <h3>История сверок на этой точке</h3>
   {!data.data.counts.length?<p>Для этой позиции сверок ещё нет.</p>:<div className="usd-market-admin-list">
    {data.data.counts.map(row=><article key={row.id}><small>{format.format(new Date(row.createdAt))} · {row.actorLabel}</small>
     <p><strong>{row.expectedOnHand} → {row.countedOnHand} шт.</strong> · {variance(row.countedOnHand-row.expectedOnHand)} · Резерв: {row.reserved} шт.</p><p>{row.reason}</p>
    </article>)}
   </div>}
   {(page>0||data.data.hasMore)&&<nav aria-label="Страницы истории сверок" className="garage-journal-actions">
    <button className="secondary-button" onClick={()=>setPage(value=>value-1)} disabled={!page}>Назад</button>
    <button className="secondary-button" onClick={()=>setPage(value=>value+1)} disabled={!data.data?.hasMore}>Дальше</button>
   </nav>}
  </>}
 </>;
}

function CountForm({stock,productLabel,pointLabel,onRecorded,onReload}:{stock:Stock;productLabel:string;pointLabel:string;onRecorded:(row:Count)=>void;onReload:()=>void}){
 const endpoint=useStockBase()+'/counts';
 const [quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[key,setKey]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const number=/^(0|[1-9]\d{0,6})$/.test(quantity)?Number(quantity):null;
 const valid=number!==null&&number>=stock.reserved&&number<=1000000&&reason.trim().length>=3;
 const change=()=>{setKey('');setError('')};
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!valid||number===null||busy)return;
  setBusy(true);setError('');const requestKey=key||crypto.randomUUID();setKey(requestKey);
  try{
   const receipt=await apiPost<Count>(endpoint,{inventoryId:stock.id,version:stock.version,expectedOnHand:stock.onHand,
    expectedReserved:stock.reserved,countedOnHand:number,reason:reason.trim(),requestKey});
   onRecorded(receipt);
  }catch(e){setError(e instanceof Error?e.message:'Сверка не записана.')}
  finally{setBusy(false)}
 }
 return <form className="usd-market-admin-form usd-market-count-form" aria-label="Сверка физического остатка" onSubmit={event=>void save(event)}>
  <div className="usd-market-count-target"><strong>{productLabel}</strong><small>{pointLabel}</small></div>
  <dl className="usd-market-stock-summary" aria-label="Снимок складского остатка"><div><dt>На полке по учёту</dt><dd>{stock.onHand}</dd></div>
   <div><dt>Из них в резерве</dt><dd>{stock.reserved}</dd></div><div><dt>Доступно к продаже</dt><dd>{stock.onHand-stock.reserved}</dd></div>
  </dl>
  <div className="form-grid-2">
   <label>Фактически на полке, шт.<input type="number" step={1} min={0} max={1000000} value={quantity}
    disabled={busy} onChange={event=>{setQuantity(event.target.value);change()}} required/></label>
   <label>Причина сверки<input value={reason} minLength={3} maxLength={240} disabled={busy}
    onChange={event=>{setReason(event.target.value);change()}} placeholder="Например, пересчёт после приёмки" required/></label>
  </div>
  {number!==null&&number<stock.reserved?<p role="status">Насчитано меньше резерва. Проверьте полку и заказы.</p>:
   number!==null&&number<=1000000?<p>Изменение на полке: {variance(number-stock.onHand)} шт. Резерв не изменится.</p>:null}
  {error&&<p role="alert">{error}</p>}
  <div className="garage-journal-actions">
   <button className="primary-button" type="submit" disabled={!valid||busy}>{busy?'Записываем…':'Подтвердить сверку'}</button>
   <button className="secondary-button" type="button" disabled={busy} onClick={onReload}>Обновить снимок</button>
  </div>
 </form>;
}

export default function MarketCounts({points,onChange}:{points:Point[];variants:Choice[];onChange:()=>void}){
 const realStock=useRealStock(),base=useStockBase();
 const [sku,setSku]=useState<ProductOption|null>(null),[point,setPoint]=useState(''),[selected,setSelected]=useState<{sku:string;point:string}|null>(null);
 const [query,setQuery]=useState(''),[debounced,setDebounced]=useState('');
 const term=query.trim();
 useEffect(()=>{
  const timer=setTimeout(()=>setDebounced(term),160);
  return ()=>clearTimeout(timer);
 },[term]);
 const hasPoint=points.some(row=>row.id===point&&row.isActive);
 const result=usePublicResource<{items:CatalogSku[]}>(hasPoint&&term===debounced?base+'/counts/skus?'+new URLSearchParams({warehouse:point,q:term}):'');
 const pending=hasPoint&&(term!==debounced||result.loading);
 const options=new Map<string,ProductOption>();
 if(!pending&&!result.failed){
  for(const item of result.data?.items??[])options.set(item.id,toOption(item));
 }
 // An already selected variant survives search, pagination, and delayed refreshes.
 if(sku)options.set(sku.id,sku);
 const pick=(option:ProductOption)=>{
  setSku(option);setQuery('');if(option.id!==sku?.id)setSelected(null);
 };
 return <section className="usd-market-returns" aria-label="Инвентаризация USD Market">
  <h2>Инвентаризация</h2>
  <p>{!realStock&&'Тестовая сверка. '}Считайте всё годное на полке, включая товар в резерве. Карантин и товар в пути не считайте.</p>
  {!selected&&<MarketStockProductScan onPicked={item=>pick({id:item.id,label:item.label})}/>}
  <form className="usd-market-admin-form" aria-label="Позиция для сверки" onSubmit={event=>{event.preventDefault();if(hasPoint&&sku)setSelected({sku:sku.id,point})}}>
   <div className="form-grid-2">
    <label>{realStock?'Склад':'Точка'}<select value={point} onChange={event=>{setPoint(event.target.value);setSelected(null);setQuery('');if(point)setSku(null);}} required>
     <option value="">{realStock?'Выберите склад':'Выберите точку'}</option>{points.filter(item=>item.isActive).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <div><label>Товар<SearchableSelect ariaLabel="Товар" value={sku?.id??''} required options={[...options.values()]}
     onChange={id=>{const option=options.get(id);if(option)pick(option);}} onQueryChange={setQuery} placeholder={hasPoint?"Название или артикул":realStock?"Сначала выберите склад":"Сначала выберите точку"}
     searchOptions={{query,maxLength:100,keepQueryOnBlur:true,disabled:!hasPoint,hideMenu:!hasPoint||pending||result.failed,emptyMessage:term?'Товары не найдены.':'Здесь ещё нет учётных позиций.'}}/></label>
     {pending&&<small role="status">Ищем по каталогу…</small>}
     {result.failed&&<><small role="status">Не удалось найти товары.</small>{' '}<button type="button" className="secondary-button" onClick={result.retry}>Повторить поиск товаров</button></>}
    </div>
   </div>
   <button className="secondary-button" type="submit" disabled={!hasPoint||!sku}>Открыть сверку</button>
  </form>
  {selected&&sku?.id===selected.sku&&<CountSheet key={selected.point+':'+selected.sku} {...selected} productLabel={sku.label} pointLabel={points.find(row=>row.id===selected.point)?.name??''} onChange={onChange}
   onNext={()=>{setSelected(null);setSku(null);setQuery('');}}/>}
 </section>;
}
