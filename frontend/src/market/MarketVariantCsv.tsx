import {useStockBase,useRealStock} from './market-stock-context';
import {useState} from 'react';
import {apiGet,apiPost} from '../api';
import {price} from './market-model';

const template='SKU;Вариант;Штрихкод;Цена_коп;Активен\r\nUSD-TEST-M;"Чёрный · M";;150000;1\r\n';
type Sku={code:string;variant:string;priceMinor:number;isActive:boolean};
type Totals={create:number;update:number;unchanged:number;conflicts:number};
type Preview={revision:string;summary:Totals;items:{action:'create'|'update'|'same'|'conflict';row:Sku;before:Sku|null;reason?:string}[]};
const label={create:'Добавить',update:'Обновить',same:'Без изменений',conflict:'Конфликт'} as const;

function save(csv:string,filename:string){
 const src=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');link.href=src;link.download=filename;
 document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(src),1000);
}
export default function MarketVariantCsv({id,onChange}:{id:string;onChange:()=>void}){
 const stockBase=useStockBase();const realStock=useRealStock();
 const endpoint=stockBase+'/products/'+encodeURIComponent(id)+'/variants.csv';
 const [csv,setCsv]=useState(''),[name,setName]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function previewCsv(raw:string){
  setPreview(await apiPost<Preview>(endpoint+'/preview',{csv:raw}));
 }
 async function file(item:File|undefined){
  if(busy)return;
  setPreview(null);setError('');setNotice('');setCsv('');setName('');
  if(!item)return;
  if(item.size>128000){setError('CSV должен быть до 128 КБ.');return;}
  setBusy(true);
  try{const content=await item.text();setName(item.name);setCsv(content);await previewCsv(content)}
  catch(e){setError(e instanceof Error?e.message:'CSV не удалось прочитать.')}
  finally{setBusy(false)}
 }
 async function refresh(){
  if(!csv||busy)return;
  setBusy(true);setError('');setNotice('');
  try{await previewCsv(csv)}catch(e){setError(e instanceof Error?e.message:'Предпросмотр недоступен.')}
  finally{setBusy(false)}
 }
 async function commit(){
  if(!csv||busy||!preview||preview.summary.conflicts||!(preview.summary.create+preview.summary.update))return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiPost<{summary:Totals}>(endpoint+'/import',{csv,revision:preview.revision});
   setNotice('Импорт готов. Добавлено: '+result.summary.create+'. Обновлено: '+result.summary.update+'. Остатки не менялись.');
   setPreview(null);setName('');setCsv('');onChange();
  }catch(e){setError(e instanceof Error?e.message:'Импорт не выполнен.')}
  finally{setBusy(false)}
 }
 async function exportCsv(){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiGet<{csv:string;rows:number;truncated:boolean}>(endpoint);
   save(result.csv,'USD-Market-варианты-'+id.slice(0,8)+'.csv');
   setNotice('Скачано: '+result.rows+' строк.'+(result.truncated?' Остальные варианты в файл не вошли.':''));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось скачать варианты.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-admin-form" aria-label="CSV вариантов товара">
  <h4>Варианты товара в CSV</h4>
  <p>Меняются только варианты {realStock?'этого товара':'этого тестового товара'}. Цена в файле в копейках. Остатки и цены уже оформленных заказов не меняются.</p>
  <div className="garage-journal-actions">
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>save(template,'USD-Market-шаблон-CSV.csv')}>Скачать шаблон</button>
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>void exportCsv()}>Скачать варианты</button>
  </div>
  <label>Файл вариантов CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={event=>{
   const selected=event.target.files?.[0];event.target.value='';void file(selected);
  }}/></label>
  {name&&<small>Выбран файл: {name}</small>}
  {busy&&<p role="status">Работаем с CSV…</p>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {preview&&<>
   <p role="status">Добавим: {preview.summary.create}. Обновим: {preview.summary.update}. Без изменений: {preview.summary.unchanged}. Конфликты: {preview.summary.conflicts}.</p>
   <details open><summary>Предпросмотр вариантов</summary><ul className="usd-market-return-list">
    {preview.items.filter(item=>item.action!=='same').map(({row,before,action,reason})=><li key={row.code}>
     <strong>{row.code} · {row.variant}</strong> · {label[action]}.
     {before?<span> Цена: {price(before.priceMinor)} → {price(row.priceMinor)}.</span>:<span> Цена: {price(row.priceMinor)}.</span>}
     {reason&&<p>{reason}</p>}
    </li>)}
   </ul></details>
   {preview.summary.conflicts>0&&<p>Исправьте конфликты в файле и выберите его заново. Ничего ещё не изменилось.</p>}
   <div className="garage-journal-actions">
    <button className="primary-button" type="button" disabled={busy||Boolean(preview.summary.conflicts)||!(preview.summary.create+preview.summary.update)} onClick={()=>void commit()}>Применить изменения</button>
    <button className="secondary-button" type="button" disabled={busy} onClick={()=>void refresh()}>Обновить предпросмотр</button>
   </div>
  </>}
 </section>;
}
