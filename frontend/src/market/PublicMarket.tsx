import {MarketDeliveryPreview} from './MarketDeliveryPreview';
import {MarketProviderPreview} from './MarketProviderPreview';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {MarketReturnRequest} from './MarketReturns';
import {MarketShipmentTrack} from './MarketShipment';
import {MarketProductPreorder,MarketMyPreorders} from './MarketPreorders';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowUpRight,Package,Search,ShoppingBag,SlidersHorizontal} from 'lucide-react';
import {apiPatch,apiPost,type User} from '../api';
import {Button,EmptyState,Link,Photo,PublicReadError} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {PageSkeleton} from '../ui/PageSkeleton';
import {availableCatalogVariants,catalogFilters,catalogParams,emptyCatalogKind,emptyCart,fulfillmentLabel,marketCartAdd,marketCategories,marketMethod,marketTime,orderState,price,readCart,readMarketOrderIntent,resolveMarketFulfillment,writeCart,writeMarketOrderIntent,
 type Cart,type Catalog,type MarketFulfillment,type MarketFulfillmentOptions,type Order,type Orders,type Point,type Product} from './market-model';
import {MarketPickupCode,MarketPickupDesk} from './MarketPickup';
import {MarketSandboxCheckout} from './MarketSandboxCheckout';
import MarketStorefrontHeader from './MarketStorefrontHeader';
import './public-market.css';

const uid=(value:string)=>encodeURIComponent(value);
const message=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;
const pageNumber=(raw:string|null)=>raw&&/^(0|[1-9]\d?)$/.test(raw)?Number(raw):0;
function shopUrl(path:string,params:Record<string,string|null>={}){
 const query=new URLSearchParams();
 for(const [key,value] of Object.entries(params))if(value)query.set(key,value);
 return query.size?path+'?'+query.toString():path;
}
function Pilot(){
 return <p className="usd-market-notice"><Package size={18} aria-hidden/> Тестовый магазин. Оплата и выдача товара отключены.</p>;
}
const getPublicMarketPhotoUrl=(assetKey:string)=>getPublicMediaApiBase()+'/media/public-file/SITE_ASSET/'+encodeURIComponent(assetKey);
function Loading(){return <PageSkeleton layout="cards" label="Загружаем USD Market"/>}

