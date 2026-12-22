import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Plus,Trash2} from 'lucide-react';
import {apiPost} from '../api';
import {SearchableSelect} from '../admin/FormComponents';
import {usePublicResource} from '../public/use-public-resource';
import {maxReceiptLines,receiptLines,type ReceiptLine,type ReceiptLineInput} from './market-receipt-document';
import {price} from './market-model';
import MarketStockProductScan,{type FoundStockProduct} from './MarketStockProductScan';

const endpoint='/market/admin/sandbox/receiving/documents';
type Point={id:string;name:string;isActive:boolean};
type Supplier={id:string;name:string;isActive:boolean};
type Choice={sku:{id:string;code:string;variant:string};title:string};
type Option={id:string;label:string;code?:string};
type Draft={key:number;label?:string;code?:string}&ReceiptLineInput;
const skuLabel=({title,variant,code}:{title:string;variant:string;code:string})=>[title,variant,code].filter(Boolean).join(' · ');
function ReceiptSku({row,index,options,used,onPick}:{row:Draft;index:number;options:readonly Option[];used:ReadonlySet<string>;onPick:(option:Option)=>void}){
 const [query,setQuery]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{const handle=setTimeout(()=>setSearch(query.trim().slice(0,100)),160);return()=>clearTimeout(handle)},[query]);
 const products=usePublicResource<{items:{id:string;code:string;variant:string;title:string}[]}>(search.length>1?
  '/market/admin/sandbox/receiving/skus?q='+encodeURIComponent(search):'');
 const merged=new Map<string,Option>();
 for(const option of options)merged.set(option.id,option);
 for(const sku of products.data?.items??[])merged.set(sku.id,{id:sku.id,label:skuLabel(sku),code:sku.code});
 if(row.skuId&&row.label)merged.set(row.skuId,{id:row.skuId,label:row.label,code:row.code});
 return <div className="usd-market-receipt-product">
  <label>Товар<SearchableSelect ariaLabel={`Товар, строка ${index+1}`} value={row.skuId}
   options={[...merged.values()].filter(option=>option.id===row.skuId||!used.has(option.id))}
   onChange={id=>onPick(merged.get(id)??{id:'',label:''})} onQueryChange={setQuery} placeholder="Название или артикул"/></label>
  {row.skuId&&merged.get(row.skuId)?.code&&<small className="usd-market-receipt-sku-code">Артикул: {merged.get(row.skuId)?.code}</small>}
  {products.loading&&<small role="status">Ищем по каталогу…</small>}
  {products.failed&&<button type="button" className="secondary-button" onClick={products.retry}>Повторить поиск товаров</button>}
 </div>;
}
type Payload={warehouseId:string;supplierId:string;batchCode:string;receivedOn:string;requestKey:string;lines:ReceiptLine[]};
type ReceiptItem=ReceiptLine&{lotId:string;code:string;variant:string;title:string};
type Receipt={id:string;batchCode:string;lineCount:number;totalQuantity:number;receivedOn:string;warehouse:{name:string};supplier:{name:string};lines:ReceiptItem[]};
const newLine=(key:number,skuId=''):Draft=>({key,skuId,quantity:'1',price:''});

