import {StudioPortfolio,StudioWorkArticle} from './StudioPortfolio';
import {StudioLogo} from './StudioIdentityMedia';
import {StudioPublicOwner} from './StudioPeople';
import {StudioPublicPortfolioPage} from './StudioPublicPortfolioPage';
import StudioHub from './StudioHub';
import {studioCataloguePage,type StudioCatalogPage} from './studio-catalog-model';
import {StudioCabinet,useStudioCabinet} from './StudioCabinet';
import {StudioApplicationForm} from './StudioApplications';
import {StudioFeed,StudioProfileFollow,StudioSocialNav,useStudioSocialStatus} from './StudioSocial';
import {canFollowStudio} from './studio-social-model';
import '../public/public-equipment.css';
import {lazy,Suspense,useEffect,useRef,useState,type MouseEvent} from 'react';
import {ArrowDown,ArrowUpRight,MapPin} from 'lucide-react';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import type {PublicPartner} from '../public/partner-model';
import {studioBrowsePath,studioCardPath,studioContact,studioFilter,studioPath,studioWorkKey,studioWorkPath,studioWorkRoute} from './studio-model';

const StudioWorkDiscussion=lazy(()=>import('../garage-journal/GarageDiscussion').then(({ArticleDiscussion})=>({default:ArticleDiscussion})));

export function PartnerAreaTabs({studios,studioEnabled}:{studios:boolean;studioEnabled:boolean}){
 return <nav className="studio-area-nav" aria-label="Партнёры и студии">
  <Link to="/partners" className="studio-area-tab" aria-current={!studios?'page':undefined}>Партнёры USD</Link>
  {studioEnabled&&<Link to={studioPath} className="studio-area-tab" aria-current={studios?'page':undefined}>Студии автозвука</Link>}
 </nav>;
}

type DirectoryProps={readerPending?:boolean;compactCatalog?:boolean;catalogue?:StudioCatalogPage;portfolio?:{protocol:1;pageSize:24};retryCatalogue?:()=>void;rows:PublicPartner[];path:string;go:(path:string)=>void;accountId?:string};
type WorkVisit={work:string;card:string};

// Only a same-tab portfolio click carries the filters. A copied work URL has
// no search state and always points back to its own studio.
export function StudioDirectory(props:DirectoryProps){
 const [visit,remember]=useState<WorkVisit>();
 const pendingResultsFocus=useRef<string|null>(null);
 useEffect(()=>{
  if(pendingResultsFocus.current&&pendingResultsFocus.current!==props.path)pendingResultsFocus.current=null;
 },[props.path]);
 useEffect(()=>{
  if(visit&&props.path!==visit.work&&props.path!==visit.card)remember(undefined);
 },[props.path,visit]);
 // Keep navigation intent across a refresh; do not mount focusable results
 // (or consume their pending focus) before publication is authoritative.
 if(props.readerPending)return null;
 return <StudioScreen key={props.path} {...props} remember={remember} pendingResultsFocus={pendingResultsFocus} backTo={visit?.work===props.path?visit.card:undefined}/>;
}

