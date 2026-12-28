import {useEffect,useState,type ReactNode} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {EmptyState,Link} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import {wikiDate,wikiFilter,wikiRelatedArticles,wikiPath,wikiTopics,type WikiArticle,type WikiEditorial} from './wiki-model';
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
 return <section className="u-panel usd-wiki-sources" aria-label="Источники статьи">
  <h2>Источники</h2>
  <ul>{editorial.sources.map(source=>{const href=safeHref(source.href);return href?<li key={href}>
   <a className="u-text-link" href={href} target="_blank" rel="noopener noreferrer">{source.label} <ArrowUpRight size={14} aria-hidden/></a>
  </li>:null})}</ul>
 </section>;
}
export function RelatedWikiArticles({article,articles}:{article:WikiArticle;articles:WikiArticle[]}){
 const related=wikiRelatedArticles(articles,article);
 if(!related.length)return null;
 return <section className="p-section" aria-label="По этой теме">
  <h2>По этой теме</h2>
  <ul>{related.map(row=><li key={row.id}><Link className="u-text-link" to={'/news/'+encodeURIComponent(row.id)}>{row.title}</Link></li>)}</ul>
 </section>;
}

export function PublicWikiIndex({articles,topic,path=wikiPath,go}:{articles:WikiArticle[];topic:string;path?:string;go?:(path:string)=>void}){
 const params=new URLSearchParams(path.split('?')[1]??''),urlQuery=params.get('q')??'';
 const rawPage=params.get('wikiPage')??'0',page=/^\d{1,5}$/.test(rawPage)?Math.min(10000,Number(rawPage)):0;
 const [query,setQuery]=useState(urlQuery),[settled,setSettled]=useState(urlQuery);
 useEffect(()=>{setQuery(urlQuery);setSettled(urlQuery)},[urlQuery,topic]);
 useEffect(()=>{const timer=window.setTimeout(()=>setSettled(query),220);return()=>window.clearTimeout(timer)},[query]);
 const effectivePage=query===urlQuery?page:0;
 const remote=useWikiRead<WikiPage<WikiPublicArticle>>('/wiki/public?'+new URLSearchParams({topic,q:settled,page:String(effectivePage)}));
 const legacy=effectivePage===0?wikiFilter(articles,topic,query):[],community=Array.isArray(remote.data?.items)&&settled===query?remote.data.items:[];
 const entries=[...legacy.map(article=>({article,path:'/news/'+encodeURIComponent(article.id),participantId:undefined})),...community.map(article=>({article,path:wikiArticlePath(article.id),participantId:article.authorParticipantId}))];
 const href=(nextTopic:string,nextPage=0)=>{
  const p=new URLSearchParams({feed:'wiki'});if(nextTopic)p.set('topic',nextTopic);if(query.trim())p.set('q',query);if(nextPage)p.set('wikiPage',String(nextPage));return '/news?'+p;
 };
 return <section className="p-section usd-wiki" aria-label="База знаний USD">
  <div className="usd-wiki-intro"><p>Практические инструкции по автозвуку с источниками, реальным автором и датой проверки редакцией.</p></div>
  <form onSubmit={event=>{event.preventDefault();go?.(href(topic));}}>
   <label className="usd-wiki-search">Поиск по базе знаний<input type="search" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Название, автор или текст"/></label>
  </form>
  <nav className="usd-wiki-topics" aria-label="Темы базы знаний">
   <Link to={href('')} aria-current={!topic?'page':undefined}>Все темы</Link>
   {Object.entries(wikiTopics).map(([id,label])=><Link key={id} to={href(id)} aria-current={topic===id?'page':undefined}>{label}</Link>)}
  </nav>
  <p className="usd-wiki-count" role="status">Найдено: {entries.length}</p>
  {entries.length?<div className="usd-wiki-list" data-count={entries.length}>{entries.map(({article,path:link,participantId})=>
   <article className="usd-wiki-card" key={link}><WikiByline editorial={article.wiki} participantId={participantId}/>
    <h2><Link to={link}>{article.title}</Link></h2>{article.excerpt&&<p>{article.excerpt}</p>}
   </article>)}</div>:<EmptyState title={articles.length||query||topic?'Не нашли материалов по этому запросу':'Редакция готовит первые материалы'} action={query||topic?<Link className="u-btn u-quiet" to={wikiPath} onClick={()=>setQuery('')}>Сбросить фильтры</Link>:undefined}>
   {query||topic?'Измените запрос или выберите другую тему.':'После публикации здесь появятся инструкции с проверяемыми источниками.'}
  </EmptyState>}
  {remote.loading&&<p role="status" className="usd-wiki-muted">Загружаем статьи участников…</p>}
  {remote.failed&&<p role="status" className="usd-wiki-muted">Не удалось обновить материалы участников. <button type="button" className="u-btn u-quiet" onClick={remote.retry}>Повторить</button></p>}
  {(effectivePage>0||remote.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы базы знаний">{effectivePage>0&&<Link className="u-btn u-quiet" to={href(topic,effectivePage-1)}>Назад</Link>}{remote.data?.hasMore&&<Link className="u-btn u-quiet" to={href(topic,effectivePage+1)}>Дальше</Link>}</nav>}
 </section>;
}

/** Shared Wiki information architecture. Forum supplies its component in the
 * stacked integration; do not advertise an unfinished section before that. */
export function WikiHub({articles,topic,path,accountId,go,forum}:{articles:WikiArticle[];topic:string;path:string;accountId?:string;go:(path:string)=>void;forum?:ReactNode}){
 const view=new URLSearchParams(path.split('?')[1]??'').get('view');
 return <div className="usd-wiki-hub">
  <div className="usd-wiki-hub-nav">
   {forum&&<nav aria-label="Разделы USD Wiki" className="usd-wiki-main-tabs"><Link to={wikiPath} aria-current={view!=='forum'?'page':undefined}>База знаний</Link><Link to={wikiForumPath} aria-current={view==='forum'?'page':undefined}>Форум</Link></nav>}
   {view!=='write'&&<div className="u-actions"><Link className="u-btn u-primary" to={accountId?wikiAuthorPath()+'&new=1':'/login?next='+encodeURIComponent(wikiAuthorPath()+'&new=1')}>Написать статью</Link>{accountId&&<Link className="u-btn u-quiet" to={wikiAuthorPath()}>Мои статьи</Link>}</div>}
  </div>
  {view==='write'?<WikiAuthorCabinet key={accountId??'guest'} accountId={accountId} path={path} go={go}/>:view==='forum'&&forum?forum:<PublicWikiIndex articles={articles} topic={topic} path={path} go={go}/>}
 </div>;
}
