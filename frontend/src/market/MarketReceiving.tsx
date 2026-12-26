import {useStockBase,useRealStock} from './market-stock-context';
import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {price} from './market-model';
import MarketReceiptDocument from './MarketReceiptDocument';
import MarketStockProductScan,{type FoundStockProduct} from './MarketStockProductScan';

type Point={id:string;name:string;isActive:boolean};
type Choice={sku:{id:string;code:string;variant:string};title:string;productId:string};
type Supplier={id:string;name:string;isActive:boolean};
type Lot={id:string;batchCode:string;quantity:number;unitCostMinor:number;receivedOn:string;
 sku:{code:string;variant:string;product:{title:string}};warehouse:{name:string};supplier:{name:string}};

function cost(value:string){
 const text=value.trim().replace(',','.');
 if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(text))return null;
 const n=Math.round(Number(text)*100);
 return n>=0&&n<=10_000_000?n:null;
}
export default function MarketReceiving({points,variants,onChange,operatorId,initialSku=''}:{operatorId:string;points:Point[];variants:Choice[];onChange:()=>void;initialSku?:string}){
 const base=useStockBase(),realStock=useRealStock(),endpoint=base+'/receiving',supplierPath=base+'/suppliers';
 const activePoints=points.filter(row=>row.isActive);
 const [sku,setSku]=useState(initialSku),[point,setPoint]=useState(''),[supplier,setSupplier]=useState(''),[supplierName,setSupplierName]=useState('');
 const [batch,setBatch]=useState(''),[date,setDate]=useState(''),[quantity,setQuantity]=useState('1'),[unitPrice,setUnitPrice]=useState('');
 const [page,setPage]=useState(0),[key,setKey]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [scanned,setScanned]=useState<FoundStockProduct|null>(null);
 const [lastReceipt,setLastReceipt]=useState<{batch:string;productId:string;sku:string}|null>(null);
 const data=usePublicResource<{suppliers:Supplier[];lots:Lot[];hasMore:boolean;receiptDocuments?:true}>(endpoint+'?page='+page);
 const suppliers=(data.data?.suppliers??[]).filter(row=>row.isActive),quantityNum=Number(quantity),minor=cost(unitPrice);
 const needsSupplier=Boolean(data.data&&!data.failed&&!suppliers.length);
 const valid=Boolean((scanned?.id===sku||variants.some(row=>row.sku.id===sku))&&point&&supplier&&batch.trim()&&date&&Number.isInteger(quantityNum)&&quantityNum>0&&quantityNum<=1000000&&minor!==null);
 function changed(){setKey(null);setError('');setNotice('')}
 async function addSupplier(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!supplierName.trim()||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const next=await apiPost<Supplier>(supplierPath,{name:supplierName.trim(),isActive:true});setSupplier(next.id);
   setSupplierName('');setNotice(realStock?'Поставщик добавлен.':'Тестовый поставщик добавлен.');data.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось добавить поставщика.')}
  finally{setBusy(false)}
 }
 async function toggle(item:Supplier){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   await apiPatch(supplierPath+'/'+encodeURIComponent(item.id),{name:item.name,isActive:!item.isActive});
   if(item.isActive&&supplier===item.id)setSupplier('');
   setNotice(item.isActive?'Поставщик отключён для новых партий.':'Поставщик снова активен.');data.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось изменить поставщика.')}
  finally{setBusy(false)}
 }
 async function record(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid||minor===null||busy)return;
  setBusy(true);setError('');setNotice('');
  const requestKey=key??crypto.randomUUID();setKey(requestKey);
  try{
   await apiPost(endpoint,{skuId:sku,warehouseId:point,supplierId:supplier,batchCode:batch.trim(),receivedOn:date,quantity:quantityNum,unitCostMinor:minor,requestKey});
   const product=variants.find(row=>row.sku.id===sku);
   const productId=product?.productId??(scanned?.id===sku?scanned.productId:null);
   setLastReceipt(productId?{batch:batch.trim(),productId,sku}:null);
   setKey(null);setBatch('');setPage(0);setNotice('Тестовый приход записан. Остаток обновлён один раз.');data.retry();onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось записать приход.')}
  finally{setBusy(false)}
 }
 const supplierForm=<form className="usd-market-admin-form" aria-label="Новый поставщик" onSubmit={event=>void addSupplier(event)}>
  <label>Название поставщика<input value={supplierName} maxLength={120} disabled={busy} onChange={event=>setSupplierName(event.target.value)} required/></label>
  <button className={needsSupplier?'primary-button':'secondary-button'} type="submit" disabled={!supplierName.trim()||busy}>Добавить поставщика</button>
 </form>;
 return <section className="usd-market-returns" aria-label="Поставщики и приходные партии">
  <h2>Поставки и партии</h2><p>{!realStock&&'Только тестовые сведения. '}{needsSupplier?'Добавьте поставщика, чтобы провести первую накладную.':'Закупочная цена сохраняется в партии; это не расчёт остатка по партиям или маржи.'}</p>
  {notice&&<p role="status">{notice}</p>}
  {notice&&lastReceipt&&variants.some(row=>row.productId===lastReceipt.productId&&row.sku.id!==lastReceipt.sku)&&
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>{
    setBatch(lastReceipt.batch);setSku('');setQuantity('');setLastReceipt(null);changed();
   }}>Ещё вариант этой партии</button>}{error&&<p role="alert">{error}</p>}
  {data.loading&&!data.data&&<p role="status">Загружаем партии…</p>}
  {data.failed&&<p role="alert">Партии недоступны. <button className="secondary-button" onClick={data.retry}>Повторить</button></p>}
  {needsSupplier&&supplierForm}
  {data.data&&(!needsSupplier||data.data.suppliers.length>0)&&<details><summary>Поставщики</summary>
   {!needsSupplier&&supplierForm}
   <ul className="usd-market-return-list">{data.data.suppliers.map(item=><li key={item.id}><strong>{item.name}</strong> · {item.isActive?'Активен':'Отключён'}{' '}
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>void toggle(item)}>{item.isActive?'Отключить':'Включить'}</button>
   </li>)}</ul>
  </details>}
  {data.data&&!realStock&&suppliers.length>0&&data.data.receiptDocuments!==true&&!busy&&!key&&<MarketStockProductScan onPicked={item=>{setScanned(item);setSku(item.id);changed();}}/>}
  {data.data?.receiptDocuments===true?<MarketReceiptDocument operatorId={operatorId} points={points} suppliers={suppliers} variants={variants} initialSku={initialSku} onPosted={()=>{data.retry();onChange()}}/>:!realStock&&suppliers.length>0&&<form className="usd-market-admin-form" aria-label="Приход новой партии" onSubmit={event=>void record(event)}>
   <div className="form-grid-2">
    <label>Поставщик<select aria-label="Поставщик" value={supplier} disabled={busy} onChange={event=>{setSupplier(event.target.value);changed()}}><option value="">Выберите поставщика</option>
     {suppliers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <label>Товар<select aria-label="Товар" value={sku} disabled={busy} onChange={event=>{setSku(event.target.value);changed()}}><option value="">Выберите товар</option>
     {scanned&&!variants.some(row=>row.sku.id===scanned.id)&&<option value={scanned.id}>{scanned.label}</option>}
     {variants.map(row=><option key={row.sku.id} value={row.sku.id}>{row.title} · {row.sku.variant} · {row.sku.code}</option>)}</select></label>
    <label>Склад<select aria-label="Склад" value={point} disabled={busy} onChange={event=>{setPoint(event.target.value);changed()}}><option value="">Выберите склад</option>
     {activePoints.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <label>Код партии<input value={batch} maxLength={64} required disabled={busy} onChange={event=>{setBatch(event.target.value);changed()}}/></label>
    <label>Дата прихода<input type="date" value={date} required disabled={busy} onChange={event=>{setDate(event.target.value);changed()}}/></label>
    <label>Количество<input type="number" min={1} max={1000000} step={1} value={quantity} required disabled={busy} onChange={event=>{setQuantity(event.target.value);changed()}}/></label>
    <label>Закупка за штуку, ₽<input inputMode="decimal" value={unitPrice} maxLength={10} required disabled={busy} onChange={event=>{setUnitPrice(event.target.value);changed()}}/></label>
   </div>
   {minor!==null&&Number.isSafeInteger(quantityNum)&&quantityNum>0&&quantityNum<=1000000&&<p>Тестовая себестоимость партии: {price(minor*quantityNum)}</p>}
   <button className="primary-button" type="submit" disabled={!valid||busy}>Записать тестовый приход</button>
  </form>}
  {data.data?.receiptDocuments===true&&<h3>История партий по товарам</h3>}
  {data.data?.lots.length===0&&<p>Приходных партий ещё нет.</p>}
  <div className="usd-market-admin-list">{data.data?.lots.map(row=><article key={row.id}>
   <small>{row.receivedOn} · {row.batchCode} · {row.warehouse.name}</small>
   <h3>{row.sku.product.title} · {row.sku.variant}</h3>
   <p>{row.sku.code} · {row.supplier.name} · {row.quantity} шт. · {price(row.unitCostMinor)} за шт.</p>
  </article>)}</div>
  {(page>0||data.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы приходов">
   <button className="secondary-button" type="button" onClick={()=>setPage(value=>value-1)} disabled={!page||busy}>Назад</button>
   <button className="secondary-button" type="button" onClick={()=>setPage(value=>value+1)} disabled={!data.data?.hasMore||busy}>Дальше</button>
  </nav>}
 </section>;
}
