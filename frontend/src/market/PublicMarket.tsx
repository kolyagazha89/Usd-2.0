import {restoreScroll} from '../admin/view-state';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {MarketReturnRequest} from './MarketReturns';
import {MarketShipmentTrack} from './MarketShipment';
import {MarketProductPreorder,MarketMyPreorders} from './MarketPreorders';
import {useEffect,useId,useMemo,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Package,Search,ShoppingBag,SlidersHorizontal} from 'lucide-react';
import {apiGet,apiPatch,apiPost,type User} from '../api';
import {Button,EmptyState,Link,Photo,PublicReadError} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {PageSkeleton} from '../ui/PageSkeleton';
import {availableCatalogVariants,cartSkuAvailable,marketVariantMatrix,marketVariantKey,marketSwatchHex,catalogFilters,catalogParams,emptyCart,marketCartAdd,marketCategories,marketMethod,marketTime,orderState,price,readCart,receivingBasketParam,receivingOptionId,writeCart,
 type Cart,type Catalog,type Order,type Orders,type Point,type Product,type ReceivingLine,type Sku} from './market-model';
import {MarketPickupCode,MarketPickupDesk} from './MarketPickup';
import MarketStorefrontHeader,{MarketStorefrontFooter,type StorefrontMode} from './MarketStorefrontHeader';
import {MarketSportLink} from './MarketSportLink';
import {useMarketStatus} from './market-status';
import {MarketSandboxCheckout} from './MarketSandboxCheckout';
import {basketReceiving,type MarketReceivingOptions} from './market-delivery-preview';
import {cartForBuyer,forgetCartDraft,forgetDraftAfterEdit,readCartDraft} from './market-cart-draft';
import {MarketCartDraft} from './MarketCartDraft';
import {marketOrderDetailPath,marketOrderListPath,marketOrderPage} from './market-order-path';
import {rememberProductChoice,restoreProductChoice,type MarketProductChoice} from './market-product-history';
import './public-market.css';
import './market-retail.css';

const uid=(value:string)=>encodeURIComponent(value);
const message=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;
function shopUrl(path:string,params:Record<string,string|null>={}){
 const query=new URLSearchParams();
 for(const [key,value] of Object.entries(params))if(value)query.set(key,value);
 return query.size?path+'?'+query.toString():path;
}
function Pilot({quiet=false,sandbox}:{quiet?:boolean;sandbox?:boolean}){
 return <p className={'usd-market-notice'+(quiet?' usd-retail-pilot':'')}><Package size={18} aria-hidden/>
  {sandbox===undefined?'Тестовый магазин.':sandbox?'Тестовый магазин. Оплата и выдача имитируются.':'Тестовый резерв. Без оплаты и выдачи товара.'}
 </p>;
}
const getPublicMarketPhotoUrl=(assetKey:string)=>getPublicMediaApiBase()+'/media/public-file/SITE_ASSET/'+encodeURIComponent(assetKey);
function MarketUnavailable({retry}:{retry?:()=>void}){return <EmptyState title="USD Market пока недоступен"
  action={<div className="u-actions">
   <MarketSportLink to="/" className="u-btn u-quiet">К сайту чемпионата</MarketSportLink>
   {retry&&<button type="button" className="u-btn u-quiet" onClick={retry}>Проверить снова</button>}
  </div>}>Продолжить можно на сайте чемпионата.</EmptyState>}
function Loading(){return <PageSkeleton layout="cards" label="Загружаем USD Market"/>}

