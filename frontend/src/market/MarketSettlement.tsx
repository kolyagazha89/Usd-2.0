import {useState,type FormEvent} from 'react';
import {apiGet} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {price} from './market-model';
import MarketDemand from './MarketDemand';

type Amounts={approved:number;declined:number;grossMinor:number;refunds:number;refundMinor:number;cancellations?:number;cancelMinor?:number};
type Report={from:string;to:string;days:number;simulation:true;daily:(Amounts&{date:string})[];
 totals:Amounts&{netTestMinor:number;meanMinor:number|null}};
const endpoint='/market/admin/sandbox/settlement';
const longDay=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
const fmt=(date:string)=>longDay.format(new Date(date+'T00:00:00Z'));

export default function MarketSettlement(){
 const [draft,setDraft]=useState<{from:string;to:string}|null>(null),[applied,setApplied]=useState<{from:string;to:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const query=applied?'?'+new URLSearchParams(applied).toString():'';
 const resource=usePublicResource<Report>(endpoint+query),report=resource.data;
 const shown=draft??{from:report?.from??'',to:report?.to??''};
 const valid=Boolean(shown.from&&shown.to&&shown.from<=shown.to);
 function filter(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!valid)return;
  setApplied(shown);setError('');setNotice('');
 }
 async function exportCsv(){
  if(!report||resource.loading||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const canonical=new URLSearchParams({from:report.from,to:report.to});
   const result=await apiGet<{csv:string;rows:number}>(endpoint+'/export?'+canonical);
   const url=URL.createObjectURL(new Blob(['\ufeff',result.csv],{type:'text/csv;charset=utf-8'}));
   const link=document.createElement('a');link.href=url;link.download='USD-Market-тестовые-оплаты.csv';
   document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   setNotice('Скачано: '+result.rows+' строк.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось скачать CSV.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Сверка тестовых оплат">
  <h2>Сверка тестовых оплат</h2>
  <p>Только песочница USD Market. Дни по Москве. Реальные деньги, спортивные взносы и себестоимость заказов сюда не входят.</p>
  <form className="usd-market-admin-form" onSubmit={filter} aria-label="Период сверки оплат">
   <div className="form-grid-2">
    <label>С даты<input type="date" value={shown.from} required max={shown.to||undefined}
     onChange={event=>setDraft({...shown,from:event.target.value})}/></label>
    <label>По дату<input type="date" value={shown.to} required min={shown.from||undefined}
     onChange={event=>setDraft({...shown,to:event.target.value})}/></label>
   </div>
   <div className="garage-journal-actions">
    <button className="primary-button" disabled={!valid||resource.loading}>Показать сверку</button>
    <button className="secondary-button" type="button" disabled={!report||resource.loading||busy} onClick={()=>void exportCsv()}>Скачать CSV сверки</button>
   </div>
  </form>
  {resource.loading&&<p role="status">Загружаем сверку…</p>}
  {resource.failed&&<p role="alert">Сверка не загрузилась. Выберите период до 92 дней без будущих дат.{' '}
   <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!resource.loading&&!resource.failed&&report&&<>
   <p>{fmt(report.from)} – {fmt(report.to)} · МСК</p>
   <dl className="usd-market-stock-summary" aria-label="Итого по тестовым оплатам">
    <div><dt>Одобрено</dt><dd>{report.totals.approved}</dd></div>
    <div><dt>Отклонено</dt><dd>{report.totals.declined}</dd></div>
    <div><dt>Тестовые оплаты</dt><dd>{price(report.totals.grossMinor)}</dd></div>
    <div><dt>Тестовые возвраты</dt><dd>{price(report.totals.refundMinor)} · {report.totals.refunds}</dd></div>
    <div><dt>Отмены до отгрузки</dt><dd>{price(report.totals.cancelMinor??0)} · {report.totals.cancellations??0}</dd></div>
    <div><dt>Разница за период</dt><dd>{price(report.totals.netTestMinor)}</dd></div>
    <div><dt>Средняя тестовая оплата</dt><dd>{report.totals.meanMinor===null?'Н/д':price(report.totals.meanMinor)}</dd></div>
   </dl>
   <MarketDemand from={report.from} to={report.to}/>
   <p>Возвраты считаются по дате возврата, даже если исходный заказ был оплачен раньше. Разница за период не означает прибыль.</p>
   {!report.daily.length?<p>За выбранный период тестовых операций нет.</p>:<div className="table-wrap usd-market-report-scroll" role="region" aria-label="Дни тестовой сверки" tabIndex={0}>
    <table className="data-table"><thead><tr>{['Дата','Одобрено','Отклонено','Оплаты','Возвраты','Отмены','Разница'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
     <tbody>{report.daily.map(row=><tr key={row.date}><th scope="row">{fmt(row.date)}</th><td>{row.approved}</td><td>{row.declined}</td>
      <td>{price(row.grossMinor)}</td><td>{price(row.refundMinor)} · {row.refunds}</td><td>{price(row.cancelMinor??0)} · {row.cancellations??0}</td><td>{price(row.grossMinor-row.refundMinor-(row.cancelMinor??0))}</td></tr>)}</tbody>
    </table>
   </div>}
  </>}
 </section>;
}
