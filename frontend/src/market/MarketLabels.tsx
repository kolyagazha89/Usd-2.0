import {useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {QRCodeSVG} from 'qrcode.react';
import {ean13Pattern,labelQuantity,marketManufacturerLabel} from './market-label-model';

import {code128Modules,marketPrintSymbol,labelModuleMm,printRun,type PaperFormat} from './market-print-symbol';
import './market-print-labels.css';

type Choice={sku:{id:string;code:string;variant:string;barcode:string|null;color?:string|null;size?:string|null};title:string};
type Kind=NonNullable<ReturnType<typeof marketPrintSymbol>|ReturnType<typeof marketManufacturerLabel>>;
type PrintSource='stock'|'manufacturer';
type QueuedLabel={id:string;copies:number;item:Choice};

function labelSnapshot({title,sku:{id,code,variant,barcode,color,size}}:Choice):Choice{
 return {title,sku:{id,code,variant,barcode,color,size}};
}
function sameLabel(a:Choice,b:Choice){
 return a.title===b.title&&a.sku.code===b.sku.code&&a.sku.variant===b.sku.variant&&a.sku.barcode===b.sku.barcode
  &&a.sku.color===b.sku.color&&a.sku.size===b.sku.size;
}

function LinearLabel({data}:{data:string}){
 const pattern=ean13Pattern(data);
 if(!pattern)return null;
 return <svg className="usd-market-label-ean" width="37.29mm" height="25.93mm" viewBox="0 0 113 78.58" role="img" aria-label={'Штрихкод EAN-13 '+data}>
  <rect width="113" height="78.58" fill="#fff"/>
  {Array.from(pattern,(bit,index)=>bit==='1'&&<rect key={index} x={index+11} y={0} width={1} height={index<3||index>=92||index>=45&&index<=49?74.4:69.24} fill="#000"/>)}
  <text x="1" y="77" textLength="6.8" lengthAdjust="spacingAndGlyphs" fontSize="8.2" fill="#000">{data[0]}</text>
  <text x="15" y="77" textLength="39" lengthAdjust="spacing" fontSize="8.2" fill="#000">{data.slice(1,7)}</text>
  <text x="61" y="77" textLength="39" lengthAdjust="spacing" fontSize="8.2" fill="#000">{data.slice(7)}</text>
 </svg>;
}

function InternalBarcode({data,paper}:{data:string;paper:PaperFormat}){
 const bits=code128Modules(data),moduleMm=labelModuleMm[paper];if(!bits)return null;
 const bars=Array.from(bits.matchAll(/1+/g),match=><rect key={match.index} x={match.index} y={0} width={match[0].length} height={50}/>);
 return <svg className="usd-mark-label-code128" role="img" aria-label={'Внутренний штрихкод '+data}
  width={bits.length*moduleMm+'mm'} height={50*moduleMm+'mm'} viewBox={'0 0 '+bits.length+' 50'}>
  <rect x={0} y={0} width={bits.length} height={50} fill="white"/><g fill="black" shapeRendering="crispEdges">{bars}</g>
 </svg>;
}
function optionName(item:Choice){
 return item.sku.color&&item.sku.size?item.sku.color+' · '+item.sku.size:item.sku.variant;
}
function Label({item,kind,paper}:{item:Choice;kind:Kind;paper:PaperFormat}){
 return <article className={'usd-market-label-card market-print-card market-print-card--'+paper}>
  <header><strong title={item.title}>{item.title}</strong><span title={optionName(item)}>{optionName(item)}</span></header>
  {kind.format==='EAN13'?<LinearLabel data={kind.data}/>:kind.format==='CODE128'?<InternalBarcode data={kind.data} paper={paper}/>:
   <QRCodeSVG value={kind.data} size={120} level="M" marginSize={4} title={'Внутренний QR товара '+item.sku.code} className="usd-market-label-qr"/>}
  <code>{kind.format==='EAN13'?'EAN-13 производителя · ':''}{item.sku.code}</code>
 </article>;
}

export default function MarketLabels({variants,initialSku='',loading=false}:{variants:Choice[];initialSku?:string;loading?:boolean}){
 const [id,setId]=useState(initialSku),[raw,setRaw]=useState('1'),[paper,setPaper]=useState<PaperFormat>('a4');
 const [source,setSource]=useState<PrintSource>('stock');
 const [queued,setQueued]=useState<QueuedLabel[]>([]),[notice,setNotice]=useState('');
 const appliedIntent=useRef(initialSku);
 const items=useMemo(()=>new Map(variants.map(item=>[item.sku.id,item])),[variants]);
 useLayoutEffect(()=>{
  if(appliedIntent.current!==initialSku){
   appliedIntent.current=initialSku;
   setId(loading||items.has(initialSku)?initialSku:'');setRaw('1');setNotice('');setSource('stock');
  }else if(!loading&&id&&!items.has(id)){setId('');setRaw('1');setNotice('')}
 },[id,initialSku,items,loading]);
 useLayoutEffect(()=>{
  if(loading)return;
  setQueued(current=>{
   let changed=false;
   const next=current.map(row=>{
    const currentItem=items.get(row.id);
    if(!currentItem||sameLabel(row.item,currentItem))return row;
    changed=true;
    return {...row,item:labelSnapshot(currentItem)};
   });
   return changed?next:current;
  });
 },[items,loading]);

 const selection=items.get(id),copies=labelQuantity(raw),isStock=source==='stock';
 const snapshots=new Map(queued.map(row=>[row.id,row.item]));
 const queuedItem=(key:string)=>items.get(key)??snapshots.get(key);
 // Keep the warehouse queue separate. A manufacturer reprint only uses the current variant.
 const visibleQueue=isStock?queued:[];
 const run=printRun(visibleQueue,selection?{id,copies:copies??0}:undefined);
 const labels=run?.map(line=>{
  const item=isStock?queuedItem(line.id):selection;
  const kind=item&&(isStock?marketPrintSymbol(item.sku.code,paper):marketManufacturerLabel(item.sku.barcode));
  return item&&kind?{id:line.id,item,kind,copies:line.copies}:null;
 });
 const ready=!loading&&!!labels?.length&&labels.every(row=>row!==null);
 const total=run?.reduce((sum,o)=>sum+o.copies,0)??0;
 function add(){
  if(!isStock||!selection||!labels||!ready)return;
  setQueued(labels.flatMap(row=>row?[{id:row.id,item:labelSnapshot(row.item),copies:row.copies}]:[]));
  setId('');setRaw('1');setNotice(optionName(selection)+' добавлен в тираж.');
 }
 function print(event:FormEvent<HTMLFormElement>){event.preventDefault();if(ready)window.print()}
 if(!loading&&!variants.length&&!queued.length)return <section aria-label="Этикетки USD Market"><h2>Печать этикеток</h2><p>На этой странице нет вариантов для печати.</p></section>;
 const previewItem=selection??(visibleQueue.length?queuedItem(visibleQueue[visibleQueue.length-1].id):null);
 const previewKind=previewItem&&(isStock?marketPrintSymbol(previewItem.sku.code,paper):marketManufacturerLabel(previewItem.sku.barcode));
 return <section className="market-print-workspace" aria-label="Этикетки USD Market">
  <h2>Печать этикеток</h2>
  <form className="market-print-form" onSubmit={print} aria-label="Параметры этикетки">
   <div className="market-print-fields">
    <label>Вариант для этикетки<select disabled={loading||!variants.length} value={selection?id:''} onChange={event=>{setId(event.target.value);setNotice('')}}>
     <option value="">{visibleQueue.length?'Добавить другой вариант…':'Выберите товар и вариант'}</option>
     {variants.map(item=><option key={item.sku.id} value={item.sku.id}>{item.title} · {optionName(item)} · {item.sku.code}</option>)}
    </select></label>
    <label>Число копий<input inputMode="numeric" min={1} max={24} step={1} type="number" disabled={loading||!selection} value={raw} onChange={event=>setRaw(event.target.value)}/></label>
   </div>
   <fieldset className="market-print-formats"><legend>Код на этикетке</legend>
    <label><input type="radio" name="label-source" checked={isStock} onChange={()=>{setSource('stock');setNotice('')}}/>Складской USD</label>
    <label><input type="radio" name="label-source" checked={!isStock} onChange={()=>{setSource('manufacturer');setNotice('')}}/>EAN-13 производителя</label>
   </fieldset>
   {!isStock&&<p className="market-print-source-note">Для перепечатки заводской этикетки. Для склада используйте постоянный код USD.{queued.length?' Складской тираж сохранён.':''}</p>}
   <fieldset className="market-print-formats"><legend>Бумага</legend>
    <label><input type="radio" name="label-stock" checked={paper==='a4'} onChange={()=>setPaper('a4')}/>Лист А4</label>
    <label><input type="radio" name="label-stock" checked={paper==='roll'} onChange={()=>setPaper('roll')}/>Рулон 58 × 40 мм</label>
    <label><input type="radio" name="label-stock" checked={paper==='wide'} onChange={()=>setPaper('wide')}/>Рулон 80 × 40 мм</label>
   </fieldset>
   {isStock&&<button type="button" className="secondary-button" disabled={!selection||!ready||total>=24} onClick={add}>Добавить ещё вариант</button>}
   {!!visibleQueue.length&&<ul className="market-print-queue" aria-label="В тираже">
    {visibleQueue.map(row=>{const item=queuedItem(row.id);return <li key={row.id}><span>{item?item.title+' · '+optionName(item):'Вариант больше недоступен'} · {row.copies} шт.</span>
     <button type="button" aria-label={'Убрать из тиража: '+(item?.sku.code??row.id)} onClick={()=>setQueued(old=>old.filter(line=>line.id!==row.id))}>Убрать</button></li>})}
   </ul>}
   <span role="status">{loading?(queued.length?'Загружаем варианты. Тираж сохранён.':'Загружаем варианты…'):
    !isStock&&selection&&!previewKind?'У этого варианта нет действительного EAN-13. Выберите складской код USD.':
    !ready&&(selection||visibleQueue.length)?(selection&&copies===null?'Укажите от 1 до 24 копий.':
    !run?'В тираже может быть до 24 этикеток.':'Один из вариантов недоступен. Уберите его из тиража.'):notice}</span>
   {previewItem&&previewKind&&<section aria-label="Предпросмотр этикетки" className="market-print-preview">
    <h3>Предпросмотр этикетки</h3><Label item={previewItem} kind={previewKind} paper={paper}/>
    <p>{previewKind.format==='EAN13'?'Штрихкод производителя · EAN-13':previewKind.format==='CODE128'?'Складской штрихкод USD':'Складской QR: штрихкод не помещается на этой ширине. Считайте камерой или 2D-сканером.'}</p>
   </section>}
   <div className="market-print-submit"><button className="primary-button" type="submit" disabled={!ready}>{isStock?'Печать этикеток':'Печать EAN-13'}</button>
    {ready&&<span>{total} шт. · масштаб 100 %</span>}</div>
  </form>
  {ready&&labels&&createPortal(<div className={'usd-market-label-paper market-print-paper market-print-paper--'+paper} aria-label="Лист этикеток USD Market">
   <style>{'@media print{@page{size:'+(paper==='a4'?'A4;margin:8mm':(paper==='wide'?'80mm':'58mm')+' 40mm;margin:0')+';}}'}</style>
   {labels.flatMap(row=>row?Array.from({length:row.copies},(_,n)=><Label key={row.item.sku.id+':'+n} item={row.item} kind={row.kind} paper={paper}/>):[])}
  </div>,document.body)}
 </section>;
}