type StorefrontCopy={catalogTitle?:string;catalogIntro?:string};
const catalogVariantCount=new Intl.PluralRules('ru');
function Products({path,go,copy}:{path:string;go:(path:string)=>void;copy?:StorefrontCopy}){
 const filters=catalogFilters(path),{q,category,point,inStock,page:current}=filters;
 const [expanded,setExpanded]=useState(false);
 const form=useRef<HTMLFormElement>(null);
 useEffect(()=>{
  if(expanded)form.current?.scrollIntoView({block:'center',behavior:'instant'});
 },[expanded]);
 const filterCount=Number(Boolean(point||inStock));
 const [search,setSearch]=useState(q),[categoryForm,setCategoryForm]=useState(category);
 const [pointForm,setPointForm]=useState(point),[stockForm,setStockForm]=useState(inStock);
 const catalog=usePublicResource<Catalog>(shopUrl('/market/catalog',catalogParams(filters)));
 const points=usePublicResource<Point[]>('/market/points');
 useEffect(()=>{setExpanded(false);setSearch(q);setCategoryForm(category);setPointForm(point);setStockForm(inStock)},[q,category,point,inStock]);
 const submit=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setExpanded(false);
  go(shopUrl('/market',catalogParams({q:search.trim(),category:categoryForm,point:pointForm,inStock:stockForm,page:0})));
 };
 if(catalog.data&&!catalog.data.enabled)return <EmptyState title="Магазин пока недоступен"/>;
 const selectedPoint=points.data?.find(row=>row.id===point);
 const pointMissing=Boolean(point&&points.data&&!points.failed&&!selectedPoint);
 const emptyKind=emptyCatalogKind(filters,pointMissing);
 const pointCaption=points.loading?'Загружаем точку…':pointMissing?'Точка недоступна':'Не удалось проверить точку';
 const items=(catalog.data?.items??[]).flatMap(product=>{
  const variants=availableCatalogVariants(product.variants,filters);
  return variants.length?[{product,variants}]:[];
 });
 return <section className="p-section" aria-label="Каталог USD Market">
  <header className="usd-catalog-intro">
   <span>USD / СОБСТВЕННЫЙ МЕРЧ</span>
   <h1>{copy?.catalogTitle||'Мерч USD'}</h1>
   {copy?.catalogIntro&&<p className="usd-market-intro">{copy.catalogIntro}</p>}
  </header>
  <div className="usd-catalog-tools">
   <nav className="usd-catalog-categories" aria-label="Категории товаров">
    {([['','Все товары'],...Object.entries(marketCategories)] as [typeof category,string][]).map(([id,label])=><Link
     key={id} aria-current={category===id?'page':undefined} to={shopUrl('/market',catalogParams({...filters,category:id,page:0}))}>{label}</Link>)}
   </nav>
  <form ref={form} role="search" aria-label="Поиск мерча" className="u-panel usd-market-search" onSubmit={submit}>
   <label className="usd-market-search-query"><span>Товар, вариант или артикул</span><input aria-label="Товар, вариант или артикул" type="search" maxLength={100} value={search} onChange={event=>setSearch(event.target.value)} placeholder="Футболка, XL или SKU"/></label>
   <button type="button" className="u-btn u-quiet usd-market-filter-toggle" aria-expanded={expanded} aria-controls="market-filters"
    onClick={()=>setExpanded(open=>!open)}><SlidersHorizontal size={16} aria-hidden/> Фильтры{filterCount?' · '+filterCount:''}</button>
   <div id="market-filters" className="usd-market-filters">
    <label>Категория<select value={categoryForm} onChange={event=>setCategoryForm(event.target.value as typeof category)}>
     <option value="">Все категории</option>{Object.entries(marketCategories).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Точка получения<select value={pointForm} onChange={event=>setPointForm(event.target.value)} disabled={points.loading&&!points.data}>
     <option value="">Все точки</option>
     {pointForm&&!points.data?.some(row=>row.id===pointForm)&&<option value={pointForm}>{pointCaption}</option>}
     {points.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>
    <label>Наличие<select value={pointForm||stockForm?'1':''} disabled={Boolean(pointForm)} onChange={event=>setStockForm(event.target.value==='1')}>
     <option value="">Все товары</option><option value="1">Только в наличии</option>
    </select></label>
   </div>
   <div className="u-actions usd-market-filter-actions">
    <button type="submit" className="u-btn u-primary" aria-label="Найти"><Search size={16} aria-hidden/><span>Найти</span></button>
   </div>
   {(q||category||filterCount>0||current>0)&&<div className="usd-market-filter-summary">
    <div role="status">
     {q&&<span>Поиск: «{q}»</span>}
     {category&&<span>{marketCategories[category]}</span>}
     {point&&<span>{selectedPoint?'В наличии в точке «'+selectedPoint.name+'»':pointCaption}</span>}
     {inStock&&<span>Товары в наличии</span>}
     {current>0&&<span>Страница {current+1}</span>}
    </div>
    <Link className="u-btn u-quiet" to="/market">Сбросить</Link>
   </div>}
   {points.failed&&<PublicReadError retry={points.retry}>Не удалось загрузить список точек.</PublicReadError>}
  </form>
  </div>
  {catalog.loading&&!catalog.data&&<Loading/>}
  {catalog.failed&&<PublicReadError retry={catalog.retry} stale={Boolean(catalog.data)}>Не удалось загрузить каталог магазина.</PublicReadError>}
  {catalog.data&&!catalog.failed&&items.length===0&&<>
   {emptyKind==='CATALOG'&&<EmptyState title="В продаже пока нет товаров">Товары появятся здесь, когда магазин добавит их в каталог.</EmptyState>}
   {emptyKind==='PAGE'&&<EmptyState title="На этой странице нет товаров" action={<Button to="/market" quiet>На первую страницу</Button>}>Вернитесь к началу каталога.</EmptyState>}
   {emptyKind==='FILTERS'&&<EmptyState title="Нет товаров по этим условиям" action={<Button to="/market" quiet>Сбросить фильтры</Button>}>Попробуйте изменить запрос или фильтры.</EmptyState>}
   {emptyKind==='POINT_REMOVED'&&<EmptyState title="Точка получения больше недоступна" action={<Button to={shopUrl('/market',catalogParams({...filters,point:'',page:0}))} quiet>Показать все точки</Button>}>Можно продолжить поиск без этой точки.</EmptyState>}
  </>}
  <div className="usd-market-grid" data-wide={items.length>=4||undefined}>{items.map(({product,variants},index)=>{
   const inStock=availableCatalogVariants(variants,{point,inStock:true});
   const pricedVariants=inStock.length?inStock:variants;
   const minimum=Math.min(...pricedVariants.map(sku=>sku.priceMinor));
   const detail=shopUrl('/market/product/'+uid(product.id),catalogParams(filters));
   const variantLabel=inStock.length>1?catalogVariantCount.select(inStock.length):null;
   const availability=inStock.length?'В наличии':'Нет в наличии';
   return <article className="usd-catalog-tile" key={product.id}>
    <Link className="usd-catalog-link" to={detail}>
     <div className="usd-catalog-image" aria-hidden="true">{product.coverAssetId?
      <Photo className="usd-catalog-photo" src={getPublicMarketPhotoUrl(product.coverAssetId)} alt="" loading={index<2?'eager':'lazy'}
       fallback={<ShoppingBag size={36} strokeWidth={1.25} aria-hidden/>}/>:<ShoppingBag size={36} strokeWidth={1.25} aria-hidden/>}
     </div>
     <div className="usd-catalog-info">
      <h2>{product.title}</h2>
      <div className="usd-catalog-price-row"><strong>{pricedVariants.some(sku=>sku.priceMinor!==minimum)?'от ':''}{price(minimum)}</strong>
       <ArrowUpRight size={17} aria-hidden/></div>
      <div className="usd-catalog-availability" data-available={inStock.length>0}>
       {availability}{variantLabel&&<small> · {inStock.length} {variantLabel==='one'?'вариант':variantLabel==='few'?'варианта':'вариантов'}</small>}
      </div>
     </div>
    </Link>
   </article>;
  })}</div>
  {(current>0||catalog.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы каталога мерча">
   {current>0&&<Link className="u-btn u-quiet" to={shopUrl('/market',catalogParams({...filters,page:current-1}))}>Назад</Link>}
   {catalog.data?.hasMore&&<Link className="u-btn u-quiet" to={shopUrl('/market',catalogParams({...filters,page:current+1}))}>Дальше</Link>}
  </nav>}
 </section>;
}

function ProductView({id,path,cart,onAdd,account,sandbox}:{id:string;path:string;cart:Cart;onAdd:(cart:Cart)=>void;account?:User|null;sandbox?:boolean}){
 const filters=catalogFilters(path),back=shopUrl('/market',catalogParams(filters));
 const product=usePublicResource<Product>('/market/catalog/'+uid(id)),points=usePublicResource<Point[]>('/market/points');
 const methods=usePublicResource<MarketFulfillmentOptions>('/market/fulfillment');
 const [variant,setVariant]=useState(''),[point,setPoint]=useState(filters.point||cart.point?.id||'');
 const [method,setMethod]=useState<MarketFulfillment['method']>(cart.fulfillment?.method??'PICKUP');
 const [eventId,setEventId]=useState(cart.fulfillment?.method==='EVENT'?cart.fulfillment.eventId:'');
 const [quantity,setQuantity]=useState('1'),[failure,setFailure]=useState(''),[feedback,setFeedback]=useState('');
 const variants=product.data?.variants??[],places=points.data??[];
 const options=!methods.failed&&Array.isArray(methods.data?.events)?methods.data:undefined;
 const event=options?.events.find(row=>row.stageId===eventId);
 const preferred=availableCatalogVariants(variants,{point:filters.point,inStock:filters.inStock});
 const needle=filters.q.toLocaleLowerCase('ru');
 const sku=variants.find(item=>item.id===variant)??(needle?preferred.find(item=>
  [item.code,item.variant].some(label=>label.toLocaleLowerCase('ru').includes(needle))):undefined)??preferred[0]??variants[0];
 if((product.loading&&!product.data)||(points.loading&&!points.data))return <Loading/>;
 if(product.failed&&!product.data)return <PublicReadError retry={product.retry}>Товар недоступен. <Link className="u-text-link" to={back}>В каталог</Link></PublicReadError>;
 if(!product.data||!sku)return null;
 const item=product.data;
 const pickupPoints=places.filter(place=>sku.points.some(stock=>stock.id===place.id&&stock.available>0));
 const {point:selected,available}=resolveMarketFulfillment(method,eventId,options,places,sku,
  cart.lines.length&&method==='DELIVERY'?cart.point?.id??point:point);
 const resetForm=()=>{setQuantity('1');setFeedback('');setFailure('')};
 const eventDate=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
 return <section className="p-section usd-market-detail" aria-label="Карточка товара">
  <Link className="u-back" to={back}>К каталогу</Link>
  <article className="u-panel usd-market-card usd-storefront-product" data-has-photo={item.coverAssetId?true:undefined}>
   <div className="usd-storefront-product-title"><small>{marketCategories[item.category]}</small><h1>{item.title}</h1></div>
   {item.coverAssetId&&<Photo className="usd-market-cover usd-market-cover-detail" src={getPublicMarketPhotoUrl(item.coverAssetId)}
    alt={item.title} loading="eager" fallback={<ShoppingBag size={36} strokeWidth={1.4} aria-hidden/>}/>}
   <div className="usd-storefront-product-buy">
   <strong className="usd-market-price">{price(sku.priceMinor)}</strong><p>{item.description}</p>
   {points.failed&&<PublicReadError retry={points.retry}>Не удалось проверить наличие.</PublicReadError>}
   {methods.failed&&<PublicReadError retry={methods.retry}>Не удалось проверить доставку и выдачу на этапе.</PublicReadError>}
   <form className="usd-market-form" aria-label="Выбор варианта" onSubmit={submit=>{
    submit.preventDefault();setFailure('');setFeedback('');
    if(!selected||!available||(method==='EVENT'&&!event))return;
    const choice:MarketFulfillment=method==='EVENT'&&event?{method:'EVENT',eventId:event.stageId,label:event.name}:{method:method==='DELIVERY'?'DELIVERY':'PICKUP'};
    try{onAdd(marketCartAdd(cart,item,sku,selected,Number(quantity),choice));setFeedback('Товар добавлен в корзину.')}
    catch(e){setFailure(message(e,'Не удалось добавить товар.'))}
   }}>
    <fieldset className="usd-storefront-options">
     <legend>Вариант</legend>
     {item.variants.map(row=><label key={row.id}><input type="radio" name="market-variant" value={row.id}
      checked={row.id===sku.id} onChange={event=>{setVariant(event.target.value);resetForm()}}/>
      <span>{row.variant}</span></label>)}
    </fieldset>
    <fieldset className="usd-storefront-options usd-market-fulfillment">
     <legend>Способ получения</legend>
     {(['PICKUP','DELIVERY','EVENT'] as const).map(value=><label key={value}>
      <input type="radio" name="market-fulfillment" value={value} checked={method===value}
       disabled={value==='DELIVERY'?!options?.delivery:value==='EVENT'?!options?.events.length:false}
       onChange={()=>{setMethod(value);resetForm()}}/>
      <span>{fulfillmentLabel[value]}</span>
     </label>)}
    </fieldset>
    {methods.loading&&!methods.data&&<small role="status">Проверяем способы получения…</small>}
    {method==='PICKUP'&&pickupPoints.length>1&&<label>Место самовывоза<select value={selected?.id??''}
     onChange={e=>{setPoint(e.target.value);resetForm()}}>{pickupPoints.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
    {method==='EVENT'&&<label>Этап<select value={event?.stageId??''} onChange={e=>{setEventId(e.target.value);resetForm()}} required>
     <option value="">Выберите этап</option>{options?.events.map(row=><option key={row.stageId} value={row.stageId}>
      {[row.name,row.city,Number.isFinite(Date.parse(row.date))?eventDate.format(new Date(row.date)):''].filter(Boolean).join(' · ')}
     </option>)}
    </select></label>}
    {method==='EVENT'&&event&&<small>{[event.city,Number.isFinite(Date.parse(event.date))?eventDate.format(new Date(event.date)):''].filter(Boolean).join(' · ')}</small>}
    {method==='DELIVERY'&&options?.delivery&&<small>Пункт выдачи и стоимость доставки уточняются при оформлении.</small>}
    {method==='DELIVERY'&&!options?.delivery&&!methods.loading&&<p role="status">Доставка сейчас недоступна. Выберите другой способ.</p>}
    {method==='EVENT'&&!options?.events.length&&!methods.loading&&<p role="status">Сейчас нет доступных этапов выдачи.</p>}
    {selected&&<div className="usd-storefront-availability">
     {method==='PICKUP'&&pickupPoints.length===1&&<small>{selected.name}</small>}
     {method==='PICKUP'&&selected.pickupNote&&<small>{selected.pickupNote}</small>}
     <p role="status">{available?'В наличии: '+available+' шт.':'Этого варианта сейчас нет.'}</p></div>}
    <label>Количество<input type="number" inputMode="numeric" min={1} max={Math.max(1,Math.min(available,25))} step={1} required value={quantity}
     onChange={event=>setQuantity(event.target.value)}/></label>
    <button type="submit" className="u-btn u-primary" disabled={!selected||!available}><ShoppingBag size={17} aria-hidden/> В корзину</button>
   </form>
   {failure&&<p role="alert">{failure}</p>}
   {feedback&&<p role="status">{feedback} <Link className="u-text-link" to="/market/cart">Открыть корзину</Link></p>}
   </div>
  </article>
  {sandbox&&<MarketProductPreorder product={id} sku={sku.id} account={account}/>}
 </section>;
}

function Basket({cart,onCart,account,go}:{cart:Cart;onCart:(cart:Cart)=>void;account?:User|null;go:(path:string)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!cart.lines.length||!cart.point)return <EmptyState title="Корзина пуста" action={<Button to="/market">Выбрать мерч</Button>}/>;
 const point=cart.point,total=cart.lines.reduce((sum,line)=>sum+line.priceMinor*line.quantity,0);
 async function reserve(){
  if(!account||busy)return;
  setBusy(true);setError('');
  const requestKey=cart.requestKey??crypto.randomUUID();
  onCart({...cart,requestKey});
  try{
   const order=await apiPost<Order>('/market/orders',{warehouseId:point.id,requestKey,quotedTotalMinor:total,items:cart.lines.map(line=>({skuId:line.skuId,quantity:line.quantity}))});
   writeMarketOrderIntent(order.id,cart.fulfillment);
   onCart(emptyCart());go('/market/orders/'+uid(order.id));
  }catch(e){setError(message(e,'Не удалось сохранить тестовый заказ.'))}
  finally{setBusy(false)}
 }
 return <section className="p-section usd-market-basket" aria-label="Корзина">
  <h2>Корзина</h2><p>Способ получения: <strong>{fulfillmentLabel[cart.fulfillment?.method??'PICKUP']}</strong>
   {cart.fulfillment?.method==='EVENT'?' · '+cart.fulfillment.label:cart.fulfillment?.method==='DELIVERY'?'':' · '+point.name}</p>
  <ul className="usd-market-lines">{cart.lines.map(line=><li className="u-panel" key={line.skuId}>
   <div><h3>{line.title}</h3><small>{line.variant} · {price(line.priceMinor)} за шт.</small></div>
   <label>Количество<input type="number" inputMode="numeric" min={1} max={Math.max(1,Math.min(line.available,25))} step={1} value={line.quantity} disabled={busy}
    onChange={event=>{const quantity=Number(event.target.value);if(Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=Math.min(line.available,25)){
     onCart({...cart,requestKey:null,lines:cart.lines.map(old=>old.skuId===line.skuId?{...old,quantity}:old)});
    }}}/></label>
   <strong>{price(line.priceMinor*line.quantity)}</strong>
   <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>{
    const lines=cart.lines.filter(item=>item.skuId!==line.skuId);
    onCart(lines.length?{...cart,lines,requestKey:null}:emptyCart());
   }}>Убрать</button>
  </li>)}</ul>
  <p className="usd-market-price">Предварительно: {price(total)}</p>
  <p>Перед резервом сверяем актуальный остаток и цену. Оплаты не будет.</p>
  {error&&<p role="alert">{error}</p>}
  <div className="u-actions">{account?<button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void reserve()}>
   {busy?'Резервируем…':'Оформить тестовый резерв'}</button>:
   <Link className="u-btn u-primary" to="/login?next=%2Fmarket%2Fcart">Войти для оформления</Link>}
   <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>onCart(emptyCart())}>Очистить корзину</button>
  </div>
 </section>;
}

function OrderHistory({account,id,path,sandbox,paused,providerPreview,deliveryPreview}:{account?:User|null;id?:string;path:string;sandbox?:boolean;paused?:boolean;providerPreview?:boolean;deliveryPreview?:boolean}){
 const query=new URLSearchParams(path.split('?')[1]??'');
 const page=pageNumber(query.get('page')),preorderView=!id&&sandbox&&query.get('view')==='preorders';
 const history=usePublicResource<Orders>(account&&!id&&!preorderView?shopUrl('/market/orders/me',{page:String(page)}):'');
 const detail=usePublicResource<Order>(account&&id?'/market/orders/me/'+uid(id):'');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState(false);
 const [updated,setUpdated]=useState<Order|null>(null);
 const [checkoutRevision,setCheckoutRevision]=useState(0);
 const [intent,setIntent]=useState(()=>id?readMarketOrderIntent(id):undefined);
 if(!account)return <EmptyState title="Войдите, чтобы увидеть свои заказы" action={<Button to="/login?next=%2Fmarket%2Forders">Войти в USD</Button>}/>;
 const data=id?detail:history;
 if(data.loading&&!data.data)return <Loading/>;
 if(data.failed&&!data.data)return <PublicReadError retry={data.retry}>Не удалось загрузить тестовый заказ.</PublicReadError>;
 const order=updated??detail.data;
 const wantsDelivery=intent?.method==='DELIVERY';
 async function cancel(value:Order){
  if(busy)return;
  setBusy(true);setError('');
  try{setUpdated(await apiPatch<Order>('/market/orders/me/'+uid(value.id)+'/cancel',{}));setConfirm(false)}
  catch(e){setError(message(e,'Не удалось отменить резерв.'))}
  finally{setBusy(false)}
 }
 if(id&&order)return <section className="p-section usd-market-order" aria-label="Тестовый заказ">
  <Link className="u-back" to="/market/orders">К моим заказам</Link>
  <div className="u-panel usd-market-card"><h2>Тестовый заказ №{order.id.slice(0,8)}</h2>
   <p role="status">{order.deliveredAt?'Тестовый заказ доставлен':order.issuedAt?'Тестовый заказ выдан':order.lines.some(line=>(line.issuedQuantity??0)>0)?'Тестовый заказ выдан частично':orderState[order.state]}</p>
   {intent&&order.state==='HELD'?<p>Выбрано: {fulfillmentLabel[intent.method]}{intent.method==='EVENT'?' · '+intent.label:intent.method==='PICKUP'?' · '+order.warehouse.name:''}</p>:
    !order.testPayment&&<p>{order.warehouse.name}</p>}
   {order.state==='HELD'&&<p>Резерв до {marketTime(order.expiresAt)} по времени устройства.</p>}
   <ul className="usd-market-order-items">{order.lines.map(line=><li key={line.id}>
    <span>{line.title} · {line.variant} · {line.quantity} шт.{line.issuedQuantity?' · тестово выдано: '+line.issuedQuantity:''}</span><strong>{price(line.subtotalMinor)}</strong>
   </li>)}</ul>
   {order.testPayment?<section className="usd-market-payment-breakdown" aria-label="Сумма тестового заказа">
    <h3>Сумма тестового заказа</h3>
    <p>{marketMethod[order.testPayment.method]} · {order.testPayment.locationLabel}</p>
    <dl className="usd-market-quote">
     <div><dt>Товары</dt><dd>{price(order.testPayment.goodsMinor)}</dd></div>
     <div><dt>Доставка</dt><dd>{order.testPayment.feeMinor?price(order.testPayment.feeMinor):'Без доплаты'}</dd></div>
     <div><dt>Итого в симуляции</dt><dd><strong>{price(order.testPayment.totalMinor)}</strong></dd></div>
    </dl>
    <small>Подтверждено <time dateTime={order.testPayment.approvedAt}>{marketTime(order.testPayment.approvedAt)}</time>. Это не кассовый чек.</small>
   </section>:<p><span>Товары: </span><strong className="usd-market-price">{price(order.totalMinor)}</strong></p>}
   <p>{order.state==='TEST_PAID'||order.state==='PAID'?'Списаний не было. Только тестовые операции.':'Оплата не принималась.'}</p>
   {detail.failed&&<PublicReadError retry={detail.retry} stale>Не удалось обновить заказ.</PublicReadError>}
   {error&&<p role="alert">{error}</p>}
   {order.state==='HELD'&&<div className="u-actions">{confirm?<><span>Отменить резерв?</span>
    <button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void cancel(order)}>Подтвердить отмену</button>
    <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setConfirm(false)}>Оставить резерв</button></>:
    <button type="button" className="u-btn u-quiet" onClick={()=>setConfirm(true)}>Отменить резерв</button>}
   </div>}
  </div>
  {deliveryPreview&&!paused&&order.state==='HELD'&&<MarketDeliveryPreview key={'delivery-'+order.id} orderId={order.id} onSelectionChange={()=>setCheckoutRevision(n=>n+1)}/>}
  {wantsDelivery&&order.state==='HELD'&&!paused&&(deliveryPreview||providerPreview||!sandbox)&&<div className="usd-market-delivery-alternative">
   {!deliveryPreview&&<p role="status">Доставка сейчас недоступна.</p>}
   <button type="button" className="u-btn u-quiet" onClick={()=>{writeMarketOrderIntent(order.id);setIntent(undefined);setCheckoutRevision(n=>n+1)}}>
    Выбрать другой способ получения
   </button>
  </div>}
  {providerPreview&&order.state!=='TEST_PAID'&&(!wantsDelivery||order.state!=='HELD')&&<MarketProviderPreview key={'provider-'+order.id+'-'+order.state+'-'+checkoutRevision} orderId={order.id} intent={intent}
   onRefresh={()=>{setUpdated(null);detail.retry()}}/>}
  {sandbox&&(!providerPreview||order.state==='TEST_PAID')&&!paused&&['HELD','TEST_PAID'].includes(order.state)&&
   !(wantsDelivery&&deliveryPreview&&order.state==='HELD')&&<MarketSandboxCheckout key={'sandbox-'+order.id+'-'+checkoutRevision} order={order} intent={intent} onApproved={()=>{setUpdated(null);detail.retry()}}/>}
  {sandbox&&order.state==='TEST_PAID'&&<MarketShipmentTrack key={'shipment-'+order.id} id={order.id} onRefresh={()=>{setUpdated(null);detail.retry()}}/>}
  {sandbox&&order.state==='TEST_PAID'&&<MarketPickupCode key={order.id} id={order.id}/>}
  {sandbox&&order.state==='TEST_PAID'&&(order.deliveredAt||order.issuedAt||order.lines.some(line=>(line.issuedQuantity??0)>0))&&<MarketReturnRequest key={'return-'+order.id} orderId={order.id}/>}
 </section>;
 return <section className="p-section" aria-label="Мои заказы">
  {sandbox&&<nav className="u-actions" aria-label="История покупок и предзаказов">
   <Link className={preorderView?'u-btn u-quiet':'u-btn u-primary'} aria-current={!preorderView?'page':undefined} to="/market/orders">Заказы</Link>
   <Link className={preorderView?'u-btn u-primary':'u-btn u-quiet'} aria-current={preorderView?'page':undefined} to="/market/orders?view=preorders">Предзаказы</Link>
  </nav>}
  {preorderView?<MarketMyPreorders/>:<><h2>Мои заказы</h2>
  {!history.data?.items.length&&<EmptyState title="Тестовых заказов нет" action={<Button to="/market">К каталогу</Button>}/>}
  <ul className="usd-market-lines">{history.data?.items.map(order=><li className="u-panel" key={order.id}>
   <div><strong>№{order.id.slice(0,8)}</strong><p>{order.deliveredAt?'Тестовый заказ доставлен':order.issuedAt?'Тестовый заказ выдан':order.lines.some(line=>(line.issuedQuantity??0)>0)?'Тестовый заказ выдан частично':orderState[order.state]} · {marketTime(order.createdAt)}</p>
    {order.testPayment&&<small>{marketMethod[order.testPayment.method]} · {order.testPayment.locationLabel}</small>}</div>
   <strong>{order.testPayment?'Итого в симуляции: ':'Товары: '}{price(order.testPayment?.totalMinor??order.totalMinor)}</strong><Link className="u-btn u-quiet" to={'/market/orders/'+uid(order.id)}>Открыть заказ</Link>
  </li>)}</ul>
  {(page>0||history.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы заказов">
   {page>0&&<Link className="u-btn u-quiet" to={shopUrl('/market/orders',{page:page===1?null:String(page-1)})}>Назад</Link>}
   {history.data?.hasMore&&<Link className="u-btn u-quiet" to={shopUrl('/market/orders',{page:String(page+1)})}>Дальше</Link>}
  </nav>}
  </>}
 </section>;
}

