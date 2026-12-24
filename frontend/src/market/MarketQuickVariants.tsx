import {useStockBase} from './market-stock-context';
import {useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import {price} from './market-model';
import {quickVariantConfirmation,quickVariantDraft,quickSizeRunDraft} from './market-quick-variants';
type Draft=ReturnType<typeof quickVariantDraft>|ReturnType<typeof quickSizeRunDraft>;
type Preview={revision:string;items:Parameters<typeof quickVariantConfirmation>[0];summary:{create:number;update:number}};
const statusLabel:Record<string,string>={create:'Будет добавлен',same:'Уже сохранён',update:'Артикул уже занят',conflict:'Конфликт'};

export default function MarketQuickVariants({id,structured,onSaved,onCancel}:{id:string;structured:boolean;onSaved:(count:number,color?:string)=>void;onCancel:()=>void}){
 const stockBase=useStockBase();
 const endpoint=structured?'/market/admin/products/'+encodeURIComponent(id)+'/size-run':stockBase+'/products/'+encodeURIComponent(id)+'/variants.csv';
 const [fields,setFields]=useState({prefix:'',choices:'',caption:'',price:''});
 const [receipt,setReceipt]=useState<{draft:Draft;preview:Preview}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const patch=(key:keyof typeof fields,value:string)=>{setFields(previous=>({...previous,[key]:value}));setReceipt(null);setError('')};
 async function check(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  setBusy(true);setReceipt(null);setError('');
  try{
   const draft=structured?quickSizeRunDraft(fields):quickVariantDraft(fields);
   const preview=await apiPost<Preview>(endpoint+'/preview','run' in draft?draft.run:{csv:draft.csv});
   setReceipt({draft,preview});
  }catch(e){setError(e instanceof Error?e.message:'Не удалось проверить варианты.')}
  finally{setBusy(false)}
 }
 async function save(){
  if(!receipt||busy||!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows))return;
  setBusy(true);setError('');
  try{
   const {draft,preview:{revision}}=receipt;
   const body='run' in draft?{...draft.run,revision}:{csv:draft.csv,revision,appendOnly:true};
   const result=await apiPost<{summary:{create:number}}>(structured?endpoint:endpoint+'/import',body);
   onSaved(result.summary.create,'run' in draft?draft.run.color:undefined);
  }catch(e){setReceipt(null);setError(e instanceof Error?e.message:'Не удалось сохранить варианты. Проверьте ещё раз.')}
  finally{setBusy(false)}
 }
 const prefixField=<label>Префикс артикулов<input value={fields.prefix} onChange={event=>patch('prefix',event.target.value)} maxLength={48} autoCapitalize="characters" placeholder={structured?'USD-BLK':'USD-SET'} required={!structured}/></label>;
 return <form className="usd-market-admin-form usd-market-size-run" aria-label="Добавить несколько вариантов" onSubmit={event=>void check(event)}>
  <fieldset disabled={busy}>
   <legend>{structured?'Размеры одного цвета':'Несколько вариантов'}</legend>
   <div className={structured?'usd-market-run-fields usd-market-run-auto':'usd-market-run-fields'}>
    <label>{structured?'Цвет':'Серия'}<input value={fields.caption} onChange={event=>patch('caption',event.target.value)} maxLength={structured?54:80} placeholder={structured?'Чёрный':'Необязательно'} required={structured}/></label>
    <label>{structured?'Размеры':'Варианты'}<input value={fields.choices} onChange={event=>patch('choices',event.target.value)} maxLength={160} autoCapitalize="characters" placeholder={structured?'S, M, L':'01, 02, 03'} required/></label>
    {!structured&&prefixField}
    <label>Цена за штуку, ₽<input value={fields.price} onChange={event=>patch('price',event.target.value)} maxLength={10} inputMode="decimal" required/></label>
   </div>
   {structured&&<details className="usd-market-article-override"><summary>Свой префикс артикулов</summary>{prefixField}</details>}
   {error&&<p role="alert">{error}</p>}
   {receipt&&<section aria-label="Предпросмотр новых вариантов">
    <h3>Проверьте варианты</h3>
    <ul className="usd-market-run-preview">{receipt.preview.items.map(item=><li key={item.row.code}>
     <strong>{item.row.variant}</strong><span>{price(item.row.priceMinor)}</span><small>{item.row.code} · {statusLabel[item.action]??'Недоступно'}</small>
     {item.reason&&<p>{item.reason}</p>}
    </li>)}</ul>
    {!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows)&&
     <p role="status">{receipt.preview.items.every(item=>item.action==='same')?'Все эти варианты уже есть.':'Проверьте артикулы и варианты. Ничего не сохранено.'}</p>}
   </section>}
   <div className="garage-journal-actions">
    {receipt?<button type="button" className="primary-button" disabled={!quickVariantConfirmation(receipt.preview.items,receipt.draft.rows)} onClick={()=>void save()}>Добавить варианты</button>:
     <button type="submit" className="primary-button">Проверить варианты</button>}
    <button type="button" className="secondary-button" onClick={onCancel}>Закрыть</button>
   </div>
  </fieldset>
 </form>;
}
