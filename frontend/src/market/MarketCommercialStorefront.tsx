import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {User} from '../api';
import {Button,EmptyState,Link,Photo,PublicReadError} from '../public/PremiumUI';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {PageSkeleton} from '../ui/PageSkeleton';
import {Products,ProductView,type CatalogPosition,type StorefrontCopy} from './PublicMarket';
import MarketStorefrontHeader,{MarketStorefrontFooter} from './MarketStorefrontHeader';
import {MarketCommercialCheckout,MarketCommercialOrderPayment} from './MarketCommercialCheckout';
import {commercialApi,failureText,orderTotal,readPending,type CommercialOrder} from './market-commercial-checkout-client';
import {adoptCommercialGuest,clearCommercialGuest,commercialReceiving,guestCommercialCart,readCommercialCart,refreshCommercialLines,writeCommercialCart,type CommercialReceiving} from './market-commercial-cart';
import {emptyCart,marketTime,price,type Cart,type CartLine} from './market-model';
import {marketOrderDetailPath,marketOrderListPath,marketOrderPage} from './market-order-path';
import './market-commercial-storefront.css';

const apiRoot='/market/commercial' as const;
const photo=(key:string)=>getPublicMediaApiBase()+'/media/public-file/SITE_ASSET/'+encodeURIComponent(key);
const loading=()=> <PageSkeleton layout="cards" label="Загружаем USD Market"/>;
const login=(target:string)=>'/login?next='+encodeURIComponent(target);
const statusLabel:Record<CommercialOrder['paymentStatus'],string>={NOT_STARTED:'Ожидает оплаты',PREPARED:'Оплата подготовлена',CHECKING:'Проверяем оплату',FUNDS_CONFIRMED:'Оплата подтверждена',REVIEW:'Требуется проверка',CANCELLED:'Отменён',EXPIRED:'Резерв истёк',REFUNDED:'Возврат завершён'};
const physicalLabels:Record<string,string>={READY_FOR_PICKUP:'Готов к получению',PACKED:'Заказ собран',ISSUED:'Заказ выдан',PARTIAL:'Выдан частично',REVIEW:'Выдача требует проверки'};
function statusText(order:CommercialOrder){return order.refundStatus==='REFUNDED'?'Возврат завершён':order.refundStatus==='PARTIAL'?'Частичный возврат':order.refundStatus==='CHECKING'?'Проверяем возврат':order.refundStatus==='REVIEW'?'Возврат требует проверки':order.paymentStatus==='FUNDS_CONFIRMED'&&physicalLabels[order.fulfillmentStatus]?physicalLabels[order.fulfillmentStatus]:statusLabel[order.paymentStatus];}
function useRead<T>(scope:string,loader:()=>Promise<T>){
 const [revision,setRevision]=useState(0),[snapshot,setSnapshot]=useState<{scope:string;revision:number;data?:T;error?:string}|null>(null);
 const ref=useRef(loader);ref.current=loader;
 useEffect(()=>{if(!scope)return;let active=true;setSnapshot({scope,revision});const task=ref.current;
  task().then(data=>{if(active)setSnapshot({scope,revision,data});},e=>{if(active)setSnapshot({scope,revision,error:failureText(e)});});return()=>{active=false;};
 },[scope,revision]);
 const current=snapshot?.scope===scope&&snapshot.revision===revision?snapshot:null;
 return {data:current?.data,error:current?.error,loading:Boolean(scope)&&(!current||!current.data&&!current.error),retry:()=>setRevision(n=>n+1)};
}
function CommercialHistory({account,id,path,open}:{account:User|null|undefined;id?:string;path:string;open:boolean}){
 const query=new URLSearchParams(path.split('?')[1]??''),page=marketOrderPage(query.get('page'));
 const list=useRead(account&&!id?JSON.stringify([account.id,page]):'',()=>commercialApi.orderList(page));
 const detail=useRead(account&&id?JSON.stringify([account.id,id]):'',()=>commercialApi.order(id!));
 const [updated,setUpdated]=useState<CommercialOrder|null>(null);
 useEffect(()=>{setUpdated(null)},[id,account?.id,detail.data]);
 if(account===undefined)return loading();
 if(!account)return <EmptyState title="Мои заказы" action={<Button to={login(path)}>Войти в USD</Button>}>Войдите, чтобы просмотреть свои заказы.</EmptyState>;
 const current=id?detail:list;
 if(current.loading)return loading();
 if(current.error)return <PublicReadError retry={current.retry}>{current.error}</PublicReadError>;
 if(id){const order=updated??detail.data;if(!order)return null;
  return <section className="usd-retail-basket usd-commercial-order-detail" aria-label="Заказ"><Link className="usd-retail-back u-text-link" to={marketOrderListPath(query.get('fromPage'))}>Мои заказы</Link>
   <div className="usd-commercial-order-head"><div><h1>Заказ №{order.id.slice(0,8)}</h1><p className="usd-retail-muted">{marketTime(order.createdAt)}</p></div><button type="button" className="usd-retail-text-action" onClick={detail.retry}>Обновить</button></div>
   <div className="usd-retail-checkout"><ul className="usd-retail-lines" aria-label="Товары заказа">{order.lines.map(line=><li className="usd-commercial-order-line" key={line.id}>
    <div className="usd-retail-line-item">{line.photoAssetId&&<Photo className="usd-retail-thumb" src={photo(line.photoAssetId)} alt="" fallback={<span aria-hidden/>}/>}
     <div><h2>{line.title}</h2><p>{line.variant} · {line.quantity} шт.</p></div></div><strong>{price(line.subtotalMinor)}</strong>
   </li>)}</ul>
   <MarketCommercialOrderPayment buyerId={account.id} orderId={order.id} order={order} salesOpen={open} onOrder={setUpdated}/></div>
  </section>;
 }
 return <section className="p-section usd-commercial-history" aria-label="Мои заказы"><h1>Мои заказы</h1>{!list.data?.items.length?<EmptyState title="У вас пока нет заказов" action={open?<Button to="/market">К каталогу</Button>:undefined}/>:<ul className="usd-commercial-history-list">{list.data.items.map(order=><li key={order.id}><Link to={marketOrderDetailPath(order.id,page)} className="usd-commercial-history-link"><div><strong>Заказ №{order.id.slice(0,8)}</strong><small>{marketTime(order.createdAt)} · {order.locationLabel}</small><span className="usd-commercial-history-state">{statusText(order)}</span>{order.refundStatus==='PARTIAL'&&order.refundedMinor!=null&&<small>Возвращено {price(order.refundedMinor)}</small>}</div><div className="usd-commercial-history-amount"><strong>{price(order.totalMinor)}</strong><small>{order.lines.reduce((sum,l)=>sum+l.quantity,0)} ед.</small><span>Открыть →</span></div></Link></li>)}</ul>}
  {(page>0||list.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы заказов">{page>0&&<Link className="u-btn u-quiet" to={marketOrderListPath(String(page-1))}>Назад</Link>}{list.data?.hasMore&&<Link className="u-btn u-quiet" to={marketOrderListPath(String(page+1))}>Дальше</Link>}</nav>}
 </section>;
}
function BasketLines({cart,locked,onCart}:{cart:Cart;locked:boolean;onCart:(next:Cart)=>void}){
 const quantityTotal=cart.lines.reduce((sum,line)=>sum+line.quantity,0);
 return <ul className="usd-retail-lines" aria-label="Товары в корзине">{cart.lines.map(line=>{
  const cap=Math.min(line.available,25,250-quantityTotal+line.quantity),label=line.title+' · '+line.variant;
  const change=(quantity:number)=>{if(!locked&&quantity>=1&&(quantity<line.quantity||quantity<=cap))onCart({...cart,lines:cart.lines.map(old=>old.skuId===line.skuId?{...old,quantity}:old)});};
  return <li className="usd-retail-line" key={line.skuId}>
   <div className="usd-retail-line-item">{line.coverAssetId&&<Photo className="usd-retail-thumb" src={photo(line.coverAssetId)} alt="" fallback={<span aria-hidden/>} placeholderSrc={line.fallbackCoverAssetId?photo(line.fallbackCoverAssetId):undefined}/>}<div><h2>{line.title}</h2><p>{line.variant} · {price(line.priceMinor)} за шт.</p>{line.quantity>line.available&&<p role="status" className="usd-commercial-stock-warning">В наличии {line.available} шт.</p>}</div></div>
   <div className="usd-retail-line-quantity" role="group" aria-label={'Количество: '+label}><button type="button" aria-label={'Уменьшить количество: '+label} disabled={locked||line.quantity<=1} onClick={()=>change(line.quantity-1)}>−</button><output aria-label="Количество">{line.quantity}</output><button type="button" aria-label={'Увеличить количество: '+label} disabled={locked||line.quantity>=cap} onClick={()=>change(line.quantity+1)}>+</button></div>
   <div className="usd-retail-line-price"><strong>{price(line.priceMinor*line.quantity)}</strong><button type="button" className="usd-retail-text-action" disabled={locked} onClick={()=>onCart({...cart,lines:cart.lines.filter(row=>row.skuId!==line.skuId)})}>Убрать</button></div>
  </li>;
 })}</ul>;
}
type BasketProps={account:User|null|undefined;cart:Cart;open:boolean;pending:boolean;onPendingChange:(pending:boolean)=>void;onCart:(next:Cart)=>boolean;onOrder:(id:string)=>void;go:(path:string)=>void;storageError:string;otherGuest:boolean;onGuestAdopt:()=>void};
function CommercialBasket({account,cart,open,pending,onPendingChange,onCart,onOrder,go,storageError,otherGuest,onGuestAdopt}:BasketProps){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const source=JSON.stringify(cart.lines.map(l=>[l.skuId,l.quantity,l.priceMinor,l.color,l.size]));
 const ownedPending=Boolean(account&&(pending||readPending(account.id)));
 // Keep the mounted checkout instance and its source warehouse stable while its
 // own accepted reserve is in flight. On reload a pending request needs no new receiving read.
 const initialPending=useRef(ownedPending),retainedReceiving=useRef<CommercialReceiving|null>(null);
 const receiving=useRead<CommercialReceiving>(account&&open&&cart.lines.length&&(!initialPending.current||!ownedPending)?account.id+source:'',()=>commercialReceiving(cart.lines));
 if(receiving.data)retainedReceiving.current=receiving.data;
 const pendingReceiving=receiving.data??retainedReceiving.current;
 const locked=ownedPending||busy||!open||account===undefined;
 async function refresh(){if(locked||!cart.lines.length)return;setBusy(true);setError('');setNotice('');try{
  const lines=await refreshCommercialLines(cart.lines);if(!onCart({...cart,lines}))return;
  if(lines.some((l,i)=>l.priceMinor!==cart.lines[i].priceMinor))setNotice('Цены обновлены. Проверьте стоимость перед оформлением.');
  else setNotice('Данные корзины обновлены.');receiving.retry();
 }catch(e){setError(e instanceof Error&&e.message?e.message:'Не удалось обновить корзину.');}finally{setBusy(false);}}
 async function importGuest(){if(locked||!account)return;setBusy(true);setError('');try{
  const guest=await refreshCommercialLines(guestCommercialCart().lines),lines=[...cart.lines];
  for(const item of guest){const prior=lines.find(l=>l.skuId===item.skuId);const n=(prior?.quantity??0)+item.quantity;
   if(n>25||n>item.available||prior&&(prior.priceMinor!==item.priceMinor||prior.color!==item.color||prior.size!==item.size))throw new Error('В гостевой корзине есть недоступные товары или изменившиеся цены. Сначала проверьте корзину.');
   if(prior)lines.splice(lines.indexOf(prior),1,{...item,quantity:n});else lines.push(item);
  }
  if(!onCart({...cart,lines}))return;
  clearCommercialGuest();onGuestAdopt();setNotice('Товары из гостевой корзины добавлены.');
 }catch(e){setError(e instanceof Error?e.message:'Не удалось объединить корзины.');}finally{setBusy(false);}}
 if(!cart.lines.length&&!ownedPending)return <section className="usd-retail-basket usd-retail-empty" aria-label="Корзина"><h1>Корзина пуста</h1>{storageError&&<p role="alert">{storageError}</p>}{otherGuest&&account&&<button type="button" className="usd-retail-cta" disabled={locked} onClick={()=>void importGuest()}>Добавить товары гостевой корзины</button>}<Link className="usd-retail-cta" to="/market">Выбрать мерч</Link></section>;
 return <section className="usd-retail-basket" aria-label="Корзина"><h1>Корзина</h1>{storageError&&<p role="alert" className="usd-retail-feedback">{storageError}</p>}{error&&<p role="alert" className="usd-retail-feedback">{error}</p>}{notice&&<p role="status" className="usd-retail-muted">{notice}</p>}
  <div className="usd-retail-checkout"><div>{cart.lines.length>0&&<BasketLines cart={cart} locked={locked} onCart={onCart}/>}<div className="usd-commercial-basket-actions">{!ownedPending&&cart.lines.length>0&&<><button type="button" className="usd-retail-text-action" disabled={locked} onClick={()=>void refresh()}>{busy?'Проверяем…':'Обновить корзину'}</button><button type="button" className="usd-retail-text-action" disabled={locked} onClick={()=>onCart(emptyCart())}>Очистить корзину</button></>}{otherGuest&&account&&!ownedPending&&<button type="button" className="usd-retail-text-action" disabled={locked} onClick={()=>void importGuest()}>Добавить товары гостевой корзины</button>}</div></div>
  <div className="usd-commercial-basket-checkout">{!open?<EmptyState title={ownedPending?'Оформление требует проверки':'Магазин временно закрыт'} action={<Button to="/market/orders">Мои заказы</Button>}>{ownedPending?'Запрос сохранён. История доступна; проверить этот же запрос можно после открытия магазина.':'Новые заказы недоступны.'}</EmptyState>:
  account===undefined?<p role="status">Проверяем вход…</p>:!account?<div className="usd-retail-total"><p className="usd-retail-total-amount"><span>Стоимость товаров</span><strong>{price(orderTotal(cart.lines))}</strong></p><Link className="usd-retail-cta" to={login('/market/cart')}>Войти для оформления</Link></div>:
  ownedPending?<MarketCommercialCheckout buyerId={account.id} items={cart.lines} localOptions={pendingReceiving?.localOptions??[]} deliveryWarehouseId={pendingReceiving?.deliveryWarehouses[0]?.warehouseId??null} onPendingChange={onPendingChange} onOrder={onOrder} onOrders={()=>go('/market/orders')}/>:
  receiving.loading?<p role="status">Проверяем способы получения…</p>:receiving.error?<PublicReadError retry={receiving.retry}>{receiving.error} <button type="button" className="usd-retail-text-action" disabled={locked} onClick={()=>void refresh()}>Обновить корзину</button></PublicReadError>:
  receiving.data?<MarketCommercialCheckout buyerId={account.id} items={cart.lines} localOptions={receiving.data.localOptions} deliveryWarehouseId={receiving.data.deliveryWarehouses[0]?.warehouseId??null} onOrder={onOrder} onRefreshCart={()=>void refresh()} onOrders={()=>go('/market/orders')} onPendingChange={onPendingChange}/>:null}
  </div></div>
 </section>;
}
type StorefrontProps={path:string;go:(path:string)=>void;account:User|null|undefined;open:boolean;failed:boolean;retry:()=>void;copy?:StorefrontCopy};
export default function MarketCommercialStorefront(props:StorefrontProps){return <CommercialSession key={props.account===undefined?'restoring':props.account?.id??'guest'} {...props}/>;}
function CommercialSession({path,go,account,open,failed,retry,copy}:StorefrontProps){
 const buyer=account?.id,initial=useMemo(()=>readCommercialCart(buyer),[buyer]);
 const [cart,setCart]=useState(initial.cart),[otherGuest,setOtherGuest]=useState(initial.otherGuest),[storageError,setStorageError]=useState(''),[pending,setPending]=useState(()=>Boolean(buyer&&readPending(buyer)));
 const latest=useRef({buyer,cart});latest.current={buyer,cart};
 useEffect(()=>{if(buyer&&initial.borrowedGuest&&!adoptCommercialGuest(buyer,initial.cart))setStorageError('Не удалось сохранить корзину в аккаунте этого сеанса.');},[buyer,initial]);
 const currentPending=Boolean(buyer&&(pending||readPending(buyer)));
 const write=(next:Cart,force=false)=>{
  if(latest.current.buyer!==buyer||!force&&(currentPending||buyer&&readPending(buyer)||!open))return false;
  const scoped={...emptyCart(),lines:next.lines,...(buyer?{savedFor:buyer}:{})};
  if(!writeCommercialCart(buyer,scoped)){setStorageError('Не удалось сохранить изменения корзины. Проверьте настройки хранения данных.');return false;}
  setStorageError('');setCart(scoped);return true;
 };
 const onOrder=(id:string)=>{if(latest.current.buyer!==buyer)return;write(emptyCart(),true);if(buyer&&initial.borrowedGuest)clearCommercialGuest();setPending(false);go(marketOrderDetailPath(id));};
 const route=path.split('?')[0],parts=route.split('/').filter(Boolean),section=parts[1]==='cart'?'cart':parts[1]==='orders'?'orders':parts[1]==='desk'?'desk':'catalog';
 const catalogPosition=useRef<CatalogPosition|null>(null);
 useEffect(()=>{const saved=catalogPosition.current;if(saved&&path!==saved.detail&&path!==saved.catalog)catalogPosition.current=null;},[path]);
 const count=cart.lines.reduce((s,l)=>s+l.quantity,0),frame=(body:ReactNode)=><><MarketStorefrontHeader path={path} section={section} mode={open?'open':'paused'} count={count} canIssue={false} canManage={account?.role==='ADMIN'}/><main className="u-container usd-market-content" id="public-content" tabIndex={-1}>{body}</main><MarketStorefrontFooter/></>;
 if(section==='orders')return frame(<div className="usd-market">{!open&&<p role="status" className="usd-retail-muted">Магазин временно закрыт. История и проверка существующих заказов доступны.</p>}<CommercialHistory key={`${buyer}:${path}`} account={account} id={parts[2]} path={path} open={open}/></div>);
 if(section==='cart'&&currentPending)return frame(<div className="usd-market"><CommercialBasket account={account} cart={cart} open={open} pending={currentPending} onPendingChange={setPending} onCart={write} onOrder={onOrder} go={go} storageError={storageError} otherGuest={otherGuest} onGuestAdopt={()=>setOtherGuest(false)}/></div>);
 if(!open)return frame(<EmptyState title={failed?'Не удалось проверить магазин':'Витрина USD Market временно закрыта'} action={<div className="u-actions"><Button to="/market/orders">Мои заказы</Button><button type="button" className="u-btn u-quiet" onClick={retry}>Проверить снова</button></div>}>Новые заказы недоступны. История заказов сохранена.</EmptyState>);
 if(section==='desk')return frame(<EmptyState title="Выдача заказа" action={<Button to="/market/orders">Мои заказы</Button>}>Заказы выдаются сотрудниками магазина.</EmptyState>);
 return frame(<div className="usd-market">{section==='cart'?<CommercialBasket account={account} cart={cart} open={open} pending={currentPending} onPendingChange={setPending} onCart={write} onOrder={onOrder} go={go} storageError={storageError} otherGuest={otherGuest} onGuestAdopt={()=>setOtherGuest(false)}/>:parts[1]==='product'&&parts[2]?<><ProductView key={path} id={parts[2]} path={path} cart={cart} onAdd={next=>{if(!write(next))throw new Error('Не удалось сохранить корзину.');}} account={account} sandbox={false} foreignPending={currentPending} apiRoot={apiRoot}/>{storageError&&<p role="alert">{storageError}</p>}</>:<Products path={path} go={go} copy={copy} position={catalogPosition} apiRoot={apiRoot}/>}</div>);
}