export type StorefrontCopy={catalogTitle?:string;catalogIntro?:string};
export type CatalogPosition={catalog:string;detail:string;top:number};
export function Products({path,go,copy,position,apiRoot='/market'}:{position:{current:CatalogPosition|null};path:string;go:(path:string)=>void;copy?:StorefrontCopy;apiRoot?:'/market'|'/market/commercial'}){
 const filters=catalogFilters(path),{q,category,point,inStock,page:current}=filters;
 const [expanded,setExpanded]=useState(false);
 const form=useRef<HTMLFormElement>(null);
 useEffect(()=>{
  if(expanded)form.current?.scrollIntoView({block:'center',behavior:'instant'});
 },[expanded]);
 const filterCount=Number(Boolean(category))+Number(Boolean(point||inStock));
 const [search,setSearch]=useState(q),[categoryForm,setCategoryForm]=useState(category);
 const [pointForm,setPointForm]=useState(point),[stockForm,setStockForm]=useState(inStock);
 const catalog=usePublicResource<Catalog>(shopUrl(apiRoot+'/catalog',catalogParams(filters)));
 const listing=shopUrl('/market',catalogParams(filters));
 // Native Back already restores its own history entry. The visible return link
 // pushes a new one, so restore its offset only after the matching list loads.
 useEffect(()=>{
  const saved=position.current;
  if(!saved||saved.catalog!==listing||!catalog.data||window.history.state?.usdScrollY)return;
  position.current=null;
  return restoreScroll(saved.top);
 },[listing,catalog.data,position]);
 const points=usePublicResource<Point[]>(apiRoot+'/points');
 useEffect(()=>{setExpanded(false);setSearch(q);setCategoryForm(category);setPointForm(point);setStockForm(inStock)},[q,category,point,inStock]);
 const submit=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setExpanded(false);
  go(shopUrl('/market',catalogParams({q:search.trim(),category:categoryForm,point:pointForm,inStock:stockForm,page:0})));
 };
 if(catalog.data&&!catalog.data.enabled)return <EmptyState title="Магазин пока недоступен"/>;
 const selectedPoint=points.data?.find(row=>row.id===point),pointMissing=Boolean(point&&points.data&&!selectedPoint);
 const hasFilters=Boolean(q||filterCount||current);
 const items=(catalog.data?.items??[]).flatMap(product=>{
  const variants=availableCatalogVariants(product.variants,{point,inStock:true});
  return variants.length||(!point&&!inStock)?[{product,variants}]:[];
 });
 return <section className="p-section" aria-label="Каталог USD Market">
  <h2>{copy?.catalogTitle||'Собственный мерч USD'}</h2>
  {copy?.catalogIntro&&<p className="usd-market-intro">{copy.catalogIntro}</p>}
  <form ref={form} role="search" aria-label="Поиск мерча" className="usd-market-search" onSubmit={submit}>
   <label className="usd-market-search-query">Товар, вариант или артикул<input type="search" maxLength={100} value={search} onChange={event=>setSearch(event.target.value)} placeholder="Футболка, XL или SKU"/></label>
   <button type="button" className="u-btn u-quiet usd-market-filter-toggle" aria-expanded={expanded} aria-controls="market-filters"
    onClick={()=>setExpanded(open=>!open)}><SlidersHorizontal size={16} aria-hidden/> Фильтры{filterCount?' · '+filterCount:''}</button>
   <div id="market-filters" className="usd-market-filters">
    <label>Категория<select value={categoryForm} onChange={event=>setCategoryForm(event.target.value as typeof category)}>
     <option value="">Все категории</option>{Object.entries(marketCategories).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Точка получения<select value={pointForm} onChange={event=>setPointForm(event.target.value)} disabled={points.loading&&!points.data}>
     <option value="">Все точки</option>
     {pointForm&&!points.data?.some(row=>row.id===pointForm)&&<option value={pointForm}>{points.loading?'Загружаем точку…':'Точка недоступна'}</option>}
     {points.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>
    <label>Наличие<select value={pointForm||stockForm?'1':''} disabled={Boolean(pointForm)} onChange={event=>setStockForm(event.target.value==='1')}>
     <option value="">Все товары</option><option value="1">Только в наличии</option>
    </select></label>
   </div>
   <div className="u-actions usd-market-filter-actions">
    <button type="submit" className="u-btn u-primary"><Search size={16} aria-hidden/> Найти</button>
   </div>
   {hasFilters&&<div className="usd-market-filter-summary">
    <div role="status">
     {q&&search!==q&&<span>Поиск: «{q}»</span>}
     {category&&<span>{marketCategories[category]}</span>}
     {point&&<span>{selectedPoint?'В наличии в точке «'+selectedPoint.name+'»':points.loading?'Загружаем точку…':'Точка недоступна'}</span>}
     {inStock&&<span>Товары в наличии</span>}
     {current>0&&<span>Страница {current+1}</span>}
    </div>
    <Link className="u-btn u-quiet" to="/market">Сбросить</Link>
   </div>}
   {points.failed&&<PublicReadError retry={points.retry}>Не удалось загрузить список точек.</PublicReadError>}
  </form>
  {catalog.loading&&!catalog.data&&<Loading/>}
  {catalog.failed&&<PublicReadError retry={catalog.retry} stale={Boolean(catalog.data)}>Не удалось загрузить каталог магазина.</PublicReadError>}
  {catalog.data&&items.length===0&&<EmptyState title={pointMissing?'Точка получения больше недоступна':hasFilters?'Товаров по запросу нет':'В каталоге пока нет товаров'}>
   {hasFilters?'Измените запрос или сбросьте фильтры.':'Загляните позже, когда появится мерч USD.'}
  </EmptyState>}
  <div className="usd-market-grid">{items.map(({product,variants})=>{
   const minimum=variants.length?Math.min(...variants.map(sku=>sku.priceMinor)):null;
   const detail=shopUrl('/market/product/'+uid(product.id),catalogParams(filters));
   const remember=()=>{position.current={catalog:listing,detail,top:window.scrollY}};
   const thumbnail=product.coverAssetId??product.thumbnailAssetId;
   return <article className="usd-market-card" key={product.id}>
    <Link className="usd-market-card-icon" to={detail} onNavigate={remember} aria-label={'Открыть товар: '+product.title}>{thumbnail?
     <Photo className="usd-market-cover" src={getPublicMarketPhotoUrl(thumbnail)} alt={product.title} loading="lazy"
      fallback={<ShoppingBag size={36} strokeWidth={1.4} aria-hidden/>}/>:<ShoppingBag size={36} strokeWidth={1.4} aria-hidden/>}</Link>
    <h3><Link to={detail} onNavigate={remember}>{product.title}</Link></h3>
    {minimum!==null&&<strong>{variants.some(sku=>sku.priceMinor!==minimum)?'от ':''}{price(minimum)}</strong>}
    {minimum===null&&<small>Нет в наличии</small>}
   </article>;
  })}</div>
  {(current>0||catalog.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы каталога мерча">
   {current>0&&<Link className="u-btn u-quiet" to={shopUrl('/market',catalogParams({...filters,page:current-1}))}>Назад</Link>}
   {catalog.data?.hasMore&&<Link className="u-btn u-quiet" to={shopUrl('/market',catalogParams({...filters,page:current+1}))}>Дальше</Link>}
  </nav>}
 </section>;
}

function useMarketReceivingOptions(lines:ReceivingLine[]){
 const basket=receivingBasketParam(lines);
 return usePublicResource<MarketReceivingOptions>(basket?shopUrl('/market/receiving-options',{basket}):'');
}

type VariantChoice={value:string;label:string;disabled?:boolean;status?:string;unavailable?:boolean;swatchHex?:string|null};
function VariantChoices({title,value,choices,onChange}:{title:string;value:string;choices:VariantChoice[];onChange:(value:string)=>void}){
 const group=useId();
 return <fieldset className="usd-retail-choices"><legend>{title}</legend><div className="usd-retail-choice-list">
  {choices.map((choice,index)=>{
   const description=group+'-description-'+index;
   const swatch=marketSwatchHex(choice.swatchHex)?choice.swatchHex:null;
   return <label className={'usd-retail-choice'+(swatch?' usd-retail-swatch':'')} key={choice.value}
    title={swatch?choice.label:undefined} data-unavailable={choice.unavailable||undefined}>
    <input type="radio" name={group} value={choice.value} checked={value===choice.value} disabled={choice.disabled}
     aria-label={choice.label} aria-describedby={choice.status?description:undefined} onChange={()=>onChange(choice.value)}/>
    <span>{swatch?<i aria-hidden="true" style={{backgroundColor:swatch}}/>:<strong>{choice.label}</strong>}
     {choice.status&&<small id={description} hidden>{choice.status}</small>}</span>
   </label>;
  })}
 </div></fieldset>;
}

export function ProductView({id,path,cart,onAdd,account,sandbox,foreignPending,apiRoot='/market'}:{id:string;path:string;cart:Cart;onAdd:(cart:Cart)=>void;account?:User|null;sandbox?:boolean;foreignPending:boolean;apiRoot?:'/market'|'/market/commercial'}){
 const filters=catalogFilters(path),back=shopUrl('/market',catalogParams(filters));
 const product=usePublicResource<Product>(apiRoot+'/catalog/'+uid(id));
 const points=usePublicResource<Point[]>(filters.point?apiRoot+'/points':'');
 const pointName=points.data?.find(row=>row.id===filters.point)?.name;
 const allPointsPath=shopUrl('/market/product/'+uid(id),catalogParams({...filters,point:'',page:0}));
 const [variant,setVariant]=useState(''),[failure,setFailure]=useState(''),[feedback,setFeedback]=useState('');
 const [choice,setChoice]=useState<MarketProductChoice|undefined>(()=>typeof window==='undefined'?undefined:window.history.state?.usdMarketChoice);
 const [choiceHint,setChoiceHint]=useState('');
 const [failedPhotos,setFailedPhotos]=useState<string[]>([]);
 const variants=product.data?.variants??[],matrix=marketVariantMatrix(variants);
 const {color,size}=restoreProductChoice(choice,id,matrix);
 const choose=(color:string,size:string)=>{
  const entry={productId:id,color,size,skuId:matrix?.rows.get(color)?.get(size)?.id??''};
  setChoice(entry);
  rememberProductChoice(entry);
 };
 const sizesForColor=matrix?.rows.get(color);
 const scopedStock=(row:Sku)=>cartSkuAvailable(row,filters.point);
 const left=(row:Sku)=>Math.max(0,scopedStock(row)-(cart.lines.find(line=>line.skuId===row.id)?.quantity??0));
 const absentStock=(row:Sku)=>filters.point&&cartSkuAvailable(row)>0?'Нет в выбранной точке':'Распродан';
 const preferred=availableCatalogVariants(variants,filters);
 const needle=filters.q.toLocaleLowerCase('ru');
 const legacy=variants.find(item=>item.id===variant)??(needle?preferred.find(item=>
  [item.code,item.variant].some(label=>label.toLocaleLowerCase('ru').includes(needle))):undefined)??preferred[0]??variants[0];
 if(product.loading&&!product.data)return <Loading/>;
 if(product.failed&&!product.data)return <PublicReadError retry={product.retry}>Товар недоступен. <Link className="u-text-link" to={back}>В каталог</Link></PublicReadError>;
 if(!product.data||!variants.length)return null;
 const sku=matrix?sizesForColor?.get(size):legacy;
 const item=product.data,available=sku?scopedStock(sku):0,previous=cart.lines.find(line=>line.skuId===sku?.id)?.quantity??0;
 const choices=[...(sizesForColor?.values()??variants)],purchasable=choices.filter(row=>left(row)>0);
 const minPrice=Math.min(...(purchasable.length?purchasable:choices).map(row=>row.priceMinor));
 const clearFeedback=()=>{setFeedback('');setFailure('');setChoiceHint('')};
 const canAdd=previous<Math.min(25,available),pending=Boolean(cart.requestKey)||foreignPending;
 const media=new Map((item.colorMedia??[]).map(row=>[marketVariantKey(row.color),row]));
 const colorPhoto=matrix?media.get(color)?.photoAssetId:null;
 const asset=[colorPhoto,item.coverAssetId].find((candidate):candidate is string=>Boolean(candidate&&!failedPhotos.includes(candidate)));
 const showingColorPhoto=Boolean(asset&&colorPhoto===asset);
 const noPhoto=<span>{!color&&matrix&&[...media.values()].some(row=>row.photoAssetId)?'Выберите цвет, чтобы увидеть фото':'Фото товара пока нет'}</span>;
 return <section className={'usd-retail-product'+(matrix?' usd-retail-with-choices':'')} aria-label="Карточка товара">
  <Link className="usd-retail-back u-text-link" to={back}>К каталогу</Link>
  <article className={'usd-retail-product-layout'+(asset?'':' usd-retail-without-cover')}>
   {asset?<img key={asset} className="usd-retail-cover" src={getPublicMarketPhotoUrl(asset)}
    alt={item.title+(showingColorPhoto?' · '+matrix?.colors.get(color):'')} loading="eager" decoding="async"
    onError={()=>setFailedPhotos(old=>old.includes(asset)?old:[...old,asset])}/>:<p className="usd-retail-no-photo">{noPhoto}</p>}
   <div className="usd-retail-product-details">
    <div className="usd-retail-product-title"><p>{marketCategories[item.category]}{matrix&&asset&&!showingColorPhoto?([...media.values()].some(row=>row.photoAssetId)?' · Общее фото товара':' · Фото общее для всех цветов'):''}</p><h1>{item.title}</h1></div>
    {filters.point&&<p className="usd-retail-muted">Наличие: {pointName??'выбранная точка'} · <Link className="u-text-link" to={allPointsPath}>Все точки</Link></p>}
    <div className="usd-retail-price-row"><strong className="usd-retail-product-price">{!sku&&choices.some(row=>row.priceMinor!==minPrice)?'от ':''}{price(sku?.priceMinor??minPrice)}</strong>
     {sku&&canAdd&&<span className="usd-retail-muted">{matrix?`${left(sku)} шт. в наличии`:'В наличии'}</span>}</div>
    <form className="usd-retail-buy" aria-label="Выбор варианта" onSubmit={event=>{
     event.preventDefault();setFailure('');setFeedback('');
     if(!sku||!canAdd||pending)return;
     try{onAdd(marketCartAdd(cart,item,sku,1,colorPhoto??undefined));setFeedback('Товар добавлен в корзину.')}
     catch(e){setFailure(message(e,'Не удалось добавить товар.'))}
    }}>
     {matrix?<><VariantChoices title="Цвет" value={color}
      choices={[...matrix.colors].map(([value,label])=>{
       const rows=[...(matrix.rows.get(value)?.values()??[])],disabled=!rows.some(row=>left(row)>0);
       return {value,label,disabled,unavailable:disabled,swatchHex:media.get(value)?.swatchHex,...(disabled?{status:rows.some(row=>scopedStock(row)>0)?'В корзине':rows.some(row=>cartSkuAvailable(row)>0)&&filters.point?'Нет в выбранной точке':'Распродан'}:{})};
      })}
      onChange={next=>{
       const selected=matrix.rows.get(next)?.get(size);
       const keep=selected&&left(selected)>0;
       choose(next,keep?size:'');setFailedPhotos([]);clearFeedback();
       if(size&&!keep)setChoiceHint('Этот размер недоступен для выбранного цвета. Выберите размер.');
      }}/>
     <VariantChoices title="Размер" value={size}
      choices={[...matrix.sizes].map(([value,label])=>{
       if(!color)return {value,label,disabled:true,unavailable:!variants.some(row=>row.size&&marketVariantKey(row.size)===value&&left(row)>0)};
       const row=sizesForColor?.get(value),stock=row?left(row):0;
       return {value,label,disabled:!stock,unavailable:!stock,status:!row?'Нет в этом цвете':!scopedStock(row)?absentStock(row):!stock?'В корзине':undefined};
      })}
      onChange={value=>{choose(color,value);clearFeedback()}}/>
     {!color&&<p className="usd-retail-muted">{purchasable.length?'Выберите цвет, чтобы увидеть остатки по размерам.':
      variants.some(row=>scopedStock(row)>0)?'В корзине уже всё доступное количество.':filters.point?'Нет доступных вариантов в выбранной точке.':'Все варианты распроданы.'}</p>}
     </>:item.variants.length===1?<p className="usd-retail-single-variant"><span>Вариант</span><strong>{legacy?.variant}</strong></p>:
      <VariantChoices title="Вариант" value={legacy?.id??''} choices={variants.map(row=>({value:row.id,label:row.variant,
       disabled:!left(row),unavailable:!left(row),status:!scopedStock(row)?absentStock(row):!left(row)?'В корзине':undefined}))}
       onChange={next=>{setVariant(next);clearFeedback()}}/>}
     {choiceHint&&<p className="usd-retail-muted" role="status">{choiceHint}</p>}
     {sku&&!canAdd&&<p className="usd-retail-muted">{available===0?(filters.point?'Этого варианта нет в выбранной точке.':'Этого варианта сейчас нет в наличии.'):
      available>25&&previous>=25?'В корзине уже 25 единиц этого варианта.':'В корзине уже всё доступное количество этого варианта.'}</p>}
     {pending&&<p>Сначала проверьте статус резерва в <Link to="/market/cart" className="u-text-link">корзине</Link>.</p>}
     <button type="submit" className="usd-retail-cta" disabled={!canAdd||pending}>В корзину</button>
    </form>
    {failure&&<p className="usd-retail-feedback" role="alert">{failure}</p>}
    {feedback&&<p className="usd-retail-feedback" role="status">{feedback} <Link className="u-text-link" to="/market/cart">Открыть корзину</Link></p>}
    {sandbox&&account!==undefined&&<MarketProductPreorder key={account?.id??'guest'} product={id} variants={variants} account={account}/>}
    {item.description.trim()&&<div className="usd-retail-description"><h2>Описание</h2><p>{item.description}</p></div>}
   </div>
  </article>
 </section>;
}

function Basket({cart,onCart,account,go,foreignPending,commitDraft}:{cart:Cart;onCart:(cart:Cart)=>void;account?:User|null;go:(path:string)=>void;foreignPending:boolean;commitDraft:(next:Cart,before?:()=>void)=>boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[blocked,setBlocked]=useState(false);
 const [stopped,setStopped]=useState(false);
 const reserveInFlight=useRef(false);
 const [restored,setRestored]=useState('');
 const title=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(restored)title.current?.focus()},[restored]);
 const recover=account?.role==='PARTICIPANT'&&!foreignPending?<MarketCartDraft key={account.id} cart={cart} account={account}
  disabled={busy||stopped} commit={commitDraft} onRestored={setRestored}/>:null;
 const items=cart.lines.map(({skuId,quantity,color,size})=>({skuId,quantity,...(color&&size?{expectedColor:color,expectedSize:size}:{})}));
 const options=useMarketReceivingOptions(stopped?[]:items);
 if(!cart.lines.length)return <section className="usd-retail-basket usd-retail-empty" aria-label="Корзина">
  <h1>Корзина пуста</h1>
  {foreignPending&&<>
   <p role="status">Для проверки резерва войдите в тот аккаунт, в котором его оформляли.</p>
   <button type="button" className="usd-retail-cta" disabled>Проверить статус резерва</button>
  </>}
  {recover??<Link className="usd-retail-cta" to="/market">Выбрать мерч</Link>}
 </section>;
 const quantityTotal=cart.lines.reduce((sum,line)=>sum+line.quantity,0);
 const point=cart.point,total=cart.lines.reduce((sum,line)=>sum+line.priceMinor*line.quantity,0);
 const fresh=!options.failed&&!options.loading&&options.data?basketReceiving(options.data,cart.lines):undefined;
 const freshOptions=fresh?.options,prices=fresh?.priceBySku;
 const priceChanged=Boolean(prices&&cart.lines.some(line=>prices.get(line.skuId)!==line.priceMinor));
 const choice=cart.receiving,choiceId=choice?receivingOptionId(choice):'';
 const current=freshOptions?.find(option=>receivingOptionId(option)===choiceId);
 const sameQuote=choice?.delivery?.feeMinor===current?.delivery?.feeMinor&&choice?.delivery?.totalMinor===current?.delivery?.totalMinor;
 const selected=!blocked&&!priceChanged&&current&&sameQuote;
 const pending=Boolean(cart.requestKey),cannotEdit=busy||pending;
 const delivery=pending?choice?.delivery:selected?current.delivery:undefined;
 const pendingCourier=choice?.method==='COURIER'&&!choice.delivery&&selected;
 const wrongOwner=Boolean(pending&&account&&cart.requestOwner!==account.id);
 async function checkAvailability(){
  if(busy)return;
  setBusy(true);setError('');
  try{
   const state=await apiGet<{enabled:boolean;storefrontOpen:boolean}>('/market/status');
   if(state?.enabled===true&&state.storefrontOpen===true){setStopped(false);options.retry()}
   else setError('USD Market пока недоступен.');
  }catch{setError('Не удалось проверить доступность магазина.')}
  finally{setBusy(false)}
 }
 async function reserve(){
  const warehouseId=choice?.warehouseId??(pending?point?.id:undefined);
  if(stopped||!account||!warehouseId||wrongOwner||reserveInFlight.current||(!pending&&!selected))return;
  // Invalidate any duplicate draft before starting an ambiguous network operation.
  // Faults in this optional browser store must not change in-tab request replay.
  if(!pending&&account.role==='PARTICIPANT'&&((cart.draftExpiresAt??0)>Date.now()||readCartDraft(account.id))&&!forgetCartDraft(account.id)){
   setError('Не удалось убрать сохранённую копию корзины. Попробуйте ещё раз.');return;
  }
  reserveInFlight.current=true;setBusy(true);setError('');
  const requestKey=cart.requestKey??crypto.randomUUID();
  onCart({...cart,requestKey,requestOwner:account.id});
  try{
   // An uncertain response must retry the exact submitted quote, not the latest availability read.
   const quote=choice?.method==='COURIER'?choice.delivery:undefined;
   const order=await apiPost<Order>('/market/orders',{warehouseId,requestKey,quotedTotalMinor:total,
    items:quote?items.map((item,index)=>({...item,expectedPriceMinor:cart.lines[index].priceMinor})):items,
    ...(choice?{receivingMethod:choice.method,...(choice.stageId?{receivingStageId:choice.stageId}:{})}:{}),
    ...(quote?{receivingDestination:quote.destination,expectedReceivingTotalMinor:quote.totalMinor}:{}),
   });
   onCart(emptyCart());go('/market/orders/'+uid(order.id));
  }catch(e){
   setError(message(e,'Не удалось подтвердить резерв. Проверьте его статус повторно, чтобы не создать второй заказ.'));
   const response=e as {status?:number;requestPath?:string;responseBody?:{code?:string;statusCode?:number;message?:unknown}}|null;
   const rejectedFields=response?.responseBody?.message;
   const olderApi=Boolean(choice?.delivery&&response?.status===400&&response.requestPath==='/market/orders'&&
    response.responseBody?.statusCode===400&&Array.isArray(rejectedFields)&&rejectedFields.some(value=>
     value==='property receivingDestination should not exist'||value==='property expectedReceivingTotalMinor should not exist'));
   if(olderApi){
    // After rollback the old DTO can reject a replay before the receipt lookup.
    // Never strip a prior delivery choice or unlock a potentially held basket.
    setError(pending?'Эта версия магазина не может проверить резерв. Посмотрите «Мои заказы».' :
     'Версия магазина изменилась. Выберите способ получения заново.');
    if(!pending){onCart({...cart,receiving:undefined,requestKey:null,requestOwner:undefined});options.retry()}
   }else if(response?.responseBody?.code==='MARKET_RESERVATION_DISABLED'){
    if(response.requestPath==='/market/orders'&&response.status===404&&response.responseBody.statusCode===404){
     setStopped(true);setError('USD Market пока недоступен.');
     // Full disable happens before receipt lookup. It rejects this attempt,
     // but tells us nothing about an earlier one whose response was lost.
     if(!pending)onCart({...cart,requestKey:null,requestOwner:undefined});
    }
   }else if(response?.status===409&&response.responseBody?.code==='MARKET_DELIVERY_QUOTE_CHANGED'){
    onCart({...cart,receiving:undefined,requestKey:null,requestOwner:undefined});options.retry();
   }else if(response?.status===409&&response.responseBody?.code==='MARKET_RECEIVING_UNAVAILABLE'){
    setBlocked(true);options.retry();onCart({...cart,requestKey:null,requestOwner:undefined});
   }else if((response?.status===400||response?.status===409)&&response.responseBody?.statusCode===response.status){
    // These are definitive application rejections, not a possibly committed timeout.
    onCart({...cart,...(choice?.delivery?{receiving:undefined}:{}),requestKey:null,requestOwner:undefined});options.retry();
   }
  }finally{reserveInFlight.current=false;setBusy(false)}
 }
 return <section className="usd-retail-basket" aria-label="Корзина">
  <h1 ref={title} tabIndex={-1}>Корзина</h1>
  {restored&&<p role="status" className="usd-retail-muted">{restored}</p>}
  <div className="usd-retail-checkout">
   <div>
    <ul className="usd-retail-lines" aria-label="Товары в корзине">{cart.lines.map(line=>{
     const quantityCap=Math.min(line.available,25,250-quantityTotal+line.quantity);
     const changeQuantity=(quantity:number)=>{
      if(!cannotEdit&&quantity>=1&&(quantity<line.quantity||quantity<=quantityCap))onCart({...cart,lines:cart.lines.map(old=>old.skuId===line.skuId?{...old,quantity}:old)});
     };
     const label=line.title+' · '+line.variant;
     return <li className="usd-retail-line" key={line.skuId}>
     <div className="usd-retail-line-item">
      {typeof line.coverAssetId==='string'&&line.coverAssetId&&<Photo className="usd-retail-thumb"
       src={getPublicMarketPhotoUrl(line.coverAssetId)} alt="" fallback={<span aria-hidden/>}
       placeholderSrc={line.fallbackCoverAssetId?getPublicMarketPhotoUrl(line.fallbackCoverAssetId):undefined}/>}
      <div><h2>{line.title}</h2><p>{line.variant} · {price(line.priceMinor)} за шт.</p></div>
     </div>
     <div className="usd-retail-line-quantity" role="group" aria-label={'Количество: '+label}>
      <button type="button" aria-label={'Уменьшить количество: '+label} disabled={cannotEdit||line.quantity<=1}
       onClick={()=>changeQuantity(line.quantity-1)}>−</button>
      <output aria-label="Количество">{line.quantity}</output>
      <button type="button" aria-label={'Увеличить количество: '+label} disabled={cannotEdit||line.quantity>=quantityCap}
       onClick={()=>changeQuantity(line.quantity+1)}>+</button>
     </div>
     <div className="usd-retail-line-price">
      <strong>{price(line.priceMinor*line.quantity)}</strong>
      <button type="button" className="usd-retail-text-action" disabled={cannotEdit} onClick={()=>{
       const lines=cart.lines.filter(item=>item.skuId!==line.skuId);
       onCart(lines.length?{...cart,lines}:emptyCart());
      }}>Убрать</button>
     </div>
    </li>})}</ul>
    {!stopped&&<fieldset className="usd-retail-receiving" disabled={cannotEdit}>
     <legend>Способ получения</legend>
     {!pending&&!priceChanged&&(blocked||(choice&&freshOptions&&!selected))&&<p role="status">{
      current&&!sameQuote?'Стоимость доставки изменилась. Выберите направление заново.':
      'Выбранный способ недоступен. Товары остались в корзине. Выберите другой.'}</p>}
     {options.loading&&<p role="status">Проверяем доступные способы получения…</p>}
     {options.failed&&<PublicReadError retry={options.retry}>Не удалось проверить способы получения.</PublicReadError>}
     {freshOptions?.length===0&&<p>Пока нет доступного способа для всех товаров в корзине. Проверьте количество или вернитесь к каталогу.</p>}
     {freshOptions?.map(option=>{
      const id=receivingOptionId(option),method=marketMethod[option.method];
      const quote=option.delivery;
      return <label className={'usd-retail-method'+(quote?' usd-retail-method-priced':'')} key={id}>
       <input type="radio" name="market-receiving" checked={Boolean(selected)&&choiceId===id} disabled={priceChanged}
        aria-label={option.label?method+' · '+option.label:method} aria-describedby={quote?'usd-delivery-fee-'+quote.destination:undefined}
        onChange={()=>{onCart({...cart,receiving:option});setBlocked(false);setError('')}}/>
       <span><strong>{quote?option.label:method}</strong>{(quote||option.label)&&<small>{quote?method:option.label}</small>}</span>
       {quote&&<strong id={'usd-delivery-fee-'+quote.destination}>{price(quote.feeMinor)}</strong>}
      </label>;
     })}
    </fieldset>}
   </div>
   <div className="usd-retail-total">
    {delivery?<dl className="usd-retail-estimate" aria-live="polite">
     <div><dt>Товары</dt><dd>{price(total)}</dd></div>
     <div><dt>Тестовая доставка</dt><dd>{price(delivery.feeMinor)}</dd></div>
     <div className="usd-retail-total-amount"><dt>Итого в симуляции</dt><dd><strong>{price(delivery.totalMinor)}</strong></dd></div>
    </dl>:<p className="usd-retail-total-amount"><span>Товары</span><strong>{price(total)}</strong></p>}
    {pendingCourier&&!pending&&<p className="usd-retail-muted">Направление и стоимость доставки на следующем шаге.</p>}
    {priceChanged&&!pending&&<p role="status">Цена товаров изменилась. Обновите цены и выберите способ получения.</p>}
    {!stopped&&!priceChanged&&!pending&&(!pendingCourier||delivery)&&<p className="usd-retail-muted">Резерв без списания денег.</p>}
    {error&&<p className="usd-retail-feedback" role="alert">{error}</p>}
    {stopped&&!pending&&<p className="usd-retail-muted">Резерв не создан. Товары и способ получения остались в корзине.</p>}
    {pending&&!busy&&<p className="usd-retail-feedback" role="status">{wrongOwner?(cart.requestOwner?
     'Для проверки резерва войдите в тот аккаунт, в котором его оформляли. Товары остались в корзине.':
     'Это резерв из предыдущей версии магазина. Проверьте раздел «Мои заказы» в аккаунте, в котором его оформляли. Товары остались в корзине.'):
     'Статус резерва не подтверждён. Повторите проверку, прежде чем менять корзину.'}</p>}
    {priceChanged&&!cannotEdit&&prices&&<button type="button" className="usd-retail-text-action" onClick={()=>{
     onCart({...cart,receiving:undefined,lines:cart.lines.map(line=>({...line,priceMinor:prices.get(line.skuId)??line.priceMinor}))});
     setError('');setBlocked(false);
    }}>Обновить цены</button>}
    {stopped?<button type="button" className="usd-retail-cta" disabled={busy} onClick={()=>void checkAvailability()}>
     {busy?'Проверяем доступность…':'Проверить доступность'}</button>:
     account===undefined?<button type="button" className="usd-retail-cta" disabled aria-busy="true">Проверяем вход…</button>:
     account?<button type="button" className="usd-retail-cta" disabled={busy||wrongOwner||(!pending&&!selected)} onClick={()=>void reserve()}>
     {busy?'Проверяем резерв…':pending?'Проверить статус резерва':delivery?'Подтвердить сумму и зарезервировать':'Оформить тестовый резерв'}</button>:
     <Link className="usd-retail-cta" to="/login?next=%2Fmarket%2Fcart">Войти для оформления</Link>}
    {recover}
    <button type="button" className="usd-retail-text-action" disabled={cannotEdit} onClick={()=>{setRestored('');onCart(emptyCart())}}>Очистить корзину</button>
   </div>
  </div>
 </section>;
}

function OrderHistory({account,id,path,sandbox,paused,eventPickupProof=false}:{account?:User|null;id?:string;path:string;sandbox?:boolean;paused?:boolean;eventPickupProof?:boolean}){
 const query=new URLSearchParams(path.split('?')[1]??'');
 const page=marketOrderPage(query.get('page')),preorderView=!id&&sandbox&&query.get('view')==='preorders';
 const history=usePublicResource<Orders>(account&&!id&&!preorderView?shopUrl('/market/orders/me',{page:String(page)}):'');
 const detail=usePublicResource<Order>(account&&id?'/market/orders/me/'+uid(id):'');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState(false);
 const [updated,setUpdated]=useState<Order|null>(null),[checkingCheckout,setCheckingCheckout]=useState(false);
 if(!account)return <EmptyState title="Мои заказы" action={<Button to={'/login?next='+encodeURIComponent(id?'/market/orders/'+uid(id):'/market/orders')}>Войти в USD</Button>}>Войдите в аккаунт, с которого оформляли заказ.</EmptyState>;
 const data=id?detail:history;
 if(data.loading&&!data.data)return <Loading/>;
 if(data.failed&&!data.data)return <PublicReadError retry={data.retry}>Не удалось загрузить тестовый заказ.</PublicReadError>;
 if(history.data?.enabled===false)return <MarketUnavailable/>;
 const order=updated??detail.data;
 const waiting=checkingCheckout&&order?.state==='HELD';
 async function cancel(value:Order){
  if(busy||waiting)return;
  setBusy(true);setError('');
  try{setUpdated(await apiPatch<Order>('/market/orders/me/'+uid(value.id)+'/cancel',{}));setConfirm(false)}
  catch(e){setError(message(e,'Не удалось отменить резерв.'))}
  finally{setBusy(false)}
 }
 if(id&&order)return <section className="p-section usd-market-order" aria-label="Тестовый заказ">
  <Link className="u-back" to={marketOrderListPath(query.get('fromPage'))}>К моим заказам</Link>
  <div className="u-panel usd-market-card"><h2>Тестовый заказ №{order.id.slice(0,8)}</h2>
   <p role="status">{waiting?'Статус заказа уточняется':order.paidCancellation?'Отменён до отгрузки':order.deliveredAt?'Тестовый заказ доставлен':order.issuedAt?'Тестовый заказ выдан':order.lines.some(line=>(line.issuedQuantity??0)>0)?'Тестовый заказ выдан частично':orderState[order.state]}</p>
   {!order.testPayment&&(!sandbox||paused||order.state!=='HELD')&&<p>
    {order.receivingMethod==='PICKUP'?'Самовывоз':'Склад'} · {order.warehouse.name}
   </p>}
   {order.state==='HELD'&&!waiting&&<p>Резерв до {marketTime(order.expiresAt)} по времени устройства.</p>}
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
   {!waiting&&<p>{order.paidCancellation?'Тестовая оплата отменена полностью: '+price(order.paidCancellation.totalMinor)+'. Реальные деньги не списывались.':order.state==='TEST_PAID'?'Списаний не было. Только тестовые операции.':'Оплата не принималась.'}</p>}
   {detail.failed&&<PublicReadError retry={detail.retry} stale>Не удалось обновить заказ.</PublicReadError>}
  </div>
  {(sandbox||waiting)&&['HELD','TEST_PAID','EXPIRED','CANCELLED'].includes(order.state)&&<MarketSandboxCheckout allowNewActions={!!sandbox&&!paused} key={order.id} order={order} onCheckingChange={setCheckingCheckout} onApproved={()=>{setUpdated(null);detail.retry()}}/>}
  {order.state==='HELD'&&!waiting&&<div className="usd-market-cancel">
   {error&&<p role="alert">{error}</p>}
   <div className="u-actions">{confirm?<><span>Отменить резерв?</span>
    <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>void cancel(order)}>Подтвердить отмену</button>
    <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setConfirm(false)}>Оставить резерв</button></>:
    <button type="button" className="usd-retail-text-action" onClick={()=>setConfirm(true)}>Отменить резерв</button>}
   </div>
  </div>}
  {sandbox&&order.state==='TEST_PAID'&&<MarketShipmentTrack key={'shipment-'+order.id} id={order.id} onRefresh={()=>{setUpdated(null);detail.retry()}}/>}
  {sandbox&&order.state==='TEST_PAID'&&<MarketPickupCode key={order.id} id={order.id} eventPilot={eventPickupProof&&(order.receivingMethod??order.testPayment?.method)==='EVENT'}/>}
  {sandbox&&order.state==='TEST_PAID'&&(order.deliveredAt||order.issuedAt||order.lines.some(line=>(line.issuedQuantity??0)>0))&&<MarketReturnRequest key={'return-'+order.id} orderId={order.id}/>}
 </section>;
 return <section className="p-section" aria-label="Мои заказы">
  {sandbox&&<nav className="u-actions" aria-label="История покупок и предзаказов">
   <Link className={preorderView?'u-btn u-quiet':'u-btn u-primary'} aria-current={!preorderView?'page':undefined} to="/market/orders">Заказы</Link>
   <Link className={preorderView?'u-btn u-primary':'u-btn u-quiet'} aria-current={preorderView?'page':undefined} to="/market/orders?view=preorders">Предзаказы</Link>
  </nav>}
  {preorderView?<MarketMyPreorders/>:<><h2>Мои заказы</h2>
  {!history.data?.items.length&&<div className="p-empty"><p>У вас пока нет заказов.</p>
   {!paused&&<Button to="/market">К каталогу</Button>}
  </div>}
  <ul className="usd-market-lines">{history.data?.items.map(order=><li className="u-panel" key={order.id}>
   <div><strong>№{order.id.slice(0,8)}</strong><p>{order.paidCancellation?'Отменён до отгрузки':order.deliveredAt?'Тестовый заказ доставлен':order.issuedAt?'Тестовый заказ выдан':order.lines.some(line=>(line.issuedQuantity??0)>0)?'Тестовый заказ выдан частично':orderState[order.state]} · {marketTime(order.createdAt)}</p>
    {order.testPayment&&<small>{marketMethod[order.testPayment.method]} · {order.testPayment.locationLabel}</small>}</div>
   <strong>{order.testPayment?'Итого в симуляции: ':'Товары: '}{price(order.testPayment?.totalMinor??order.totalMinor)}</strong><Link className="u-btn u-quiet" to={marketOrderDetailPath(order.id,page)}>Открыть заказ</Link>
  </li>)}</ul>
  {(page>0||history.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы заказов">
   {page>0&&<Link className="u-btn u-quiet" to={shopUrl('/market/orders',{page:page===1?null:String(page-1)})}>Назад</Link>}
   {history.data?.hasMore&&<Link className="u-btn u-quiet" to={shopUrl('/market/orders',{page:String(page+1)})}>Дальше</Link>}
  </nav>}
  </>}
 </section>;
}

