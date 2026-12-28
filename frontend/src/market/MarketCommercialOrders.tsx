import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {AlertCircle,ArrowLeft,ChevronLeft,ChevronRight,RefreshCw,Search,SlidersHorizontal} from 'lucide-react';
import {apiGet,apiPost} from '../api';
import type {CommercialOperatorOrderRow,CommercialOperatorOrderDetail} from './market-commercial-operator-wire';
import {commercialFilterCount,commercialSearchFilter,commercialStatusTone,parseCommercialSearch,type CommercialOrderFilter,type CommercialSearchMode} from './market-commercial-operator-ui-model';
import './market-commercial-orders.css';
import MarketCommercialOperatorActions from './MarketCommercialOperatorActions';

export type CommercialOrderWarehouse={id:string;name:string;isActive:boolean};
type Page={items:CommercialOperatorOrderRow[];total:number;nextCursor:string|null};
type Query={filter:CommercialOrderFilter;trail:(string|undefined)[];revision:number};
type Read<T,K>={key:K;state:'loaded';data:T}|{key:K;state:'error';denied:boolean};
const endpoint='/market/admin/commercial/orders';
const refPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
const time=(value:string|null)=>value?date.format(new Date(value)):'—';
const price=(minor:number)=>money.format(minor/100);
const denied=(error:unknown)=>[401,403,404].includes((error as {status?:number}|null)?.status??0);
const filterStates=[['HELD','В резерве'],['FUNDS_CONFIRMED','Средства поступили'],['CANCELLED','Отменён'],['EXPIRED','Резерв истёк'],['REFUNDED','Возврат завершён']];
const receivingMethods=[['PICKUP','Самовывоз'],['EVENT','Получение на этапе'],['COURIER','Курьер']];
const compactNumber=(number:number)=>number.toLocaleString('ru-RU');
const fullLabel=(row:CommercialOperatorOrderRow)=>'Заказ №'+row.shortRef.toUpperCase();
function UnitAmount({units}:{units:number|null}){return <>{units===null?'Не подтверждено':`${compactNumber(units)} шт.`}</>}
function Status({value,review=false}:{value:{code:string;label:string};review?:boolean}){
 return <span className="usd-co-status" data-tone={commercialStatusTone(value.code,review)}><i aria-hidden="true"/>{value.label}</span>;
}
function StateField({name,children}:{name:string;children:ReactNode}){return <div className="usd-co-state"><dt>{name}</dt><dd>{children}</dd></div>}
function Pending({label}:{label:string}){return <div className="usd-co-loading" role="status" aria-busy="true"><span>{label}</span>{[1,2,3].map(n=><div key={n} aria-hidden="true"/>)}</div>}
function Failure({isDenied,retry,subject}:{isDenied:boolean;retry:()=>void;subject:string}){
 return <div className="usd-co-message" role="alert"><AlertCircle size={20} aria-hidden="true"/>
  <div><strong>{isDenied?'Раздел недоступен':`${subject} не загружены`}</strong><p>{isDenied?'Возможно, изменилась роль или закончился сеанс.':'Проверьте соединение и повторите запрос.'}</p></div>
  <button type="button" className="usd-co-button" onClick={retry}>Повторить</button></div>;
}
function OrderLine({row,open}:{row:CommercialOperatorOrderRow;open:()=>void}){
 return <li className="usd-co-order" data-review={row.reconciliation.length>0}>
  <div className="usd-co-order-top">
   <div><button className="usd-co-order-link" type="button" onClick={open} data-order-ref={row.orderRef} aria-label={`Открыть ${fullLabel(row).toLowerCase()}`}>{fullLabel(row)} <ChevronRight size={17} aria-hidden="true"/></button><small>{time(row.createdAt)} · {row.lineCount} поз.</small></div>
   <strong className="usd-co-total">{price(row.amounts.totalMinor)}</strong>
  </div>
  <div className="usd-co-order-location"><span>{row.receiving.label} · {row.receiving.locationLabel}</span>{row.warehouse.label!==row.receiving.locationLabel&&<small>Склад: {row.warehouse.label}</small>}</div>
  <dl className="usd-co-order-states">
   <StateField name="Заказ"><Status value={row.order}/></StateField>
   <StateField name="Оплата"><Status value={row.payment} review={row.payment.reviewRequired}/></StateField>
   <StateField name="Склад"><Status value={row.stock}/></StateField>
   <StateField name="Чеки"><Status value={row.fiscal}/></StateField>
   <StateField name="Выдача / сборка"><Status value={row.fulfillment}/></StateField>
   {row.refund.code!=='NONE'&&<StateField name="Возврат"><Status value={row.refund} review={row.refund.reviewRequired}/></StateField>}
  </dl>
  {!!row.reconciliation.length&&<div className="usd-co-review-line"><AlertCircle size={16} aria-hidden="true"/><span>Нужна сверка: {row.reconciliation[0].label}{row.reconciliation.length>1&&` · ещё ${row.reconciliation.length-1}`}</span></div>}
 </li>;
}
function OrderDetail({row}:{row:CommercialOperatorOrderDetail}){
 return <div className="usd-co-detail">
  <div className="usd-co-detail-total"><span>Итого по заказу</span><strong>{price(row.amounts.totalMinor)}</strong><small>Товары: {price(row.amounts.goodsMinor)}{row.amounts.feeMinor>0&&` · Услуги: ${price(row.amounts.feeMinor)}`}</small></div>
  {!!row.reconciliation.length&&<section className="usd-co-incident" aria-labelledby="usd-co-incident-heading"><h3 id="usd-co-incident-heading"><AlertCircle size={20} aria-hidden="true"/> Требуется сверка</h3><ul>{row.reconciliation.map(item=><li key={item.code}>{item.label}</li>)}</ul>{row.payment.review&&<p>{row.payment.review.label}</p>}</section>}
  <section aria-labelledby="usd-co-states-heading"><h3 id="usd-co-states-heading">Состояние заказа</h3>
   <dl className="usd-co-detail-grid"><StateField name="Заказ"><Status value={row.order}/></StateField><StateField name="Оплата"><Status value={row.payment} review={row.payment.reviewRequired}/></StateField>
    <StateField name="Резерв на складе"><Status value={row.stock}/><small>В резерве: <UnitAmount units={row.stock.reservedUnits}/> · Снято: <UnitAmount units={row.stock.releasedUnits}/> · Выдано: <UnitAmount units={row.stock.issuedUnits}/>{row.stock.carrierTransferredUnits!==undefined&&row.stock.carrierTransferredUnits!==0&&<> · Передано СДЭК: <UnitAmount units={row.stock.carrierTransferredUnits}/></>}</small></StateField>
    <StateField name="Чек предоплаты"><Status value={row.fiscal.prepayment}/>{row.fiscal.prepayment.registeredAt&&<small>{time(row.fiscal.prepayment.registeredAt)}</small>}</StateField><StateField name="Чек передачи"><Status value={row.fiscal.settlement}/>{row.fiscal.settlement.registeredAt&&<small>{time(row.fiscal.settlement.registeredAt)}</small>}{row.fiscal.settlement.review&&<small>{row.fiscal.settlement.review.label}</small>}</StateField><StateField name="Выдача / отправка"><Status value={row.fulfillment}/>{row.fulfillment.assembledAt&&<small>Собран: {time(row.fulfillment.assembledAt)}</small>}{row.fulfillment.issuedAt&&<small>Передан: {time(row.fulfillment.issuedAt)}</small>}</StateField><StateField name="Получение">{row.receiving.label}<small>{row.receiving.locationLabel}{row.warehouse.label!==row.receiving.locationLabel&&` · Склад: ${row.warehouse.label}`}</small></StateField>
   </dl></section>
  <section aria-labelledby="usd-co-items-heading"><h3 id="usd-co-items-heading">Товары · {row.lineCount} поз.</h3><ul className="usd-co-items">{row.lines.map((line,index)=><li key={line.skuCode+':'+index}><div><strong>{line.title}</strong><small>{[line.variant,line.skuCode].filter(Boolean).join(' · ')}</small></div><div><span>{compactNumber(line.quantity)} × {price(line.priceMinor)}</span><strong>{price(line.subtotalMinor)}</strong></div></li>)}</ul></section>
  {row.refund.code!=='NONE'&&<section aria-labelledby="usd-co-refund-heading"><h3 id="usd-co-refund-heading">Возвраты</h3><dl className="usd-co-detail-grid"><StateField name="Состояние"><Status value={row.refund} review={row.refund.reviewRequired}/></StateField><StateField name="Подтверждённая сумма">{row.refund.confirmedMinor===null?'Нужна сверка':price(row.refund.confirmedMinor)}</StateField><StateField name="В карантине"><UnitAmount units={row.refund.physical.quarantinedUnits}/></StateField><StateField name="Возвращено на склад"><UnitAmount units={row.refund.physical.restockedUnits}/></StateField><StateField name="Списано"><UnitAmount units={row.refund.physical.scrappedUnits}/></StateField></dl>
   <ul className="usd-co-items">{row.refundItems.map(item=><li key={item.sequence}><div><strong>{item.kind} · №{item.sequence}</strong><small>{time(item.createdAt)} · {item.quantity} шт.</small><Status value={item.state}/>{item.proofKind==='EXTERNAL'&&item.state.code==='REGISTERED'&&item.fiscalRegisteredAt&&<small>Учтён внешний возврат · отдельное подтверждение</small>}{item.review&&<small>{item.review.label}</small>}</div><div><strong>{price(item.amountMinor)}</strong>{item.fiscalRegisteredAt&&<small>Чек: {time(item.fiscalRegisteredAt)}</small>}</div></li>)}</ul></section>}
  <section aria-labelledby="usd-co-trace-heading"><h3 id="usd-co-trace-heading">Подробности сверки</h3><dl className="usd-co-detail-grid usd-co-fine-grid">
   <StateField name="Создан">{time(row.createdAt)}</StateField><StateField name="Резерв до">{time(row.reservedUntil)}</StateField>
   <StateField name="Поступление средств">{time(row.paidAt)}</StateField><StateField name="Закрытие">{time(row.closedAt)}</StateField>
   {row.payment.dispatch&&<StateField name="Отправка платежа">{row.payment.dispatch.label}</StateField>}
   {row.payment.outcome&&<StateField name="Ответ провайдера">{row.payment.outcome.label}</StateField>}
   {row.payment.observedAt&&<StateField name="Сверено с провайдером">{time(row.payment.observedAt)}</StateField>}
   {row.payment.reviewAt&&<StateField name="Сверка требуется с">{time(row.payment.reviewAt)}</StateField>}
  </dl><p className="usd-co-read-note">Эти сведения не подтверждают право на новую выдачу. Оплата, чеки, сборка и фактическая передача проверяются независимо.</p></section>
 </div>;
}

