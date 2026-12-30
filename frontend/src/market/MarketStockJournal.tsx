import {useStockBase,useRealStock} from './market-stock-context';
import {useId,useState,type FormEvent} from 'react';
import {apiGet} from '../api';
import {usePublicResource} from '../public/use-public-resource';

type Filter={from:string;to:string;warehouse:string;sku:string;kind:string};
type Movement={id:string;createdAt:string;label:string;warehouse:string;code:string;variant:string;title:string;
 reason:string;operator:string|null;onHandDelta:number;reservedDelta:number;quarantineDelta:number;onHandAfter:number;reservedAfter:number};
type Report={from:string;to:string;items:Movement[];kinds:{id:string;label:string}[];hasMore:boolean;simulation:boolean};

const blank:Filter={from:'',to:'',warehouse:'',sku:'',kind:''};
const stamp=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'});
const signed=new Intl.NumberFormat('ru-RU',{signDisplay:'exceptZero'});
function search(filters:Filter,page?:number){
 const pairs=Object.entries(filters).filter(([,value])=>Boolean(value));
 if(page!==undefined)pairs.push(['page',String(page)]);
 const value=new URLSearchParams(pairs).toString();
 return value?'?'+value:'';
}

export default function MarketStockJournal({points}:{points:{id:string;name:string}[]}){
 const realStock=useRealStock();
 const endpoint=useStockBase()+'/stock-journal';
 const fieldId=useId();
 const [draft,setDraft]=useState<Partial<Filter>>({}),[applied,setApplied]=useState(blank),[page,setPage]=useState(0);
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [kinds,setKinds]=useState<Report['kinds']>([]);
 const resource=usePublicResource<Report>(endpoint+search(applied,page)),report=resource.data;
 const shown={...applied,from:applied.from||report?.from||'',to:applied.to||report?.to||'',...draft};
 const valid=Boolean(shown.from&&shown.to&&shown.from<=shown.to)&&(!shown.sku||/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(shown.sku));
 function field(key:keyof Filter,value:string){setDraft(previous=>({...previous,[key]:value}));}
 function filter(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid)return;
  if(report)setKinds(report.kinds);
  if(page===0&&search(applied)===search(shown))resource.retry();
  setPage(0);setApplied(shown);setDraft({});setNotice('');setError('');
 }
 async function exportCsv(){
  if(!report||resource.loading||resource.failed||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiGet<{csv:string;rows:number;truncated:boolean}>(endpoint+'/export'+search({...applied,from:report.from,to:report.to}));
   const url=URL.createObjectURL(new Blob(['\ufeff',result.csv],{type:'text/csv;charset=utf-8'}));
   const link=document.createElement('a');link.href=url;link.download=realStock?'USD-Market-движения.csv':'USD-Market-движения-тест.csv';
   document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   setNotice(result.truncated?'Скачано '+result.rows+' строк. Для остальных сузьте период или выберите точку.':'Скачано строк: '+result.rows+'.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось скачать CSV.');}
  finally{setBusy(false);}
 }
 return <section className="usd-market-returns" aria-label="Журнал складских движений">
  <h2>Журнал складских движений</h2>
  <p>{!realStock&&'Песочница. '}Приход, резервы, выдача и возвраты по точкам. Даты и время по Москве.</p>
  <form className="usd-market-admin-form" onSubmit={filter} aria-label="Фильтры складских движений">
   <div className="form-grid-2">
    <label>С даты<input type="date" value={shown.from} max={shown.to||undefined} required onChange={e=>field('from',e.target.value)}/></label>
    <label>По дату<input type="date" value={shown.to} min={shown.from||undefined} required onChange={e=>field('to',e.target.value)}/></label>
    <label><span id={fieldId+'-point'}>Точка</span><select aria-labelledby={fieldId+'-point'} value={shown.warehouse} onChange={e=>field('warehouse',e.target.value)}>
     <option value="">Все точки</option>{points.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}
    </select></label>
    <label>Артикул варианта<input value={shown.sku} maxLength={64} autoCapitalize="characters" spellCheck={false}
     onChange={e=>field('sku',e.target.value.trim().toUpperCase())} placeholder="Например, USD-TSHIRT-XL"/></label>
    <label><span id={fieldId+'-kind'}>Тип движения</span><select aria-labelledby={fieldId+'-kind'} value={shown.kind} onChange={e=>field('kind',e.target.value)}>
     <option value="">Все операции</option>{(report?.kinds??kinds).map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
    </select></label>
   </div>
   <div className="garage-journal-actions">
    <button className="primary-button" disabled={!valid||resource.loading}>Показать движения</button>
    <button className="secondary-button" type="button" disabled={!report||resource.loading||resource.failed||busy} onClick={()=>void exportCsv()}>
     Скачать CSV журнала
    </button>
   </div>
  </form>
  {resource.loading&&<p role="status">Загружаем движения…</p>}
  {resource.failed&&<p role="alert">Журнал не загрузился. Проверьте период (до 92 дней) и артикул.{' '}
   <button type="button" className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {!resource.loading&&!resource.failed&&report&&<>
   {!report.items.length?<p>За выбранный период таких движений нет.</p>:
    <section className="usd-market-admin-list" aria-label="Записи складских движений">
     <ol className="usd-market-journal-list">
      {report.items.map(row=><li className="usd-market-journal-entry" key={row.id}>
       <div className="usd-market-journal-when"><time dateTime={row.createdAt}>{stamp.format(new Date(row.createdAt))}</time>
        <span>{row.warehouse}</span></div>
       <div className="usd-market-journal-what"><strong>{row.label}</strong>
        <div>{row.title} · {row.variant} <small>{row.code}</small></div>
        <p>{row.reason}</p>{row.operator&&<small>Сотрудник: {row.operator}</small>}</div>
       <div className="usd-market-journal-units">
        <dl aria-label="Изменение, шт.">
         {row.onHandDelta!==0&&<div><dt>Полка</dt><dd>{signed.format(row.onHandDelta)}</dd></div>}
         {row.reservedDelta!==0&&<div><dt>Резерв</dt><dd>{signed.format(row.reservedDelta)}</dd></div>}
         {row.quarantineDelta!==0&&<div><dt>Карантин</dt><dd>{signed.format(row.quarantineDelta)}</dd></div>}
        </dl>
        <small>После: на полке {row.onHandAfter}, в резерве {row.reservedAfter} шт.</small>
       </div>
      </li>)}
     </ol>
    </section>}
   {(page>0||report.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы складских движений">
    <button className="secondary-button" type="button" onClick={()=>setPage(value=>value-1)} disabled={!page}>Назад</button>
    <span>Страница {page+1}</span>
    <button className="secondary-button" type="button" onClick={()=>setPage(value=>value+1)} disabled={!report.hasMore}>Дальше</button>
   </nav>}
  </>}
 </section>;
}
