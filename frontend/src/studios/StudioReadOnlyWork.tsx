import {useState,type ReactNode} from 'react';
import ArticleBody from '../garage-journal/ArticleBody';
import {studioContact,type StudioWork} from './studio-model';
import './studio-readonly.css';

type Props={
 work:Pick<StudioWork,'title'|'articleFormat'|'articleBlocks'|'url'>;
 photo:(id:string,alt:string)=>ReactNode;
};

// Never guess a public URL from the owner UUID: an archived project may use
// project-N, and a hidden studio is still readable by its approved owner.
export function StudioReadOnlyWork({work,photo}:Props){
 const [open,setOpen]=useState(false);
 const url=studioContact(work.url);
 return <details className="usd-studio-readonly" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>{work.title} <small>Только просмотр</small></summary>
  {open&&<article aria-label={'Работа студии: '+work.title}>
   <ArticleBody blocks={work.articleBlocks} articleFormat={work.articleFormat} renderPhoto={block=>
    <figure className="usd-studio-work-figure">
     {photo(block.assetId,block.alt)}
     {block.caption&&<figcaption>{block.caption}</figcaption>}
    </figure>}/>
   {url&&<a className="u-text-link" href={url} target="_blank" rel="noopener noreferrer">Ссылка на проект</a>}
  </article>}
 </details>;
}
