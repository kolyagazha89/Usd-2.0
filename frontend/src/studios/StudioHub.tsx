import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight,MapPin} from 'lucide-react';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import type {PublicPartner} from '../public/partner-model';
import {studioBrowsePath,studioCabinetPath,studioPath,studioServicePreview} from './studio-model';
import {studioWorkPhotoUrl} from './StudioPortfolio';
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
function StudioResult({row,browsePath,query}:{row:PublicPartner;browsePath:string;query:string}){
 const profile=row.studioProfile!,name=row.name??'Студия автозвука';
 const cover=profile.works?.find(work=>work.photos?.length)?.photos?.[0];
 const [failedPhoto,setFailedPhoto]=useState<string>();
 const showPhoto=Boolean(cover&&failedPhoto!==cover.id);
 const {shown,more}=studioServicePreview(profile.services,query);
 return <li><article className="studio-hub-row">
  <div className="studio-hub-identity">
   <p className="studio-hub-city"><MapPin size={15} aria-hidden/>{profile.city}</p>
   <h2>{name}</h2>
  </div>
  <ul className="studio-hub-services" aria-label="Услуги">
   {shown.map(({service,matched})=><li key={service}>{matched?<strong>{service}</strong>:service}</li>)}
   {more>0&&<li className="studio-hub-more" aria-label={'Ещё услуг: '+more}>+{more}</li>}
  </ul>
  {cover&&showPhoto&&<img className="studio-hub-cover" src={studioWorkPhotoUrl(row.id!,cover.id)} alt="" loading="lazy"
   width={104} height={78} onError={()=>setFailedPhoto(cover.id)}/>}
  <Link to={browsePath+'&studio='+encodeURIComponent(row.id!)} className="studio-hub-open" aria-label={'Открыть карточку: '+name}>
   Открыть карточку <ArrowRight size={17} aria-hidden/>
  </Link>
 </article></li>;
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
   <label>Название или услуга<input type="search" value={search} onChange={event=>setSearch(event.target.value)} maxLength={100} placeholder="Например, DSP"/></label>
   <label>Город<select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">Все города</option>
    {cities.map(name=><option key={name}>{name}</option>)}</select></label>
   <div className="studio-hub-filter-actions">
    <button className="u-btn u-primary" type="submit">Найти студию</button>
    {(city||query)&&<Link className="studio-hub-text-link" to={studioPath}>Сбросить</Link>}
   </div>
  </form>
  <div className="studio-hub-summary">
   <div className="studio-hub-owner-actions">
    {hasCabinet&&<Link className="studio-hub-text-link" to={studioCabinetPath}>Кабинет студии</Link>}
    <Link className="studio-hub-text-link" to={browsePath+'&apply=1'}>Добавить студию</Link>
   </div>
   {/* Keep owner links before the focused status: the next Tab then follows the results. */}
   <p ref={results} role="status" tabIndex={-1} className="studio-hub-count">Найдено: {found.length}</p>
  </div>
  {found.length>0?<ul className="studio-hub-list" aria-label="Результаты поиска студий">
   {found.map(row=><StudioResult key={row.id} row={row} browsePath={browsePath} query={query}/>)}
  </ul>:<EmptyState title={studios.length?'Студий по запросу нет':'Проверенные карточки ещё не опубликованы'}
   action={studios.length?<Button to={studioPath} quiet>Показать все студии</Button>:undefined}>
   {studios.length?'Попробуйте выбрать другой город или искать по одной услуге.':'Карточки появятся после проверки контактов и публикации редакцией.'}
  </EmptyState>}
 </section>;
}
