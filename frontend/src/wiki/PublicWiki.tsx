import {useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {EmptyState,Link} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import {wikiDate,wikiFilter,wikiRelatedArticles,wikiPath,wikiTopics,type WikiArticle,type WikiEditorial} from './wiki-model';
import './wiki.css';
import '../garage-journal/public-reading-navigation.css';

export function WikiByline({editorial}:{editorial:WikiEditorial}){
 return <p className="usd-wiki-byline">
  <span>{wikiTopics[editorial.topic]} · {editorial.author}</span>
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
export function PublicWikiIndex({articles,topic}:{articles:WikiArticle[];topic:string}){
 const [query,setQuery]=useState('');
 const items=wikiFilter(articles,topic,query);
 return <section className="p-section usd-wiki" aria-label="База знаний USD">
  <div className="usd-wiki-intro">
   <p>Инструкции по автозвуку с источниками, автором и датой проверки редакцией.</p>
  </div>
  <label className="usd-wiki-search">Поиск по базе знаний<input type="search" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Название или автор"/></label>
  <nav className="usd-wiki-topics" aria-label="Темы базы знаний">
   <Link to={wikiPath} aria-current={!topic?'page':undefined}>Все темы</Link>
   {Object.entries(wikiTopics).map(([id,label])=><Link key={id} to={wikiPath+'&topic='+id}
    aria-current={topic===id?'page':undefined}>{label}</Link>)}
  </nav>
  <p className="usd-wiki-count" role="status">Найдено: {items.length}</p>
  {items.length?<div className="u-grid u-grid-3" data-count={items.length}>{items.map(row=>
   <article className="u-panel usd-wiki-card" key={row.id}><WikiByline editorial={row.wiki}/>
    <h2><Link to={'/news/'+encodeURIComponent(row.id)}>{row.title}</Link></h2>{row.excerpt&&<p>{row.excerpt}</p>}
   </article>)}</div>:<EmptyState title={articles.length?'Не нашли материалов по этому запросу':'Редакция готовит первые материалы'} action={articles.length&&(query||topic)?<Link className="u-btn u-quiet" to={wikiPath} onClick={()=>setQuery('')}>Сбросить фильтры</Link>:undefined}>
   {articles.length?'Измените запрос или выберите другую тему.':'После публикации здесь появятся инструкции с проверяемыми источниками.'}
  </EmptyState>}
 </section>;
}
