import {useEffect,useRef,useState} from 'react';
import {Search,X,ArrowUpRight} from 'lucide-react';
import {apiGet} from '../api';
import {searchAdminDirectory,type SearchDirectory} from './global-search-model';
const empty=():SearchDirectory=>({participants:[],cars:[],teams:[],stages:[],registrations:[]});
export default function AdminGlobalSearch({go,path}:{go:(path:string)=>void;path:string}){
 const [open,O]=useState(false),[query,Q]=useState(''),[data,D]=useState<SearchDirectory>(empty),[loading,L]=useState(false),[failed,F]=useState<string[]>([]),[retry,R]=useState(0);
 const input=useRef<HTMLInputElement>(null);
 const requested=open&&(/^[№#]?\s*\d+$/.test(query.trim())||query.trim().length>=2);
 const normalized=query.trim();
 useEffect(()=>{O(false);Q('')},[path]);
 useEffect(()=>{
  if(!requested){D(empty());L(false);F([]);return}
  let active=true;L(true);D(empty());F([]);
  const timer=window.setTimeout(()=>{void apiGet<SearchDirectory>('/admin/search?q='+encodeURIComponent(normalized)).then(result=>{
   if(active)D({participants:Array.isArray(result?.participants)?result.participants:[],cars:Array.isArray(result?.cars)?result.cars:[],teams:Array.isArray(result?.teams)?result.teams:[],stages:Array.isArray(result?.stages)?result.stages:[],registrations:Array.isArray(result?.registrations)?result.registrations:[]});
  }).catch(()=>{if(active)F(['search'])}).finally(()=>{if(active)L(false)})},250);
  return()=>{active=false;window.clearTimeout(timer)};
 },[requested,normalized,retry]);
 useEffect(()=>{if(open)input.current?.focus()},[open]);
 const hits=searchAdminDirectory(data,query);
 return <><button type="button" className="icon-button usd-global-search-toggle" aria-label="Поиск по USD" title="Поиск по USD" aria-expanded={open} onClick={()=>O(v=>!v)}><Search size={19}/></button>
 {open&&<section className="usd-global-search panel" aria-label="Глобальный поиск" onKeyDown={e=>{if(e.key==='Escape'){O(false);Q('')}}}>
  <header><strong>Поиск по USD</strong><button type="button" className="icon-button" aria-label="Закрыть поиск" onClick={()=>{O(false);Q('')}}><X size={18}/></button></header>
  <input ref={input} type="search" aria-label="Глобальный поиск USD" placeholder="ФИО, команда, авто, № участника, этап" maxLength={120} value={query} onChange={e=>Q(e.target.value)}/>
  {loading?<p role="status">Ищем…</p>:<>{failed.length>0&&<p role="alert">Поиск временно недоступен. <button type="button" onClick={()=>R(v=>v+1)}>Повторить</button></p>}
  {requested&&(!hits.length?<p>Ничего не найдено</p>:<ul>{hits.map(h=><li key={h.id}><button type="button" onClick={()=>{O(false);Q('');go(h.path)}}><span><small>{h.kind}</small><strong>{h.label}</strong><small>{h.detail}</small></span><ArrowUpRight size={17}/></button></li>)}</ul>)}</>}
  <small>Номер участника относится к конкретному этапу. Показаны до 40 совпадений; уточните запрос.</small>
 </section>}</>;
}
