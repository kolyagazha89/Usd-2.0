import {useEffect,useLayoutEffect,useState,type ReactNode} from 'react';
import {ArrowUpRight,BookOpen,ChevronRight,FileText,Gauge,Layers3,ListFilter,MessageCircle,PenLine,Search,Wrench} from 'lucide-react';
import {EmptyState,Link} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import {wikiDate,wikiFilter,wikiRelatedArticles,wikiPath,wikiTopics,wikiCatalogPath,wikiReaderPath,type WikiArticle,type WikiEditorial} from './wiki-model';
import {wikiPublicationClosed} from './use-wiki-publication-authority';
import {useWikiRead} from './use-wiki-read';
import {wikiArticlePath,wikiAuthorPath,wikiForumPath,type WikiPublicArticle,type WikiPage} from './wiki-contribution-model';
import {WikiAuthorCabinet} from './WikiAuthorCabinet';
import './wiki.css';
import '../garage-journal/public-reading-navigation.css';

export function WikiByline({editorial,participantId}:{editorial:WikiEditorial;participantId?:string}){
 return <p className="usd-wiki-byline">
  <span>{wikiTopics[editorial.topic]} · {participantId?<Link className="u-text-link" to={'/participants/'+encodeURIComponent(participantId)}>{editorial.author}</Link>:editorial.author}</span>
  <span>Проверено <time dateTime={editorial.reviewedOn}>{wikiDate(editorial.reviewedOn)}</time></span>
 </p>;
}
export function WikiSources({editorial}:{editorial:WikiEditorial}){
 return <section className="usd-wiki-sources" aria-label="Источники статьи">
  <h2>Источники</h2>
  <ul>{editorial.sources.map(source=>{const href=safeHref(source.href);return href?<li key={href}>
   <a className="u-text-link" href={href} target="_blank" rel="noopener noreferrer">{source.label} <ArrowUpRight size={14} aria-hidden/></a>
  </li>:null})}</ul>
 </section>;
}
export function RelatedWikiArticles({article,articles}:{article:WikiArticle;articles:WikiArticle[]}){
 const remote=useWikiRead<WikiPage<WikiPublicArticle>>('/wiki/public?'+new URLSearchParams({topic:article.wiki.topic,q:'',page:'0'}));
 useLayoutEffect(()=>{if(remote.data?.enabled===false)window.dispatchEvent(new Event(wikiPublicationClosed))},[remote.data?.enabled]);
 const legacy=(remote.data?.enabled===true?wikiRelatedArticles(articles,article):[]).map(row=>({id:'legacy:'+row.id,title:row.title,path:'/wiki/'+encodeURIComponent(row.id)}));
 const community=(remote.data?.enabled===true&&Array.isArray(remote.data?.items)?remote.data.items:[]).filter(row=>row.id!==article.id&&row.wiki?.topic===article.wiki.topic).map(row=>({id:'public:'+row.id,title:row.title,path:wikiArticlePath(row.id)}));
 const related=[...community,...legacy].slice(0,3);
 return <section className="usd-wiki-related" aria-label="По этой теме">
  <div><h2>По этой теме</h2><Link className="u-text-link" to={wikiCatalogPath(article.wiki.topic)}>Все материалы темы <ChevronRight size={17} aria-hidden/></Link></div>
  {related.length>0&&<ul>{related.map(row=><li key={row.id}><Link className="u-text-link" to={row.path}>{row.title}<ChevronRight size={18} aria-hidden/></Link></li>)}</ul>}
 </section>;
}

const topicIcons={BASICS:BookOpen,COMPONENTS:Layers3,INSTALLATION:Wrench,MEASUREMENTS:Gauge};

