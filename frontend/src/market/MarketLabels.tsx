import {useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {QRCodeSVG} from 'qrcode.react';
import {ean13Pattern,labelQuantity,marketLabelKind} from './market-label-model';

type Choice={sku:{id:string;code:string;variant:string;barcode:string|null};title:string};
type Kind=NonNullable<ReturnType<typeof marketLabelKind>>;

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

function Label({item,kind}:{item:Choice;kind:Kind}){
 return <article className="usd-market-label-card">
  <small>USD MARKET</small><strong>{item.title}</strong><span>{item.sku.variant}</span>
  {kind.format==='EAN13'?<LinearLabel data={kind.data}/>:
   <QRCodeSVG value={kind.data} size={120} level="M" marginSize={4} title={'Внутренний QR товара '+item.sku.code} className="usd-market-label-qr"/>}
  <code>{item.sku.code}</code>
 </article>;
}

export default function MarketLabels({variants}:{variants:Choice[]}){
 const [id,setId]=useState(''),[raw,setRaw]=useState('1');
 const selection=variants.find(item=>item.sku.id===id),copies=labelQuantity(raw);
 const kind=selection&&marketLabelKind(selection.sku.code,selection.sku.barcode);
 function print(event:FormEvent<HTMLFormElement>){event.preventDefault();if(selection&&kind&&copies!==null)window.print()}
 return <section className="usd-market-returns" aria-label="Этикетки USD Market">
  <h2>Печать этикеток</h2>
  <p>Выберите конкретный вариант товара. На этикетке будут его название, вариант и артикул. Коды заказов сюда не попадают.</p>
  <form className="usd-market-admin-form" onSubmit={print} aria-label="Параметры этикетки">
   <div className="form-grid-2">
    <label>Вариант для этикетки<select required value={id} onChange={event=>setId(event.target.value)}>
     <option value="">Выберите товар</option>
     {variants.map(item=><option key={item.sku.id} value={item.sku.id}>{item.title} · {item.sku.variant} · {item.sku.code}</option>)}
    </select></label>
    <label>Число копий<input required inputMode="numeric" min={1} max={24} step={1} type="number" value={raw} onChange={event=>setRaw(event.target.value)}/></label>
   </div>
   {kind&&<p>{kind.format==='EAN13'?'EAN-13 из карточки товара.':'Внутренний QR артикула. Не кассовый штрихкод.'}</p>}
   <button className="primary-button" type="submit" disabled={!selection||!kind||copies===null}>Печать этикеток</button>
  </form>
  {selection&&kind&&<section aria-label="Предпросмотр этикетки"><h3>Предпросмотр</h3><Label item={selection} kind={kind}/></section>}
  {selection&&kind&&copies!==null&&createPortal(<div className="usd-market-label-paper" aria-label="Лист этикеток USD Market">
   {Array.from({length:copies},(_,index)=><Label key={index} item={selection} kind={kind}/>)}
  </div>,document.body)}
 </section>;
}
