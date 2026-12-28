import StudioPublicProfileNotice from './StudioPublicProfileNotice';
import {useEffect,useId,useLayoutEffect,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import {ArrowDown,ArrowUp} from 'lucide-react';
import StudioLogoEditor from './StudioLogoEditor';
import {apiGet,apiPatch,readFreshStudioCabinet} from '../api';
import {Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import StudioOwnerVisibility from './StudioOwnerVisibility';
import {isStudioPubliclyVisible,studioVisibilityCaption,studioProfileDraftVisibilityRevision} from './studio-owner-visibility-model';
import {beginStudioPreview,finishStudioPreview,studioPreviewPath,studioPreviewSource,restoreStudioProfileDraft,type StudioProfileDraft} from './studio-preview-navigation';
import {studioCabinetPath,studioCardPath,studioPath,type StudioProfile,type StudioWork} from './studio-model';

import {StudioOwnerPortfolio} from './StudioOwnerPortfolio';
import {inspectStudioMove} from './studio-work-movement';
import {studioProfileAttempt,studioProfileEditsMatch,verifiedStudioCabinet,verifiedStudioProfileReceipt,type StudioProfileIntent,type StudioProfileAttempt} from './studio-save-receipt';

const endpoint='/studio-applications/me/cabinet';
const workLimit=8;

export {PhotoPreview} from './StudioPrivatePhoto';

export type StudioCabinetCard={portfolioProtocol?:2;canManageStudioLogo?:boolean;photoUrl?:string|null;canComposeStudioWork?:boolean;canOrderStudioWorks?:boolean;ownerHidden?:boolean;ownerPublicProfile?:boolean;ownerVisibilityVersion?:number;canManageStudioVisibility?:boolean;archivedWorks?:{id:string;title:string}[];id:string;revision?:string;name:string;description:string;profile:StudioProfile;isPublished:boolean;isActive:boolean};
type Card=StudioCabinetCard;
export function useStudioCabinet(accountId?:string){
 const resource=usePublicResource<{items:Card[];ownerPublicProfile?:boolean}>(accountId?endpoint:'');
 useEffect(()=>{if(!accountId)return;const refresh=()=>{if(document.visibilityState==='visible')resource.retry()};const restore=(event:PageTransitionEvent)=>{if(event.persisted)resource.retry()};document.addEventListener('visibilitychange',refresh);window.addEventListener('usd:participant-publication-changed',refresh);window.addEventListener('pageshow',restore);return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('usd:participant-publication-changed',refresh);window.removeEventListener('pageshow',restore)}},[accountId]);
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
  <div className="studio-cabinet-top"><h2 data-studio-heading tabIndex={-1}>Кабинет студии</h2>
   {!!resource.data?.items.length&&resource.data?.ownerPublicProfile!==false&&<Link className="studio-owner-link" to={studioPath+'&apply=1'} onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(drafts.size&&!window.confirm('В кабинете есть несохранённые изменения. Открыть заявку без них?'))event.preventDefault();}}>Добавить ещё студию</Link>}</div>
  {!accountId?<><p>Кабинет доступен владельцу после подтверждения заявки.</p><Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(studioCabinetPath)}>Войти в USD</Link></>:
   resource.loading&&!resource.data?<p role="status">Загружаем ваши студии…</p>:
   resource.failed&&!resource.data?<p role="alert">Не удалось загрузить кабинет. <button className="u-btn u-quiet" onClick={resource.retry}>Повторить</button></p>:
   !resource.data?.items.length?<p>Подтверждённых студий пока нет. <Link className="u-text-link" to={studioPath+'&apply=1'}>Открыть мои заявки</Link></p>:
   resource.data.items.map(card=><StudioEditor key={JSON.stringify([accountId,card.id])} card={card} accountId={accountId} drafts={drafts}/>)}
 </section>;
}

