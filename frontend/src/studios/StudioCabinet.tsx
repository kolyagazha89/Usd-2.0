import {useEffect,useId,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import {apiPatch,getPrivateStudioWorkPhoto,releasePrivateMediaUrl} from '../api';
import {Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import StudioOwnerVisibility from './StudioOwnerVisibility';
import {isStudioPubliclyVisible,studioVisibilityCaption,studioProfileDraftVisibilityRevision} from './studio-owner-visibility-model';
import {beginStudioPreview,finishStudioPreview,studioPreviewPath,studioPreviewSource,type StudioProfileDraft} from './studio-preview-navigation';
import {studioCabinetPath,studioCardPath,studioPath,type StudioProfile} from './studio-model';

const endpoint='/studio-applications/me/cabinet';
const workLimit=8;

export function PhotoPreview({photo,studioId}:{photo:{id:string;caption:string};studioId:string}){
 const [src,setSrc]=useState(''),[failed,setFailed]=useState(false),[reload,retry]=useState(0);
 useEffect(()=>{
  let active=true;let url='';
  setSrc('');setFailed(false);
  void getPrivateStudioWorkPhoto(studioId,photo.id).then(result=>{
   if(!active){releasePrivateMediaUrl(result);return;}
   url=result;setSrc(url);
  }).catch(()=>{if(active)setFailed(true);});
  return ()=>{active=false;if(url)releasePrivateMediaUrl(url);};
 },[photo.id,studioId,reload]);
 if(failed)return <button type="button" className="u-btn u-quiet" onClick={()=>retry(n=>n+1)}>Повторить просмотр</button>;
 return src?<img src={src} alt={photo.caption||'Предпросмотр работы'}/>:<span role="status">Загружаем фото…</span>;
}

export type StudioCabinetCard={canComposeStudioWork?:boolean;ownerHidden?:boolean;ownerVisibilityVersion?:number;canManageStudioVisibility?:boolean;archivedWorks?:{id:string;title:string}[];id:string;revision?:string;name:string;description:string;profile:StudioProfile;isPublished:boolean;isActive:boolean};
type Card=StudioCabinetCard;
export function useStudioCabinet(accountId?:string){
 const resource=usePublicResource<{items:Card[]}>(accountId?endpoint:'');
 // A mismatched API response must not break browsing or imply that ownership was lost.
 if(accountId&&!Array.isArray(resource.data?.items)){
  return {...resource,data:undefined,failed:!resource.loading};
 }
 return resource;
}

export function StudioCabinet({accountId,resource}:{accountId?:string;resource:ReturnType<typeof useStudioCabinet>}){
 const drafts=useRef(new Map<string,StudioProfileDraft>()).current;
 return <section className="p-section usd-studio-cabinet" aria-label="Кабинет студии">
  <Link className="u-back" to={studioPath}>Каталог студий автозвука</Link>
  <h2 data-studio-heading tabIndex={-1}>Кабинет студии</h2>
  {!accountId?<><p>Кабинет доступен владельцу после подтверждения заявки.</p><Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(studioCabinetPath)}>Войти в USD</Link></>:
   resource.loading&&!resource.data?<p role="status">Загружаем ваши студии…</p>:
   resource.failed&&!resource.data?<p role="alert">Не удалось загрузить кабинет. <button className="u-btn u-quiet" onClick={resource.retry}>Повторить</button></p>:
   !resource.data?.items.length?<p>Подтверждённых студий пока нет. <Link className="u-text-link" to={studioPath+'&apply=1'}>Открыть мои заявки</Link></p>:
   resource.data.items.map(card=><StudioEditor key={JSON.stringify([accountId,card.id])} card={card} accountId={accountId} drafts={drafts}/>)}
 </section>;
}

type Feedback={error?:string;notice?:string};
function StudioEditor({card,accountId,drafts}:{card:Card;accountId:string;drafts:Map<string,StudioProfileDraft>}){
 const headingId=useId(),portfolioId=useId(),profileId=useId(),servicesHelpId=useId();
 const [saved,setSaved]=useState(card),[archivedWorks,setArchivedWorks]=useState(card.archivedWorks??[]);
 const [description,setDescription]=useState(card.description),[services,setServices]=useState(card.profile.services.join('; '));
 const [operation,setOperation]=useState<'profile'|'restore'|'visibility'|null>(null);
 const [profileFeedback,setProfileFeedback]=useState<Feedback>({}),[workFeedback,setWorkFeedback]=useState<Feedback>({});
 const submitting=useRef(false),draftRevision=useRef<string|undefined>(undefined),rowLinks=useRef(new Map<string,HTMLAnchorElement>());
 const revision=saved.revision,busy=operation!==null;
 const restored=useRef<ReturnType<typeof finishStudioPreview>>(undefined);
 useEffect(()=>{
  const previous=restored.current??finishStudioPreview(accountId,card.id,location.pathname+location.search);
  if(!previous)return;
  restored.current=previous;
  if(previous.draft){
   const {description:localDescription,services:localServices,revision:original}=previous.draft;
   if(localDescription!==card.description||localServices!==card.profile.services.join('; ')){
    setDescription(localDescription);setServices(localServices);draftRevision.current=original;
   }
  }
  const scroll=previous.scroll;
  if(scroll===undefined)return;
  const work=new URLSearchParams(previous.target.split('?')[1]).get('work');
  const frame=requestAnimationFrame(()=>{window.scrollTo(0,scroll);if(work)rowLinks.current.get(work)?.focus({preventScroll:true});});
  return()=>cancelAnimationFrame(frame);
 },[accountId,card.id]);
 const canCompose=saved.canComposeStudioWork===true&&!!revision,works=saved.profile.works??[];
 const unsaved=description!==saved.description||services!==saved.profile.services.join('; ');
 useEffect(()=>{
  if(unsaved)drafts.set(card.id,{description,services,revision:draftRevision.current??revision});
  else drafts.delete(card.id);
 },[drafts,card.id,description,services,revision,unsaved]);
 const cabinetUrl=endpoint+'/'+encodeURIComponent(card.id);
 function commitVisibility(next:Card){
  if(unsaved)draftRevision.current=studioProfileDraftVisibilityRevision(saved,next,draftRevision.current);
  else{draftRevision.current=undefined;setDescription(next.description);setServices(next.profile.services.join('; '));}
  setSaved(next);
  if(Array.isArray(next.archivedWorks))setArchivedWorks(next.archivedWorks);
 }
 const writerLink=(id:string)=>'/participant/studio/write?author='+encodeURIComponent(card.id)+'&work='+encodeURIComponent(id);
 function guardWriterLink(event:MouseEvent<HTMLAnchorElement>){
  if(submitting.current||unsaved&&!window.confirm('В кабинете есть несохранённые изменения. Открыть редактор без них?'))event.preventDefault();
 }
 async function restoreArticle(id:string){
  if(submitting.current||!canCompose||!revision)return;
  if(works.length>=workLimit){setWorkFeedback({error:'В портфолио уже восемь работ.'});return;}
  submitting.current=true;setOperation('restore');setWorkFeedback({});
  try{
   const updated=await apiPatch<Card>(cabinetUrl+'/works/'+encodeURIComponent(id)+'/visibility',{revision,action:'restore'});
   if(updated.id!==card.id||!updated.revision||!updated.profile.works?.some(w=>w.id===id))
    throw new Error('Сервер не подтвердил возврат работы. Обновите кабинет.');
   setSaved(updated);setArchivedWorks(old=>old.filter(w=>w.id!==id));setWorkFeedback({notice:'Работа возвращена в портфолио.'});
  }catch(e){setWorkFeedback({error:e instanceof Error?e.message:'Не удалось вернуть работу.'});}
  finally{submitting.current=false;setOperation(null);}
 }
 function editProfile(nextDescription:string,nextServices:string){
  if(nextDescription===saved.description&&nextServices===saved.profile.services.join('; '))draftRevision.current=undefined;
  setDescription(nextDescription);setServices(nextServices);
 }
 async function saveProfile(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!canCompose||!revision||submitting.current)return;
  setProfileFeedback({});
  const list=services.split(';').map(value=>value.trim()).filter(Boolean);
  if(!list.length||list.length>8||list.some(value=>value.length>64)||new Set(list.map(value=>value.toLocaleLowerCase('ru'))).size!==list.length){
   setProfileFeedback({error:'Укажите от 1 до 8 разных услуг. Разделяйте их точкой с запятой.'});return;
  }
  submitting.current=true;setOperation('profile');
  try{
   const updated=await apiPatch<Card>(cabinetUrl,{scope:'profile',revision:draftRevision.current??revision,description:description.trim(),services:list});
   if(updated.id!==card.id||!updated.revision||!Array.isArray(updated.profile?.services))
    throw new Error('Сервер не подтвердил сохранение. Обновите кабинет.');
   draftRevision.current=undefined;setSaved(updated);setDescription(updated.description);setServices(updated.profile.services.join('; '));setProfileFeedback({notice:'Профиль студии сохранён.'});
  }catch(e){setProfileFeedback({error:e instanceof Error?e.message:'Не удалось сохранить профиль студии.'});}
  finally{submitting.current=false;setOperation(null);}
 }
 return <article className="usd-studio-cabinet-card" aria-labelledby={headingId}>
  <header className="usd-studio-cabinet-heading"><div><h3 id={headingId}>{saved.name}</h3>
   <p>{saved.profile.city} · {studioVisibilityCaption(saved)}</p></div>
   {isStudioPubliclyVisible(saved)&&<Link className="u-text-link" to={studioCardPath(card.id)}>Открыть публичную страницу</Link>}</header>
  <StudioOwnerVisibility cabinetUrl={cabinetUrl} snapshot={saved} disabled={busy} onCommitted={commitVisibility} onBusyChange={pending=>{
   submitting.current=pending;setOperation(pending?'visibility':null);
  }}/>
  <section className="usd-studio-cabinet-portfolio" aria-labelledby={portfolioId}>
   <header className="usd-studio-cabinet-section-head"><h4 id={portfolioId}>Портфолио</h4>
    {canCompose&&works.length<workLimit&&<Link className="u-btn u-primary" onClick={guardWriterLink} aria-disabled={busy||undefined} to={writerLink('new')}>Добавить работу</Link>}
   </header>
   {!canCompose&&<p role="status">Редактор работ пока недоступен.{works.length>0&&' Сохранённые работы можно посмотреть ниже.'}</p>}
   {canCompose&&works.length>=workLimit&&<p>В портфолио восемь работ. Чтобы добавить новую, перенесите одну из опубликованных статей в архив.</p>}
   {canCompose&&!works.length&&<p>Здесь появятся статьи о ваших работах.</p>}
   {works.length>0&&<ol className="usd-studio-cabinet-works">{works.map((work,index)=><li key={work.id??index}>
    {work.id?<Link className="u-text-link usd-studio-cabinet-preview" aria-label={'Предпросмотр: '+work.title}
     ref={(element:HTMLAnchorElement|null)=>{if(element)rowLinks.current.set(work.id!,element);else rowLinks.current.delete(work.id!);}}
     to={studioPreviewPath(card.id,work.id)} onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(submitting.current)event.preventDefault();}}
     onNavigate={()=>{const target=studioPreviewPath(card.id,work.id!);beginStudioPreview({account:accountId,author:card.id,
      source:studioPreviewSource(location.pathname+location.search),target,scroll:window.scrollY,drafts});}}>
      <span>{work.title}</span><small>Предпросмотр</small>
    </Link>:<span>{work.title}</span>}
    {canCompose&&work.id&&<Link className="u-text-link usd-studio-cabinet-edit" aria-label={'Редактировать: '+work.title}
     aria-disabled={busy||undefined} onClick={guardWriterLink} to={writerLink(work.id)}>Редактировать</Link>}
   </li>)}</ol>}
   {!!archivedWorks.length&&<details className="usd-studio-cabinet-archive"><summary>Архив работ</summary><ul>
    {archivedWorks.map(w=><li key={w.id}><span>{w.title}</span><button type="button" className="u-btn u-quiet" disabled={busy||!canCompose}
     onClick={()=>void restoreArticle(w.id)}>Вернуть в портфолио</button></li>)}</ul></details>}
   {workFeedback.error&&<p role="alert">{workFeedback.error}</p>}{workFeedback.notice&&<p role="status">{workFeedback.notice}</p>}
  </section>
  <form className="usd-studio-fields usd-studio-cabinet-profile" onSubmit={saveProfile} aria-labelledby={profileId}>
   <h4 id={profileId}>Профиль студии</h4>
   <label>О студии<textarea rows={4} maxLength={1000} value={description} onChange={event=>editProfile(event.target.value,services)} readOnly={busy||!canCompose}/></label>
   <label>Услуги<input maxLength={530} value={services} onChange={event=>editProfile(description,event.target.value)} required readOnly={busy||!canCompose} aria-describedby={canCompose?servicesHelpId:undefined}/></label>
   {canCompose&&<><small id={servicesHelpId}>До 8 услуг через точку с запятой.</small>
    <button className="u-btn u-quiet" type="submit" disabled={busy||!unsaved}>{operation==='profile'?'Сохраняем…':'Сохранить профиль'}</button></>}
   {profileFeedback.error&&<p role="alert">{profileFeedback.error}</p>}{profileFeedback.notice&&<p role="status">{profileFeedback.notice}</p>}
  </form>
 </article>;
}