type StorefrontProps={path:string;go:(path:string)=>void;account?:User|null;enabled?:boolean;sandbox?:boolean;
 copy?:StorefrontCopy;paused?:boolean;loading?:boolean;settingsError?:ReactNode};

export default function PublicMarket({path,go,account,enabled,sandbox,copy,paused,loading,settingsError}:StorefrontProps){
 const [cart,setCart]=useState(readCart);
 const updateCart=(next:Cart)=>{setCart(next);writeCart(next)};
 const route=path.split('?')[0],parts=route.split('/').filter(Boolean),product=parts[1]==='product'?parts[2]:undefined;
 const desk=usePublicResource<{enabled:boolean}>(account&&enabled&&sandbox?'/market/sandbox/desk':'');
 const store=usePublicResource<{storefrontOpen?:boolean;providerPreview?:boolean;deliveryPreview?:boolean}>(enabled?'/market/status':'');
 const storefrontPaused=store.data?.storefrontOpen===undefined?paused===true:!store.data.storefrontOpen;
 const count=cart.lines.reduce((sum,line)=>sum+line.quantity,0);
 const currentSection=parts[1]==='cart'?'cart':parts[1]==='orders'?'orders':parts[1]==='desk'?'desk':'catalog';
 const title=loading||!enabled||storefrontPaused?'USD Market':currentSection==='cart'?'Корзина':currentSection==='orders'?'Мои заказы':currentSection==='desk'?'Выдача заказов':'USD Market';
 return <>
  <MarketStorefrontHeader path={path} section={currentSection} enabled={enabled} count={count}
   canIssue={desk.data?.enabled===true} canManage={account?.role==='ADMIN'}/>
  <main id="public-content" tabIndex={-1} className="u-container public-page p-inner-page public-page-market usd-market">
   {(currentSection!=='catalog'||loading||!enabled||storefrontPaused)&&<div className="usd-storefront-heading">
    <span>USD / СОБСТВЕННЫЙ МЕРЧ</span><h1>{title}</h1>
   </div>}
   {settingsError}
   {loading?<Loading/>:!enabled?<EmptyState title="USD Market пока недоступен" action={<Button to="/" quiet>На главную</Button>}>Витрина магазина закрыта.</EmptyState>
    :storefrontPaused&&!['desk','orders'].includes(parts[1])?<EmptyState title="Витрина USD Market временно закрыта"
     action={<Button to="/market/orders">Посмотреть заказы</Button>}>История заказов, выдача и возвраты по действующим заказам остаются доступны.</EmptyState>
    :<>
     {storefrontPaused?<p role="status" className="usd-market-notice">Витрина закрыта. Новые заказы и оплата недоступны.</p>:<Pilot/>}
     {parts[1]==='desk'?(!sandbox?<EmptyState title="Тестовая выдача не открыта"/>:
      !account?<EmptyState title="Войдите как сотрудник выдачи" action={<Button to="/login?next=%2Fmarket%2Fdesk">Войти в USD</Button>}/>:
      desk.loading&&!desk.data?<Loading/>:desk.failed?<PublicReadError retry={desk.retry}>Не удалось проверить доступ к выдаче.</PublicReadError>:
      desk.data?.enabled?<MarketPickupDesk key={account.id} onIssued={desk.retry} operator/>:
      <EmptyState title="Доступ к выдаче не назначен">Попросите администратора назначить вашу точку.</EmptyState>):
      product?<ProductView key={JSON.stringify([product,catalogFilters(path).point])} id={product} path={path} cart={cart} onAdd={updateCart} account={account} sandbox={sandbox}/>:
      parts[1]==='cart'?<Basket cart={cart} onCart={updateCart} account={account} go={go}/>:
      parts[1]==='orders'?<OrderHistory key={JSON.stringify([parts[2],account?.id])} id={parts[2]} path={path} account={account} sandbox={sandbox} paused={storefrontPaused} providerPreview={store.data?.providerPreview===true} deliveryPreview={store.data?.deliveryPreview===true}/>:
      <Products path={path} go={go} copy={copy}/>}
    </>}
  </main>
  <footer className="usd-storefront-footer">
   <div className="u-container"><strong>USD Market</strong><small>Официальный магазин собственного мерча USD</small>
    <nav aria-label="Информация о магазине"><Link to="/contacts">Контакты USD</Link><Link to="/privacy">Конфиденциальность</Link></nav>
   </div>
  </footer>
 </>;
}
