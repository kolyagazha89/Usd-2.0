import {useEffect,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import {ArrowRight,ArrowUpRight,MapPin,Plus,Search,Settings2} from 'lucide-react';
import {Link} from '../public/PremiumUI';
import type {PublicPartner} from '../public/partner-model';
import {studioBrowsePath,studioCabinetPath,studioPath,studioServicePreview} from './studio-model';
import {StudioIdentityMedia,StudioLogo} from './StudioIdentityMedia';
import './studio-hub.css';
import {StudioCityPicker} from './StudioCityPicker';
import type {StudioCatalogPage} from './studio-catalog-model';

type Props={
 catalogue?:StudioCatalogPage;retryCatalogue?:()=>void;studios:PublicPartner[];found:PublicPartner[];city:string;query:string;path:string;browsePath:string;hasCabinet:boolean;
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
  <div className="studio-feature-title">
   <StudioLogo row={row}/>
   <div className="studio-feature-identity"><h2>{name}</h2>
    {profile.city&&<p className="studio-hub-city"><MapPin size={13} aria-hidden/>{profile.city}</p>}
   </div>
   <span className="studio-feature-go" aria-hidden="true"><ArrowRight size={19} strokeWidth={1.7}/></span>
  </div>
  <StudioIdentityMedia row={row} eager={first}/>
  {shown.length>0?<ul className="studio-feature-services" aria-label="Услуги">
   {shown.map(({service,matched})=><li key={service}>{matched?<strong>{service}</strong>:service}</li>)}
   {more>0&&<li aria-label={'Ещё услуг: '+more}>+{more}</li>}
  </ul>:hasIntro&&<p className="studio-feature-intro">{intro}</p>}
 </Link></article></li>;
}
export default function StudioHub({studios,found,city,query,path,browsePath,hasCabinet,go,pendingResultsFocus,catalogue,retryCatalogue}:Props){
 const [search,setSearch]=useState(query),[filter,setFilter]=useState(city),results=useRef<HTMLParagraphElement>(null);
 const cityChoices=catalogue?.cities??Array.from(new Set(studios.flatMap(row=>row.studioProfile?[row.studioProfile.city]:[]))).sort((a,b)=>a.localeCompare(b,'ru'));
 const cities=filter&&!cityChoices.includes(filter)?[filter,...cityChoices]:cityChoices;
 const total=catalogue?.total??found.length,filtered=Boolean(city||query),hasPages=Boolean(catalogue&&(catalogue.previousPage!==null||catalogue.nextPage!==null));
 const hasAny=catalogue?total>0||filtered:studios.length>0;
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
 function pageLink(event:MouseEvent<HTMLAnchorElement>,next:string){
  if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey)pendingResultsFocus.current=next;
 }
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
   {catalogue&&catalogue.citiesTotal>100?<StudioCityPicker catalogue={catalogue} value={filter} onChange={setFilter} onAuthorityLost={retryCatalogue}/>:<label className="studio-city-field"><span className="studio-sr">Город</span>
    <select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">Все города</option>
     {cities.map(name=><option key={name}>{name}</option>)}</select></label>}
   <button className="studio-search-submit" type="submit" aria-label="Найти студию" title="Найти студию"><Search size={20} aria-hidden/><span>Найти</span></button>
  </form>
  <div className="studio-hub-summary">
   <Link className="studio-owner-link" to={hasCabinet?studioCabinetPath:browsePath+'&apply=1'}>{hasCabinet?<Settings2 size={16} aria-hidden/>:<Plus size={16} aria-hidden/>}{hasCabinet?'Кабинет студии':'Добавить студию'}</Link>
   {found.length>0&&(city||query)&&<Link className="studio-hub-text-link" to={studioPath}>Сбросить</Link>}
   {/* The next Tab after a search reaches the first match, not owner tools. */}
   <p ref={results} role="status" tabIndex={-1} className="studio-hub-count">Найдено: {total}</p>
  </div>
  {found.length>0?<ul className="studio-hub-list" aria-label="Результаты поиска студий">
   {found.map((row,index)=><StudioResult first={index===0} key={row.id} row={row} browsePath={browsePath} query={query}/>)}
  </ul>:<div className="studio-hub-empty">
   <h2>{catalogue&&total>0?'Эта страница недоступна':hasAny?'Студий по запросу нет':'Проверенные карточки ещё не опубликованы'}</h2>
   <p>{catalogue&&total>0?'Каталог обновился. Перейдите к доступной странице.':hasAny?'Попробуйте выбрать другой город или искать по одной услуге.':'Карточки появятся после проверки контактов и публикации редакцией.'}</p>
   {hasAny&&<Link to={studioPath} className="studio-hub-text-link">Показать все студии <ArrowUpRight size={16} aria-hidden/></Link>}
  </div>}
  {catalogue&&hasPages&&<nav className="studio-catalogue-pagination" aria-label="Страницы каталога студий">
   {catalogue.previousPage!==null?<Link className="u-btn u-quiet" to={studioBrowsePath(city,query,catalogue.previousPage)} onClick={(event:MouseEvent<HTMLAnchorElement>)=>pageLink(event,studioBrowsePath(city,query,catalogue.previousPage!))}>Назад</Link>:<span/>}
   <span>{found.length?`${catalogue.page*catalogue.pageSize+1}–${catalogue.page*catalogue.pageSize+found.length} из ${total}`:'Страница недоступна'}</span>
   {catalogue.nextPage!==null?<Link className="u-btn u-quiet" to={studioBrowsePath(city,query,catalogue.nextPage)} onClick={(event:MouseEvent<HTMLAnchorElement>)=>pageLink(event,studioBrowsePath(city,query,catalogue.nextPage!))}>Дальше</Link>:<span/>}
  </nav>}
 </section>;
}