type Feedback={error?:string;notice?:string};
const workIdShape=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function orderedIds(works:StudioWork[]){
 const ids=works.map(work=>work.id??'');
 return ids.every(id=>workIdShape.test(id))&&new Set(ids).size===ids.length?ids:[];
}
const sameOrder=(a:string[],b:string[])=>a.length===b.length&&a.every((id,index)=>id===b[index]);
function StudioEditor({card,accountId,drafts}:{card:Card;accountId:string;drafts:Map<string,StudioProfileDraft>}){
 const headingId=useId(),portfolioId=useId(),profileId=useId(),servicesHelpId=useId();
 const [saved,setSaved]=useState(card),[archivedWorks,setArchivedWorks]=useState(card.archivedWorks??[]);
 useEffect(()=>{if(card.ownerPublicProfile===undefined)return;setSaved(previous=>previous.ownerPublicProfile===card.ownerPublicProfile?previous:{...previous,ownerPublicProfile:card.ownerPublicProfile,canComposeStudioWork:card.canComposeStudioWork,canOrderStudioWorks:card.canOrderStudioWorks,canManageStudioLogo:card.canManageStudioLogo})},[card.ownerPublicProfile,card.canComposeStudioWork,card.canOrderStudioWorks,card.canManageStudioLogo]);
 const [description,setDescription]=useState(card.description),[services,setServices]=useState(card.profile.services.join('; '));
 const [operation,setOperation]=useState<'profile'|'restore'|'visibility'|'logo'|'order-save'|'order-refresh'|null>(null);
 const [profileFeedback,setProfileFeedback]=useState<Feedback>({}),[workFeedback,setWorkFeedback]=useState<Feedback>({});
 const [order,setOrder]=useState<string[]|null>(null),[orderStale,setOrderStale]=useState(false),[orderUncertain,setOrderUncertain]=useState(false),[orderPosition,setOrderPosition]=useState('');
 const [profileNeedsReview,setProfileNeedsReview]=useState(false),[profileAttempt,setProfileAttempt]=useState<StudioProfileAttempt|null>(null);
 const [unconfirmedRestore,setUnconfirmedRestore]=useState<string|null>(null);
 const orderOpener=useRef<HTMLButtonElement>(null),orderHeading=useRef<HTMLHeadingElement>(null);
 const settingsSection=useRef<HTMLElement>(null);
 const movedControl=useRef<HTMLButtonElement|null>(null);
 const orderFocus=useRef<'heading'|'opener'|null>(null);
 useLayoutEffect(()=>{
  // Focus the newly mounted control at commit time, so a later frame
  // cannot steal focus from someone who already started moving a work.
  if(orderFocus.current==='heading'&&order){orderFocus.current=null;orderHeading.current?.focus();}
  if(orderFocus.current==='opener'&&!order){orderFocus.current=null;orderOpener.current?.focus();}
  const control=movedControl.current;
  movedControl.current=null;
  // WebKit can drop focus when React moves the keyed row in the DOM.
  if(control?.isConnected&&document.activeElement===document.body)control.focus({preventScroll:true});
 },[order]);
 const submitting=useRef(false),draftRevision=useRef<string|undefined>(undefined),rowLinks=useRef(new Map<string,HTMLAnchorElement>());
 const revision=saved.revision,busy=operation!==null||unconfirmedRestore!==null||profileAttempt!==null;
 const live=useRef(false);useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const restoredFocus=useRef<{id:string;button:HTMLButtonElement}|null>(null);
 useLayoutEffect(()=>{
  const pending=restoredFocus.current;restoredFocus.current=null;
  if(pending&&(document.activeElement===document.body||document.activeElement===pending.button))
   rowLinks.current.get(pending.id)?.focus({preventScroll:true});
 },[archivedWorks]);
 const restored=useRef<ReturnType<typeof finishStudioPreview>>(undefined);
 // Restore a returning draft before the browser exposes the editable fields.
 useLayoutEffect(()=>{
  const previous=restored.current??finishStudioPreview(accountId,card.id,location.pathname+location.search);
  if(!previous)return;
  restored.current=previous;
  if(previous.draft){
   const currentServices=card.profile.services.join('; ');
   const draft=restoreStudioProfileDraft(previous.draft,{description:card.description,services:currentServices,revision:card.revision});
   if(draft.description!==card.description||draft.services!==currentServices){
    setDescription(draft.description);setServices(draft.services);
    // Preserve a stale revision unless the user has an explicit review step.
    draftRevision.current=draft.requiresReview?card.revision:previous.draft.revision;
    if(draft.requiresReview){
     setProfileNeedsReview(true);setProfileFeedback({notice:draft.uncertainLegacy?
      'Черновик сохранён без исходных полей. Сравните его с текущим профилем перед сохранением.':
      'Ваши правки остались здесь. Проверьте текущий профиль и подтвердите сохранение.'});
    }
   }
  }
  const scroll=previous.scroll;
  if(scroll===undefined)return;
  const work=new URLSearchParams(previous.target.split('?')[1]).get('work');
  const frame=requestAnimationFrame(()=>{window.scrollTo(0,scroll);if(work)rowLinks.current.get(work)?.focus({preventScroll:true});});
  return()=>cancelAnimationFrame(frame);
 },[accountId,card.id]);
 const canCompose=saved.canComposeStudioWork===true&&!!revision,works=saved.profile.works??[];
 const baseOrder=orderedIds(works),canOrder=saved.canOrderStudioWorks===true&&!!revision&&baseOrder.length>=2;
 const byId=new Map(works.map(work=>[work.id,work]));
 const serverServices=saved.profile.services.join('; '),unsaved=description!==saved.description||services!==serverServices;
 // A same-frame preview navigation must snapshot this committed edit, including
 // which fields the owner actually changed. Untouched fields follow the server.
 useLayoutEffect(()=>{
  if(unsaved)drafts.set(card.id,{description,services,revision:draftRevision.current??revision,
   edited:{description:description!==saved.description,services:services!==serverServices},
   requiresReview:profileNeedsReview&&(draftRevision.current===undefined||draftRevision.current===revision)});
  else drafts.delete(card.id);
 },[drafts,card.id,description,services,revision,unsaved,saved.description,serverServices,profileNeedsReview]);
 const cabinetUrl=endpoint+'/'+encodeURIComponent(card.id);
 function commitVisibility(next:Card){
  acceptCabinetSnapshot(next);
  if(Array.isArray(next.archivedWorks))setArchivedWorks(next.archivedWorks);
 }
 const writerLink=(id:string)=>'/participant/studio/write?author='+encodeURIComponent(card.id)+'&work='+encodeURIComponent(id);
 function guardWriterLink(event:MouseEvent<HTMLAnchorElement>){
  if(busy||submitting.current||unsaved&&!window.confirm('В кабинете есть несохранённые изменения. Открыть редактор без них?'))event.preventDefault();
 }
 function closeOrder(){
  orderFocus.current='opener';
  setOrder(null);setOrderStale(false);setOrderUncertain(false);setOrderPosition('');
 }
 function beginOrder(){
  if(!canOrder||submitting.current)return;
  orderFocus.current='heading';
  setOrder(baseOrder);setOrderStale(false);setOrderUncertain(false);setOrderPosition('');setWorkFeedback({});
 }
 function moveInOrder(index:number,offset:-1|1,control:HTMLButtonElement){
  if(!order||submitting.current||orderStale||orderUncertain)return;
  const target=index+offset;
  if(target<0||target>=order.length)return;
  const changed=[...order];[changed[index],changed[target]]=[changed[target],changed[index]];
  const title=byId.get(order[index])?.title??'Работа';
  if(document.activeElement===control)movedControl.current=control;
  setOrder(changed);setOrderPosition(`${title}: позиция ${target+1} из ${order.length}.`);setWorkFeedback({});
 }
 // A portfolio refresh may observe independent profile edits. Never discard work
 // entered in this tab or silently overwrite someone else's edit to that field.
 function acceptCabinetSnapshot(updated:Card){
  const beforeServices=saved.profile.services.join('; '),afterServices=updated.profile.services.join('; ');
  // A non-profile write can advance the shared revision. A preview draft
  // may only rebase if its original profile and revision are still known.
  if(draftRevision.current!==undefined)
   draftRevision.current=studioProfileDraftVisibilityRevision(saved,updated,draftRevision.current);
  if(description===saved.description)setDescription(updated.description);
  if(services===beforeServices)setServices(afterServices);
  if(description!==saved.description&&updated.description!==saved.description&&description!==updated.description||
   services!==beforeServices&&afterServices!==beforeServices&&services!==afterServices){
   draftRevision.current??=saved.revision;
   setProfileNeedsReview(true);setProfileFeedback({notice:'Профиль обновили в другой вкладке. Ваши правки остались здесь. Проверьте поля и подтвердите сохранение.'});
  }
  setSaved(updated);
 }
 async function saveOrder(){
  if(!canOrder||!revision||!order||orderStale||sameOrder(order,baseOrder)||submitting.current)return;
  submitting.current=true;setOperation('order-save');setWorkFeedback({});
  try{
   const updated=await apiPatch<Card>(cabinetUrl+'/works/order',{revision,workIds:order});
   if(updated?.id!==card.id||!updated.revision||!Array.isArray(updated.profile?.services)||!sameOrder(orderedIds(updated.profile.works??[]),order))
    throw new Error('Сервер не подтвердил новый порядок. Можно повторить.');
   acceptCabinetSnapshot(updated);closeOrder();setWorkFeedback({notice:'Порядок работ сохранён.'});
  }catch(e){
   if((e as {status?:number}|null)?.status===409){
    setOrderStale(true);setWorkFeedback({error:'Портфолио изменилось. Сверьте свежий список перед сохранением.'});
   }else{
    // The server might have committed while the response was lost. Keep the
    // exact attempted order and show no cached list as authoritative yet.
    setOrderUncertain(true);setWorkFeedback({error:'Не удалось подтвердить сохранение. Сверьте свежий список или повторите ту же отправку.'});
   }
  }finally{submitting.current=false;setOperation(null);}
 }
 async function refreshOrder(intent:'reconcile'|'cancel'='reconcile'){
  if(!order||(!orderStale&&!orderUncertain)||submitting.current)return;
  submitting.current=true;setOperation('order-refresh');setWorkFeedback({});
  try{
   const data=await apiGet<{items:Card[]}>(endpoint);
   const updated=data.items?.find(item=>item.id===card.id);
   if(!updated?.revision||!Array.isArray(updated.profile?.services))throw new Error();
   acceptCabinetSnapshot(updated);
   if(Array.isArray(updated.archivedWorks))setArchivedWorks(updated.archivedWorks);
   const fresh=orderedIds(updated.profile.works??[]);
   if(updated.canOrderStudioWorks!==true||fresh.length<2){closeOrder();setWorkFeedback({notice:'Список обновлён. Менять порядок пока нельзя.'});return;}
   if(sameOrder(order,fresh)){closeOrder();setWorkFeedback({notice:'Этот порядок уже сохранён.'});return;}
   if(intent==='cancel'){closeOrder();setWorkFeedback({notice:'Показан актуальный порядок работ.'});return;}
   const sameWorks=order.length===fresh.length&&fresh.every(id=>order.includes(id));
   setOrder(sameWorks?order:fresh);setOrderStale(false);setOrderUncertain(false);setOrderPosition('');
   setWorkFeedback({notice:sameWorks?'Список обновлён. Проверьте и сохраните ваш порядок.':'Состав портфолио изменился. Расставьте работы заново.'});
  }catch{setWorkFeedback({error:'Не удалось обновить список. Ваш порядок не потерян. Попробуйте снова.'});}
  finally{submitting.current=false;setOperation(null);}
 }
 function cancelOrder(){
  if(orderStale||orderUncertain){void refreshOrder('cancel');return;}
  closeOrder();setWorkFeedback({});
 }
 async function restoreArticle(id:string,button:HTMLButtonElement){
  if(order||submitting.current||!canCompose||!revision||unconfirmedRestore&&unconfirmedRestore!==id)return;
  if(!unconfirmedRestore&&works.length>=workLimit){setWorkFeedback({error:'В портфолио уже восемь работ.'});return;}
  const restoreFocus=document.activeElement===button;
  submitting.current=true;setOperation('restore');setWorkFeedback({});
  try{
   const receipt=await inspectStudioMove(card.id,id,'restore',revision,unconfirmedRestore===id);
   if(!receipt){setUnconfirmedRestore(id);setWorkFeedback({error:'Не удалось проверить возврат работы. Можно сверить её без повторной отправки.'});return}
   if(receipt.location==='portfolio'&&restoreFocus)restoredFocus.current={id,button};
   setUnconfirmedRestore(null);acceptCabinetSnapshot(receipt.card);setArchivedWorks(receipt.card.archivedWorks!);
   setWorkFeedback({notice:receipt.location==='portfolio'?'Работа возвращена в портфолио.':'Работа осталась в архиве.'});
  }catch(e){setWorkFeedback({error:e instanceof Error?e.message:'Не удалось вернуть работу.'});}
  finally{submitting.current=false;setOperation(null);}
 }
 function editProfile(nextDescription:string,nextServices:string){
  if(nextDescription===saved.description&&nextServices===saved.profile.services.join('; ')){draftRevision.current=undefined;setProfileNeedsReview(false);}
  setDescription(nextDescription);setServices(nextServices);
 }
 function confirmProfile(updated:Card){
  draftRevision.current=undefined;setSaved(updated);setDescription(updated.description);setServices(updated.profile.services.join('; '));
  if(Array.isArray(updated.archivedWorks))setArchivedWorks(updated.archivedWorks);
  setProfileAttempt(null);setProfileNeedsReview(false);setProfileFeedback({notice:'Профиль студии сохранён.'});
 }
 async function reconcileProfile(attempt:StudioProfileAttempt){
  try{
   const fresh=await readFreshStudioCabinet<{items:unknown[]}>();
   if(!live.current)return;
   const current=Array.isArray(fresh?.items)?fresh.items.find(item=>verifiedStudioCabinet(item,card.id,true)):undefined;
   if(!verifiedStudioCabinet(current,card.id,true))throw new Error();
   if(studioProfileEditsMatch(current,attempt)){confirmProfile(current);return}
   // Preserve only fields this owner actually changed. Untouched fields use
   // the fresh server snapshot, including independent edits in another tab.
   acceptCabinetSnapshot(current);setArchivedWorks(current.archivedWorks!);
   if(!attempt.editDescription)setDescription(current.description);
   if(!attempt.editServices)setServices(current.profile.services.join('; '));
   draftRevision.current=current.revision;setProfileAttempt(null);setProfileNeedsReview(true);
   setProfileFeedback({error:'Кабинет изменился или сохранение не подтвердилось. Ваши правки остались здесь. Проверьте текущий профиль перед повторным сохранением.'});
  }catch{if(live.current){setProfileAttempt(attempt);setProfileFeedback({error:'Не удалось проверить сохранение профиля. Ваши правки и работы остались здесь. Повторно отправлять изменение не нужно.'})}}
 }
 function discardProfile(){
  draftRevision.current=undefined;setDescription(saved.description);setServices(saved.profile.services.join('; '));
  setProfileNeedsReview(false);setProfileFeedback({notice:'Открыт текущий профиль.'});
 }
 async function saveProfile(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(operation!==null||unconfirmedRestore||order||!canCompose||!revision||submitting.current)return;
  setProfileFeedback({});
  if(profileAttempt){
   submitting.current=true;setOperation('profile');
   try{await reconcileProfile(profileAttempt)}finally{submitting.current=false;if(live.current)setOperation(null)}
   return;
  }
  const list=services.split(';').map(value=>value.trim()).filter(Boolean);
  if(!list.length||list.length>8||list.some(value=>value.length>64)||new Set(list.map(value=>value.toLocaleLowerCase('ru'))).size!==list.length){
   setProfileFeedback({error:'Укажите от 1 до 8 разных услуг. Разделяйте их точкой с запятой.'});return;
  }
  const intent:StudioProfileIntent={description:description.trim(),services:list},attempt=studioProfileAttempt(saved,intent);
  submitting.current=true;setOperation('profile');
  try{
   const updated=await apiPatch<unknown>(cabinetUrl,{scope:'profile',revision:profileNeedsReview?revision:draftRevision.current??revision,...intent});
   if(!live.current)return;
   if(verifiedStudioProfileReceipt(updated,{...saved,archivedWorks},intent)){confirmProfile(updated);return}
   await reconcileProfile(attempt);
  }catch(e){
   if(!live.current)return;
   const code=(e as {status?:number}|null)?.status;
   if(code===undefined||code>=500||[403,404,408,409].includes(code))await reconcileProfile(attempt);
   else setProfileFeedback({error:e instanceof Error?e.message:'Не удалось сохранить профиль студии.'});
  }finally{submitting.current=false;if(live.current)setOperation(null);}
 }
 return <article className="usd-studio-cabinet-card" aria-labelledby={headingId}>
  <header className="usd-studio-cabinet-heading"><div><h3 id={headingId}>{saved.name}</h3>
   <p>{saved.profile.city} · {studioVisibilityCaption(saved)}</p></div>
   <div className="studio-cabinet-header-actions">
    {isStudioPubliclyVisible(saved)&&<Link className="u-text-link" to={studioCardPath(card.id)}>Открыть публичную страницу</Link>}
    <button className="u-text-link studio-cabinet-settings-link" type="button" onClick={()=>{settingsSection.current?.focus({preventScroll:true});settingsSection.current?.scrollIntoView({block:'start'});}}>Настройки студии</button>
   </div></header>
  {saved.ownerPublicProfile===false&&<StudioPublicProfileNotice/>}
  {saved.portfolioProtocol===2?<StudioOwnerPortfolio card={saved} writerLink={writerLink} guardWriterLink={guardWriterLink} disabled={busy} onPreview={(_workId,target)=>beginStudioPreview({account:accountId,author:card.id,source:studioPreviewSource(location.pathname+location.search),target,scroll:window.scrollY,drafts})}/>:<section className="usd-studio-cabinet-portfolio" aria-labelledby={portfolioId}>
   <header className="usd-studio-cabinet-section-head"><h4 id={portfolioId}>Портфолио</h4>
    {!order&&<div className="usd-studio-cabinet-portfolio-actions">
     {canOrder&&<button ref={orderOpener} type="button" className="u-btn u-quiet" disabled={busy} onClick={beginOrder}>Порядок работ</button>}
     {canCompose&&works.length<workLimit&&<Link className="u-btn u-primary" onClick={guardWriterLink} aria-disabled={busy||undefined} to={writerLink('new')}>Добавить работу</Link>}
    </div>}
   </header>
   {!canCompose&&<p role="status">Редактор работ пока недоступен.{works.length>0&&' Сохранённые работы можно посмотреть ниже.'}</p>}
   {canCompose&&works.length>=workLimit&&<p>В портфолио восемь работ. Чтобы добавить новую, перенесите одну из опубликованных статей в архив.</p>}
   {canCompose&&!works.length&&<p>Здесь появятся статьи о ваших работах.</p>}
   {order?<section className="usd-studio-order" aria-label="Изменение порядка работ" aria-busy={busy||undefined}>
    <h5 ref={orderHeading} tabIndex={-1}>Порядок работ</h5><p>Работы появятся на публичной странице в этом же порядке.</p>
    <ol className="usd-studio-cabinet-works usd-studio-order-list" aria-label="Работы по порядку">{order.map((id,index)=>{
     const work=byId.get(id);if(!work)return null;
     return <li key={id}><span className="usd-studio-order-title">{work.title}</span><div className="usd-studio-order-controls">
      <button type="button" className="u-btn u-quiet" aria-label={'Поднять: '+work.title} disabled={busy||orderStale||orderUncertain} aria-disabled={index===0||undefined} onClick={event=>moveInOrder(index,-1,event.currentTarget)}><ArrowUp size={18} aria-hidden/></button>
      <button type="button" className="u-btn u-quiet" aria-label={'Опустить: '+work.title} disabled={busy||orderStale||orderUncertain} aria-disabled={index===order.length-1||undefined} onClick={event=>moveInOrder(index,1,event.currentTarget)}><ArrowDown size={18} aria-hidden/></button>
     </div></li>;
    })}</ol>
    <p className="usd-studio-order-announcement" aria-live="polite">{orderPosition}</p>
    <div className="usd-studio-cabinet-portfolio-actions">
     {!orderStale&&<button type="button" className="u-btn u-primary" disabled={busy||sameOrder(order,baseOrder)} onClick={()=>void saveOrder()}>{operation==='order-save'?'Сохраняем…':orderUncertain?'Повторить сохранение':'Сохранить порядок'}</button>}
     {(orderStale||orderUncertain)&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>void refreshOrder()}>{operation==='order-refresh'?'Обновляем список…':'Сверить свежий список'}</button>}
     <button type="button" className="u-btn u-quiet" disabled={busy} onClick={cancelOrder}>Отмена</button>
    </div>
   </section>:works.length>0&&<ol className="usd-studio-cabinet-works" aria-label="Работы по порядку">{works.map((work,index)=><li key={work.id??index}>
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
    {archivedWorks.map(w=><li key={w.id}><span>{w.title}</span><button type="button" className="u-btn u-quiet" disabled={operation!==null||!canCompose||!!order||!!unconfirmedRestore&&unconfirmedRestore!==w.id}
     onClick={event=>void restoreArticle(w.id,event.currentTarget)}>{unconfirmedRestore===w.id?'Проверить, где работа':'Вернуть в портфолио'}</button></li>)}</ul></details>}
   {workFeedback.error&&<p role="alert">{workFeedback.error}</p>}{workFeedback.notice&&<p role="status">{workFeedback.notice}</p>}
  </section>}
  <section className="studio-cabinet-settings" aria-label="Настройки студии" tabIndex={-1} ref={settingsSection}>
  {saved.canManageStudioLogo&&saved.revision&&<StudioLogoEditor key={saved.id} card={saved} disabled={busy||!!order}
    onCommitted={updated=>{acceptCabinetSnapshot(updated);if(Array.isArray(updated.archivedWorks))setArchivedWorks(updated.archivedWorks);}}
    onBusy={value=>{submitting.current=value;setOperation(value?'logo':null);}}/>}
  <StudioOwnerVisibility cabinetUrl={cabinetUrl} snapshot={saved} disabled={busy||!!order} onCommitted={commitVisibility} onBusyChange={pending=>{
   submitting.current=pending;setOperation(pending?'visibility':null);
  }}/>
  <form className="usd-studio-fields usd-studio-cabinet-profile" onSubmit={saveProfile} aria-labelledby={profileId}>
   <h4 id={profileId}>Профиль студии</h4>
   <label>О студии<textarea rows={4} maxLength={1000} value={description} onChange={event=>editProfile(event.target.value,services)} readOnly={busy||!canCompose}/></label>
   <label>Услуги<input maxLength={530} value={services} onChange={event=>editProfile(description,event.target.value)} required readOnly={busy||!canCompose} aria-describedby={canCompose?servicesHelpId:undefined}/></label>
   {canCompose&&<><small id={servicesHelpId}>До 8 услуг через точку с запятой.</small>
    {profileNeedsReview&&!profileAttempt&&<details><summary>Текущий профиль на сервере</summary>
     <p>О студии: {saved.description||'Описание не заполнено'}</p><p>Услуги: {saved.profile.services.join('; ')}</p>
     <button className="u-btn u-quiet" type="button" disabled={busy||!!order} onClick={discardProfile}>Открыть текущий профиль</button></details>}
    <button className="u-btn u-quiet" type="submit" disabled={operation!==null||!!unconfirmedRestore||!!order||!profileAttempt&&!unsaved}>{operation==='profile'?(profileAttempt?'Проверяем…':'Сохраняем…'):profileAttempt?'Проверить сохранение профиля':profileNeedsReview?'Сохранить мои правки профиля':'Сохранить профиль'}</button></>}
   {profileFeedback.error&&<p role="alert">{profileFeedback.error}</p>}{profileFeedback.notice&&<p role="status">{profileFeedback.notice}</p>}
  </form>
  </section>
 </article>;
}