export function PublicWikiIndex({articles,topic,path=wikiPath,go}:{articles:WikiArticle[];topic:string;path?:string;go?:(path:string)=>void}){
 const params=new URLSearchParams(path.split('?')[1]??''),urlQuery=params.get('q')??'';
 const rawPage=params.get('wikiPage')??'0',page=/^\d{1,5}$/.test(rawPage)?Math.min(10000,Number(rawPage)):0;
 const [query,setQuery]=useState(urlQuery),[settled,setSettled]=useState(urlQuery);
 useEffect(()=>{setQuery(urlQuery);setSettled(urlQuery)},[urlQuery,topic]);
 useEffect(()=>{const timer=window.setTimeout(()=>setSettled(query),220);return()=>window.clearTimeout(timer)},[query]);
 const effectivePage=query===urlQuery?page:0;
 const remote=useWikiRead<WikiPage<WikiPublicArticle>>('/wiki/public?'+new URLSearchParams({topic,q:settled,page:String(effectivePage)}));
 const pending=settled!==query||remote.loading;
 useLayoutEffect(()=>{if(remote.data?.enabled===false)window.dispatchEvent(new Event(wikiPublicationClosed))},[remote.data?.enabled]);
 const confirmed=remote.data?.enabled===true;
 const legacy=confirmed&&effectivePage===0?wikiFilter(articles,topic,query):[],community=confirmed&&Array.isArray(remote.data?.items)&&settled===query?remote.data.items:[];
 const entries=[...legacy.map(article=>({article,path:'/wiki/'+encodeURIComponent(article.id),participantId:undefined})),...community.map(article=>({article,path:wikiArticlePath(article.id),participantId:article.authorParticipantId}))];
 const href=(nextTopic:string,nextPage=0)=>wikiCatalogPath(nextTopic,query,nextPage);
 // A debounced search is shareable without adding one history entry per key.
 useEffect(()=>{if(query!==settled||query===urlQuery||typeof window==='undefined')return;const current=new URL(window.location.href);if(current.pathname!=='/wiki'||current.searchParams.has('view'))return;window.history.replaceState(window.history.state,'',wikiCatalogPath(topic,query,effectivePage))},[query,settled,urlQuery,topic,effectivePage]);
 const hasNext=confirmed&&!pending&&!remote.failed&&remote.data?.hasMore;
 if(remote.data?.enabled===false)return <EmptyState title="База знаний пока недоступна"/>;
 return <section className="p-section usd-wiki usd-wiki-catalog" aria-label="База знаний USD">
  <div className="usd-wiki-search-deck">
   <div><h2>Статьи и инструкции</h2><p>Инструкции, практические советы и опыт участников. Каждый материал проходит проверку редакцией.</p></div>
   <form onSubmit={event=>{event.preventDefault();go?.(href(topic));}}>
    <label className="usd-wiki-search">Поиск по базе знаний<span className="usd-wiki-search-field"><Search size={20} aria-hidden/><input type="search" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Название, автор или текст"/></span></label>
   </form>
  </div>
  <div className="usd-wiki-catalog-layout">
   <aside className="usd-wiki-catalog-rail"><h3>Темы</h3><label className="usd-wiki-topic-select">Тема<select value={topic} onChange={event=>go?.(href(event.target.value))}><option value="">Все темы</option>{Object.entries(wikiTopics).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><nav className="usd-wiki-topics" aria-label="Темы базы знаний">
    <Link to={href('')} aria-current={!topic?'page':undefined}><ListFilter size={17} aria-hidden/><span>Все темы</span></Link>
    {Object.entries(wikiTopics).map(([id,label])=>{const Icon=topicIcons[id as keyof typeof topicIcons];return <Link key={id} to={href(id)} aria-current={topic===id?'page':undefined}><Icon size={17} aria-hidden/><span>{label}</span></Link>})}
   </nav></aside>
   <div className="usd-wiki-catalog-results">
    <div className="usd-wiki-results-head"><h3>{topic?wikiTopics[topic as keyof typeof wikiTopics]:'Материалы'}</h3><p className="usd-wiki-count" role="status">{pending?'Ищем материалы…':remote.failed?'Не удалось проверить все материалы.':'Найдено: '+entries.length}</p></div>
    {entries.length?<div className="usd-wiki-list" data-count={entries.length}>{entries.map(({article,path:link,participantId})=>
     <article className="usd-wiki-card" key={link}>
      <div className="usd-wiki-card-content"><span className="usd-wiki-category">{wikiTopics[article.wiki.topic]}</span>
      <h2><Link to={wikiReaderPath(link,topic,query,effectivePage)}>{article.title}<span className="usd-wiki-card-arrow" aria-hidden><ChevronRight size={22} aria-hidden/></span></Link></h2>{article.excerpt&&<p>{article.excerpt}</p>}
      <div className="usd-wiki-card-meta"><span>{participantId?<Link className="u-text-link" to={'/participants/'+encodeURIComponent(participantId)}>{article.wiki.author}</Link>:article.wiki.author}</span><span>Проверено <time dateTime={article.wiki.reviewedOn}>{wikiDate(article.wiki.reviewedOn)}</time></span></div></div>
     </article>)}</div>:!pending&&confirmed&&!remote.failed?<EmptyState title={articles.length||query||topic?'Не нашли материалов по этому запросу':'Редакция готовит первые материалы'} action={query||topic?<Link className="u-btn u-quiet" to={wikiPath} onClick={()=>setQuery('')}>Сбросить фильтры</Link>:undefined}>
      {query||topic?'Измените запрос или выберите другую тему.':'После публикации здесь появятся инструкции с проверяемыми источниками.'}
     </EmptyState>:null}
    {!pending&&(remote.failed||!confirmed)&&<p role="status" className="usd-wiki-muted">Не удалось обновить материалы участников. <button type="button" className="u-btn u-quiet" onClick={remote.retry}>Повторить</button></p>}
    {(effectivePage>0||hasNext)&&<nav className="u-actions" aria-label="Страницы базы знаний">{effectivePage>0&&<Link className="u-btn u-quiet" to={href(topic,effectivePage-1)}>Назад</Link>}{hasNext&&<Link className="u-btn u-quiet" to={href(topic,effectivePage+1)}>Дальше</Link>}</nav>}
   </div>
  </div>
 </section>;
}

/** Shared Wiki information architecture. Forum supplies its component in the
 * stacked integration; do not advertise an unfinished section before that. */
export function WikiHub({articles,topic,path,accountId,go,forum}:{articles:WikiArticle[];topic:string;path:string;accountId?:string;go:(path:string)=>void;forum?:ReactNode}){
 const params=new URLSearchParams(path.split('?')[1]??''),view=params.get('view');
 const focused=view==='write'||view==='forum'&&(params.has('thread')||params.get('new')==='1');
 const focusKey=focused?[view,params.get('thread'),params.get('article'),params.get('new')].join(':'):'';
 // A same-path query navigation can retain the scroll position of a long
 // catalogue. Enter a different reader/editor at its heading, not mid-page.
 useLayoutEffect(()=>{if(focusKey)window.scrollTo({top:0,behavior:'instant'})},[focusKey]);
 return <div className="usd-wiki-hub" data-wiki-focus={focused?'true':undefined}>
  <div className="usd-wiki-hub-nav">
   {forum&&<nav aria-label="Разделы базы знаний" className="usd-wiki-main-tabs"><Link to={wikiPath} aria-current={view!=='forum'?'page':undefined}><BookOpen size={18} aria-hidden/> Статьи</Link><Link to={wikiForumPath} aria-current={view==='forum'?'page':undefined}><MessageCircle size={18} aria-hidden/> Форум</Link></nav>}
   {view!=='write'&&view!=='forum'&&<div className="u-actions"><Link className="u-btn u-primary" to={accountId?wikiAuthorPath()+'&new=1':'/login?next='+encodeURIComponent(wikiAuthorPath()+'&new=1')}><PenLine size={17} aria-hidden/> Написать статью</Link>{accountId&&<Link className="u-btn u-quiet" to={wikiAuthorPath()}><FileText size={17} aria-hidden/> Мои статьи</Link>}</div>}
  </div>
  {view==='write'?<WikiAuthorCabinet key={accountId??'guest'} accountId={accountId} path={path} go={go}/>:view==='forum'&&forum?forum:<PublicWikiIndex articles={articles} topic={topic} path={path} go={go}/>}
 </div>;
}
