import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,ChevronLeft,ChevronRight,Images,X} from 'lucide-react';
import {getPublicMediaApiBase} from '../public/public-entity-photo-url';
import {studioContact,type StudioWork} from './studio-model';

export const studioWorkPhotoUrl=(studioId:string,id:string)=>getPublicMediaApiBase()+'/studio-applications/public/'+encodeURIComponent(studioId)+'/photos/'+encodeURIComponent(id);

export function StudioPortfolio({studioId,works}:{studioId:string;works:StudioWork[]}){
 const [album,setAlbum]=useState<{work:StudioWork;index:number}|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const opener=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>{
  if(!album||dialog.current?.open||!dialog.current?.showModal)return;
  dialog.current.showModal();
 },[album]);
 const move=(step:number)=>setAlbum(current=>{
  const count=current?.work.photos?.length??0;
  if(!current||count<2)return current;
  return {...current,index:(current.index+step+count)%count};
 });
 const clear=()=>{setAlbum(null);opener.current?.focus({preventScroll:true});};
 const shown=album?.work.photos?.[album.index];
 const visible=works.filter(work=>Boolean(work.photos?.length||studioContact(work.url)));
 if(!visible.length)return null;
 return <section className="usd-studio-portfolio" aria-label="Примеры работ">
  <header><span>ПОРТФОЛИО USD PRO</span><h3>Примеры работ</h3></header>
  <div className="usd-studio-work-grid">{visible.map((work,index)=><article className="u-panel usd-studio-work" key={index}>
   {work.photos?.[0]&&<button type="button" className="usd-studio-album-open" aria-label={'Открыть фотографии: '+work.title}
     onClick={event=>{opener.current=event.currentTarget;setAlbum({work,index:0})}}>
    <img src={studioWorkPhotoUrl(studioId,work.photos[0].id)} alt="" loading="lazy"/>
    <span><Images size={15} aria-hidden/> {work.photos.length}</span>
   </button>}
   <div className="usd-studio-work-copy"><h4>{work.title}</h4>{work.description&&<p>{work.description}</p>}
    {studioContact(work.url)&&<a className="u-text-link" href={studioContact(work.url)} target="_blank" rel="noopener noreferrer">Посмотреть работу <ArrowUpRight size={16} aria-hidden/></a>}
   </div>
  </article>)}</div>
  {album&&shown&&<dialog ref={dialog} className="usd-studio-gallery" aria-label={'Фотографии: '+album.work.title} onClose={clear}
   onClick={event=>{if(event.target===event.currentTarget)dialog.current?.close()}}
   onKeyDown={event=>{if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();move(event.key==='ArrowRight'?1:-1)}}}>
   <div className="usd-studio-gallery-body">
    <div className="usd-studio-gallery-top"><strong>{album.work.title}</strong><button className="u-btn u-quiet" type="button" onClick={()=>dialog.current?.close()} aria-label="Закрыть фотографии"><X size={20} aria-hidden/></button></div>
    <figure><img src={studioWorkPhotoUrl(studioId,shown.id)} alt={shown.caption||album.work.title+' · фото '+(album.index+1)}/>
     {shown.caption&&<figcaption>{shown.caption}</figcaption>}</figure>
    {(album.work.photos?.length??0)>1&&<div className="usd-studio-gallery-nav">
     <button className="u-btn u-quiet" type="button" onClick={()=>move(-1)} aria-label="Предыдущее фото"><ChevronLeft size={20} aria-hidden/></button>
     <span aria-live="polite">{album.index+1} / {album.work.photos!.length}</span>
     <button className="u-btn u-quiet" type="button" onClick={()=>move(1)} aria-label="Следующее фото"><ChevronRight size={20} aria-hidden/></button>
    </div>}
   </div>
  </dialog>}
 </section>;
}