export default function MarketCommercialOrders({warehouses,operatorId,initialOrder='',onOrderChange,onWorkingChange}: {warehouses:readonly CommercialOrderWarehouse[];operatorId?:string;initialOrder?:string;onOrderChange?:(ref:string)=>void;onWorkingChange?:(working:boolean)=>void}){
 const [query,setQuery]=useState<Query>({filter:{queue:'ALL'},trail:[],revision:0}),[pageRead,setPageRead]=useState<Read<Page,Query>|null>(null);
 const [searchMode,setSearchMode]=useState<CommercialSearchMode>('order'),[search,setSearch]=useState(''),[searchError,setSearchError]=useState(''),[filtersOpen,setFiltersOpen]=useState(false);
 const [selected,setSelected]=useState<{ref:string;revision:number}|null>(()=>refPattern.test(initialOrder)?{ref:initialOrder.toLowerCase(),revision:0}:null),[detailRead,setDetailRead]=useState<Read<CommercialOperatorOrderDetail,NonNullable<typeof selected>>|null>(null),[sessionLost,setSessionLost]=useState(false);
 const [operatorBusy,setOperatorBusy]=useState(false);
 const taskBusy=useCallback((busy:boolean)=>{setOperatorBusy(busy);onWorkingChange?.(busy);},[onWorkingChange]);
 const reloadDetail=useCallback(()=>setSelected(old=>old&&({...old,revision:old.revision+1})),[]);
 useEffect(()=>{
  const valid=refPattern.test(initialOrder)?initialOrder.toLowerCase():'';
  setSelected(old=>old?.ref===valid||!valid&&!old?old:valid?{ref:valid,revision:0}:null);
 },[initialOrder]);
 const detailHeading=useRef<HTMLHeadingElement>(null),listHeading=useRef<HTMLHeadingElement>(null),restoreRow=useRef<string|null>(null),listRef=useRef<HTMLUListElement>(null);
 const page=pageRead?.key===query&&pageRead.state==='loaded'?pageRead.data:null,pageFailed=pageRead?.key===query&&pageRead.state==='error'?pageRead:null;
 const detail=selected&&detailRead?.key.ref===selected.ref&&detailRead.state==='loaded'?detailRead.data:null,detailFailed=selected&&detailRead?.key===selected&&detailRead.state==='error'?detailRead:null;
 const detailUpdating=Boolean(selected&&detailRead?.key!==selected);
 const {filter,trail}=query,count=commercialFilterCount(filter),hasSearch=Boolean(filter.orderRef||filter.usdId);
 useEffect(()=>{
  const clear=()=>{setSessionLost(true);setSelected(null);setSearch('');setQuery({filter:{queue:'ALL'},trail:[],revision:0});setPageRead(null);setDetailRead(null)};
  window.addEventListener('usd:auth-context-changed',clear);return()=>window.removeEventListener('usd:auth-context-changed',clear);
 },[]);
 useEffect(()=>{
  if(sessionLost||selected)return;let current=true;
  apiPost<Page>(endpoint,query.filter).then(data=>{if(current)setPageRead({key:query,state:'loaded',data})}).catch(error=>{if(current)setPageRead({key:query,state:'error',denied:denied(error)})});
  return()=>{current=false};
 },[query,sessionLost,selected]);
 useEffect(()=>{
  if(!selected||sessionLost)return;let current=true;
  apiGet<CommercialOperatorOrderDetail>(endpoint+'/'+encodeURIComponent(selected.ref)).then(data=>{if(current)setDetailRead({key:selected,state:'loaded',data})}).catch(error=>{if(current)setDetailRead({key:selected,state:'error',denied:denied(error)})});
  return()=>{current=false};
 },[selected,sessionLost]);
 useEffect(()=>{if(selected)detailHeading.current?.focus();},[selected?.ref]);
 useEffect(()=>{if(!selected&&page&&restoreRow.current){const wanted=restoreRow.current;restoreRow.current=null;
  const target=Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-order-ref]')??[]).find(el=>el.dataset.orderRef===wanted);
  (target??listHeading.current)?.focus();}},[selected,page]);
 function replaceFilter(next:CommercialOrderFilter){const {cursor,...first}=next;setQuery(old=>({filter:first,trail:[],revision:old.revision+1}));}
 function searchNow(event:FormEvent<HTMLFormElement>){event.preventDefault();try{const parsed=parseCommercialSearch(searchMode,search);replaceFilter(commercialSearchFilter(filter,parsed));setSearchError('');if(searchMode==='usd')setSearch('');}catch(error){setSearchError(error instanceof Error?error.message:'Проверьте номер заказа.');}}
 function resetSearch(){setSearch('');setSearchError('');replaceFilter(commercialSearchFilter(filter,{}));}
 function refresh(){setQuery(old=>({...old,revision:old.revision+1}));}
 function open(row:CommercialOperatorOrderRow){setSelected({ref:row.orderRef,revision:0});setDetailRead(null);onOrderChange?.(row.orderRef);}
 function back(){if(operatorBusy)return;if(selected)restoreRow.current=selected.ref;setSelected(null);setDetailRead(null);onOrderChange?.('');refresh();}
 function nextPage(){if(!page?.nextCursor)return;setQuery(old=>({filter:{...old.filter,cursor:page.nextCursor!},trail:[...old.trail,old.filter.cursor],revision:old.revision+1}));listHeading.current?.focus();}
 function previousPage(){if(!trail.length)return;setQuery(old=>({filter:{...old.filter,cursor:old.trail[old.trail.length-1]},trail:old.trail.slice(0,-1),revision:old.revision+1}));listHeading.current?.focus();}
 if(sessionLost)return <section className="usd-commercial-orders"><p role="status">Сеанс изменился. Откройте раздел заказов заново.</p></section>;
 if(selected)return <section className="usd-commercial-orders" aria-label="Карточка коммерческого заказа"><div className="usd-co-detail-head">
  <button type="button" className="usd-co-button usd-co-back" onClick={back} disabled={operatorBusy}><ArrowLeft size={17} aria-hidden="true"/> К заказам</button>
  <button type="button" className="usd-co-button usd-co-icon-button" onClick={reloadDetail} disabled={operatorBusy||detailUpdating}><RefreshCw size={17} aria-hidden="true"/> Обновить</button>
 </div><header className="usd-co-heading"><h2 ref={detailHeading} tabIndex={-1}>{detail?fullLabel(detail):`Заказ №${selected.ref.slice(0,8).toUpperCase()}`}</h2><p className="usd-co-ref">{selected.ref}</p></header>
  {detail?<>{operatorId&&<MarketCommercialOperatorActions key={detail.orderRef} operatorId={operatorId} row={detail} blocked={detailUpdating} onReadback={reloadDetail} onBusyChange={taskBusy}/>}<OrderDetail row={detail}/></>:detailFailed?<Failure subject="Сведения о заказе" isDenied={detailFailed.denied} retry={reloadDetail}/>:<Pending label="Загружаем сведения о заказе…"/>}
 </section>;
 return <section className="usd-commercial-orders" aria-labelledby="usd-co-heading">
  <div className="usd-co-heading-row"><header className="usd-co-heading"><h2 id="usd-co-heading" ref={listHeading} tabIndex={-1}>Коммерческие заказы</h2><p>Оплата, склад и чеки в одном месте.</p></header><button type="button" className="usd-co-button usd-co-icon-button" aria-label="Обновить" onClick={refresh}><RefreshCw size={17} aria-hidden="true"/><span className="usd-co-refresh-label">Обновить</span></button></div>
  <nav className="usd-co-tabs" aria-label="Очередь заказов"><button type="button" aria-pressed={filter.queue!=='RECONCILIATION'} onClick={()=>replaceFilter({...filter,queue:'ALL'})}>Все заказы</button><button type="button" aria-pressed={filter.queue==='RECONCILIATION'} onClick={()=>replaceFilter({...filter,queue:'RECONCILIATION'})}><AlertCircle size={17} aria-hidden="true"/> Нужна сверка</button></nav>
  <div className="usd-co-tools"><form className="usd-co-search" onSubmit={searchNow} aria-label="Поиск заказов">
   <label className="usd-co-visually-hidden" htmlFor="usd-co-search-mode">Тип поиска</label><select id="usd-co-search-mode" value={searchMode} onChange={event=>{setSearchMode(event.target.value as CommercialSearchMode);setSearch('');setSearchError('');}}><option value="order">По номеру</option><option value="usd">По USD ID</option></select>
   <label className="usd-co-visually-hidden" htmlFor="usd-co-search">{searchMode==='usd'?'Полный USD ID':'Номер заказа'}</label><input id="usd-co-search" type={searchMode==='usd'?'password':'search'} value={search} onChange={event=>{setSearch(event.target.value);setSearchError('');}} autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off" maxLength={searchMode==='usd'?48:38} placeholder={searchMode==='usd'?'Вставьте полный USD ID':'Номер заказа'} aria-invalid={Boolean(searchError)} aria-describedby={searchError?'usd-co-search-error':undefined}/>
   <button type="submit" className="usd-co-button usd-co-primary" aria-label="Найти"><Search size={18} aria-hidden="true"/><span className="usd-co-find-label">Найти</span></button>
  </form><button type="button" className="usd-co-button usd-co-filter-button" aria-expanded={filtersOpen} aria-controls="usd-co-filters" onClick={()=>setFiltersOpen(value=>!value)}><SlidersHorizontal size={17} aria-hidden="true"/> Фильтры{count>0&&<span className="usd-co-filter-count">{count}</span>}</button></div>
  {searchError&&<p className="usd-co-error" role="alert" id="usd-co-search-error">{searchError}</p>}
  {hasSearch&&<div className="usd-co-search-context"><span>Поиск: {filter.usdId?'USD ID':`№${filter.orderRef?.toUpperCase()}`}</span><button type="button" className="usd-co-button usd-co-text-button" onClick={resetSearch}>Сбросить поиск</button></div>}
  <fieldset className="usd-co-filters" id="usd-co-filters" hidden={!filtersOpen}><legend className="usd-co-visually-hidden">Фильтры заказов</legend>
   <label>Статус заказа<select aria-label="Статус заказа" value={filter.state??''} onChange={event=>replaceFilter({...filter,state:event.target.value||undefined})}><option value="">Все статусы</option>{filterStates.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Склад<select aria-label="Склад" value={filter.warehouseId??''} onChange={event=>replaceFilter({...filter,warehouseId:event.target.value||undefined})}><option value="">Все склады</option>{warehouses.map(w=><option key={w.id} value={w.id}>{w.name}{w.isActive?'':' (архив)'}</option>)}</select></label>
   <label>Получение<select aria-label="Получение" value={filter.receiving??''} onChange={event=>replaceFilter({...filter,receiving:event.target.value||undefined})}><option value="">Все способы</option>{receivingMethods.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <button type="button" className="usd-co-button usd-co-text-button" disabled={!count} onClick={()=>replaceFilter({...filter,state:undefined,warehouseId:undefined,receiving:undefined})}>Сбросить фильтры</button>
  </fieldset>
  <div className="usd-co-results" aria-live="polite">{page?<>Найдено: <strong>{compactNumber(page.total)}</strong>{page.items.length>0&&` · Страница ${trail.length+1}`}</>:pageFailed?'':'Загрузка списка заказов…'}</div>
  {pageFailed?<Failure subject="Заказы" isDenied={pageFailed.denied} retry={refresh}/>:!page?<Pending label="Загружаем заказы…"/>:page.items.length>0?<ul className="usd-co-orders" ref={listRef}>{page.items.map(row=><OrderLine key={row.orderRef} row={row} open={()=>open(row)}/>)}</ul>:<div className="usd-co-empty"><h3>{trail.length?'На этой странице больше нет заказов':hasSearch||count?'По заданным условиям заказов нет':filter.queue==='RECONCILIATION'?'Нет заказов, требующих сверки':'Коммерческих заказов пока нет'}</h3><p>{trail.length?'Вернитесь на предыдущую страницу.':hasSearch||count?'Измените условия поиска или фильтры.':filter.queue==='RECONCILIATION'?'Здесь появятся проблемы с оплатой, чеками и резервом.':'Здесь появятся заказы после их оформления покупателями.'}</p></div>}
  {page&&(trail.length>0||page.nextCursor)&&<nav className="usd-co-pagination" aria-label="Страницы заказов"><button type="button" className="usd-co-button" disabled={!trail.length} onClick={previousPage}><ChevronLeft size={17} aria-hidden="true"/> Назад</button><button type="button" className="usd-co-button" disabled={!page.nextCursor} onClick={nextPage}>Дальше <ChevronRight size={17} aria-hidden="true"/></button></nav>}
 </section>;
}
