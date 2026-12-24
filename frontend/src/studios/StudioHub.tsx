import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowUpRight,MapPin,Plus,Search,Settings2} from 'lucide-react';
import {Link} from '../public/PremiumUI';
import type {PublicPartner} from '../public/partner-model';
import {studioBrowsePath,studioCabinetPath,studioPath,studioServicePreview} from './studio-model';
import {StudioIdentityMedia} from './StudioIdentityMedia';
import './studio-hub.css';

type Props={
 studios:PublicPartner[];found:PublicPartner[];city:string;query:string;path:string;browsePath:string;hasCabinet:boolean;
 go:(path:string)=>void;pendingResultsFocus:{current:string|null};
};
function revealResults(node:HTMLParagraphElement|null){
 if(!node)return;
 node.focus({preventScroll:true});
 node.scrollIntoView({block:'nearest'});
}
function StudioResult({row,browsePath,query,first}:{row:PublicPartner;browsePath:string;query:string;first:boolean}){
 const profile=row.studioProfile!,name=row.name?.trim()||'Студия автозвука';
 const {shown,more}=studioServicePreview(profile.services,query);
 const intro=row.description?.trim();
 const hasIntro=Boolean(intro&&![name,...profile.services].some(value=>value.trim().toLocaleLowerCase('ru')===intro.toLocaleLowerCase('ru')));
 return <li><article className="studio-hub-feature">
  <Link to={browsePath+'&studio='+encodeURIComponent(row.id!)} className="studio-feature-link" aria-label={'Открыть карточку: '+name}>
  <StudioIdentityMedia row={row} eager={first}/>
  <div className="studio-feature-copy">
   {profile.city&&<p className="studio-hub-city"><MapPin size={14} aria-hidden/>{profile.city}</p>}
   <h2 className="studio-feature-title">
    <span>{name}</span><ArrowUpRight aria-hidden size={24} strokeWidth={1.7}/>
   </h2>
   {hasIntro&&<p className="studio-feature-intro">{intro}</p>}
   {shown.length>0&&<ul className="studio-feature-services" aria-label="Услуги">
    {shown.map(({service,matched})=><li key={service}>{matched?<strong>{service}</strong>:service}</li>)}
    {more>0&&<li aria-label={'Ещё услуг: '+more}>+{more}</li>}
   </ul>}
  </div>
 </Link></article></li>;
}
export default function StudioHub({studios,found,city,query,path,browsePath,hasCabinet,go,pendingResultsFocus}:Props){
 const [search,setSearch]=useState(query),[filter,setFilter]=useState(city),results=useRef<HTMLParagraphElement>(null);
 const cities=Array.from(new Set(studios.flatMap(row=>row.studioProfile?[row.studioProfile.city]:[]))).sort((a,b)=>a.localeCompare(b,'ru'));
 useEffect(()=>{
  if(pendingResultsFocus.current!==path)return;
  // Wait until the new list is mounted; a copied URL or browser Back must
  // keep its own normal focus and saved position.
  const frame=requestAnimationFrame(()=>{
   if(pendingResultsFocus.current===path){
    pendingResultsFocus.current=null;
    revealResults(results.current);
   }
  });
  return ()=>cancelAnimationFrame(frame);
 },[path,pendingResultsFocus]);
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const next=studioBrowsePath(filter,search);
  if(next===path){revealResults(results.current);return;}
  pendingResultsFocus.current=next;
  go(next);
 }
 return <section className="studio-hub" aria-label="Каталог студий автозвука">
  <form role="search" className="studio-hub-search" onSubmit={submit} aria-label="Поиск студий автозвука">
   <label className="studio-search-field"><span className="studio-sr">Название или услуга</span><Search size={18} aria-hidden/>
    <input type="search" value={search} onChange={event=>setSearch(event.target.value)} maxLength={100} placeholder="Поиск"/></label>
   <label className="studio-city-field"><span className="studio-sr">Город</span>
    <select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">Все города</option>
     {cities.map(name=><option key={name}>{name}</option>)}</select></label>
   <button className="studio-search-submit" type="submit" aria-label="Найти студию" title="Найти студию"><Search size={20} aria-hidden/><span>Найти</span></button>
  </form>
  <div className="studio-hub-summary">
   {found.length>0&&(city||query)&&<Link className="studio-hub-text-link" to={studioPath}>Сбросить</Link>}
   {/* The next Tab after a search reaches the first match, not owner tools. */}
   <p ref={results} role="status" tabIndex={-1} className="studio-hub-count">Найдено: {found.length}</p>
  </div>
  {found.length>0?<ul className="studio-hub-list" aria-label="Результаты поиска студий">
   {found.map((row,index)=><StudioResult first={index===0} key={row.id} row={row} browsePath={browsePath} query={query}/>)}
  </ul>:<div className="studio-hub-empty">
   <h2>{studios.length?'Студий по запросу нет':'Проверенные карточки ещё не опубликованы'}</h2>
   <p>{studios.length?'Попробуйте выбрать другой город или искать по одной услуге.':'Карточки появятся после проверки контактов и публикации редакцией.'}</p>
   {studios.length>0&&<Link to={studioPath} className="studio-hub-text-link">Показать все студии <ArrowUpRight size={16} aria-hidden/></Link>}
  </div>}
  <footer className="studio-hub-owner-actions" aria-label="Управление студиями">
   {hasCabinet&&<Link className="studio-owner-link" to={studioCabinetPath}><Settings2 size={16} aria-hidden/>Кабинет студии</Link>}
   <Link className="studio-owner-link" to={browsePath+'&apply=1'}><Plus size={16} aria-hidden/>Добавить студию</Link>
  </footer>
 </section>;
}
