import {ArticleDiscussion} from '../garage-journal/GarageDiscussion';
import {StudioPortfolio,StudioWorkArticle,studioWorkPhotoUrl} from './StudioPortfolio';
import {StudioCabinet,useStudioCabinet} from './StudioCabinet';
import {StudioApplicationForm} from './StudioApplications';
import '../public/public-equipment.css';
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowUpRight,MapPin,Speaker} from 'lucide-react';
import {Button,EmptyState,Link,Photo} from '../public/PremiumUI';
import type {PublicPartner} from '../public/partner-model';
import {studioBrowsePath,studioCabinetPath,studioCardPath,studioContact,studioFilter,studioPath,studioWorkKey,studioWorkRoute} from './studio-model';

export function PartnerAreaTabs({studios,studioEnabled}:{studios:boolean;studioEnabled:boolean}){
 return <nav className="u-actions public-equipment-pages" aria-label="Партнёры и студии">
  <Link to="/partners" className={'u-btn '+(!studios?'u-primary':'u-quiet')} aria-current={!studios?'page':undefined}>Партнёры USD</Link>
  {studioEnabled&&<Link to={studioPath} className={'u-btn '+(studios?'u-primary':'u-quiet')} aria-current={studios?'page':undefined}>Студии USD Pro</Link>}
 </nav>;
}

type DirectoryProps={rows:PublicPartner[];path:string;go:(path:string)=>void;accountId?:string};
type WorkVisit={work:string;card:string};

// Only a same-tab portfolio click carries the filters. A copied work URL has
// no search state and always points back to its own studio.
export function StudioDirectory(props:DirectoryProps){
 const [visit,remember]=useState<WorkVisit>();
 useEffect(()=>{
  if(visit&&props.path!==visit.work&&props.path!==visit.card)remember(undefined);
 },[props.path,visit]);
 return <StudioScreen key={props.path} {...props} remember={remember} backTo={visit?.work===props.path?visit.card:undefined}/>;
}

