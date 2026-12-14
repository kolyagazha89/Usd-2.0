import {useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import {price} from './market-model';
import {quickVariantConfirmation,quickVariantDraft} from './market-quick-variants';
type Draft=ReturnType<typeof quickVariantDraft>;
type Preview={revision:string;items:Parameters<typeof quickVariantConfirmation>[0];summary:{create:number;update:number}};
const statusLabel:Record<string,string>={create:'Будет добавлен',same:'Уже сохранён',update:'Артикул уже занят',conflict:'Конфликт'};

export default function MarketQuickVariants({id,title,onSaved,onCancel}:{id:string;title:string;onSaved:(count:number)=>void;onCancel:()=>void}){
 const endpoint='/market/admin/sandbox/products/'+encodeURIComponent(id)+'/variants.csv';
 const [fields,setFields]=useState({prefix:'',choices:'',caption:'',price:''});
 const [receipt,setReceipt]=useState<{draft:Draft;preview:Preview}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const patch=(key:keyof typeof fields,value:string)=>{setFields(previous=>({...previous,[key]:value}));setReceipt(null);setError('')};
 async function check(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  setBusy(true);setReceipt(null);setError('');
  try{
   const draft=quickVariantDraft(fields);
   const preview=await apiPost<Preview>(endpoint+'/preview',{csv:draft.csv});
   setReceipt({draft,preview});
  }catch(e){setError(e instanceof Error?e.message:'Не удалось проверить варианты.')}
  finally{setBusy(false)}
 }
 async function save(){
  if(!receipt||busy||!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows))return;
  setBusy(true);setError('');
  try{
   const result=await apiPost<{summary:{create:number;update:number}}>(endpoint+'/import',
    {csv:receipt.draft.csv,revision:receipt.preview.revision,appendOnly:true});
   onSaved(result.summary.create);
  }catch(e){setReceipt(null);setError(e instanceof Error?e.message:'Не удалось сохранить варианты. Проверьте ещё раз.')}
  finally{setBusy(false)}
 }
 return <form className="usd-market-admin-form" aria-label="Добавить несколько вариантов" onSubmit={event=>void check(event)}>
  <fieldset disabled={busy}>
   <legend>Несколько вариантов: {title}</legend>
   <p>Одна цена и общий префикс артикула. Существующие варианты и остатки не меняются.</p>
   <div className="form-grid-2">
    <label>Префикс артикулов<input value={fields.prefix} onChange={event=>patch('prefix',event.target.value)} maxLength={48} autoCapitalize="characters" placeholder="USD-TSHIRT" required/></label>
    <label>Размеры или варианты<input value={fields.choices} onChange={event=>patch('choices',event.target.value)} maxLength={160} autoCapitalize="characters" placeholder="S, M, L" required/></label>
    <label>Цвет или серия<input value={fields.caption} onChange={event=>patch('caption',event.target.value)} maxLength={80} placeholder="Чёрный (необязательно)"/></label>
    <label>Общая цена, ₽<input value={fields.price} onChange={event=>patch('price',event.target.value)} maxLength={10} inputMode="decimal" required/></label>
   </div>
   {error&&<p role="alert">{error}</p>}
   {receipt&&<section aria-label="Предпросмотр новых вариантов">
    <h3>Проверьте варианты</h3>
    <ul className="usd-market-return-list">{receipt.preview.items.map(item=><li key={item.row.code}>
     <strong>{item.row.variant} · {price(item.row.priceMinor)}</strong><br/><small>{item.row.code} · {statusLabel[item.action]??'Недоступно'}</small>
     {item.reason&&<p>{item.reason}</p>}
    </li>)}</ul>
    {!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows)&&
     <p role="status">{receipt.preview.items.every(item=>item.action==='same')?'Все эти варианты уже есть.':'Измените занятые артикулы. Ничего не сохранено.'}</p>}
   </section>}
   <div className="garage-journal-actions">
    {receipt?<button type="button" className="primary-button" disabled={!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows)} onClick={()=>void save()}>Добавить варианты</button>:
     <button type="submit" className="primary-button">Проверить варианты</button>}
    <button type="button" className="secondary-button" onClick={onCancel}>Закрыть</button>
   </div>
  </fieldset>
 </form>;
}