function MarketPaused({retry}:{retry?:()=>void}){return <EmptyState title="Витрина USD Market временно закрыта"
  action={<div className="u-actions">
   <Button to="/market/orders">Мои заказы</Button>
   {retry&&<button type="button" className="u-btn u-quiet" onClick={retry}>Проверить снова</button>}
  </div>}>Новые заказы и оплата недоступны. История заказов сохранена.</EmptyState>}

// Checkout always checks first. On Back after a known closure, a fresh check
// must also precede the catalog or product read. Never remount a product twice.
function StorefrontEntry({frame,children,onMode}:{frame:(body:ReactNode,mode?:StorefrontMode)=>ReactNode;children?:ReactNode;onMode:(mode:StorefrontMode)=>void}){
 const status=useMarketStatus();
 const mode=!status.data?.enabled?'disabled':status.data.storefrontOpen?'open':'paused';
 useEffect(()=>{
  if(!status.loading&&!status.failed)onMode(mode);
 },[status.loading,status.failed,mode,onMode]);
 if(status.loading)return frame(children?<div className="usd-market">
  <Pilot quiet/><section className="usd-retail-basket" aria-label="Проверяем доступность магазина" aria-busy="true"><h1>Корзина</h1></section>
 </div>:<Loading/>);
 if(status.failed)return frame(<PublicReadError retry={status.retry}>Не удалось проверить доступность магазина.</PublicReadError>);
 if(mode==='disabled')return frame(<MarketUnavailable retry={status.retry}/>,'disabled');
 if(mode==='paused')return frame(<MarketPaused retry={status.retry}/>,'paused');
 return children?frame(children,'open'):frame(<Loading/>);
}

