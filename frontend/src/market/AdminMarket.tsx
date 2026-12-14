import MarketOrderBoard from './MarketOrderBoard';
import {marketWorkspace,resolveMarketTab,selectMarketArea,type MarketAreaId,type MarketTab} from './market-workspace-nav';
import {usePublicQuery} from '../public/use-public-query';
import MarketVariantCsv from './MarketVariantCsv';
import MarketQuickVariants from './MarketQuickVariants';
import {marketRoubles} from './market-quick-variants';
import {MarketPreorderAdmin} from './MarketPreorders';
import MarketCustody from './MarketCustody';
import MarketSettlement from './MarketSettlement';
import {MarketShipmentDesk} from './MarketShipment';
import MarketDeskAccess from './MarketDeskAccess';
import MarketLabels from './MarketLabels';
import MarketCounts from './MarketCounts';
import MarketReceiving from './MarketReceiving';
import MarketStockReport from './MarketStockReport';
import MarketStockJournal from './MarketStockJournal';
import MarketProductCover from './MarketProductCover';
import MarketTransfers from './MarketTransfers';
import {MarketReturnDesk} from './MarketReturns';
import {useState,type ComponentType,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketCategories,marketTime,price,type MarketCategory,type Point} from './market-model';
import {MarketPickupDesk} from './MarketPickup';
import './admin-market.css';

type Stock={id?:string;warehouseId:string;onHand:number;reserved:number};
type Sku={id:string;code:string;variant:string;barcode:string|null;priceMinor:number;isActive:boolean;inventory:Stock[]};
type Product={id:string;title:string;description:string;category:MarketCategory;isActive:boolean;coverAssetId?:string|null;variants:Sku[]};
type Warehouse=Point&{isActive:boolean};
type AdminCatalog={products:Product[];points:Warehouse[];hasMore:boolean};
type Movement={id:string;kind:'ADJUSTMENT'|'RESERVE'|'RELEASE'|'ISSUE'|'QUARANTINE'|'RETURN_RESTOCK'|'RETURN_SCRAP'|'TRANSFER_OUT'|'TRANSFER_IN'|'TRANSFER_RETURN'|'LOT_RECEIVE'|'CYCLE_COUNT'|'COURIER_SEND'|'OFFLINE_ISSUE';reason:string;onHandDelta:number;reservedDelta:number;quarantineDelta?:number;onHandAfter:number;reservedAfter:number;createdAt:string};
type MovePage={items:Movement[];hasMore:boolean};
type Editor={type:'product';item?:Product}|{type:'point';item?:Warehouse}|{type:'sku';product:Product;item?:Sku};
const endpoint='/market/admin',uid=(value:string)=>encodeURIComponent(value);
const movementType={ADJUSTMENT:'Корректировка',RESERVE:'Резерв',RELEASE:'Снятие резерва',ISSUE:'Тестовая выдача',QUARANTINE:'Возврат в карантин',RETURN_RESTOCK:'Возвращён на склад',RETURN_SCRAP:'Возврат списан',TRANSFER_OUT:'Отправлено в пути',TRANSFER_IN:'Получено на точке',TRANSFER_RETURN:'Возврат отправителю',LOT_RECEIVE:'Приход партии',CYCLE_COUNT:'Сверка инвентаризации',COURIER_SEND:'Тестовая посылка отправлена',OFFLINE_ISSUE:'Сверка автономной выдачи'} as const;

function formValue(form:FormData,name:string){return String(form.get(name)??'').trim()}

