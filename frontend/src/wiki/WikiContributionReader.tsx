import {ChevronLeft} from 'lucide-react';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import ArticleBody from '../garage-journal/ArticleBody';
import {WikiPhoto} from './WikiPhoto';
import {useWikiRead} from './use-wiki-read';
import {WikiByline,WikiSources,RelatedWikiArticles} from './PublicWiki';
import {wikiPath,wikiCatalogReturnPath,type WikiArticle} from './wiki-model';
import type {WikiPublicArticle} from './wiki-contribution-model';

export function WikiContributionReader({id,legacyArticles,path}:{id:string;legacyArticles:WikiArticle[];path?:string}){
 const back=path?wikiCatalogReturnPath(path):wikiPath;
 const read=useWikiRead<WikiPublicArticle>('/wiki/public/'+encodeURIComponent(id));
 if(read.loading)return <p role="status">Загружаем статью…</p>;
 if(read.failed&&read.status!==404)return <EmptyState title="Не удалось загрузить статью" action={<button type="button" className="u-btn u-quiet" onClick={read.retry}>Повторить</button>}/>;
 const article=read.data;
 if(!article||article.id!==id||!Array.isArray(article.blocks)||!article.wiki||!article.authorParticipantId)
  return <EmptyState title="Статья недоступна" action={<Button to={back} quiet>К базе знаний</Button>}>Публикация могла быть снята редакцией или автор закрыл профиль.</EmptyState>;
 return <article className="p-article usd-wiki-reader">
  <Link className="u-back" to={back}><ChevronLeft size={17} aria-hidden/> К базе знаний</Link>
  <h1>{article.title}</h1><WikiByline editorial={article.wiki} participantId={article.authorParticipantId}/>
  {article.excerpt&&<p className="p-lead">{article.excerpt}</p>}
  <ArticleBody blocks={article.blocks} articleFormat={2} headingLevel={2} renderPhoto={photo=><WikiPhoto id={id} photo={photo}/>}/>
  <WikiSources editorial={article.wiki}/><RelatedWikiArticles article={article} articles={legacyArticles}/>
 </article>;
}
