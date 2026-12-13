import {StudioApplicationForm} from './StudioApplications';
import '../public/public-equipment.css';
import {useState,type FormEvent} from 'react';
import {ArrowUpRight,MapPin,Speaker} from 'lucide-react';
import {Button,EmptyState,Link,Photo} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import type {PublicPartner} from '../public/partner-model';
import {studioFilter,studioPath} from './studio-model';

export function PartnerAreaTabs({studios}:{studios:boolean}){
 return <nav className="u-actions public-equipment-pages" aria-label="Партнёры и студии">
  <Link to="/partners" className={'u-btn '+(!studios?'u-primary':'u-quiet')} aria-current={!studios?'page':undefined}>Партнёры USD</Link>
  <Link to={studioPath} className={'u-btn '+(studios?'u-primary':'u-quiet')} aria-current={studios?'page':undefined}>Студии USD Pro</Link>
 </nav>;
}

export function StudioDirectory({rows,path,go,accountId}:{rows:PublicPartner[];path:string;go:(path:string)=>void;accountId?:string}){
 const params=new URLSearchParams(path.split('?')[1]??''),city=params.get('city')??'',selected=params.get('studio')??'';
 const [search,setSearch]=useState(params.get('q')??''),[filter,setFilter]=useState(city);
 const studios=rows.filter(row=>row.tier==='STUDIO'&&row.id&&row.studioProfile?.contactUrl);
 const cities=Array.from(new Set(studios.map(row=>row.studioProfile!.city))).sort((a,b)=>a.localeCompare(b,'ru'));
 const found=studioFilter(studios,city,params.get('q')??'');
 const detail=selected?studios.find(row=>row.id===selected):null;
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const next=new URLSearchParams({view:'studios'});if(search.trim())next.set('q',search.trim());if(filter)next.set('city',filter);
  go('/partners?'+next.toString());
 }
 if(params.get('apply')==='1')return <StudioApplicationForm accountId={accountId}/>;
 if(detail&&detail.studioProfile){
  const studio=detail.studioProfile;
  return <article className="p-article" aria-label="Карточка студии">
   <Link className="u-back" to={studioPath}>Все студии USD Pro</Link>
   <p>{studio.city} · Контакт проверен <time dateTime={studio.verifiedOn}>{studio.verifiedOn.split('-').reverse().join('.')}</time></p>
   <h2>{detail.name}</h2>
   {detail.photoUrl&&<Photo src={detail.photoUrl} alt={detail.name??'Студия USD Pro'} className="p-article-cover"/>}
   {detail.description&&<p className="p-lead">{detail.description}</p>}
   <h3>Услуги</h3><ul>{studio.services.map(service=><li key={service}>{service}</li>)}</ul>
   <div className="u-actions"><a className="u-btn u-primary" href={safeHref(studio.contactUrl)} target="_blank" rel="noopener noreferrer">Открыть контакт<ArrowUpRight size={16} aria-hidden/></a>
    {safeHref(studio.portfolioUrl)&&<a className="u-btn u-quiet" href={safeHref(studio.portfolioUrl)} target="_blank" rel="noopener noreferrer">Посмотреть портфолио</a>}</div>
   <p>Каталог не меняет правила, результаты и зачёт соревнований USD.</p>
  </article>;
 }
 if(selected)return <EmptyState title="Карточка студии недоступна" action={<Button to={studioPath} quiet>К каталогу</Button>}/>;
 return <section className="p-section public-equipment" aria-label="Каталог студий USD Pro">
  <h2>USD Pro · студии автозвука</h2>
  <p className="p-lead">Установщики и студии-партнёры с проверенным публичным контактом. Подберите город и услугу.</p>
  <form role="search" className="u-panel public-equipment-search" onSubmit={submit} aria-label="Поиск студий автозвука">
   <label>Название или услуга<input type="search" value={search} onChange={event=>setSearch(event.target.value)} maxLength={100} placeholder="Например, настройка"/></label>
   <label>Город<select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">Все города</option>
    {cities.map(name=><option key={name}>{name}</option>)}</select></label>
   <button className="u-btn u-primary" type="submit">Найти студию</button>
   {(params.has('q')||params.has('city'))&&<Link className="u-btn u-quiet" to={studioPath}>Сбросить</Link>}
  </form>
  <p role="status">Найдено: {found.length}</p>
  {!found.length&&<EmptyState title={studios.length?'Студий по запросу нет':'Проверенные карточки ещё не опубликованы'}/>}
  <div className="u-grid u-grid-3" data-count={found.length}>{found.map(row=><article className="u-panel public-equipment-card" key={row.id}>
   <small><MapPin size={14} aria-hidden/> {row.studioProfile!.city}</small><h3><Speaker size={18} aria-hidden/> {row.name}</h3>
   <p>{row.studioProfile!.services.join(' · ')}</p>
   <Link to={studioPath+'&studio='+encodeURIComponent(row.id!)} className="u-btn u-quiet">Открыть карточку <ArrowUpRight size={16} aria-hidden/></Link>
  </article>)}</div>
  <div className="u-actions"><Link className="u-btn u-quiet" to={studioPath+'&apply=1'}>Запросить включение студии</Link></div>
 </section>;
}
