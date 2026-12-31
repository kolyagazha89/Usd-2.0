import EditorialBody from './EditorialBody';
import {StudioDirectory} from '../studios/StudioDirectory';
import {studioWorkRoute} from '../studios/studio-model';
import type {StudioCatalogPage} from '../studios/studio-catalog-model';
import {WikiHub,RelatedWikiArticles,WikiByline,WikiSources} from '../wiki/PublicWiki';
import {WikiForum} from '../wiki-forum/WikiForum';
import {wikiCatalogReturnPath,wikiTopics,type WikiArticle} from '../wiki/wiki-model';
import {WikiContributionReader} from '../wiki/WikiContributionReader';
import {contributionRoute} from '../wiki/wiki-contribution-model';
import GarageNewsFeed from '../garage-journal/GarageNewsFeed';
import PublicGarageJournal from '../garage-journal/PublicGarageJournal';
import PublicJournalReader from '../garage-journal/PublicJournalReader';
import {garageFeedLink,garageFeedPage} from '../garage-journal/journal-api';
import {PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {AthleteCatalog,AthletePassport,Progress} from './AthletePassport';
import {GarageCarDetail} from './AthleteGarage';
import {ConfigurationTimeline} from './SportInsights';
import {usePublicResource} from './use-public-resource';
import {carEntries} from './passport-model';
import {ArrowUpRight,ChevronLeft,FileText} from 'lucide-react';
import {apiGet,listData} from '../api';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {Button,EmptyState,Link,NewsCard,Photo,Eyebrow} from './PremiumUI';
import {carName,personName,publishedNews,safeHref,stageDate} from './premium-model';
import PartnerShowcase from './PartnerShowcase';
import PublicTeamsPage from './PublicTeamsPage';
import {visiblePartners} from './partner-model';
import {publicContactLinks} from './public-contacts-model';
import PublicDocumentReader from './PublicDocumentReader';
import {publicDocumentListState} from './public-document-links';

function PublicEntry({entry:r}:{entry:any}){
 const [open,O]=useState(false),[rows,S]=useState<any[]|null>(null),[loading,L]=useState(false),[error,E]=useState('');
 const stage=r.stage??{},stageId=stage.id,regionId='entry-results-'+r.id;
 // The public participant endpoint includes only published official results.
 // A registration alone is not evidence that an official measure was published.
 const hasOfficialResults=typeof stageId==='string' && stageId.trim().length>0 &&
  Array.isArray(r.results) && r.results.some((row:any)=>
   typeof row?.id==='string' && row.id.trim().length>0 && row.isPersonal!==true);
 const protocolHref=hasOfficialResults?'/results?stageId='+encodeURIComponent(stageId):null;
 const load=async()=>{L(true);E('');try{S(listData(await apiGet('/results/registration/'+encodeURIComponent(r.id))))}catch(e){E(e instanceof Error?e.message:'Не удалось загрузить результаты')}finally{L(false)}};
 return <article className="p-history-entry"><div className="p-history-row"><time>{stageDate(stage.date)}</time><div><h3>{stageId?<Link to={'/stages/'+encodeURIComponent(stageId)}>{stage.name||'Этап USD'}</Link>:stage.name||'Этап USD'}</h3><p>{r.car?carName(r.car):'Автомобиль не опубликован'} · {(r.classes??[]).map((c:any)=>c.class?.name).filter(Boolean).join(', ')}</p>{protocolHref&&<Link className="u-text-link" to={protocolHref}>Официальный протокол</Link>}</div><button className="u-btn u-quiet" aria-expanded={open} aria-controls={regionId} onClick={()=>{O(!open);if(!open&&rows===null&&!loading)void load()}}>{open?'Скрыть результаты':'Показать результаты'}</button></div>{open&&<div className="p-entry-results" id={regionId} aria-label="Опубликованные результаты">{loading?<PageSkeleton layout="results" compact label="Загружаем результаты"/>:error?<div role="status"><p>{/не опубликованы|пока не опубликованы/i.test(error)?'Результаты этого этапа пока не опубликованы.':'Не удалось загрузить результаты.'}</p><button className="u-btn u-quiet" onClick={()=>void load()}>Попробовать ещё раз</button></div>:rows?.length?<ul>{rows.map((row:any)=>{const cls=row.registrationClass?.class??row.class??{};return <li key={row.id}><span>{cls.direction?.name}{cls.direction?.name?' · ':''}{cls.name||'Класс USD'}</span><strong>{publicResultValue(row.value)} <small>{publicResultUnit(row.unit??cls.unit,cls)}</small></strong><span>{row.place?row.place+' место':'Место не присвоено'}</span></li>})}</ul>:<p>Опубликованных результатов пока нет.</p>}</div>}</article>;
}

function PublicCarPassport({car,accountId,showEquipment,journalFirst}:{car:any;accountId?:string;showEquipment?:boolean;journalFirst?:boolean}){
 const owner=car.participant?.id;
 const resource=usePublicResource<{registrations?:any[]}>(owner?'/participants/'+encodeURIComponent(owner):'');
 const entries=carEntries(resource.data?.registrations??[],car.id);
 return <>
  {owner&&<Link className="u-back" to={'/participants/'+encodeURIComponent(owner)+'?garage='+encodeURIComponent(car.id)}>В гараж участника</Link>}
  {journalFirst&&<PublicGarageJournal accountId={accountId} carId={car.id}/>}
  <GarageCarDetail car={car} person={car.participant} entries={entries} pageTitle progress={<>
   {resource.loading&&<PageSkeleton layout="cards" compact label="Загружаем спортивную историю"/>}
   {resource.failed&&<PublicReadError retry={resource.retry}>Не удалось загрузить спортивную историю автомобиля.</PublicReadError>}
   {entries.length>0&&<><Progress entries={entries}/><ConfigurationTimeline entries={entries}/></>}
  </>}/>
  {showEquipment&&<div className="p-section"><Link className="u-btn u-quiet" to="/equipment">Каталог оборудования USD</Link></div>}
  {!journalFirst&&<PublicGarageJournal accountId={accountId} carId={car.id}/>}
 </>;
}

export default function PublicCommunity({path,go,settings,accountId,loadingSettings=false,settingsFailed=false,wikiStatus='idle',wikiRetry,legacyWikiCandidate=false,studioReaderPending=false,studioCompact=false,studioCatalogue,studioPortfolio,retryStudioCatalogue}:{path:string;go:(path:string)=>void;settings:any;accountId?:string;loadingSettings?:boolean;settingsFailed?:boolean;wikiStatus?:'idle'|'pending'|'ready'|'off'|'failed';wikiRetry?:()=>void;legacyWikiCandidate?:boolean;studioReaderPending?:boolean;studioCompact?:boolean;studioCatalogue?:StudioCatalogPage;studioPortfolio?:{protocol:1;pageSize:24};retryStudioCatalogue?:()=>void}){
 const segments=path.split('?')[0].split('/').filter(Boolean),kind=segments[0];let id='';try{id=decodeURIComponent(segments[1]??'')}catch{/* invalid share link */}
 const entityKey=JSON.stringify([kind,id]);
 const [entity,E]=useState<any>(null),[loadedEntityKey,K]=useState(''),[loading,L]=useState(()=>['participants','cars'].includes(kind)&&Boolean(id)),[error,F]=useState(''),[retry,R]=useState(0);
 useEffect(()=>{
  let active=true,generation=0;
  const profile=kind==='participants'&&Boolean(id);
  const clear=()=>{generation++;E(null);K(entityKey);F('');L(true)};
  const reload=()=>{
   clear();
   if(!['participants','cars'].includes(kind)||!id){L(false);return}
   if(profile&&document.visibilityState==='hidden')return;
   const ticket=generation,url=(kind==='cars'?'/cars/':'/participants/')+encodeURIComponent(id);
   void apiGet<any>(url).then(r=>{if(active&&ticket===generation)E(r?.data??r)})
    .catch(e=>{if(active&&ticket===generation&&(e as {status?:number})?.status!==404)F((profile?'Не удалось загрузить профиль.':'Не удалось загрузить автомобиль.')+' Проверьте соединение и попробуйте ещё раз.')})
    .finally(()=>{if(active&&ticket===generation)L(false)});
  };
  // Country representation and profile permission may be withdrawn while the
  // document is backgrounded or frozen in history. Do not retain old identity.
  const hidden=()=>flushSync(clear);
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted)hidden()};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted)reload()};
  const visibility=()=>{if(document.visibilityState==='hidden')hidden();else reload()};
  if(profile){
   window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('usd:participant-publication-changed',reload);window.addEventListener('usd:athlete-country-changed',reload);
  }
  reload();return()=>{active=false;generation++;
   if(profile){window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('usd:participant-publication-changed',reload);window.removeEventListener('usd:athlete-country-changed',reload)}
  };
 },[kind,id,retry,entityKey]);
 const params=new URLSearchParams(path.split('?')[1]??''),showGarage=params.get('feed')==='garage',following=showGarage&&params.get('view')==='following';
 const studioRoute=kind==='usd-pro'||params.get('view')==='studios';
 const studioProject=studioWorkRoute(path);
 const studioScreen=!studioRoute?'partners':studioProject?'work':params.get('apply')==='1'?'application':params.has('studio')?'studio':'directory';
 const lastStudioScreen=useRef(studioScreen);
 useEffect(()=>{
  if(!['partners','usd-pro'].includes(kind)||loadingSettings||settingsFailed||lastStudioScreen.current===studioScreen)return;
  lastStudioScreen.current=studioScreen;
  if(studioScreen!=='studio'&&studioScreen!=='application'&&studioScreen!=='work')return;
  const heading=document.querySelector<HTMLElement>('[data-studio-heading]');
  heading?.focus({preventScroll:true});
 },[kind,loadingSettings,settingsFailed,studioScreen]);
 const wikiEnabled=settings?.features?.wiki===true;
 const news=publishedNews(settings.news),showWiki=kind==='wiki'||kind==='news'&&!id&&params.get('feed')==='wiki',post=id?news.find(n=>String(n.id)===id&&(showWiki?!!n.wiki&&wikiEnabled:!n.wiki||wikiEnabled)):null;
 const topic=params.get('topic')??'';
 const wiki=news.filter(row=>row.wiki) as WikiArticle[],official=news.filter(row=>!row.wiki);
 if(settingsFailed&&['news','wiki','partners','usd-pro','contacts','documents'].includes(kind)&&!(kind==='documents'&&id))return null;
 if(loadingSettings&&['news','wiki','partners','usd-pro','contacts'].includes(kind))return <PageSkeleton layout={kind==='news'&&id?'news-detail':'cards'} label="Загружаем страницу"/>;
 if(loading||Boolean(id)&&['participants','cars'].includes(kind)&&loadedEntityKey!==entityKey)return <PageSkeleton layout={kind==='participants'?(id?'athlete-profile':'athlete-catalog'):kind==='teams'?(id?'team-profile':'team-catalog'):id?'profile':'cards'} label="Загружаем страницу"/>;
 if(error)return <PublicReadError retry={()=>R(retry+1)}>{error}</PublicReadError>;
 if(kind==='participants'&&id){if(!entity)return <><h1>Профиль недоступен</h1><EmptyState title="Участник не найден">Профиль может быть закрыт владельцем или недоступен по этой ссылке.</EmptyState><Button to="/participants" quiet>Все участники</Button></>;return <AthletePassport key={entity.id} entity={entity} accountId={accountId} followingEnabled={settings?.features?.communityFollows===true} requestedCar={new URLSearchParams(path.split('?')[1]??'').get('garage')??''} history={<section className="p-section"><h2>Достижения и история участия</h2><div className="p-entry-list">{entity.registrations?.length?entity.registrations.map((r:any)=><PublicEntry key={r.id} entry={r}/>):<EmptyState title="История ещё впереди"/>}</div></section>}/>;}
 if(kind==='participants')return <AthleteCatalog/>;
 if(kind==='teams')return <PublicTeamsPage path={path} accountId={accountId} followingEnabled={settings?.features?.communityFollows===true}/>;
 if(kind==='cars'&&!id)return <><EmptyState title="Гаражи участников" action={<Button to="/participants?garage=1">Участники с публичными автомобилями</Button>}>Откройте спортивный профиль и вкладку «Гараж», чтобы посмотреть автомобиль и его аудиосистему.</EmptyState></>;
 if(kind==='cars'){
  if(!entity)return <><h1>Автомобиль недоступен</h1><EmptyState title="Автомобиль не найден">Владелец мог закрыть автомобиль для публичного просмотра.</EmptyState><Button to="/participants" quiet>Все участники</Button></>;
  const entryId=params.get('journal');
  if(entryId){
   const source=params.get('source');
   const feedReturn=source==='garage'||source==='following'?{
    href:garageFeedLink(source==='following',garageFeedPage(params.get('feedPage'))),
    label:source==='following'?'К подпискам':'В ленту бортжурналов',
   }:undefined;
   const owner=entity.participant?.id;
   const ownerHref=owner?'/participants/'+encodeURIComponent(owner)+'?garage='+encodeURIComponent(entity.id):undefined;
   return <PublicJournalReader key={entryId} carId={entity.id} entryId={entryId} accountId={accountId} carLabel={carName(entity)} feedReturn={feedReturn} ownerHref={ownerHref}/>;
  }
  return <PublicCarPassport key={entity.id} showEquipment={settings?.features?.publicEquipment===true} accountId={accountId} car={entity} journalFirst={params.get('view')==='journal'}/>;
 }
 const writing=showWiki&&!id&&accountId&&params.get('view')==='write';
 if((showWiki||legacyWikiCandidate)&&!writing){
  if(wikiStatus==='pending')return <PageSkeleton layout={id?'news-detail':'cards'} label="Проверяем доступность базы знаний"/>;
  if(wikiStatus==='failed')return <PublicReadError retry={wikiRetry??(()=>{})}>Не удалось проверить доступность базы знаний.</PublicReadError>;
 }
 if(showWiki){
  if(!wikiEnabled&&!writing)return <>{id&&<h1>Материал недоступен</h1>}<EmptyState title="База знаний пока недоступна" action={<Button to="/news" quiet>Новости USD</Button>}/></>;
  if(id&&!post&&contributionRoute(id)&&wikiEnabled)return <WikiContributionReader key={id} id={contributionRoute(id)!} legacyArticles={wiki} path={path}/>;
  if(!id)return <WikiHub articles={wikiEnabled?wiki:[]} topic={Object.hasOwn(wikiTopics,topic)?topic:''} path={path} accountId={accountId} go={go} forum={wikiEnabled?<WikiForum path={path} accountId={accountId} go={go}/>:undefined}/>;
 }
 if(kind==='news'||showWiki){if(id)return post?<article className={post.wiki?"p-article usd-wiki-reader":"p-article"}><Link className="u-back" to={post.wiki?wikiCatalogReturnPath(path):'/news'}>{post.wiki?<><ChevronLeft size={17} aria-hidden/> К базе знаний</>:'Все новости'}</Link><time>{post.publishedAt?stageDate(post.publishedAt):'USD / Новости'}</time><h1>{post.title}</h1>{post.wiki&&<WikiByline editorial={post.wiki}/>} {post.excerpt&&<p className="p-lead">{post.excerpt}</p>}{(!post.wiki||post.photoUrl)&&<Photo src={post.photoUrl} alt={post.title} className="p-article-cover" fallback={<span>USD / Новости</span>}/>}<EditorialBody articleFormat={post.articleFormat} blocks={post.blocks} body={post.body}/>{post.wiki&&<><WikiSources editorial={post.wiki}/><RelatedWikiArticles article={post as WikiArticle} articles={wiki}/></>} {!post.wiki&&safeHref(post.url)&&<a className="u-btn u-quiet" href={safeHref(post.url)} target="_blank" rel="noopener noreferrer">Открыть источник</a>}</article>:<><h1>{showWiki?'Материал недоступен':'Новость недоступна'}</h1><EmptyState title="Материал не найден" action={<Button to={showWiki&&wikiEnabled?'/wiki':'/news'} quiet>{showWiki&&wikiEnabled?'База знаний':'Все новости'}</Button>}>Новость могла быть снята с публикации.</EmptyState></>;return <GarageNewsFeed key={accountId??'guest'} page={garageFeedPage(params.get('page'))} showGarage={showGarage} following={following} accountId={accountId} official={official.length?<div className="u-grid u-grid-3" data-count={official.length}>{official.map(n=><NewsCard key={n.id} post={n}/>)}</div>:<EmptyState title="Новые истории уже на подходе">Опубликованные новости чемпионата появятся здесь.</EmptyState>}/>;}

 if(kind==='partners'||kind==='usd-pro'){
  const studios=studioRoute,studioEnabled=settings?.features?.usdPro!==false;
  const partners=studios&&studioCompact?Array.isArray(settings.partners)?settings.partners:[]:visiblePartners(settings.partners,studios?'USD_PRO':'PARTNERS');
  return <>{studios&&!studioEnabled&&!studioReaderPending?<EmptyState title="Каталог студий автозвука пока недоступен" action={<Button to="/" quiet>На главную</Button>}/>:studios?<StudioDirectory readerPending={studioReaderPending} compactCatalog={studioCompact} catalogue={studioCatalogue} portfolio={studioPortfolio} retryCatalogue={retryStudioCatalogue} key={accountId} rows={partners} path={path} go={go} accountId={accountId}/>:<>{partners.length?<PartnerShowcase partners={partners}/>:<EmptyState title="Открыты к сотрудничеству">Информация о партнёрах появится после публикации организаторами.</EmptyState>}<div className="p-section usd-partnership-cta"><Button to="/contacts?topic=partnership">Обсудить партнёрство</Button></div></>}</>}
 if(kind==='documents'&&id)return <PublicDocumentReader documentKey={id} document={settings.legal?.documents?.[id]}/>;
 if(kind==='documents'){
  const {status,files}=publicDocumentListState(settings?.legal,settings?.registration,loadingSettings);
  return <>
    <div className="p-document-intro u-panel"><FileText size={40} strokeWidth={1}/><div><h2>Правила перед стартом</h2><p>Читай документы прямо на сайте. Исходники Word доступны для скачивания.</p></div><Button to="/rules" quiet>Читать регламент</Button></div>
    {status==='loading'?<PageSkeleton layout="table" label="Загружаем список документов"/>
      :status==='error'?<div className="p-error" role="alert"><p>Не удалось получить список документов. Проверьте соединение и повторите попытку.</p><a className="u-btn u-quiet" href="/documents">Повторить</a></div>
      :status==='published'?<div className="u-document-list">{files.map(document=>
      <Link key={document.key} to={document.openPath} className="u-document">
        <FileText size={28}/><div><h3>{document.label}</h3><p>{document.description}</p><small>Читать на сайте</small></div><ArrowUpRight size={22}/>
      </Link>)}</div>
      :<EmptyState title="Файлы пока не опубликованы">Официальные документы появятся здесь после публикации организатором.</EmptyState>}
    <div className="p-legal-links"><Button quiet to="/privacy">Конфиденциальность</Button><Button quiet to="/terms">Условия использования</Button><Button quiet to="/consent">Обработка данных</Button></div>
  </>;
 }
 if(kind==='contacts'){const contacts=settings.contacts??{},links=publicContactLinks(contacts,settings.social);const email=String(contacts.email??'').trim(),phone=String(contacts.phone??'').trim(),address=String(contacts.address??'').trim();const emailHref=email?safeHref('mailto:'+email+(new URLSearchParams(path.split('?')[1]).get('topic')==='partnership'?'?subject='+encodeURIComponent('Партнёрство с чемпионатом USD'):'')):'',phoneHref=phone?safeHref('tel:'+phone.replace(/[^+\d]/g,'')):'';return <div className="u-grid u-grid-2 usd-contact-approved"><div className="p-contacts u-panel">{emailHref&&<a href={emailHref}><small>EMAIL</small><strong>{email}</strong><ArrowUpRight/></a>}{phoneHref&&<a href={phoneHref}><small>ТЕЛЕФОН</small><strong>{phone}</strong><ArrowUpRight/></a>}{address&&<div><small>АДРЕС</small><strong>{address}</strong></div>}{links.map(x=><a key={x.key} href={x.url} target="_blank" rel="noopener noreferrer"><small>{x.label}</small><strong>{x.key==='whatsapp'||x.key==='telegram'?'Написать организатору':'Открыть страницу'}</strong><ArrowUpRight/></a>)}{!emailHref&&!phoneHref&&!address&&!links.length&&<EmptyState title="Скоро на связи">Организатор ещё не опубликовал контактные данные.</EmptyState>}</div><div className="p-contact-story u-panel"><Eyebrow>ДИАЛОГ НАЧИНАЕТСЯ ЗДЕСЬ</Eyebrow><h2>Организаторы чемпионата</h2><p>Участие в соревнованиях, партнёрство и вопросы о чемпионате.</p></div></div>}
 if(kind==='about')return <><div className="p-about-hero u-panel"><img src="/usd/usd-original.png" alt="USD — Ultimate Sound Destruction" width="529" height="474"/><div><Eyebrow>ULTIMATE SOUND DESTRUCTION</Eyebrow><h2>Твой звук.<br/>Твоя история.</h2><p>USD объединяет людей, для которых автозвук — инженерия, спорт и сообщество. Встречаемся на этапах, измеряем результат, открываем новые пределы.</p><p>Выберите этап в календаре, проверьте допустимый класс в регламенте и подайте заявку через кабинет, когда откроется регистрация.</p><div className="u-actions"><Button to="/stages">Найти свой этап</Button><Button to="/rules" quiet>Выбрать класс</Button></div></div></div><div className="p-section u-grid u-grid-3">{[['01','Соревнования','Календарь, условия участия и информация о каждом этапе.','/stages'],['02','Результаты','Опубликованные измерения и спортивная история чемпионата.','/results'],['03','Сообщество','Участники, их автомобили и команды.','/participants']].map(([n,t,p,url])=><Link className="p-about-card u-panel" to={url} key={n}><small>{n}</small><h3>{t}</h3><p>{p}</p><ArrowUpRight/></Link>)}</div></>;
 return <EmptyState title="Страница не найдена"><Link to="/">Вернуться на главную</Link></EmptyState>;
}