function StudioScreen({rows,path,go,accountId,remember,backTo,pendingResultsFocus,compactCatalog,catalogue,portfolio,retryCatalogue}:DirectoryProps&{remember:(visit:WorkVisit)=>void;backTo?:string;pendingResultsFocus:{current:string|null}}){
 const project=studioWorkRoute(path);
 const params=new URLSearchParams(path.split('?')[1]??''),city=params.get('city')??'',selected=project?.studioId??params.get('studio')??'';
 const cabinet=useStudioCabinet(!selected&&params.get('apply')!=='1'?accountId:undefined);
 const studios=rows.filter(row=>row.tier==='STUDIO'&&row.id&&row.isPublished===true&&studioContact(row.studioProfile?.contactUrl));
 const query=params.get('q')??'',found=catalogue?studios:studioFilter(studios,city,query);
 const detail=selected?studios.find(row=>row.id===selected):null;
 const browsePath=studioBrowsePath(city,query,studioCataloguePage(params.get('page')));
 const isFeed=params.get('feed')==='works'&&!selected&&params.get('cabinet')!=='1'&&params.get('apply')!=='1';
 const social=useStudioSocialStatus(!project&&params.get('cabinet')!=='1'&&params.get('apply')!=='1');
 if(params.has('work')&&!project)return <EmptyState title="Работа недоступна" action={<Button to={studioPath} quiet>К каталогу</Button>}/>;
 if(params.get('cabinet')==='1')return <StudioCabinet accountId={accountId} resource={cabinet}/>;
 if(params.get('apply')==='1')return <StudioApplicationForm accountId={accountId} returnPath={browsePath} compactCatalog={compactCatalog} publishedStudioIds={new Set(studios.map(row=>row.id!))}/>;
 if(isFeed){
  if(social.status==='loading')return <p role="status">Загружаем ленту работ…</p>;
  if(social.status==='error')return <EmptyState title="Не удалось загрузить ленту" action={<button type="button" className="u-btn u-quiet" onClick={social.retry}>Повторить</button>}/>;
  if(social.status==='off')return <EmptyState title="Лента работ временно недоступна" action={<Button to={studioPath} quiet>К каталогу</Button>}/>;
  return <StudioFeed path={path} accountId={accountId} go={go} hasCabinet={Boolean(cabinet.data?.items.length)} onOpen={work=>remember({work,card:path})}/>;
 }
 if(project){
  const work=detail?.studioProfile?.works?.find((item,index)=>studioWorkKey(item,index)===project.workId);
  return detail&&work?<><StudioWorkArticle backTo={backTo} studioId={project.studioId} contactUrl={detail.studioProfile?.contactUrl} studioName={detail.name??'Студия автозвука'} work={work}/>
   {!project.legacyQuery&&<Suspense fallback={null}><StudioWorkDiscussion key={JSON.stringify([project.studioId,project.workId,accountId])} studio
    base={'/studio-discussions/studios/'+encodeURIComponent(project.studioId)+'/works/'+encodeURIComponent(project.workId)}
    returnPath={studioWorkPath(project.studioId,project.workId)} accountId={accountId}/></Suspense>}</>:
   <EmptyState title="Работа недоступна" action={<Button to={detail?.id?studioCardPath(detail.id):studioPath} quiet>К студиям автозвука</Button>}/>;
 }
 if(detail&&detail.studioProfile){
  const studio=detail.studioProfile;
  const works=studio.works??[],externalPortfolio=studioContact(studio.portfolioUrl);
  const card=compactCatalog||found.includes(detail)?browsePath+'&studio='+encodeURIComponent(detail.id!):studioCardPath(detail.id!);
  function openExamples(event:MouseEvent<HTMLAnchorElement>){
   if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const examples=document.getElementById('studio-portfolio');
   if(!examples)return;
   event.preventDefault();
   examples.focus({preventScroll:true});
   examples.scrollIntoView({block:'start'});
  }
  return <article className="p-article usd-studio-detail" aria-label="Карточка студии">
   <Link className="u-back" to={browsePath}>Все студии автозвука</Link>
   <header className="usd-studio-heading">
    <div className="studio-brand-line"><StudioLogo row={detail} profile/><div>
    <p className="usd-studio-city"><MapPin size={16} aria-hidden/> {studio.city}</p>
    <h2 data-studio-heading tabIndex={-1}>{detail.name}</h2>
    {studio.verifiedOn&&<p className="usd-studio-verified">Контакт проверен <time dateTime={studio.verifiedOn}>{studio.verifiedOn.split('-').reverse().join('.')}</time></p>}</div></div>
    {detail.description&&<p className="studio-profile-intro">{detail.description}</p>}
    <StudioPublicOwner studioId={detail.id!}/>
   <div className="studio-profile-actions"><div className="u-actions"><a className="u-btn u-primary" href={studioContact(studio.contactUrl)} target="_blank" rel="noopener noreferrer">Связаться со студией<ArrowUpRight size={16} aria-hidden/></a>
   {social.status==='ready'&&canFollowStudio(detail.id!)&&<StudioProfileFollow key={JSON.stringify([detail.id,accountId])} id={detail.id!} name={detail.name??'Студия автозвука'} accountId={accountId} returnPath={path}/>}
   </div>
   {(Boolean(portfolio)||works.length>0||externalPortfolio)&&<div className="studio-public-destinations">
    {(portfolio||works.length>0)&&<a href="#studio-portfolio" onClick={openExamples}>К примерам работ <ArrowDown size={16} aria-hidden/></a>}
    {externalPortfolio&&<a href={externalPortfolio} target="_blank" rel="noopener noreferrer" aria-label="Портфолио на другом сайте (в новой вкладке)">Портфолио на другом сайте <ArrowUpRight size={16} aria-hidden/></a>}
   </div>}
   </div></header>
   {studio.services.length>0&&<section className="studio-profile-services" aria-label="Услуги студии"><h3>Услуги</h3><ul className="usd-studio-services">{studio.services.map(service=><li key={service}>{service}</li>)}</ul></section>}

   {portfolio?<StudioPublicPortfolioPage key={path} studioId={detail.id!} page={studioCataloguePage(params.get('portfolioPage'))} path={path} onOpen={work=>remember({work,card:path})}/>:<StudioPortfolio studioId={detail.id!} works={works} onOpen={work=>remember({work,card})}/>}

  </article>;
 }
 if(selected)return <EmptyState title="Карточка студии недоступна" action={<Button to={browsePath} quiet>К каталогу</Button>}/>;
 return <>{social.status==='ready'&&<StudioSocialNav feed={false}/>}<StudioHub catalogue={catalogue} retryCatalogue={retryCatalogue} studios={studios} found={found} city={city} query={query} path={path} browsePath={browsePath}
  hasCabinet={Boolean(cabinet.data?.items.length)} go={go} pendingResultsFocus={pendingResultsFocus}/></>;
}
