import {useStockBase} from './market-stock-context';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Plus,Trash2} from 'lucide-react';
import {SearchableSelect} from '../admin/FormComponents';
import {usePublicResource} from '../public/use-public-resource';
import {maxLines,units,validReason,type Point,type Variant,type Intent} from './transfer-document';

type Sku={id:string;code:string;title:string;variant:string};
type Draft={key:number;sku:Sku|null;units:string};
const label=(s:Sku)=>[s.title,s.variant,s.code].filter(Boolean).join(' · ');
function ProductField({row,index,local,used,pick}:{row:Draft;index:number;local:Sku[];used:Set<string>;pick:(sku:Sku|null)=>void}){
 const stockBase=useStockBase();
 const [query,setQuery]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim().slice(0,100)),160);return()=>clearTimeout(timer)},[query]);
 const found=usePublicResource<{items:Sku[]}>(search.length>1?stockBase+'/receiving/skus?q='+encodeURIComponent(search):'');
 const all=new Map([...local,...found.data?.items??[],...row.sku?[row.sku]:[]].map(s=>[s.id,s]));
 return <div><label>Товар<SearchableSelect ariaLabel={'Товар, позиция '+index} value={row.sku?.id??''} clearOnSearch required
 options={[...all.values()].filter(s=>!used.has(s.id)||s.id===row.sku?.id).map(s=>({id:s.id,label:label(s)}))}
 onChange={id=>pick(all.get(id)??null)} onQueryChange={setQuery} placeholder="Название или артикул"/></label>
 {row.sku&&<small className="usd-move-variant">{row.sku.variant} · {row.sku.code}</small>}
 {found.loading&&<small role="status">Ищем артикул…</small>}{found.failed&&<button type="button" className="secondary-button" onClick={found.retry}>Повторить поиск</button>}</div>;
}
export default function Dispatch({points,variants,submit,cancel}:{points:Point[];variants:Variant[];submit:(v:Intent)=>void;cancel:()=>void}){
 const seq=useRef(1),[rows,setRows]=useState<Draft[]>([{key:0,sku:null,units:'1'}]),[from,setFrom]=useState(''),[to,setTo]=useState(''),[reason,setReason]=useState('');
 const warehouses=points.filter(p=>p.isActive),local=variants.map(({sku,title})=>({id:sku.id,code:sku.code,variant:sku.variant,title}));
 const used=new Set(rows.flatMap(r=>r.sku?[r.sku.id]:[]));
 const balance=(id?:string)=>{const sku=variants.find(o=>o.sku.id===id);if(!sku||!from)return null;const item=sku.sku.inventory.find(i=>i.warehouseId===from);return item?Math.max(0,item.onHand-item.reserved):0};
 const ready=warehouses.some(p=>p.id===from)&&warehouses.some(p=>p.id===to)&&from!==to&&validReason(reason)&&rows.length===used.size&&rows.every(r=>{const n=units(r.units),free=balance(r.sku?.id);return r.sku&&n>0&&(free===null||n<=free)});
 const patch=(key:number,values:Partial<Draft>)=>setRows(old=>old.map(r=>r.key===key?{...r,...values}:r));
 const post=(e:FormEvent)=>{e.preventDefault();if(ready)submit({kind:'DISPATCH',fromId:from,toId:to,reason:reason.trim(),lines:rows.map(r=>({skuId:r.sku!.id,quantity:units(r.units)}))})};
 return <form className="usd-market-admin-form usd-move-form" aria-label="Новое перемещение по накладной" onSubmit={post}>
  <h3>Новая накладная</h3><div className="usd-move-route">
   <label>Со склада<select required value={from} onChange={e=>{setFrom(e.target.value);if(e.target.value===to)setTo('')}}><option value="">Выберите отправителя</option>{warehouses.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   <label>На склад<select required value={to} onChange={e=>setTo(e.target.value)}><option value="">Выберите получателя</option>{warehouses.filter(p=>p.id!==from).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  </div>
  {rows.map((r,i)=>{const n=units(r.units),free=balance(r.sku?.id);return <div className="usd-move-editline" role="group" aria-label={'Позиция '+(i+1)} key={r.key}>
   <ProductField row={r} index={i+1} local={local} used={used} pick={sku=>patch(r.key,{sku})}/>
   <label>Штук<input required aria-label={'Отправить, позиция '+(i+1)} inputMode="numeric" maxLength={7} value={r.units} onChange={e=>patch(r.key,{units:e.target.value})} aria-invalid={Boolean(r.sku&&(!n||(free!==null&&n>free)))}/></label>
   <button type="button" className="secondary-button usd-move-remove" aria-label={'Убрать позицию '+(i+1)} disabled={rows.length===1} onClick={()=>setRows(old=>old.filter(x=>x.key!==r.key))}><Trash2 size={17} aria-hidden/></button>
   {r.sku&&from&&<small className="usd-move-line-note">{free===null?'Наличие подтвердит склад при отправке.':'Свободно на складе: '+free+' шт.'}</small>}
  </div>})}
  {rows.length<maxLines&&<button type="button" className="secondary-button usd-move-add" onClick={()=>setRows(old=>[...old,{key:seq.current++,sku:null,units:'1'}])}><Plus size={16} aria-hidden/> Добавить позицию</button>}
  <label>Основание отправки<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={240} required placeholder="Например, мерч на финал сезона"/></label>
  <div className="garage-journal-actions"><button className="primary-button" disabled={!ready}>Отправить в путь</button><button type="button" className="secondary-button" onClick={cancel}>Отмена</button></div>
 </form>;
}