export default function AdminMarket({PageFrame,routePath,go}:{PageFrame:ComponentType<any>;routePath:string;go:(path:string)=>void}){
 const [requested,setRequested]=usePublicQuery('tab','catalog',routePath),[page,setPage]=useState(0);
 const [remembered,setRemembered]=useState<Partial<Record<MarketAreaId,MarketTab>>>({});
 const [requestedOrder,setRequestedOrder]=usePublicQuery('order','',routePath);
 const [coverProduct,setCoverProduct]=useState(''),[csvProduct,setCsvProduct]=useState('');
 const [quickProduct,setQuickProduct]=useState<{id:string;title:string}|null>(null);
 const [focusedProduct,setFocusedProduct]=useState<{id:string;title:string}|null>(null);
 const [receivingSku,setReceivingSku]=useState('');
 const [editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selectedSku,setSelectedSku]=useState(''),[selectedPoint,setSelectedPoint]=useState(''),[movementPage,setMovementPage]=useState(0);
 const [adjustKey,setAdjustKey]=useState<string|null>(null);
 const status=usePublicResource<{sandbox?:boolean;offline?:boolean;storefrontOpen?:boolean}>('/market/status');
 const groups=marketWorkspace(status.data?.sandbox===true,status.data?.offline===true);
 const {area,tab:activeTab}=resolveMarketTab(groups,requested),tab=activeTab.id;
 const changeTab=(next:MarketTab,orderId='')=>{
  if(tab===next&&!orderId)return;
  const destination=resolveMarketTab(groups,next);
  setRemembered(old=>({...old,[area.id]:tab,[destination.area.id]:next}));
  setRequested(next);setRequestedOrder(next==='issue'?orderId:'');setEditor(null);setCoverProduct('');setCsvProduct('');setQuickProduct(null);setError('');setNotice('');
  setReceivingSku(next==='receiving'?orderId:'');if(next!=='catalog'&&next!=='receiving'){setFocusedProduct(null);setPage(0)}
 };
 const resource=usePublicResource<AdminCatalog>(endpoint+'?page='+page+(focusedProduct?'&product='+uid(focusedProduct.id):''));
 const products=resource.data?.products??[],points=resource.data?.points??[];
 const variants=products.flatMap(product=>product.variants.map(sku=>({sku,title:product.title,productId:product.id})));
 const inventory=variants.find(item=>item.sku.id===selectedSku)?.sku.inventory.find(stock=>stock.warehouseId===selectedPoint);
 const movements=usePublicResource<MovePage>(tab==='stock'&&inventory?.id?endpoint+'/inventory/'+uid(inventory.id)+'?page='+movementPage:'');
 const open=(edit:Editor)=>{setError('');setNotice('');setEditor(edit)};
 async function commit(fn:()=>Promise<unknown>,done:string){
  if(busy)return false;
  setBusy(true);setError('');setNotice('');
  try{await fn();setNotice(done);resource.retry();if(inventory?.id)movements.retry();return true}
  catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить данные магазина');return false}
  finally{setBusy(false)}
 }
 async function saveEditor(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!editor)return;
  const form=new FormData(event.currentTarget),isActive=form.has('active');
  if(editor.type==='product'){
   const data={title:formValue(form,'title'),description:formValue(form,'description'),category:formValue(form,'category'),isActive};
   if(await commit(async()=>{
    if(editor.item)return apiPatch(endpoint+'/products/'+uid(editor.item.id),data);
    const created=await apiPost<{id:string}>(endpoint+'/products',data);
    setPage(0);setFocusedProduct({id:created.id,title:data.title});
   },editor.item?'Товар сохранён.':'Карточка готова. Теперь добавьте размеры и фото.'))setEditor(null);
  }else if(editor.type==='point'){
   const data={name:formValue(form,'name'),pickupNote:formValue(form,'note'),isActive};
   if(await commit(()=>editor.item?apiPatch(endpoint+'/points/'+uid(editor.item.id),data):apiPost(endpoint+'/points',data),'Точка сохранена.'))setEditor(null);
  }else{
   if(await commit(()=>{
    const data={code:formValue(form,'code').toUpperCase(),variant:formValue(form,'variant'),barcode:formValue(form,'barcode')||null,
     priceMinor:marketRoubles(formValue(form,'price')),isActive};
    return editor.item?apiPatch(endpoint+'/variants/'+uid(editor.item.id),data):apiPost(endpoint+'/products/'+uid(editor.product.id)+'/variants',data);
   },'Вариант сохранён.'))setEditor(null);
  }
 }
 async function adjust(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!selectedSku||!selectedPoint)return;
  const target=event.currentTarget,form=new FormData(target),amount=Number(formValue(form,'amount')),reason=formValue(form,'reason');
  if(!Number.isSafeInteger(amount)||amount<1||!reason){setError('Укажите целое количество и причину.');return}
  const requestKey=adjustKey??crypto.randomUUID();
  setAdjustKey(requestKey);
  const delta=formValue(form,'direction')==='subtract'?-amount:amount;
  if(await commit(()=>apiPost(endpoint+'/adjust',{skuId:selectedSku,warehouseId:selectedPoint,delta,reason,requestKey}),'Движение записано.')){
   setAdjustKey(null);target.reset();setMovementPage(0);
  }
 }
 return <PageFrame title="USD Market" subtitle="Тестовый каталог и склад; оплата отключена">
  <section className="panel usd-market-admin">
   <div className="garage-journal-actions"><button type="button" className="secondary-button" disabled={busy||Boolean(quickProduct)}
    onClick={()=>go('/admin/market?tab=settings')}>Настройки витрины и резерва</button></div>
   {status.data?.storefrontOpen===false&&<p role="status">Витрина закрыта. Управление существующими заказами и складом доступно.</p>}
   {resource.loading&&!resource.data&&<p role="status">Загружаем магазин…</p>}
   {resource.failed&&!resource.data&&<p role="alert">Тестовый магазин недоступен. <button className="secondary-button" type="button" onClick={resource.retry}>Повторить</button></p>}
   {resource.data&&status.loading&&requested!=='catalog'&&<p role="status">Загружаем раздел…</p>}
   {resource.data&&(!status.loading||requested==='catalog')&&<>
    <nav className="usd-market-areas" aria-label="Области управления USD Market">
     {groups.map(group=><button type="button" key={group.id} aria-pressed={group.id===area.id}
      className={group.id===area.id?'primary-button':'secondary-button'} disabled={busy||Boolean(quickProduct)}
      onClick={()=>changeTab(selectMarketArea(groups,group.id,remembered))}>{group.label}</button>)}
    </nav>
    {area.tabs.length>1&&<nav className="garage-journal-actions usd-market-area-tabs" aria-label="Разделы выбранной области">
     {area.tabs.map(item=><button type="button" key={item.id} aria-pressed={item.id===tab}
      className={item.id===tab?'primary-button':'secondary-button'} disabled={busy||Boolean(quickProduct)} onClick={()=>changeTab(item.id)}>{item.label}</button>)}
    </nav>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert" className="form-error-inline">{error}</p>}
    {editor&&<form key={JSON.stringify(editor)} className="usd-market-admin-form" onSubmit={event=>void saveEditor(event)} aria-label="Редактор магазина">
     <fieldset disabled={busy}>
      {editor.type==='product'?<>
       <h2>{editor.item?'Изменить товар':'Новый товар'}</h2>
       <label>Название товара<input name="title" defaultValue={editor.item?.title??''} maxLength={120} required/></label>
       <label>Категория<select name="category" defaultValue={editor.item?.category??'CLOTHING'}>
        {Object.entries(marketCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}
       </select></label>
       <label>Описание<textarea name="description" rows={3} maxLength={2400} defaultValue={editor.item?.description??''}/></label>
       <label className="usd-market-check"><input name="active" type="checkbox" defaultChecked={editor.item?.isActive??false}/> Показывать в каталоге</label>
      </>:editor.type==='point'?<>
       <h2>{editor.item?'Изменить точку':'Новая точка получения'}</h2>
       <label>Название точки<input name="name" defaultValue={editor.item?.name??''} maxLength={120} required/></label>
       <label>Примечание<textarea name="note" rows={3} maxLength={240} defaultValue={editor.item?.pickupNote??''}/></label>
       <label className="usd-market-check"><input name="active" type="checkbox" defaultChecked={editor.item?.isActive??false}/> Доступна для тестового резерва</label>
      </>:<>
       <h2>{editor.item?'Изменить вариант':'Новый вариант'}: {editor.product.title}</h2>
       <label>Артикул SKU<input name="code" defaultValue={editor.item?.code??''} autoCapitalize="characters" maxLength={64} required/></label>
       <label>Цвет или размер<input name="variant" defaultValue={editor.item?.variant??''} maxLength={100} required/></label>
       <label>Штрихкод<input name="barcode" inputMode="numeric" defaultValue={editor.item?.barcode??''} maxLength={40}/></label>
       <label>Цена, ₽<input name="price" inputMode="decimal" defaultValue={editor.item?String(editor.item.priceMinor/100):''} maxLength={10} required/></label>
       <label className="usd-market-check"><input name="active" type="checkbox" defaultChecked={editor.item?.isActive??true}/> Вариант доступен</label>
      </>}
      <div className="garage-journal-actions"><button type="submit" className="primary-button">Сохранить</button>
       <button type="button" className="secondary-button" onClick={()=>setEditor(null)}>Отмена</button></div>
     </fieldset>
    </form>}
    {focusedProduct&&['catalog','receiving'].includes(tab)&&<div className="garage-journal-actions" aria-label="Выбранный товар">
     <strong>{focusedProduct.title}</strong><button className="secondary-button" type="button" disabled={busy||Boolean(quickProduct)}
      onClick={()=>{setFocusedProduct(null);setReceivingSku('');setPage(0)}}>Все товары</button>
    </div>}
    {tab==='catalog'&&<>
     <button type="button" className="primary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'product'})}>Добавить товар</button>
     {!products.length&&<p>Тестовых товаров пока нет.</p>}
     <div className="usd-market-admin-list">{products.map(product=><article key={product.id}>
      <h3>{product.title}</h3><small>{marketCategories[product.category]} · {product.isActive?'В каталоге':'Скрыт'}</small>
      <div className="garage-journal-actions"><button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'product',item:product})}>Изменить товар</button>
       <button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'sku',product})}>Добавить вариант</button>
       {status.data?.sandbox&&<button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
        aria-expanded={quickProduct?.id===product.id} onClick={()=>{setCoverProduct('');setCsvProduct('');setQuickProduct(product);setNotice('')}}>Несколько вариантов</button>}
       <button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-expanded={coverProduct===product.id}
        onClick={()=>setCoverProduct(current=>current===product.id?'':product.id)}>Фото товара</button>
       {status.data?.sandbox&&<button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-expanded={csvProduct===product.id}
        onClick={()=>setCsvProduct(current=>current===product.id?'':product.id)}>Варианты CSV</button>}
      </div>
      {quickProduct?.id===product.id&&<MarketQuickVariants key={product.id} id={product.id} title={product.title}
       onSaved={count=>{setQuickProduct(null);setNotice('Вариантов добавлено: '+count+'. Теперь можно принять поставку.');resource.retry()}} onCancel={()=>setQuickProduct(null)}/>}
      {status.data?.sandbox&&csvProduct===product.id&&<MarketVariantCsv key={product.id} id={product.id} onChange={resource.retry}/>}
      {coverProduct===product.id&&<MarketProductCover key={product.id} id={product.id} title={product.title}
       initialAsset={product.coverAssetId??null} onChange={resource.retry}/>}
      <ul>{product.variants.map(sku=><li key={sku.id}><span>{sku.code} · {sku.variant} · {price(sku.priceMinor)}{sku.isActive?'':' · отключён'}</span>
       <button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'sku',product,item:sku})}>Изменить вариант</button>
       {status.data?.sandbox&&sku.isActive&&<button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
        aria-label={'Принять поставку: '+sku.variant} onClick={()=>{setPage(0);setFocusedProduct(product);changeTab('receiving',sku.id)}}>Принять поставку</button>}</li>)}</ul>
     </article>)}</div>
    </>}
    {tab==='points'&&<>
     <button type="button" className="primary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'point'})}>Добавить точку</button>
     <div className="usd-market-admin-list">{points.map(point=><article key={point.id}><h3>{point.name}</h3>
      <p>{point.isActive?'Доступна':'Закрыта'} · {point.pickupNote}</p>
      <button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'point',item:point})}>Изменить точку</button>
     </article>)}</div>
    </>}
    {tab==='stock'&&<>
     <form className="usd-market-admin-form" onSubmit={event=>void adjust(event)} aria-label="Движение товара" onChange={()=>setAdjustKey(null)}>
      <fieldset disabled={busy}>
       <h2>Движение товара</h2>
       <label>Точка получения<select value={selectedPoint} required onChange={event=>{setSelectedPoint(event.target.value);setMovementPage(0)}}>
        <option value="">Выберите точку</option>{points.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}
       </select></label>
       <label>Вариант товара<select value={selectedSku} required onChange={event=>{setSelectedSku(event.target.value);setMovementPage(0)}}>
        <option value="">Выберите SKU</option>{variants.map(({sku,title})=><option key={sku.id} value={sku.id}>{sku.code} · {title} · {sku.variant}</option>)}
       </select></label>
       {selectedSku&&selectedPoint&&<p>На складе: {inventory?.onHand??0} · В резерве: {inventory?.reserved??0} · Доступно: {(inventory?.onHand??0)-(inventory?.reserved??0)}</p>}
       <label>Операция<select name="direction"><option value="add">Приход</option><option value="subtract">Списание</option></select></label>
       <label>Количество<input name="amount" type="number" inputMode="numeric" min={1} max={1000000} step={1} required/></label>
       <label>Причина<input name="reason" maxLength={240} required/></label>
       <button type="submit" className="primary-button" disabled={!selectedSku||!selectedPoint}>Записать движение</button>
      </fieldset>
     </form>
     {inventory?.id&&<section aria-label="История движений"><h2>История движений</h2>
      {movements.loading&&!movements.data&&<p role="status">Загружаем историю…</p>}
      {movements.failed&&<p role="alert">Не удалось загрузить историю. <button type="button" className="secondary-button" onClick={movements.retry}>Повторить</button></p>}
      <ul>{movements.data?.items.map(move=><li key={move.id}>
       <strong>{movementType[move.kind]}</strong> · {marketTime(move.createdAt)} · {move.reason}
       {' · остаток '+move.onHandAfter+', резерв '+move.reservedAfter+(move.quarantineDelta?' · карантин '+(move.quarantineDelta>0?'+':'')+move.quarantineDelta:'')}
      </li>)}</ul>
      {(movementPage>0||movements.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы движений">
       <button type="button" className="secondary-button" disabled={!movementPage} onClick={()=>setMovementPage(n=>n-1)}>Назад</button>
       <button type="button" className="secondary-button" disabled={!movements.data?.hasMore} onClick={()=>setMovementPage(n=>n+1)}>Дальше</button>
      </nav>}
     </section>}
    </>}
    {tab==='orders'&&status.data?.sandbox&&<MarketOrderBoard onStockChange={resource.retry} points={points} onIssue={orderId=>changeTab('issue',orderId)}/>}
    {tab==='issue'&&status.data?.sandbox&&<MarketPickupDesk key={requestedOrder} initialOrder={requestedOrder} onIssued={resource.retry}/>}
    {tab==='returns'&&status.data?.sandbox&&<MarketReturnDesk onStockChange={resource.retry}/>}
    {tab==='transfers'&&status.data?.sandbox&&<MarketTransfers points={points} variants={variants} onChange={resource.retry}/>}
    {tab==='stockReport'&&status.data?.sandbox&&<MarketStockReport points={points}/>}
    {tab==='stockJournal'&&status.data?.sandbox&&<MarketStockJournal points={points}/>}
    {tab==='preorder'&&status.data?.sandbox&&<MarketPreorderAdmin variants={variants}/>}
    {tab==='custody'&&status.data?.offline&&<MarketCustody points={points}/>}
    {tab==='settlement'&&status.data?.sandbox&&<MarketSettlement/>}
    {tab==='shipments'&&status.data?.sandbox&&<MarketShipmentDesk onChange={resource.retry}/>}
    {tab==='deskAccess'&&status.data?.sandbox&&<MarketDeskAccess points={points}/>}
    {tab==='labels'&&status.data?.sandbox&&<MarketLabels variants={variants}/>}
    {tab==='counts'&&status.data?.sandbox&&<MarketCounts points={points} variants={variants} onChange={resource.retry}/>}
    {tab==='receiving'&&status.data?.sandbox&&<MarketReceiving key={receivingSku} initialSku={receivingSku} points={points} variants={variants} onChange={resource.retry}/>}
    {(tab==='stock'||tab==='catalog'||tab==='labels'||tab==='preorder')&&(page>0||resource.data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы товаров">
     <button type="button" className="secondary-button" disabled={!page||busy} onClick={()=>setPage(n=>n-1)}>Назад</button>
     <button type="button" className="secondary-button" disabled={!resource.data.hasMore||busy} onClick={()=>setPage(n=>n+1)}>Дальше</button>
    </nav>}
   </>}
  </section>
 </PageFrame>;
}
