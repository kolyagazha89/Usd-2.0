import {useEffect,useRef,useState} from 'react';
import {ChevronDown,Search} from 'lucide-react';
import {usePublicResource} from '../public/use-public-resource';
import {parseStudioCities,studioCatalogCitiesRequest,type StudioCatalogPage} from './studio-catalog-model';

/** A bounded city directory: no request for the first page already in the studio response. */
export function StudioCityPicker({catalogue,value,onChange,onAuthorityLost}:{catalogue:StudioCatalogPage;value:string;onChange:(city:string)=>void;onAuthorityLost?:()=>void}){
 const [open,setOpen]=useState(false),[draft,setDraft]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(0);
 const trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null);
 const searching=draft.trim()!==query,remote=open&&!searching&&(page!==0||query!=='');
 const resource=usePublicResource<unknown>(remote?studioCatalogCitiesRequest(page,query):'');
 const response=remote&&!resource.loading&&!resource.failed?parseStudioCities(resource.data,page):null;
 const loading=searching||remote&&resource.loading;
 const failed=remote&&!resource.loading&&(resource.failed||!response);
 const cities=remote?response?.items??[]:!loading?catalogue.cities:[];
 const previous=remote?response?.previousPage:null,next=remote?response?.nextPage:catalogue.nextCityPage;
 const total=remote?response?.total??0:catalogue.citiesTotal;
 useEffect(()=>{const timer=window.setTimeout(()=>setQuery(draft.trim()),240);return()=>window.clearTimeout(timer)},[draft]);
 useEffect(()=>{if(open)input.current?.focus()},[open]);
 useEffect(()=>{if(response?.enabled===false)onAuthorityLost?.()},[response?.enabled]);
 function close(){setOpen(false);setDraft('');setQuery('');setPage(0);trigger.current?.focus()}
 function select(city:string){onChange(city);close()}
 return <>
  <div className="studio-city-field studio-city-trigger-wrap"><button ref={trigger} className="studio-city-trigger" type="button" aria-label={'Город: '+(value||'Все города')} aria-expanded={open} aria-controls="studio-city-options" onClick={()=>open?close():setOpen(true)}>
   <span>{value||'Все города'}</span><ChevronDown size={16} aria-hidden/>
  </button></div>
  {open&&<section id="studio-city-options" className="studio-city-panel" aria-label="Выбор города" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close()}}}>
   <label className="studio-city-search"><span className="studio-sr">Найти город</span><Search size={16} aria-hidden/><input ref={input} type="search" value={draft} maxLength={80} placeholder="Найти город" onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();setQuery(draft.trim());setPage(0)}}} onChange={event=>{setDraft(event.target.value);setPage(0)}}/></label>
   <button type="button" className="studio-city-all" onClick={()=>select('')}>Все города</button>
   {loading?<p role="status">Ищем города…</p>:failed?<p role="alert">Не удалось загрузить города. <button className="u-btn u-quiet" type="button" onClick={resource.retry}>Повторить</button></p>:response?.enabled===false?<p role="status">Каталог временно недоступен.</p>:cities.length?<ul className="studio-city-options" aria-label="Города студий">
    {cities.map(city=><li key={city}><button type="button" aria-pressed={value===city} onClick={()=>select(city)}>{city}</button></li>)}
   </ul>:<p role="status">Города по запросу не найдены.</p>}
   {!loading&&!failed&&response?.enabled!==false&&(previous!==null&&previous!==undefined||next!==null&&next!==undefined)&&<nav className="studio-city-pagination" aria-label="Страницы городов">
    <button className="u-btn u-quiet" type="button" disabled={previous===null||previous===undefined} onClick={()=>setPage(previous!)}>Назад</button>
    <span>{page+1} / {Math.max(1,Math.ceil(total/100))}</span>
    <button className="u-btn u-quiet" type="button" disabled={next===null||next===undefined} onClick={()=>setPage(next!)}>Дальше</button>
   </nav>}
  </section>}
 </>;
}
