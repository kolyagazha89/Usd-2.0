import {useLayoutEffect,useRef,useState,type ReactNode,Fragment} from 'react';
import {StudioWorkThumbnail} from './StudioWorkThumbnail';
import ArticleBody from '../garage-journal/ArticleBody';
import {ArrowUpRight,ArrowRight} from 'lucide-react';
import {Link} from '../public/PremiumUI';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {studioCardPath,studioContact,studioWorkIncludesProjectLink,studioWorkKey,studioWorkPath,type StudioWork} from './studio-model';

export const studioWorkPhotoUrl=(studioId:string,id:string)=>getPublicMediaApiBase()+'/studio-applications/public/'+encodeURIComponent(studioId)+'/photos/'+encodeURIComponent(id);

// Public reader only: a retry must not fetch through the owner's media API or
// restart the page. A failed asset keeps its caption and the rest of the story.
function WorkPhoto({studioId,id,alt,caption,hero=false}:{studioId:string;id:string;alt:string;caption?:string;hero?:boolean}){
 const url=studioWorkPhotoUrl(studioId,id);
 const [phase,setPhase]=useState<'ready'|'failed'|'retrying'>('ready');
 const [attempt,setAttempt]=useState(0);
 const link=useRef<HTMLAnchorElement>(null),button=useRef<HTMLButtonElement>(null),restoreFocus=useRef(false);
 useLayoutEffect(()=>{
  if(phase==='ready'&&restoreFocus.current){restoreFocus.current=false;link.current?.focus({preventScroll:true});}
 },[phase]);
 return <figure className={'usd-studio-work-figure'+(hero?' usd-studio-work-hero':'')}>
  {phase!=='failed'&&<a ref={link} href={url} target="_blank" rel="noopener noreferrer"
   hidden={phase==='retrying'} className="usd-studio-photo-original" aria-label={'Открыть фотографию: '+alt+' (в новой вкладке)'}>
   <img key={attempt} src={attempt?`${url}?retry=${attempt}`:url} alt={alt} loading={hero||attempt?'eager':'lazy'}
    fetchPriority={hero?'high':undefined} decoding="async" onError={()=>setPhase('failed')}
    onLoad={()=>{if(phase==='retrying'){restoreFocus.current=button.current===document.activeElement;setPhase('ready');}}}/>
  </a>}
  {phase!=='ready'&&<div className="usd-studio-photo-recovery">
   <span role="status">{phase==='retrying'?'Загружаем фотографию…':'Не удалось загрузить фотографию'}</span>
   <button ref={button} className="u-text-link" type="button" aria-disabled={phase==='retrying'}
    onClick={()=>{if(phase==='failed'){setPhase('retrying');setAttempt(n=>n+1);}}}>Повторить загрузку фотографии</button>
  </div>}
  {caption&&<figcaption>{caption}</figcaption>}
 </figure>;
}

export function StudioPortfolio({studioId,works,onOpen}:{studioId:string;works:StudioWork[];onOpen:(href:string)=>void}){
 if(!works.length)return null;
 return <section id="studio-portfolio" tabIndex={-1} className="usd-studio-portfolio" aria-label="Примеры работ">
  <h3>Примеры работ</h3>
  <div className="usd-studio-work-list">{works.map((work,index)=>{
   const cover=work.photos?.[0],href=studioWorkPath(studioId,studioWorkKey(work,index));
   const preview=<>{cover&&<StudioWorkThumbnail className="usd-studio-work-cover" src={studioWorkPhotoUrl(studioId,cover.id)}/>}
     <div className="usd-studio-work-copy"><h4>{work.title}</h4>
      {work.description&&<p>{work.description}</p>}
      {href&&<span className="usd-studio-work-open">Читать о проекте <ArrowRight size={17} aria-hidden/></span>}
     </div></>;
   return <article className="usd-studio-work" key={studioWorkKey(work,index)}>
    {href?<Link className="usd-studio-work-link" to={href} onNavigate={()=>onOpen(href)} aria-label={'Открыть работу: '+work.title}>{preview}</Link>:<div className="usd-studio-work-link">{preview}</div>}
   </article>;
  })}</div>
 </section>;
}

export function StudioWorkArticle({studioId,studioName,work,contactUrl,previewPhoto,backTo=studioCardPath(studioId)}:{studioId:string;studioName:string;work:StudioWork;contactUrl?:string;backTo?:string;previewPhoto?:(photo:{id:string;alt:string;caption?:string;hero?:boolean})=>ReactNode}){
 const [cover,...details]=work.photos??[];
 const backIsFeed=new URLSearchParams(backTo.split('?')[1]??'').get('feed')==='works';
 const contact=studioContact(contactUrl),project=studioContact(work.url);
 const photo=(id:string,alt:string,caption?:string,hero?:boolean)=>previewPhoto?previewPhoto({id,alt,caption,hero}):<WorkPhoto studioId={studioId} id={id} alt={alt} caption={caption} hero={hero}/>;
 return <article className="usd-studio-work-article" aria-label={'Работа студии: '+work.title}>
  {!previewPhoto&&<Link className="u-back" to={backTo}>{backIsFeed?'К ленте работ':'Все работы студии'}</Link>}
  <header className="usd-studio-work-header">
   {previewPhoto?<h2>{work.title}</h2>:<><h1 data-studio-heading tabIndex={-1}>{work.title}</h1>
    <p className="studio-work-byline">Проект студии <Link to={backIsFeed?studioCardPath(studioId):backTo}>{studioName}</Link></p></>}
  </header>
  {work.articleBlocks?.length?<ArticleBody blocks={work.articleBlocks} articleFormat={work.articleFormat} headingLevel={2} renderPhoto={p=>photo(p.assetId,p.alt||work.title,p.caption)}/>:<>
  {cover&&photo(cover.id,cover.caption||work.title,cover.caption,true)}
  {work.description&&<div className="usd-studio-work-story">
   {work.description.split(/\n\s*\n/).map((paragraph,index)=><p key={index}>{paragraph}</p>)}
  </div>}
  {details.length>0&&<section aria-label="Фотографии проекта" className="usd-studio-work-details">
   {details.map((p,index)=><Fragment key={p.id}>{photo(p.id,p.caption||work.title+' · фото '+(index+2),p.caption)}</Fragment>)}
  </section>}
  </>}
  {project&&project!==contact&&!studioWorkIncludesProjectLink(work,project)&&<a className="u-btn u-quiet" href={project} target="_blank" rel="noopener noreferrer"
   aria-label={previewPhoto?'Ссылка на проект':'Проект на другом сайте (в новой вкладке)'}>{previewPhoto?'Ссылка на проект':'Проект на другом сайте'} <ArrowUpRight size={16} aria-hidden/></a>}
  {!previewPhoto&&contact&&<footer className="usd-studio-work-author">
   <a className="u-btn u-primary" href={contact} target="_blank" rel="noopener noreferrer">Связаться со студией <ArrowUpRight size={16} aria-hidden/></a>
  </footer>}
 </article>;
}
