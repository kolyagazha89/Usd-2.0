import MarketWriteoffs from './MarketWriteoffs';
import {MarketShippingProfileForm} from './MarketShippingProfileForm';
import {StockPreparation} from './market-stock-context';
import MarketTransferDocuments from './MarketTransferDocuments';
import MarketOrderBoard from './MarketOrderBoard';
import MarketCommercialOrders from './MarketCommercialOrders';
import {MarketCommercialClassification} from './MarketCommercialClassification';
import {MarketCommercialReadiness} from './MarketCommercialReadiness';
import {commercialOrdersPath,marketCommercialAdminAvailable} from './market-commercial-operator-actions-model';
import {marketWorkspace,resolveMarketTab,selectMarketArea,type MarketAreaId,type MarketTab} from './market-workspace-nav';
import {usePublicQuery} from '../public/use-public-query';
import MarketVariantCsv from './MarketVariantCsv';
import MarketQuickVariants from './MarketQuickVariants';
import {marketRoubles} from './market-quick-variants';
import {MarketPreorderAdmin} from './MarketPreorders';
import MarketCustody from './MarketCustody';
import MarketSettlement from './MarketSettlement';
import MarketProviderOnboarding from './MarketProviderOnboarding';
import {MarketShipmentDesk} from './MarketShipment';
import MarketDeskAccess from './MarketDeskAccess';
import MarketLabels from './MarketLabels';
import MarketStockProductScan from './MarketStockProductScan';
import MarketCounts from './MarketCounts';
import MarketReceiving from './MarketReceiving';
import MarketStockReport from './MarketStockReport';
import MarketStockJournal from './MarketStockJournal';
import MarketProductCover from './MarketProductCover';
import MarketProductColorMedia from './MarketProductColorMedia';
import {compareMarketSizes,type MarketColorMedia} from './market-model';
import MarketTransfers from './MarketTransfers';
import {MarketReturnDesk} from './MarketReturns';
import {useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {ArrowLeft,ChevronDown,ChevronRight} from 'lucide-react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketCategories,marketTime,price,type MarketCategory,type Point} from './market-model';
import {MarketPickupDesk} from './MarketPickup';
import './admin-market.css';

type Stock={id?:string;warehouseId:string;onHand:number;reserved:number};
type Sku={id:string;code:string;variant:string;color?:string|null;size?:string|null;barcode:string|null;priceMinor:number;isActive:boolean;inventory:Stock[]};
type Product={id:string;title:string;description:string;category:MarketCategory;isActive:boolean;coverAssetId?:string|null;colorMedia?:MarketColorMedia[];variants:Sku[]};
type Warehouse=Point&{isActive:boolean};
type AdminCatalog={products:Product[];points:Warehouse[];hasMore:boolean};
type Movement={id:string;kind:'ADJUSTMENT'|'RESERVE'|'RELEASE'|'ISSUE'|'QUARANTINE'|'RETURN_RESTOCK'|'RETURN_SCRAP'|'TRANSFER_OUT'|'TRANSFER_IN'|'TRANSFER_RETURN'|'LOT_RECEIVE'|'CYCLE_COUNT'|'COURIER_SEND'|'OFFLINE_ISSUE';reason:string;onHandDelta:number;reservedDelta:number;quarantineDelta?:number;onHandAfter:number;reservedAfter:number;createdAt:string;label?:string;writeoffDocumentId?:string|null};
type MovePage={items:Movement[];hasMore:boolean};
type Editor={type:'product';item?:Product}|{type:'point';item?:Warehouse}|{type:'sku';product:Product;item?:Sku};
const endpoint='/market/admin',uid=(value:string)=>encodeURIComponent(value);
const movementType={ADJUSTMENT:'Корректировка',RESERVE:'Резерв',RELEASE:'Снятие резерва',ISSUE:'Тестовая выдача',QUARANTINE:'Возврат в карантин',RETURN_RESTOCK:'Возвращён на склад',RETURN_SCRAP:'Возврат списан',TRANSFER_OUT:'Отправлено в пути',TRANSFER_IN:'Получено на точке',TRANSFER_RETURN:'Возврат отправителю',LOT_RECEIVE:'Приход партии',CYCLE_COUNT:'Сверка инвентаризации',COURIER_SEND:'Тестовая посылка отправлена',OFFLINE_ISSUE:'Сверка автономной выдачи'} as const;

function hasSizeRun(product:Product){
 return product.category==='CLOTHING'||product.variants.some(sku=>sku.color&&sku.size);
}
function orderedSkus(variants:Sku[]){
 if(!variants.every(sku=>sku.color&&sku.size))return variants;
 return [...variants].sort((a,b)=>a.color!.localeCompare(b.color!,'ru',{sensitivity:'base'})||compareMarketSizes(a.size!,b.size!));
}
function formValue(form:FormData,name:string){return String(form.get(name)??'').trim()}

export default function AdminMarket({PageFrame,routePath,go,operatorId}:{operatorId:string;PageFrame:ComponentType<any>;routePath:string;go:(path:string)=>void}){
 const [requested,setRequested]=usePublicQuery('tab','catalog',routePath),[page,setPage]=useState(0);
 const [catalogReturnPage,setCatalogReturnPage]=useState(0);
 const focusProductOnLoad=useRef(''),focusCatalogRowOnLoad=useRef('');
 const [remembered,setRemembered]=useState<Partial<Record<MarketAreaId,MarketTab>>>({});
 const [operatorWorking,setOperatorWorking]=useState(false);
 const [requestedOrder,setRequestedOrder]=usePublicQuery('order','',routePath);
 const [requestedWriteoff,setRequestedWriteoff]=usePublicQuery('document','',routePath);
 const [coverProduct,setCoverProduct]=useState(''),[mediaProduct,setMediaProduct]=useState(''),[csvProduct,setCsvProduct]=useState('');
 const [quickProduct,setQuickProduct]=useState<Product|null>(null);
 const [newColor,setNewColor]=useState('');
 const [focusedProduct,setFocusedProduct]=useState<{id:string;title:string}|null>(null);
 const [receivingSku,setReceivingSku]=useState(''),[labelSku,setLabelSku]=useState('');
 const [shippingMode,setShippingMode]=useState<'sku'|'warehouse'>('sku'),[shippingSku,setShippingSku]=useState(''),[shippingWarehouse,setShippingWarehouse]=useState(''),[shippingDirty,setShippingDirty]=useState(false);
 const [editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [editorDirty,setEditorDirty]=useState(false),editorRef=useRef<HTMLFormElement>(null);
 const [selectedSku,setSelectedSku]=useState(''),[selectedPoint,setSelectedPoint]=useState(''),[movementPage,setMovementPage]=useState(0);
 const [createSkuKey,setCreateSkuKey]=useState('');
 const [adjustKey,setAdjustKey]=useState<string|null>(null);
 const status=usePublicResource<{enabled?:boolean;sandbox?:boolean;stockOperations?:boolean;offline?:boolean;storefrontOpen?:boolean;eventPickupProof?:boolean;providerSetup?:boolean}>('/market/status');
 const realStock=status.data?.stockOperations===true&&status.data?.sandbox!==true,warehouse=status.data?.sandbox===true||realStock,catalog=realStock||status.data?.enabled===true;
 const access=usePublicResource<{available:boolean}>(realStock&&!status.loading&&!status.failed?commercialOrdersPath+'/access':'');
 const commercial=marketCommercialAdminAvailable(realStock,status.data?.sandbox===true,!access.loading&&!access.failed?access.data:null);
 const groups=marketWorkspace(status.data?.sandbox===true,status.data?.offline===true,realStock,status.data?.providerSetup===true,commercial);
 const waitingForOrders=realStock&&requested==='orders'&&!commercial;
 const {area,tab:activeTab}=resolveMarketTab(groups,requested),tab=activeTab.id;
 const editorTab=editor?.type==='point'?'points':'catalog',editorVisible=Boolean(editor)&&tab===editorTab;
 useEffect(()=>{
  if(!editorVisible)return;
  editorRef.current?.querySelector<HTMLElement>('input:not([readonly])')?.focus();
 },[editorVisible,editor]);
 useEffect(()=>{
  if(!editorDirty)return;
  const preventLeaving=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};
  window.addEventListener('beforeunload',preventLeaving);
  return ()=>window.removeEventListener('beforeunload',preventLeaving);
 },[editorDirty]);
 const closeEditor=()=>{setEditor(null);setEditorDirty(false)};
 const changeTab=(next:MarketTab,orderId='')=>{
  if(operatorWorking||shippingDirty&&tab==='shippingProfiles'&&next!==tab)return;
  if(tab===next&&requested===next&&!orderId)return;
  const destination=resolveMarketTab(groups,next);
  setRemembered(old=>({...old,[area.id]:tab,[destination.area.id]:next}));
  setRequested(next);setRequestedOrder(next==='issue'||next==='orders'?orderId:'');setRequestedWriteoff(next==='writeoffs'?orderId:'');if(!editorDirty)closeEditor();setCoverProduct('');setMediaProduct('');setCsvProduct('');setQuickProduct(null);setError('');setNotice('');
  setReceivingSku(next==='receiving'?orderId:'');setLabelSku(next==='labels'?orderId:'');if(next!=='shippingProfiles'){setShippingDirty(false);setShippingSku('');setShippingWarehouse('');}if(next!=='catalog'&&next!=='receiving'&&next!=='stock'&&next!=='shippingProfiles'&&!(next==='labels'&&orderId)){setFocusedProduct(null);setPage(0)}
 };
 const resource=usePublicResource<AdminCatalog>(endpoint+'?page='+page+(focusedProduct?'&product='+uid(focusedProduct.id):''));
 const products=resource.data?.products??[],points=resource.data?.points??[];
 const variants=products.flatMap(product=>orderedSkus(product.variants).map(sku=>({sku,title:product.title,productId:product.id})));
 const currentSku=variants.find(item=>item.sku.id===selectedSku)?.sku;
 const shippingItem=variants.find(item=>item.sku.id===shippingSku),shippingPoint=points.find(p=>p.id===shippingWarehouse);
 const shippingTarget=shippingMode==='sku'&&shippingItem?{kind:'sku' as const,id:shippingItem.sku.id,label:shippingItem.title+' · '+shippingItem.sku.variant+' · '+shippingItem.sku.code}:shippingMode==='warehouse'&&shippingPoint?{kind:'warehouse' as const,id:shippingPoint.id,label:shippingPoint.name}:null;
 const currentPoint=points.find(item=>item.id===selectedPoint);
 const inventory=currentSku?.inventory.find(stock=>stock.warehouseId===selectedPoint);
 const movements=usePublicResource<MovePage>(tab==='stock'&&inventory?.id?endpoint+'/inventory/'+uid(inventory.id)+'?page='+movementPage:'');
 const open=(edit:Editor)=>{
  if(edit.type==='sku'&&!edit.item)setCreateSkuKey(crypto.randomUUID());
  setError('');setNotice('');setEditorDirty(false);setEditor(edit);
 };
 const openProduct=(product:Product)=>{
  if(busy||editor||quickProduct)return;
  focusProductOnLoad.current=product.id;setCatalogReturnPage(page);setPage(0);setFocusedProduct(product);
  setCoverProduct('');setMediaProduct('');setCsvProduct('');setNotice('');setError('');
 };
 const clearProduct=()=>{
  if(shippingDirty||editor)return;
  if(tab==='catalog')focusCatalogRowOnLoad.current=focusedProduct?.id??'';
  setFocusedProduct(null);setReceivingSku('');setLabelSku('');setSelectedSku('');setShippingSku('');
  setCoverProduct('');setMediaProduct('');setCsvProduct('');setNotice('');setError('');
  setPage(tab==='catalog'?catalogReturnPage:0);
 };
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
    focusProductOnLoad.current=created.id;setCatalogReturnPage(page);setPage(0);setFocusedProduct({id:created.id,title:data.title});
   },editor.item?'Товар сохранён.':'Карточка готова. Теперь добавьте размеры и фото.'))closeEditor();
  }else if(editor.type==='point'){
   const data={name:formValue(form,'name'),pickupNote:formValue(form,'note'),isActive};
   if(await commit(()=>editor.item?apiPatch(endpoint+'/points/'+uid(editor.item.id),data):apiPost(endpoint+'/points',data),realStock?'Склад сохранён.':'Точка сохранена.'))closeEditor();
  }else{
   if(await commit(()=>{
    const color=formValue(form,'color')||null,size=formValue(form,'size')||null;
    if(Boolean(color)!==Boolean(size))throw new Error('Укажите цвет и размер вместе или оставьте оба поля пустыми.');
    const variant=formValue(form,'variant')||(color&&size?`${color} · ${size}`:'');
    if(!variant)throw new Error('Укажите название варианта.');
    const code=formValue(form,'code').toUpperCase();
    const data={...(code?{code}:{}),...(!editor.item?{requestKey:createSkuKey}:{}),variant,color,size,barcode:formValue(form,'barcode')||null,
     priceMinor:marketRoubles(formValue(form,'price')),isActive};
    return editor.item?apiPatch(endpoint+'/variants/'+uid(editor.item.id),data):apiPost(endpoint+'/products/'+uid(editor.product.id)+'/variants',data);
   },'Вариант сохранён.'))closeEditor();
  }
 }
 async function adjust(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(realStock||!currentSku||!currentPoint)return;
  const target=event.currentTarget,form=new FormData(target),amount=Number(formValue(form,'amount')),reason=formValue(form,'reason');
  if(!Number.isSafeInteger(amount)||amount<1||!reason){setError('Укажите целое количество и причину.');return}
  const requestKey=adjustKey??crypto.randomUUID();
  setAdjustKey(requestKey);
  const delta=formValue(form,'direction')==='subtract'?-amount:amount;
  if(await commit(()=>apiPost(endpoint+'/adjust',{skuId:selectedSku,warehouseId:selectedPoint,delta,reason,requestKey}),'Движение записано.')){
   setAdjustKey(null);target.reset();setMovementPage(0);
  }
 }
 return <StockPreparation.Provider key={realStock?'real-stock':'pilot'} value={realStock}><PageFrame title="USD Market" subtitle={commercial?'Каталог, складские документы и заказы.':realStock?'Каталог, складские документы и остатки.':'Каталог и склад. Реальные платежи отключены.'}>
  <section className="panel usd-market-admin">
   {status.data&&<div className="usd-market-workspace-bar">
    <p className="usd-market-mode" role="status">
     <strong>{commercial?'Коммерческий контур':realStock?'Рабочий склад':status.data.sandbox?'Тестовый режим':'Магазин'}</strong>
     <span>{commercial?'Рабочие заказы и фактические остатки.':realStock?'Документы меняют фактические остатки. Витрина закрыта.':status.data.sandbox?
      (status.data.storefrontOpen?'Реальные оплаты отключены':'Витрина закрыта · Новые тестовые заказы отключены'):
      status.data.storefrontOpen?'Реальные оплаты отключены':'Витрина закрыта'}</span>
    </p>
    {!realStock&&<button type="button" className="usd-market-text-action" disabled={busy||Boolean(quickProduct)||shippingDirty||editorDirty}
     onClick={()=>go('/admin/market?tab=settings')}>Настройки витрины</button>}
   </div>}
   {realStock&&<MarketCommercialReadiness go={go}/>}
   {resource.loading&&!resource.data&&<p role="status">{focusedProduct?'Загружаем товар…':'Загружаем магазин…'}</p>}
   {resource.failed&&!resource.data&&<p role="alert">Управление магазином недоступно. <button className="secondary-button" type="button" onClick={resource.retry}>Повторить</button></p>}
   {resource.data&&status.loading&&requested!=='catalog'&&<p role="status">Загружаем раздел…</p>}
   {resource.data&&(!status.loading||requested==='catalog')&&<>
    <nav className="usd-market-areas" aria-label="Области управления USD Market">
     {groups.map(group=><button type="button" key={group.id} aria-pressed={group.id===area.id}
      disabled={busy||Boolean(quickProduct)||shippingDirty||operatorWorking}
      onClick={()=>changeTab(selectMarketArea(groups,group.id,remembered))}>{group.label}</button>)}
    </nav>
    {area.tabs.length>1&&<nav className="usd-market-area-tabs" aria-label="Разделы выбранной области">
     {area.tabs.map(item=><button type="button" key={item.id} aria-pressed={item.id===tab}
      disabled={busy||Boolean(quickProduct)||shippingDirty||operatorWorking} onClick={()=>changeTab(item.id)}>{item.label}</button>)}
    </nav>}
    {editorDirty&&!editorVisible&&<div className="usd-market-draft-status">
     <p role="status">Есть несохранённые изменения.</p>
     <button className="usd-market-text-action" type="button" onClick={()=>changeTab(editorTab)}>Вернуться к редактированию</button>
    </div>}
    {waitingForOrders&&<div>{access.loading?<p role="status">Проверяем доступ к заказам…</p>:<p role="status">Коммерческие заказы сейчас недоступны. <button className="secondary-button" type="button" onClick={access.retry}>Проверить снова</button></p>}</div>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert" className="form-error-inline">{error}</p>}
   </>}
    {editor&&<form ref={editorRef} key={JSON.stringify(editor)} hidden={!editorVisible} className="usd-market-admin-form usd-market-basic-editor" onChange={()=>setEditorDirty(true)} onSubmit={event=>void saveEditor(event)} aria-label="Редактор магазина">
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
       <h2>{realStock?(editor.item?'Изменить склад':'Новый склад'):(editor.item?'Изменить точку':'Новая точка получения')}</h2>
       <label>{realStock?'Название склада':'Название точки'}<input name="name" defaultValue={editor.item?.name??''} maxLength={120} required/></label>
       <label>Примечание<textarea name="note" rows={3} maxLength={240} defaultValue={editor.item?.pickupNote??''}/></label>
       <label className="usd-market-check"><input name="active" type="checkbox" defaultChecked={editor.item?.isActive??false}/> {realStock?'Склад активен':'Доступна для тестового резерва'}</label>
      </>:<>
       <h2>{editor.item?'Изменить вариант':'Новый вариант'}: {editor.product.title}</h2>
       {editor.item&&<label>Артикул SKU<input name="code" value={editor.item.code} readOnly/></label>}
       <label>Название варианта<input name="variant" defaultValue={editor.item?.variant??''} maxLength={100}/></label>
       <label>Цвет<input name="color" defaultValue={editor.item?.color??''} maxLength={54}/></label>
       <label>Размер<input name="size" defaultValue={editor.item?.size??''} maxLength={32}/></label>
       <small>Для выбора цвета и размера заполните оба поля. Для обычного варианта оставьте их пустыми.</small>
       <label>Штрихкод производителя <span>(если есть)</span><input name="barcode" inputMode="numeric" defaultValue={editor.item?.barcode??''} maxLength={40} aria-describedby="market-barcode-help"/></label>
       <small id="market-barcode-help">Для собственного мерча оставьте поле пустым: складскую этикетку сформирует USD.</small>
       <label>Цена, ₽<input name="price" inputMode="decimal" defaultValue={editor.item?String(editor.item.priceMinor/100):''} maxLength={10} required/></label>
       <label className="usd-market-check"><input name="active" type="checkbox" defaultChecked={editor.item?.isActive??true}/> Вариант доступен</label>
       {!editor.item&&<details className="usd-market-article-override"><summary>Указать свой артикул</summary><label>Артикул SKU<input name="code" autoCapitalize="characters" maxLength={64} placeholder="Автоматически"/></label></details>}
      </>}
      <div className="garage-journal-actions"><button type="submit" className="primary-button">Сохранить</button>
       <button type="button" className="secondary-button" onClick={closeEditor}>Отмена</button></div>
     </fieldset>
    </form>}
   {resource.data&&(!status.loading||requested==='catalog')&&<>
    {focusedProduct&&['catalog','receiving','stock','labels','shippingProfiles'].includes(tab)&&<div className="usd-market-product-context" aria-label="Выбранный товар">
     <button className="usd-market-text-action" type="button" onClick={clearProduct} disabled={shippingDirty||busy||Boolean(quickProduct)||Boolean(editor)}>
      <ArrowLeft size={16} aria-hidden="true"/> Все товары
     </button>{tab!=='catalog'&&<strong>{focusedProduct.title}</strong>}
    </div>}
    {tab==='catalog'&&<>
     {!focusedProduct&&<div className="usd-market-catalog-heading">
      <h2>Товары</h2>
      {!editorVisible&&<button type="button" className="primary-button" disabled={busy||Boolean(editor)} onClick={()=>open({type:'product'})}>Добавить товар</button>}
     </div>}
     {!products.length&&!resource.loading&&!resource.failed&&<p>{focusedProduct?'Товар не найден.':status.data?.sandbox?'Тестовых товаров пока нет.':'Товаров пока нет.'}</p>}
     {!focusedProduct?<div className="usd-market-catalog-list">{products.map(product=><article key={product.id}>
      <div><h3>{product.title}</h3><small>{marketCategories[product.category]} · {product.isActive?'В каталоге':'Скрыт'} · Вариантов: {product.variants.length}</small></div>
      <button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)} aria-label={'Открыть товар: '+product.title}
       ref={node=>{if(node&&focusCatalogRowOnLoad.current===product.id){focusCatalogRowOnLoad.current='';node.focus()}}} onClick={()=>openProduct(product)}>
       <span>Открыть<span className="usd-market-catalog-action-object"> товар</span></span> <ChevronRight size={16} aria-hidden="true"/>
      </button>
     </article>)}</div>:<div className="usd-market-admin-list usd-market-product-detail">{products.filter(product=>product.id===focusedProduct.id).map(product=><article key={product.id}>
      <header className="usd-market-product-head">
       <div><h2 tabIndex={-1} ref={node=>{if(node&&focusProductOnLoad.current===product.id){focusProductOnLoad.current='';node.focus()}}}>{product.title}</h2><small>{marketCategories[product.category]} · {product.isActive?'В каталоге':'Скрыт'}</small></div>
       {quickProduct?.id!==product.id&&!editorVisible&&<button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'product',item:product})}>Изменить товар</button>}
      </header>
      {quickProduct?.id!==product.id&&!editorVisible&&<><div className="usd-market-product-tools" aria-label="Карточка товара">
       <button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-expanded={coverProduct===product.id}
        onClick={()=>{setCsvProduct('');setMediaProduct('');setCoverProduct(current=>current===product.id?'':product.id)}}>Обложка</button>
       {(product.variants.some(sku=>sku.color&&sku.size)||product.colorMedia?.some(row=>row.dormant))&&<button type="button" className="usd-market-text-action"
        disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-expanded={mediaProduct===product.id}
        onClick={()=>{setCsvProduct('');setCoverProduct('');setNewColor('');setMediaProduct(current=>current===product.id?'':product.id)}}>Цвета и фото</button>}
       {warehouse&&<button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-expanded={csvProduct===product.id}
        onClick={()=>{setCoverProduct('');setMediaProduct('');setCsvProduct(current=>current===product.id?'':product.id)}}>Варианты CSV</button>}
      </div>
      {coverProduct!==product.id&&mediaProduct!==product.id&&csvProduct!==product.id&&<div className="usd-market-product-variants-heading">
       <h3>Варианты · {product.variants.length}</h3>
       <div className="usd-market-variant-tools">
        {(hasSizeRun(product)||warehouse)&&<button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
         onClick={()=>open({type:'sku',product})}>Один вариант</button>}
        <button type="button" className="primary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
         onClick={()=>{if(hasSizeRun(product)||warehouse){setQuickProduct(product);setNotice('')}else open({type:'sku',product})}}>
         {hasSizeRun(product)?'Добавить размеры':warehouse?'Несколько вариантов':'Добавить вариант'}
        </button>
       </div>
      </div>}</>}
      {quickProduct?.id===product.id&&<MarketQuickVariants key={product.id} id={product.id} structured={hasSizeRun(quickProduct)}
       onSaved={(count,color)=>{
        setQuickProduct(null);
        if(color){setMediaProduct(product.id);setNewColor(color)}
        setNotice('Вариантов добавлено: '+count+(color?'.':'. Теперь можно принять поставку.'));
        resource.retry();
       }} onCancel={()=>setQuickProduct(null)}/>}
      {warehouse&&csvProduct===product.id&&<MarketVariantCsv key={product.id} id={product.id} onChange={resource.retry}/>}
      {coverProduct===product.id&&<MarketProductCover key={product.id} id={product.id} title={product.title}
       initialAsset={product.coverAssetId??null} onChange={resource.retry}/>}
      {mediaProduct===product.id&&<MarketProductColorMedia key={product.id} id={product.id} media={product.colorMedia??[]} cover={product.coverAssetId} startColor={newColor}
       colors={product.variants.flatMap(sku=>sku.color&&sku.size?[sku.color]:[])} onChange={resource.retry}/>}
      {product.variants.some(sku=>sku.isActive&&sku.color&&sku.size)&&product.variants.some(sku=>sku.isActive&&(!sku.color||!sku.size))&&
       <p role="status">Для выбора по цвету заполните цвет и размер у всех активных вариантов через «Изменить вариант».</p>}
      {!editorVisible&&!quickProduct&&
      (product.variants.length===0?<p className="usd-market-variant-empty">Добавьте вариант с ценой, чтобы вести для него остатки.</p>:
      <ul className="usd-market-sku-list">{orderedSkus(product.variants).map(sku=><li key={sku.id}>
       <div><strong>{sku.color&&sku.size?`${sku.color} · ${sku.size}`:sku.variant}</strong><small>{sku.code}{sku.isActive?'':' · отключён'}</small></div>
       <span>{price(sku.priceMinor)}</span>
       <div className="usd-market-sku-actions">
        <button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)} aria-label={'Изменить вариант: '+sku.code} onClick={()=>open({type:'sku',product,item:sku})}>Изменить вариант</button>
        <details className="usd-market-sku-more"><summary aria-label={'Действия: '+sku.code}>Склад и этикетка <ChevronDown size={16} aria-hidden="true"/></summary>
         <div>
          <button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
           aria-label={'Остатки: '+sku.code} onClick={()=>{
            setFocusedProduct(product);setPage(0);setSelectedSku(sku.id);setSelectedPoint('');setMovementPage(0);setAdjustKey(null);changeTab('stock');
           }}>Остатки</button>
          <button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
           aria-label={'Этикетка: '+sku.code} onClick={()=>{setPage(0);setFocusedProduct(product);changeTab('labels',sku.id)}}>Этикетка</button>
          {warehouse&&sku.isActive&&<button type="button" className="usd-market-text-action" disabled={busy||Boolean(editor)||Boolean(quickProduct)}
           aria-label={'Принять поставку: '+sku.variant} onClick={()=>{setPage(0);setFocusedProduct(product);changeTab('receiving',sku.id)}}>Принять поставку</button>}
         </div>
        </details>
       </div>{realStock&&<MarketCommercialClassification skuId={sku.id} code={sku.code}/>}</li>)}</ul>)}
     </article>)}</div>}
    </>}
    {tab==='points'&&<>
     {!editorVisible&&<button type="button" className="primary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'point'})}>{realStock?'Добавить склад':'Добавить точку'}</button>}
     <div className="usd-market-admin-list">{points.map(point=><article key={point.id}><h3>{point.name}</h3>
      <p>{realStock?(point.isActive?'Активен':'Неактивен'):(point.isActive?'Доступна':'Закрыта')} · {point.pickupNote}</p>
      <button type="button" className="secondary-button" disabled={busy||Boolean(editor)||Boolean(quickProduct)} onClick={()=>open({type:'point',item:point})}>{realStock?'Изменить склад':'Изменить точку'}</button>
     </article>)}</div>
    </>}
    {tab==='shippingProfiles'&&realStock&&<section aria-label="Упаковка и отправка" className="usd-market-admin-form">
     <h2>Подготовка к доставке</h2><p>Запишите реальные замеры одной упакованной позиции и данные места отправления. Тарифы и отправка пока не включены.</p>
     <div className="garage-journal-actions" aria-label="Настройки доставки">
      <button type="button" className="usd-market-text-action" aria-pressed={shippingMode==='sku'} disabled={shippingDirty} onClick={()=>setShippingMode('sku')}>Упаковка товара</button>
      <button type="button" className="usd-market-text-action" aria-pressed={shippingMode==='warehouse'} disabled={shippingDirty} onClick={()=>setShippingMode('warehouse')}>Место отправки</button>
     </div>
     {shippingMode==='sku'?<>{!shippingDirty&&<MarketStockProductScan onPicked={item=>{setFocusedProduct({id:item.productId,title:item.productTitle});setPage(0);setShippingSku(item.id)}}/>}
      <label>Вариант товара<select aria-label="Вариант товара для упаковки" value={shippingSku} disabled={shippingDirty} onChange={event=>setShippingSku(event.target.value)}><option value="">Выберите вариант</option>{variants.map(item=><option key={item.sku.id} value={item.sku.id}>{item.title} · {item.sku.variant} · {item.sku.code}</option>)}</select></label></>:<label>Склад<select aria-label="Склад отправления" value={shippingWarehouse} disabled={shippingDirty} onChange={event=>setShippingWarehouse(event.target.value)}><option value="">Выберите склад</option>{points.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
     {shippingTarget&&<MarketShippingProfileForm target={shippingTarget} onDirtyChange={setShippingDirty}/>}
     {shippingDirty&&<p role="status">Сохраните или отмените изменения перед переходом к другой позиции.</p>}
    </section>}
    {tab==='orders'&&commercial&&<MarketCommercialOrders key={operatorId} operatorId={operatorId} warehouses={points} initialOrder={requestedOrder} onOrderChange={setRequestedOrder} onWorkingChange={setOperatorWorking}/>}
    {tab==='orders'&&status.data?.sandbox&&<MarketOrderBoard operatorId={operatorId} onStockChange={resource.retry} points={points} onIssue={orderId=>changeTab('issue',orderId)}/>}
    {tab==='issue'&&status.data?.sandbox&&<MarketPickupDesk key={operatorId+':'+requestedOrder} initialOrder={requestedOrder} onIssued={resource.retry} eventProof={status.data?.eventPickupProof===true&&status.data.offline!==true}/>}
    {tab==='returns'&&status.data?.sandbox&&<MarketReturnDesk operatorId={operatorId} onStockChange={resource.retry}/>}
    {tab==='transfers'&&realStock&&<section aria-label="Перемещения товара"><h2>Перемещения товара</h2><MarketTransferDocuments operatorId={operatorId} dispatchEnabled points={points} variants={variants} onChange={resource.retry}/></section>}
    {tab==='transfers'&&status.data?.sandbox&&<MarketTransfers operatorId={operatorId} points={points} variants={variants} onChange={resource.retry}/>}
    {tab==='stockReport'&&warehouse&&<MarketStockReport points={points}/>}
    {tab==='stockJournal'&&warehouse&&<MarketStockJournal points={points}/>}
    {tab==='preorder'&&status.data?.sandbox&&<MarketPreorderAdmin variants={variants}/>}
    {tab==='custody'&&status.data?.offline&&<MarketCustody points={points}/>}
    {tab==='settlement'&&status.data?.sandbox&&<MarketSettlement/>}
    {tab==='providerSetup'&&status.data?.sandbox&&<MarketProviderOnboarding/>}
    {tab==='shipments'&&status.data?.sandbox&&<MarketShipmentDesk onChange={resource.retry}/>}
    {tab==='deskAccess'&&status.data?.sandbox&&<MarketDeskAccess points={points}/>}
    {tab==='writeoffs'&&realStock&&<MarketWriteoffs operatorId={operatorId} points={points} onChange={resource.retry} initialDocument={requestedWriteoff} onCloseDocument={()=>setRequestedWriteoff('')}/>}
    {tab==='counts'&&warehouse&&<MarketCounts points={points} variants={variants} onChange={resource.retry}/>}
    {tab==='receiving'&&warehouse&&<MarketReceiving key={operatorId+':'+receivingSku} operatorId={operatorId} initialSku={receivingSku} points={points} variants={variants} onChange={resource.retry}/>}
    {(tab==='stock'||tab==='catalog'||tab==='labels'||tab==='preorder'||tab==='shippingProfiles'&&shippingMode==='sku')&&!(tab==='catalog'&&focusedProduct)&&(page>0||resource.data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы товаров">
     <button type="button" className="secondary-button" disabled={!page||busy||shippingDirty} onClick={()=>{setShippingSku('');setPage(n=>n-1)}}>Назад</button>
     <button type="button" className="secondary-button" disabled={!resource.data.hasMore||busy||shippingDirty} onClick={()=>{setShippingSku('');setPage(n=>n+1)}}>Дальше</button>
    </nav>}
   </>}
    {tab==='stock'&&catalog&&<>
     {!busy&&!adjustKey&&<MarketStockProductScan onPicked={item=>{
      setFocusedProduct({id:item.productId,title:item.productTitle});setPage(0);
      setSelectedSku(item.id);setMovementPage(0);setAdjustKey(null);
     }}/>}
     {resource.data&&<><form key={selectedSku} className="usd-market-admin-form" onSubmit={event=>void adjust(event)} aria-label={realStock?'Остатки товара':'Движение товара'} onChange={()=>setAdjustKey(null)}>
      <fieldset disabled={busy}>
       <h2>{realStock?'Остатки товара':'Движение товара'}</h2>
       <label>{realStock?'Склад':'Точка получения'}<select aria-label={realStock?'Склад':'Точка получения'} value={currentPoint?.id??''} required onChange={event=>{setSelectedPoint(event.target.value);setMovementPage(0)}}>
        <option value="">{realStock?'Выберите склад':'Выберите точку'}</option>{points.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}
       </select></label>
       <label>Вариант товара<select aria-label="Вариант товара" value={currentSku?.id??''} required onChange={event=>{setSelectedSku(event.target.value);setMovementPage(0)}}>
        <option value="">Выберите SKU</option>{variants.map(({sku,title})=><option key={sku.id} value={sku.id}>{sku.code} · {title} · {sku.variant}</option>)}
       </select></label>
       {currentSku&&currentPoint&&<p>На складе: {inventory?.onHand??0} · В резерве: {inventory?.reserved??0} · Доступно: {(inventory?.onHand??0)-(inventory?.reserved??0)}</p>}
       {!realStock&&<><label>Операция<select name="direction"><option value="add">Приход</option><option value="subtract">Списание</option></select></label>
       <label>Количество<input name="amount" type="number" inputMode="numeric" min={1} max={1000000} step={1} required/></label>
       <label>Причина<input name="reason" maxLength={240} required/></label>
       <button type="submit" className="primary-button" disabled={!currentSku||!currentPoint}>Записать движение</button></>}
      </fieldset>
     </form>
     {inventory?.id&&<section aria-label="История движений"><h2>История движений</h2>
      {movements.loading&&!movements.data&&<p role="status">Загружаем историю…</p>}
      {movements.failed&&<p role="alert">Не удалось загрузить историю. <button type="button" className="secondary-button" onClick={movements.retry}>Повторить</button></p>}
      <ul>{movements.data?.items.map(move=><li key={move.id}>
       <strong>{move.label??movementType[move.kind]}</strong> · {marketTime(move.createdAt)} · {move.reason}
       {' · остаток '+move.onHandAfter+', резерв '+move.reservedAfter+(move.quarantineDelta?' · карантин '+(move.quarantineDelta>0?'+':'')+move.quarantineDelta:'')}
       {realStock&&move.writeoffDocumentId&&<button type="button" className="secondary-button" onClick={()=>changeTab('writeoffs',move.writeoffDocumentId!)}>Открыть списание</button>}
      </li>)}</ul>
      {(movementPage>0||movements.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы движений">
       <button type="button" className="secondary-button" disabled={!movementPage} onClick={()=>setMovementPage(n=>n-1)}>Назад</button>
       <button type="button" className="secondary-button" disabled={!movements.data?.hasMore} onClick={()=>setMovementPage(n=>n+1)}>Дальше</button>
      </nav>}
     </section>}
     </>}
    </>}
   {tab==='labels'&&catalog&&<MarketLabels variants={variants} initialSku={labelSku} loading={resource.loading}/> }
  </section>
 </PageFrame></StockPreparation.Provider>;
}
