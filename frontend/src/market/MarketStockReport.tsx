import {useStockBase,useRealStock} from './market-stock-context';
import {useState,type FormEvent} from 'react';
import {apiGet} from '../api';
import {usePublicResource} from '../public/use-public-resource';

type Count={onHand:number;reserved:number;available:number;quarantine:number;incoming:number};
type Row=Count&{skuId:string;warehouseId:string;code:string;title:string;variant:string;warehouse:string;active:boolean};
type Report={items:Row[];summary:Count&{rows:number};hasMore:boolean;simulation:boolean};
const headings={onHand:'На полке',reserved:'В резерве',available:'Доступно',quarantine:'В карантине',incoming:'В пути к точке'} as const;
const cols=Object.keys(headings) as (keyof Count)[];

const decimal=new Intl.NumberFormat('ru-RU');
const n=(x:number)=>decimal.format(x);

export default function MarketStockReport({points}:{points:{id:string;name:string}[]}){
 const realStock=useRealStock();
 const endpoint=useStockBase()+'/stock-report';
 const [warehouse,setWarehouse]=useState(''),[lowOnly,setLowOnly]=useState(false),[threshold,setThreshold]=useState('2');
 const [applied,setApplied]=useState({warehouse:'',lowAt:''}),[page,setPage]=useState(0);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const query=new URLSearchParams();
 if(applied.warehouse)query.set('warehouse',applied.warehouse);
 if(applied.lowAt!=='')query.set('lowAt',applied.lowAt);
 const data=usePublicResource<Report>(endpoint+'?'+new URLSearchParams([...query,['page',String(page)]]).toString());
 const valid=!lowOnly||/^(0|[1-9]\d{0,3})$/.test(threshold);
 function apply(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid)return;
  const lowAt=lowOnly?threshold:'';
  if(page===0&&applied.warehouse===warehouse&&applied.lowAt===lowAt)data.retry();
  setPage(0);setApplied({warehouse,lowAt});setNotice('');setError('');
 }
 async function exportCsv(){
  if(busy||data.loading||data.failed||!data.data)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiGet<{csv:string;rows:number;truncated:boolean}>(endpoint+'/export?'+query.toString());
   const src=URL.createObjectURL(new Blob(['\ufeff',result.csv],{type:'text/csv;charset=utf-8'}));
   const link=document.createElement('a');
   link.href=src;link.download=realStock?'USD-Market-остатки.csv':'USD-Market-остатки-тест.csv';document.body.appendChild(link);
   link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(src),1000);
   setNotice(result.truncated?'Скачано '+result.rows+' строк. Выберите отдельную точку для выгрузки остальных.':'Скачано строк: '+n(result.rows)+'.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось скачать отчёт.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Складской отчёт">
  <h2>Складской отчёт</h2><p>{!realStock&&'Только тестовые данные.'} Карантин и товар в пути не входят в доступный остаток.</p>
  <form className="usd-market-admin-form" onSubmit={apply} aria-label="Фильтры складского отчёта">
   <label>Точка<select value={warehouse} onChange={event=>setWarehouse(event.target.value)}><option value="">Все точки</option>
    {points.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}</select></label>
   <label className="usd-market-check"><input type="checkbox" checked={lowOnly} onChange={event=>setLowOnly(event.target.checked)}/> Только низкий остаток</label>
   {lowOnly&&<label>Доступно не больше, шт.<input type="number" min={0} max={9999} step={1} value={threshold}
    onChange={event=>setThreshold(event.target.value)}/></label>}
   <button className="secondary-button" type="submit" disabled={!valid}>Показать остатки</button>
  </form>
  {data.loading&&<p role="status">Загружаем остатки…</p>}
  {data.failed&&<p role="alert">Отчёт недоступен. <button className="secondary-button" onClick={data.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {!data.loading&&!data.failed&&data.data&&<><dl className="usd-market-stock-summary" aria-label="Итого по фильтрам">
   {cols.map(key=><div key={key}><dt>{headings[key]}</dt><dd>{n(data.data!.summary[key])}</dd></div>)}
  </dl>
  <p>Строк: {n(data.data.summary.rows)}</p>
  <button type="button" className="secondary-button" disabled={busy} onClick={()=>void exportCsv()}>Скачать CSV по фильтрам</button>
  {!data.data.items.length?<p>Для выбранных условий остатков нет.</p>:<div className="table-wrap usd-market-report-scroll" tabIndex={0} role="region" aria-label="Таблица складских остатков">
   <table className="data-table"><thead><tr><th>Точка и товар</th>{cols.map(key=><th key={key}>{headings[key]}</th>)}</tr></thead>
    <tbody>{data.data.items.map(row=><tr key={row.skuId+':'+row.warehouseId}>
     <th scope="row"><strong>{row.title} · {row.variant}</strong><small>{row.code} · {row.warehouse}{row.active?'':' · скрыт'}</small></th>
     {cols.map(key=><td key={key}>{n(row[key])}</td>)}
    </tr>)}</tbody>
   </table>
  </div>}
  {(page>0||data.data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы складского отчёта">
   <button className="secondary-button" type="button" onClick={()=>setPage(value=>value-1)} disabled={!page}>Назад</button>
   <button className="secondary-button" type="button" onClick={()=>setPage(value=>value+1)} disabled={!data.data.hasMore}>Дальше</button>
  </nav>}</>}
 </section>;
}