export default function PublicMarket({path,go,account,enabled,sandbox,copy,paused,eventPickupProof=false}:{path:string;go:(path:string)=>void;account:User|null|undefined;enabled?:boolean;sandbox?:boolean;copy?:StorefrontCopy;paused?:boolean;eventPickupProof?:boolean}){
 const catalogPosition=useRef<CatalogPosition|null>(null);
 useEffect(()=>{
  const saved=catalogPosition.current;
  if(saved&&path!==saved.detail&&path!==saved.catalog)catalogPosition.current=null;
 },[path]);
 const [tabCart,setCart]=useState(readCart);
 const buyer=account?.id;
 const cart=useMemo(()=>cartForBuyer(tabCart,buyer),[tabCart,buyer]);
 const foreignPending=Boolean(tabCart.savedFor&&tabCart.savedFor!==buyer&&tabCart.requestKey);
 const live=useRef({buyer,cart,foreignPending});
 live.current={buyer,cart,foreignPending};
 const write=(next:Cart)=>{
  live.current={buyer,cart:next,foreignPending:false};
  setCart(next);writeCart(next);
 };
 const updateCart=(next:Cart)=>{
  if(foreignPending||live.current.buyer!==buyer)return;
  // Keep the old unowned guest/login path; new signed-in edits are account scoped.
  // Never overwrite another buyer's uncertain attempt in this tab.
  if(cart.savedFor===buyer&&!cart.requestKey)forgetDraftAfterEdit(cart);
  // An old/cart-before-login record stays compatible with the legacy flow.
  const scoped=buyer&&account?.role==='PARTICIPANT'&&next.lines.length&&
   (cart.savedFor===buyer||next.lines.every(line=>line.productId));
  write(scoped?{...next,savedFor:buyer}:next);
 };
 const commitDraft=(next:Cart,before?:()=>void)=>{
  if(!buyer||account?.role!=='PARTICIPANT'||live.current.buyer!==buyer||live.current.cart!==cart||
   live.current.foreignPending||cart.requestKey||next.savedFor!==buyer)return false;
  before?.();write(next);return true;
 };
 const route=path.split('?')[0],parts=route.split('/').filter(Boolean),product=parts[1]==='product'?parts[2]:undefined;
 // The browser history menu can jump between two visits to the same URL.
 // The router sees no path change; remount just the product to fetch fresh stock.
 const [visit,setVisit]=useState(0);
 useEffect(()=>{
  if(!product)return;
  const revisit=()=>{if(location.pathname+location.search===path)setVisit(n=>n+1)};
  window.addEventListener('popstate',revisit);
  return ()=>window.removeEventListener('popstate',revisit);
 },[path,product]);
 const desk=usePublicResource<{enabled:boolean}>(account&&enabled&&sandbox?'/market/sandbox/desk':'');
 // The last live decision outlives checkout. Do not lose it when the buyer
 // navigates through an order, a saved product and the catalog in one document.
 const [lastMode,setLastMode]=useState<StorefrontMode>('open');
 const storefrontPaused=paused===true||(parts[1]==='orders'&&lastMode==='paused');
 const count=cart.lines.reduce((sum,line)=>sum+line.quantity,0);
 const section=parts[1]==='cart'?'cart':parts[1]==='orders'?'orders':parts[1]==='desk'?'desk':'catalog';
 // Direct entry and reload already have a fresh verdict from MarketPage.
 const [directCart,setDirectCart]=useState(section==='cart');
 useEffect(()=>{if(section!=='cart')setDirectCart(false)},[section]);
 const headerMode:StorefrontMode=!enabled?'disabled':paused?'paused':lastMode;
 const frame=(body:ReactNode,mode=headerMode)=><>
  <MarketStorefrontHeader path={path} section={section} mode={mode} count={count} canIssue={desk.data?.enabled===true} canManage={account?.role==='ADMIN'}/>
  <main className="u-container usd-market-content" id="public-content" tabIndex={-1}>{body}</main>
  <MarketStorefrontFooter/>
 </>;
 if(!enabled)return frame(<MarketUnavailable/>);
 if(storefrontPaused&&!['desk','orders'].includes(parts[1]))return frame(<MarketPaused/>);
 if(section!=='cart'&&(lastMode==='disabled'||(section==='catalog'&&lastMode==='paused'))){
  return <StorefrontEntry key={path} frame={frame} onMode={setLastMode}/>;
 }
 if(account===undefined&&(section==='orders'||section==='desk'))return frame(<Loading/>);
 const body=<div className="usd-market">
  {storefrontPaused?<p role="status" className="usd-market-notice">Витрина закрыта. Новые заказы и оплата недоступны.</p>:<Pilot sandbox={sandbox} quiet={Boolean(product)||parts[1]==='cart'}/>}
  {parts[1]==='desk'?(!sandbox?<EmptyState title="Тестовая выдача не открыта"/>:
   !account?<EmptyState title="Войдите как сотрудник выдачи" action={<Button to="/login?next=%2Fmarket%2Fdesk">Войти в USD</Button>}/>:
   desk.loading&&!desk.data?<Loading/>:desk.failed?<PublicReadError retry={desk.retry}>Не удалось проверить доступ к выдаче.</PublicReadError>:
   desk.data?.enabled?<MarketPickupDesk key={account.id} onIssued={desk.retry} operator eventProof={eventPickupProof}/>:
   <EmptyState title="Доступ к выдаче не назначен">Попросите администратора назначить вашу точку.</EmptyState>):
   product?<ProductView key={JSON.stringify([path,visit])} id={product} path={path} cart={cart} onAdd={updateCart} account={account} sandbox={sandbox} foreignPending={foreignPending}/>:
   parts[1]==='cart'?(account===undefined&&tabCart.savedFor
    ?<section className="usd-retail-basket" aria-label="Корзина" aria-busy="true">
     <h1>Корзина</h1><p role="status">Восстанавливаем корзину…</p>
    </section>
    :<Basket key={buyer??'guest'} cart={cart} onCart={updateCart} account={account} go={go} foreignPending={foreignPending} commitDraft={commitDraft}/>):
   parts[1]==='orders'?<OrderHistory key={JSON.stringify([parts[2],account?.id])} id={parts[2]} path={path} account={account} sandbox={sandbox} paused={storefrontPaused} eventPickupProof={eventPickupProof}/>:
   <Products path={path} go={go} copy={copy} position={catalogPosition}/>}
 </div>;
 return section==='cart'&&!directCart?<StorefrontEntry key="cart" frame={frame} onMode={setLastMode}>{body}</StorefrontEntry>:frame(body);
}