export default function MarketReceiptDocument({points,suppliers,variants,initialSku,onPosted}:{
 points:readonly Point[];suppliers:readonly Supplier[];variants:readonly Choice[];initialSku?:string;onPosted:()=>void;
}){
 const seq=useRef(1),locked=useRef(false),pending=useRef<Payload|null>(null);
 const [warehouseId,setWarehouse]=useState(''),[supplierId,setSupplier]=useState(''),[batchCode,setBatch]=useState(''),[receivedOn,setDate]=useState('');
 const [lines,setLines]=useState<Draft[]>(()=>[newLine(0,initialSku)]);
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const [validation,setValidation]=useState(false),[error,setError]=useState(''),[posted,setPosted]=useState<{batchCode:string;lineCount:number;totalQuantity:number}>();
 const listing=usePublicResource<{items:Receipt[];hasMore:boolean}>(endpoint+'?page='+page);
 const options=variants.map(entry=>({id:entry.sku.id,label:skuLabel({...entry.sku,title:entry.title}),code:entry.sku.code}));
 const prepared=receiptLines(lines,new Set([...options.map(row=>row.id),...lines.filter(row=>row.label).map(row=>row.skuId)]));
 const used=new Set(lines.map(row=>row.skuId));
 const active=points.filter(row=>row.isActive);
 const lockedInputs=busy||uncertain;
 const update=(key:number,patch:Partial<Omit<Draft,'key'>>)=>{if(!lockedInputs)setLines(rows=>rows.map(row=>row.key===key?{...row,...patch}:row))};
 const addScanned=({id,label,code}:FoundStockProduct)=>{
  if(locked.current||lockedInputs)throw Error('Сначала завершите проверку накладной.');
  if(used.has(id))throw Error('Этот товар уже в накладной. Измените количество в его строке.');
  const free=lines.find(row=>!row.skuId);
  if(!free&&lines.length>=maxReceiptLines)throw Error('В накладной больше нет места для новых строк.');
  if(free)update(free.key,{skuId:id,label,code});
  else setLines(rows=>[...rows,{...newLine(seq.current++,id),label,code}]);
 };
 const confirmReceipt=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(locked.current)return;
  setValidation(true);setError('');setPosted(undefined);
  const retry=pending.current;
  if(!retry&&(!active.some(row=>row.id===warehouseId)||!suppliers.some(row=>row.id===supplierId)||!batchCode.trim()||!receivedOn||prepared.error))return;
  const payload=retry??{warehouseId,supplierId,batchCode:batchCode.trim(),receivedOn,requestKey:crypto.randomUUID(),lines:prepared.lines};
  locked.current=true;pending.current=payload;setBusy(true);
  try{
   const result=await apiPost<Receipt>(endpoint,payload);
   if(!result?.id||!Number.isSafeInteger(result.lineCount)||!Number.isSafeInteger(result.totalQuantity))throw Error('Не получено подтверждение склада.');
   pending.current=null;setUncertain(false);setPosted(result);setLines([newLine(seq.current++)]);setBatch('');setValidation(false);setPage(0);listing.retry();onPosted();
  }catch(e){
   const code=(e as {status?:number}|null)?.status;
   const known=[400,403,404,409,422].includes(code??0);
   setUncertain(!known);
   if(known)pending.current=null;
   setError(known?(e instanceof Error?e.message:'Накладная не проведена.'): 'Ответ склада не получен. Повторите проверку той же накладной. Строки не будут добавлены дважды.');
  }finally{locked.current=false;setBusy(false)}
 };
 return <div className="usd-market-receipt">
  {!lockedInputs&&<MarketStockProductScan onPicked={addScanned}/> }
  <form className="usd-market-admin-form usd-market-receipt-form" aria-label="Новая приходная накладная" onSubmit={confirmReceipt}>
   <header><span>Склад / Поставки</span><h3>Новая приходная накладная</h3><p>Один склад, один поставщик. Остатки изменятся сразу по всем строкам после проведения.</p></header>
   <fieldset disabled={lockedInputs}>
    <div className="usd-market-receipt-header">
     <label>Поставщик<select aria-label="Поставщик" value={supplierId} onChange={event=>setSupplier(event.target.value)} required><option value="">Выберите поставщика</option>
      {suppliers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
     <label>Склад<select aria-label="Склад" value={warehouseId} onChange={event=>setWarehouse(event.target.value)} required><option value="">Выберите склад</option>
      {active.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
     <label>Номер накладной<input value={batchCode} onChange={event=>setBatch(event.target.value)} maxLength={64} required/></label>
     <label>Дата прихода<input type="date" value={receivedOn} onChange={event=>setDate(event.target.value)} required/></label>
    </div>
    <div className="usd-market-receipt-items" role="group" aria-label="Позиции накладной">
     {lines.map((row,index)=><div className="usd-market-receipt-row" key={row.key} role="group" aria-label={`Строка ${index+1}`}>
      <ReceiptSku row={row} index={index} options={options} used={used} onPick={option=>update(row.key,{skuId:option.id,label:option.label,code:option.code})}/>
      <label>Количество<input inputMode="numeric" value={row.quantity} onChange={event=>update(row.key,{quantity:event.target.value})} maxLength={7} required/></label>
      <label>Закупка за шт., ₽<input inputMode="decimal" value={row.price} onChange={event=>update(row.key,{price:event.target.value})} maxLength={10} required/></label>
      <button type="button" className="secondary-button usd-market-receipt-remove" disabled={lines.length===1} aria-label={`Убрать строку ${index+1}`} onClick={()=>setLines(rows=>rows.filter(current=>current.key!==row.key))}><Trash2 size={16} aria-hidden/></button>
     </div>)}
    </div>
    <button type="button" className="secondary-button usd-market-receipt-add" onClick={()=>setLines(rows=>[...rows,newLine(seq.current++)])}
     disabled={lines.length>=maxReceiptLines}><Plus size={16} aria-hidden/> Добавить товар</button>
   </fieldset>
   <footer className="usd-market-receipt-footer">
    <div aria-live="polite">
     <strong>{prepared.error?'Итого появится после заполнения строк':price(prepared.totalMinor)}</strong>
     {!prepared.error&&<small>Позиций: {prepared.lines.length} · Всего: {prepared.totalQuantity} шт.</small>}
    </div>
    <button type="submit" className="primary-button" disabled={busy}>{busy?'Проверяем…':uncertain?'Проверить накладную':'Провести накладную'}</button>
   </footer>
   {validation&&!uncertain&&prepared.error&&!posted&&<p role="alert">{prepared.error}</p>}
   {error&&<p role="alert">{error}</p>}
   {posted&&<p role="status">Накладная № {posted.batchCode} проведена. Позиций: {posted.lineCount}. Принято: {posted.totalQuantity} шт.</p>}
  </form>
  <section className="usd-market-receipt-register" aria-label="Проведённые накладные">
   <h3>Проведённые накладные</h3>
   {listing.loading&&!listing.data&&<p role="status">Загружаем накладные…</p>}
   {listing.failed&&<p role="alert">Не удалось загрузить накладные. <button className="secondary-button" type="button" onClick={listing.retry}>Повторить</button></p>}
   {listing.data?.items.length===0&&<p>Проведённых накладных ещё нет.</p>}
   <ul>{listing.data?.items.map(row=><li key={row.id}><div><strong>№ {row.batchCode}</strong><small>{row.receivedOn} · {row.supplier.name} → {row.warehouse.name}</small></div>
    <div><strong>{row.totalQuantity} шт.</strong><small>Позиций: {row.lineCount}</small></div>
    {row.lines?.length>0&&<details><summary>Состав накладной № {row.batchCode}</summary><ul>{row.lines.map(line=><li key={line.lotId}>
     <div><strong>{line.title}</strong><small>{line.variant} · {line.code}</small></div>
     <div><strong>{line.quantity} шт.</strong><small>{price(line.unitCostMinor)} за шт.</small></div>
    </li>)}</ul></details>}
   </li>)}</ul>
   {(page>0||listing.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы накладных">
    <button className="secondary-button" type="button" disabled={!page||listing.loading} onClick={()=>setPage(value=>value-1)}>Назад</button>
    <button className="secondary-button" type="button" disabled={!listing.data?.hasMore||listing.loading} onClick={()=>setPage(value=>value+1)}>Дальше</button>
   </nav>}
  </section>
 </div>;
}
