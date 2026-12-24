import {useId,useState} from 'react';
import InternalLink from '../navigation/InternalLink';
import {apiDelete} from '../api';
import {journalDate,journalMessage,useJournalPage} from '../garage-journal/journal-api';
import {orderedToolValues,readAudioSnapshot,savedToolLink,savedToolPath,supportedAudioFormula,toolKind,toolLink,type SavedTool} from './audio-tool-model';
import './audio-tools.css';

export default function GarageSavedTools({carId,plate,go}:{carId:string;plate?:string;go:(path:string)=>void}){
 const [page,setPage]=useState(0),[deleting,setDeleting]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const id=useId(),path='/audio-tools/cars/'+encodeURIComponent(carId)+'/saved';
 const {data,error,refresh}=useJournalPage<SavedTool>(path+'?page='+page);
 async function remove(entry:SavedTool){
  if(busy)return;
  setBusy(true);setMessage('');
  try{await apiDelete(savedToolPath(carId,entry.id));setDeleting(null);if(data?.items.length===1&&page>0)setPage(page-1);refresh()}
  catch(e){setMessage(journalMessage(e,'Не удалось удалить расчёт.'))}
  finally{setBusy(false)}
 }
 if(!data&&!error)return <p role="status">Загружаем расчёты…</p>;
 if(!data&&error)return <section className="participant-section"><h2>Расчёты в гараже</h2><p role="alert">Не удалось загрузить расчёты.</p>
  <button type="button" className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;
 return <section className="participant-section usd-tool-saved" aria-labelledby={id}>
  <header className="garage-journal-heading"><div>
   <div className="usd-tool-history-title"><h2 id={id}>Расчёты в гараже</h2>{plate&&<span className="usd-tool-vehicle">{plate}</span>}</div>
   <p>Не влияют на результаты соревнований.</p></div>
   <button type="button" className="secondary-button" onClick={()=>go(toolLink('impedance',carId))}>Открыть калькуляторы</button>
  </header>
  {message&&<p role="alert">{message}</p>}
  {data.items.length===0&&<p>Сохранённых расчётов пока нет.</p>}
  <ul className="usd-tool-history">{data.items.map(entry=>{
   const kind=toolKind(entry.kind),knownKind=entry.kind===kind;
   const params=knownKind?readAudioSnapshot(kind,entry.input):null;
   const values=orderedToolValues(kind,entry.output);
   const main=values.find(value=>value.main);
   return <li key={entry.id}>
   <header><h3>{entry.title}</h3><small>{journalDate(entry.createdAt)}</small></header>
   <dl className="usd-tool-values">{(params&&main?[main]:values).map(value=><div key={value.key} data-main={value.main||undefined}>
    <dt>{value.label}</dt><dd>{value.value}</dd>
   </div>)}</dl>
   {params?<details className="usd-tool-snapshot"><summary>Исходные параметры</summary>
    <dl>{params.lines.map(line=><div key={line.label}><dt>{line.label}</dt><dd>{line.value}</dd></div>)}</dl>
    {main&&values.length>1&&<dl className="usd-tool-values">{values.filter(value=>!value.main).map(value=><div key={value.key}>
     <dt>{value.label}</dt><dd>{value.value}</dd>
    </div>)}</dl>}
   </details>:<p>Исходные параметры недоступны. Сохранённый результат не изменён.</p>}
   <div className="garage-journal-actions">
    {knownKind&&<InternalLink className="secondary-button" href={savedToolLink(kind,carId,entry.id)} go={go}>{params&&entry.formulaVersion===supportedAudioFormula?'Открыть и пересчитать':'Открыть сохранённый результат'}</InternalLink>}
    {deleting===entry.id?<><span>Удалить этот расчёт?</span>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>void remove(entry)}>Удалить</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>setDeleting(null)}>Отмена</button></>:
    <button type="button" className="text-button" disabled={busy} onClick={()=>setDeleting(entry.id)}>Удалить расчёт</button>}</div>
  </li>})}</ul>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы сохранённых расчётов">
   <button type="button" className="secondary-button" onClick={()=>setPage(page-1)} disabled={!page||busy}>Назад</button>
   <button type="button" className="secondary-button" onClick={()=>setPage(page+1)} disabled={!data.hasMore||busy}>Дальше</button>
  </nav>}
 </section>;
}