function StudioScreen({rows,path,go,accountId,remember,backTo}:DirectoryProps&{remember:(visit:WorkVisit)=>void;backTo?:string}){
 const project=studioWorkRoute(path);
 const params=new URLSearchParams(path.split('?')[1]??''),city=params.get('city')??'',selected=project?.studioId??params.get('studio')??'';
 const cabinet=useStudioCabinet(!selected&&params.get('apply')!=='1'?accountId:undefined);
 const [search,setSearch]=useState(params.get('q')??''),[filter,setFilter]=useState(city);
 const studios=rows.filter(row=>row.tier==='STUDIO'&&row.id&&row.isPublished===true&&studioContact(row.studioProfile?.contactUrl));
 const cities=Array.from(new Set(studios.map(row=>row.studioProfile!.city))).sort((a,b)=>a.localeCompare(b,'ru'));
 const found=studioFilter(studios,city,params.get('q')??'');
 const detail=selected?studios.find(row=>row.id===selected):null;
 const browsePath=studioBrowsePath(city,params.get('q')??'');
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  go(studioBrowsePath(filter,search));
 }
 if(params.get('cabinet')==='1')return <StudioCabinet accountId={accountId} resource={cabinet}/>;
 if(params.get('apply')==='1')return <StudioApplicationForm accountId={accountId} returnPath={browsePath} publishedStudioIds={new Set(studios.map(row=>row.id!))}/>;
 if(project){
  const work=detail?.studioProfile?.works?.find((item,index)=>studioWorkKey(item,index)===project.workId);
  return detail&&work?<><StudioWorkArticle backTo={backTo} studioId={project.studioId} contactUrl={detail.studioProfile?.contactUrl} studioName={detail.name??'Студия USD Pro'} work={work}/>
   <div className="usd-studio-discussion"><ArticleDiscussion key={JSON.stringify([project.studioId,project.workId,accountId])} studio
    base={'/studio-discussions/studios/'+encodeURIComponent(project.studioId)+'/works/'+encodeURIComponent(project.workId)}
    returnPath={path} accountId={accountId}/></div></>:
   <EmptyState title="Работа недоступна" action={<Button to={detail?.id?studioCardPath(detail.id):studioPath} quiet>К студиям USD Pro</Button>}/>;
 }
 if(detail&&detail.studioProfile){
  const studio=detail.studioProfile;
  const card=found.includes(detail)?browsePath+'&studio='+encodeURIComponent(detail.id!):studioCardPath(detail.id!);
  return <article className="p-article usd-studio-detail" aria-label="Карточка студии">
   <Link className="u-back" to={browsePath}>Все студии USD Pro</Link>
   <header className="usd-studio-heading">
    <p className="usd-studio-city"><MapPin size={16} aria-hidden/> {studio.city}</p>
    <h2 data-studio-heading tabIndex={-1}>{detail.name}</h2>
    <p className="usd-studio-verified">Контакт проверен <time dateTime={studio.verifiedOn}>{studio.verifiedOn.split('-').reverse().join('.')}</time></p>
   <div className="u-actions"><a className="u-btn u-primary" href={studioContact(studio.contactUrl)} target="_blank" rel="noopener noreferrer">Связаться со студией<ArrowUpRight size={16} aria-hidden/></a>
    {studioContact(studio.portfolioUrl)&&<a className="u-btn u-quiet" href={studioContact(studio.portfolioUrl)} target="_blank" rel="noopener noreferrer">Посмотреть портфолио</a>}</div>
   </header>
   {detail.photoUrl&&<Photo src={detail.photoUrl} alt={detail.name??'Студия USD Pro'} className="p-article-cover"/>}
   {detail.description&&<p className="p-lead">{detail.description}</p>}
   <h3>Услуги</h3><ul className="usd-studio-services">{studio.services.map(service=><li key={service}>{service}</li>)}</ul>

   <StudioPortfolio studioId={detail.id!} works={studio.works??[]} onOpen={work=>remember({work,card})}/>
   <p>Каталог не меняет правила, результаты и зачёт соревнований USD.</p>
  </article>;
 }
 if(selected)return <EmptyState title="Карточка студии недоступна" action={<Button to={browsePath} quiet>К каталогу</Button>}/>;
 return <section className="p-section public-equipment usd-studio-directory" aria-label="Каталог студий USD Pro">
  <header className="usd-studio-intro">
   <div><h2 data-studio-heading tabIndex={-1}>USD Pro · студии автозвука</h2>
    <p className="p-lead">Подберите студию по городу или услуге. В каталоге только проверенные публичные контакты.</p></div>
   <div className="u-actions">{Boolean(cabinet.data?.items.length)&&<Link className="u-btn u-primary" to={studioCabinetPath}>Кабинет студии</Link>}<Link className="u-btn u-quiet" to={browsePath+'&apply=1'}>Подать заявку на добавление студии</Link></div>
  </header>
  <form role="search" className="u-panel public-equipment-search" onSubmit={submit} aria-label="Поиск студий автозвука">
   <label>Название или услуга<input type="search" value={search} onChange={event=>setSearch(event.target.value)} maxLength={100} placeholder="Например, настройка"/></label>
   <label>Город<select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">Все города</option>
    {cities.map(name=><option key={name}>{name}</option>)}</select></label>
   <button className="u-btn u-primary" type="submit">Найти студию</button>
   {(params.has('q')||params.has('city'))&&<Link className="u-btn u-quiet" to={studioPath}>Сбросить</Link>}
  </form>
  <p role="status" className="usd-studio-count">Найдено: {found.length}</p>
  {!found.length&&<EmptyState title={studios.length?'Студий по запросу нет':'Проверенные карточки ещё не опубликованы'}
   action={studios.length?<Button to={studioPath} quiet>Показать все студии</Button>:undefined}>
   {studios.length?'Попробуйте выбрать другой город или искать по одной услуге.':'Карточки появятся после проверки контактов и публикации редакцией.'}
  </EmptyState>}
  <div className="usd-studio-grid" data-count={found.length}>{found.map(row=>{
   const cover=row.studioProfile?.works?.find(work=>work.photos?.length)?.photos?.[0];
   return <article className="u-panel public-equipment-card usd-studio-card" key={row.id}>
   {cover&&<img className="usd-studio-directory-photo" src={studioWorkPhotoUrl(row.id!,cover.id)} alt="" loading="lazy"/>}
   <small className="usd-studio-city"><MapPin size={14} aria-hidden/> {row.studioProfile!.city}</small>
   <h3><Speaker size={18} aria-hidden/> {row.name}</h3>
   <ul className="usd-studio-services" aria-label="Услуги">{row.studioProfile!.services.slice(0,4).map(service=><li key={service}>{service}</li>)}
    {row.studioProfile!.services.length>4&&<li>+{row.studioProfile!.services.length-4}</li>}
   </ul>
   <Link to={browsePath+'&studio='+encodeURIComponent(row.id!)} className="u-btn u-quiet">Открыть карточку <ArrowUpRight size={16} aria-hidden/></Link>
  </article>})}</div>
 </section>;
}
