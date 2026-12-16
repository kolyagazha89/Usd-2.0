import {ArrowUpRight,ArrowRight} from 'lucide-react';
import {Link} from '../public/PremiumUI';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {studioCardPath,studioContact,studioWorkKey,studioWorkPath,type StudioWork} from './studio-model';

export const studioWorkPhotoUrl=(studioId:string,id:string)=>getPublicMediaApiBase()+'/studio-applications/public/'+encodeURIComponent(studioId)+'/photos/'+encodeURIComponent(id);

export function StudioPortfolio({studioId,works}:{studioId:string;works:StudioWork[]}){
 if(!works.length)return null;
 return <section className="usd-studio-portfolio" aria-label="Примеры работ">
  <h3>Примеры работ</h3>
  <div className="usd-studio-work-list">{works.map((work,index)=>{
   const cover=work.photos?.[0],href=studioWorkPath(studioId,studioWorkKey(work,index));
   return <article className="usd-studio-work" key={studioWorkKey(work,index)}>
    <Link className="usd-studio-work-link" to={href} aria-label={'Открыть работу: '+work.title}>
     {cover&&<div className="usd-studio-work-cover"><img src={studioWorkPhotoUrl(studioId,cover.id)} alt="" loading="lazy"/></div>}
     <div className="usd-studio-work-copy"><h4>{work.title}</h4>
      {work.description&&<p>{work.description}</p>}
      <span className="usd-studio-work-open">Читать о проекте <ArrowRight size={17} aria-hidden/></span>
     </div>
    </Link>
   </article>;
  })}</div>
 </section>;
}

export function StudioWorkArticle({studioId,studioName,work}:{studioId:string;studioName:string;work:StudioWork}){
 const [cover,...details]=work.photos??[];
 return <article className="p-article usd-studio-work-article" aria-label={'Работа студии: '+work.title}>
  <Link className="u-back" to={studioCardPath(studioId)}>Все работы студии</Link>
  <header className="usd-studio-work-header">
   <Link className="u-text-link" to={studioCardPath(studioId)}>{studioName}</Link>
   <h2 data-studio-heading tabIndex={-1}>{work.title}</h2>
  </header>
  {cover&&<figure className="usd-studio-work-figure usd-studio-work-hero">
   <img src={studioWorkPhotoUrl(studioId,cover.id)} alt={cover.caption||work.title} fetchPriority="high"/>
   {cover.caption&&<figcaption>{cover.caption}</figcaption>}
  </figure>}
  {work.description&&<div className="usd-studio-work-story">
   {work.description.split(/\n\s*\n/).map((paragraph,index)=><p key={index}>{paragraph}</p>)}
  </div>}
  {details.length>0&&<section aria-label="Фотографии проекта" className="usd-studio-work-details">
   {details.map((photo,index)=><figure className="usd-studio-work-figure" key={photo.id}>
    <img src={studioWorkPhotoUrl(studioId,photo.id)} alt={photo.caption||work.title+' · фото '+(index+2)} loading="lazy"/>
    {photo.caption&&<figcaption>{photo.caption}</figcaption>}
   </figure>)}
  </section>}
  {studioContact(work.url)&&<a className="u-btn u-quiet" href={studioContact(work.url)} target="_blank" rel="noopener noreferrer">Ссылка на проект <ArrowUpRight size={16} aria-hidden/></a>}
 </article>;
}
