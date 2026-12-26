import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {readFreshStudioCabinet,apiReadStudioCatalog,apiPatch,getPrivateStudioWorkPhoto,releasePrivateMediaUrl,uploadStudioWorkPhoto} from '../api';
import {Link} from '../public/PremiumUI';
import ArticleBody from '../garage-journal/ArticleBody';
import {StudioWorkArticle} from './StudioPortfolio';
import './studio-preview.css';
import {PhotoPreview} from './StudioCabinet';
import {UnifiedArticleDocument} from '../garage-journal/UnifiedArticleDocument';
import type {mountDocument} from '../garage-journal/document-engine/view';
import type {DocumentBlock} from '../garage-journal/document-engine/model';
import {writerLengthProblem,writerPayload} from '../garage-journal/unified-journal-writer-model';
import {studioCabinetPath,studioContact,type StudioWork} from './studio-model';
import type {StudioCabinetCard} from './StudioCabinet';
import {openWork,readWorkRecovery,studioDraftKey,syncStudioProjectLink,type StudioDraft} from './studio-document-draft';
import {preparePhoto,validPhoto} from './studio-photo-preparation';
import {studioSaveReceipt,studioWorkMatchesDraft,verifiedStudioCabinet} from './studio-save-receipt';
import {inspectStudioMove} from './studio-work-movement';
import './studio-work-writer.css';
import {ownerPortfolioEndpoint,ownerPortfolioRequest,parseOwnerPortfolioPage,parseOwnerWork,type OwnerWorkDetail,type WorkMembership} from './studio-portfolio-protocol';
import type {CanonicalWriterScope} from './use-owner-portfolio-work';
type Engine=ReturnType<typeof mountDocument>;
type Photo=Extract<DocumentBlock,{kind:'image'}>;
type Pending={anchor:string;files:File[];sent:Photo[];error?:string};

const publicPortfolio=(card:StudioCabinetCard)=>card.isActive&&card.isPublished&&!card.ownerHidden;
const savedMessage=(card:StudioCabinetCard)=>publicPortfolio(card)?'Сохранено в портфолио студии.':card.ownerHidden?'Сохранено. Студия скрыта, работа не видна посетителям.':'Сохранено. Страница студии пока скрыта редакцией.';
export default function StudioWorkWriter({account,card,work,canonical,requestedId,previewing,showPreview,resume}:{account:string;card:StudioCabinetCard;work?:StudioWork;canonical?:CanonicalWriterScope;requestedId?:string;previewing:boolean;showPreview:()=>void;resume:()=>void}){
 const draftKey=(id:string)=>studioDraftKey(account,card.id,id,canonical?2:undefined);
 const initialKey=draftKey(work?.id??requestedId??'new'),legacyKey=studioDraftKey(account,card.id,work?.id??requestedId??'new');
 const [legacyRecovery]=useState(()=>canonical&&!readWorkRecovery(initialKey,work?.id??requestedId)?readWorkRecovery(legacyKey,work?.id??requestedId):null);
 const [recovery]=useState(()=>readWorkRecovery(initialKey,work?.id??requestedId)??(legacyRecovery&&canonical?{...legacyRecovery,portfolioProtocol:2 as const,revision:canonical.revision,membership:canonical.membership,workRevision:canonical.workRevision,requestKey:legacyRecovery.pendingSave?crypto.randomUUID():undefined}:null));
 const [draft,setDraft]=useState<StudioDraft>(()=>recovery??{...openWork(work,canonical?.revision??card.revision!),...(canonical?{portfolioProtocol:2 as const,workRevision:canonical.workRevision,membership:canonical.membership}:undefined)});
 const [membership,setMembership]=useState<WorkMembership>(canonical?.membership??'LISTED');
 const preparedCopy=!!requestedId&&recovery?.sourceId===requestedId&&recovery.workId!==requestedId;
 const [mode,setMode]=useState<'create'|'edit'>(recovery?.pendingSave??(preparedCopy?'create':work||requestedId?'edit':'create'));
 const key=initialKey; // use the actual URL as the recovery slot until a confirmed navigation
 const titleField=useRef<HTMLTextAreaElement>(null);
 useLayoutEffect(()=>{const el=titleField.current;if(el){el.style.height='auto';el.style.height=el.scrollHeight+'px'}},[draft.title]);
 const engine=useRef<Engine|null>(null),alive=useRef(true),header=useRef<HTMLElement>(null);
 const flashKey=initialKey+':confirmed';
 const [notice,setNotice]=useState(()=>{if(recovery?.pendingSave)return 'Восстановлен черновик. Проверьте, сохранилась ли работа на сайте.';if(recovery)return 'Восстановлен черновик этой вкладки.';try{if(work&&sessionStorage.getItem(flashKey)===(canonical?.revision??card.revision))return canonical?.membership==='ARCHIVED'?'Сохранено в архиве студии.':savedMessage(card)}catch{}return ''}),[error,setError]=useState('');
 const [conflict,setConflict]=useState(!!recovery&&!recovery.pendingSave&&(!!legacyRecovery||recovery.revision!==(canonical?.revision??card.revision)||canonical&&recovery.workRevision!==canonical.workRevision||!!requestedId&&!work&&!preparedCopy)),[comparison,compare]=useState<StudioCabinetCard|null>(null),[canonicalComparison,compareCanonical]=useState<{revision:string;detail?:OwnerWorkDetail}|null>(null),[checking,setChecking]=useState(false),[archiveConfirm,askArchive]=useState(false);
 const [documentKey,remount]=useState(0);
 useEffect(()=>{try{sessionStorage.removeItem(flashKey)}catch{}},[flashKey]);
 const previewTitle=useRef<HTMLHeadingElement>(null),returnTarget=useRef<HTMLElement|null>(null);
 useLayoutEffect(()=>{
  if(previewing){previewTitle.current?.focus({preventScroll:true});return}
  const target=returnTarget.current;returnTarget.current=null;
  if(target?.isConnected){if(target===engine.current?.view.dom)engine.current.view.focus();else target.focus({preventScroll:true});}
 },[previewing]);
 const [replacing,setReplacing]=useState(false),replaceLock=useRef(false);
 const [saving,setSaving]=useState(false),saveLock=useRef(false),[busy,setBusy]=useState(false),[pending,setPending]=useState<Pending>();
 const activeUpload=useRef<Pending|undefined>(undefined),dirty=useRef(!!recovery),[storageFailed,setStorageFailed]=useState(false);
 const [uncertain,setUncertain]=useState(!!recovery?.pendingSave);
 const [archiveUnknown,setArchiveUnknown]=useState(false);
 const locked=saving||uncertain||archiveUnknown;
 const draftRef=useRef(draft);draftRef.current=draft;
 const otherPhotos=(card.profile.works??[]).filter(w=>w.id!==work?.id).reduce((n,w)=>n+(w.photos?.length??0),0);
 useEffect(()=>{alive.current=true;const warn=(e:BeforeUnloadEvent)=>{if(dirty.current||activeUpload.current){e.preventDefault();e.returnValue=''}};
  window.addEventListener('beforeunload',warn);return()=>{alive.current=false;window.removeEventListener('beforeunload',warn)}},[]);
 function storeCopy(next:StudioDraft){
  try{const raw=JSON.stringify(next);if(raw.length>524288)throw Error();sessionStorage.setItem(key,raw);setStorageFailed(false)}catch{setStorageFailed(true)}
 }
 function change(patch:Partial<StudioDraft>){
  if(saveLock.current||archiveUnknown||draftRef.current.pendingSave)return;
  dirty.current=true;setNotice('');const next={...draftRef.current,...(canonical?{requestKey:undefined}:undefined),...patch};draftRef.current=next;setDraft(next);
  storeCopy(next);
 }
 function preview(photo:Photo){
  const img=document.createElement('img');img.alt=photo.alt;let cancelled=false,url='';
  void getPrivateStudioWorkPhoto(card.id,photo.assetId).then(src=>{if(cancelled){releasePrivateMediaUrl(src);return}url=src;img.src=src}).catch(()=>{img.alt=photo.alt||'Фото недоступно'});
  return {element:img,dispose:()=>{cancelled=true;if(url)releasePrivateMediaUrl(url)}};
 }
 async function upload(batch:Pending){
  activeUpload.current=batch;setBusy(true);setError('');setPending(batch);
  try{
   for(let i=batch.sent.length;i<batch.files.length;i++){
    const saved=await uploadStudioWorkPhoto(card.id,await preparePhoto(batch.files[i]));
    if(!alive.current)return;
    batch.sent.push({kind:'image',assetId:saved.id,alt:'',caption:''});
   }
   if(!engine.current?.insertPhotos(batch.anchor,batch.sent))throw Error('Не удалось вставить фотографии.');
   setPending(undefined);activeUpload.current=undefined;
  }catch(e){if(alive.current)setPending({...batch,error:e instanceof Error?e.message:'Не удалось загрузить фото.'})}
  finally{if(alive.current)setBusy(false)}
 }
 function files(files:File[],anchor:string){
  const photos=draftRef.current.blocks.filter(b=>b.kind==='image').length;
  if(saveLock.current||draftRef.current.pendingSave){engine.current?.cancelPhotos(anchor);return}
  if(replaceLock.current||activeUpload.current||files.some(f=>!validPhoto(f))||photos+files.length>(canonical?6:Math.min(6,24-otherPhotos))){
   engine.current?.cancelPhotos(anchor);setError((replaceLock.current||activeUpload.current)?'Дождитесь загрузки фотографий.':canonical?'Выберите JPG, PNG или WebP до 10 МБ: до 6 фото на работу.':'Выберите JPG, PNG или WebP до 10 МБ: до 6 фото на работу и 24 на студию.');return;
  }
  void upload({files,anchor,sent:[]});
 }
 function modifyPhoto(id:string,patch:{assetId?:string;alt?:string}|null){
  const view=engine.current?.view;if(!view||view.isDestroyed||!view.editable||saveLock.current)return;
  let pos=-1;view.state.doc.forEach((node,offset)=>{if(node.type.name==='photo'&&node.attrs.assetId===id)pos=offset});
  const node=pos<0?null:view.state.doc.nodeAt(pos);if(!node)return;
  view.dispatch(patch?view.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,...patch}):view.state.tr.delete(pos,pos+node.nodeSize));
 }
 async function replacePhoto(id:string,file:File){
  if(saveLock.current||activeUpload.current||replaceLock.current)return;
  if(!validPhoto(file)){setError('Выберите JPG, PNG или WebP до 10 МБ.');return}
  replaceLock.current=true;setReplacing(true);setError('');
  try{const photo=await uploadStudioWorkPhoto(card.id,await preparePhoto(file));
   if(alive.current)modifyPhoto(id,{assetId:photo.id});
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Не удалось заменить фотографию. Исходная осталась в статье.')}
  finally{replaceLock.current=false;if(alive.current)setReplacing(false)}
 }
 async function readCanonical(current:StudioDraft,creating:boolean){
  try{
   const detail=parseOwnerWork(await apiReadStudioCatalog<unknown>(ownerPortfolioEndpoint(card.id)+'/'+encodeURIComponent(current.workId)),current.workId);
   if(!detail)throw Error();return {revision:detail.revision,detail};
  }catch(error){
   // Only a new immutable UUID may use an authoritative 404 plus an active portfolio read.
   if(!creating||(error as {status?:number})?.status!==404)throw error;
   const list=parseOwnerPortfolioPage(await apiReadStudioCatalog<unknown>(ownerPortfolioRequest(card.id,'LISTED')),'LISTED');
   if(!list?.enabled||!list.revision)throw Error();return {revision:list.revision};
  }
 }
 async function readFresh(){
  setChecking(true);
  try{
   if(canonical){const fresh=await readCanonical(draftRef.current,mode==='create');if(alive.current)compareCanonical(fresh);return;}
   const response=await readFreshStudioCabinet<{items:StudioCabinetCard[]}>();
   const fresh=Array.isArray(response.items)?response.items.find(c=>verifiedStudioCabinet(c,card.id,true)&&c.portfolioProtocol!==2):undefined;
   if(alive.current){if(fresh)compare(fresh);else setError('Кабинет сейчас недоступен. Черновик остался в этой вкладке.')}
  }catch{if(alive.current)setError('Не удалось получить свежую версию. Можно повторить.')}
  finally{if(alive.current)setChecking(false)}
 }
 const freshWork=canonical?canonicalComparison?.detail?.item.work:comparison?.profile.works?.find(w=>w.id===draft.workId);
 function resolveConflict(keepMine:boolean){
  const revision=canonical?canonicalComparison?.revision:comparison?.revision;
  if(!revision)return;
  if(canonical){
   const fresh=canonicalComparison?.detail;
   if(keepMine){if(!fresh&&mode!=='create')return;
    if(fresh){setMembership(fresh.item.membership);setMode('edit');}
    change({revision,workRevision:fresh?.item.revision,membership:fresh?.item.membership??'LISTED',requestKey:undefined,pendingSave:undefined});setNotice('Выбрана ваша версия. Проверьте текст и сохраните его.');
   }else if(fresh){const next={...openWork(fresh.item.work,revision),portfolioProtocol:2 as const,workRevision:fresh.item.revision,membership:fresh.item.membership};setDraft(next);draftRef.current=next;setMembership(fresh.item.membership);dirty.current=false;try{sessionStorage.removeItem(key)}catch{}setMode('edit');remount(n=>n+1);setNotice('Открыта текущая версия работы.');}else return;
   setConflict(false);compareCanonical(null);setError('');return;
  }
  if(keepMine){const id=freshWork?draft.workId:mode==='create'?draft.workId:crypto.randomUUID();
   setMode(freshWork?'edit':'create');change({revision,workId:id,...(!freshWork&&requestedId?{sourceId:requestedId}:{})});
   setNotice('Выбрана ваша версия. Проверьте текст и сохраните его.');
  }else if(freshWork){
   const fresh=openWork(freshWork,revision);setDraft(fresh);draftRef.current=fresh;dirty.current=false;
   try{sessionStorage.removeItem(key)}catch{}setMode('edit');remount(n=>n+1);setNotice('Открыта версия из портфолио.');
  }else return;
  setConflict(false);compare(null);setError('');
 }
 async function withdraw(){
  if((!archiveUnknown&&!archiveConfirm)||saveLock.current||activeUpload.current||replaceLock.current)return;
  saveLock.current=true;setSaving(true);
  setError('');setNotice('');
  try{
   const receipt=await inspectStudioMove(card.id,draft.workId,'withdraw',draft.revision,archiveUnknown);
   if(!alive.current)return;
   if(!receipt){setArchiveUnknown(true);setError('Не удалось проверить перенос в архив. Новая отправка не нужна.');return}
   setArchiveUnknown(false);askArchive(false);
   if(receipt.location==='archive'){dirty.current=false;try{sessionStorage.removeItem(key)}catch{}window.location.replace(studioCabinetPath);return}
   if(receipt.card.revision!==draft.revision){compare(receipt.card);setConflict(true);setError('Работа осталась в портфолио. Проверьте свежую версию перед изменением.')}
   else setNotice('Работа осталась в портфолио.');
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Не удалось убрать работу.')}
  finally{saveLock.current=false;if(alive.current)setSaving(false)}
 }
 function finishConfirmation(current:StudioDraft,revision:string,message:string,detail?:OwnerWorkDetail){
   setUncertain(false);setConflict(false);compare(null);compareCanonical(null);setError('');
   if(detail)setMembership(detail.item.membership);
   setMode('edit');const clean={...current,pendingSave:undefined,requestKey:undefined,revision,...(detail?{workRevision:detail.item.revision,membership:detail.item.membership}:undefined)};draftRef.current=clean;setDraft(clean);
   if(current.blocks!==draft.blocks)remount(n=>n+1);
   dirty.current=false;try{sessionStorage.removeItem(key);if(legacyRecovery)sessionStorage.removeItem(legacyKey)}catch{/* optional */}
   const needsCanonicalUrl=new URL(window.location.href).searchParams.get('work')!==current.workId;
   if(!needsCanonicalUrl)setNotice(message);
   if(needsCanonicalUrl){
    const url=new URL(window.location.href);url.searchParams.set('work',current.workId);
    try{sessionStorage.setItem(draftKey(current.workId)+':confirmed',revision)}catch{}
    window.location.replace(url.href);
   }
 }
 function confirmed(next:StudioCabinetCard,current:StudioDraft){finishConfirmation(current,next.revision!,savedMessage(next));}
 function confirmedCanonical(next:OwnerWorkDetail,current:StudioDraft){finishConfirmation(current,next.revision,next.item.membership==='ARCHIVED'?'Сохранено в архиве студии.':savedMessage(card),next);}
 function releasePending(current:StudioDraft){
  const retained={...current,pendingSave:undefined};draftRef.current=retained;setDraft(retained);storeCopy(retained);setUncertain(false);
 }
 async function reconcile(current:StudioDraft,conflictMessage?:string){
  if(canonical){
   try{const fresh=await readCanonical(current,(current.pendingSave??mode)==='create');if(!alive.current)return;
    if(fresh.detail&&studioWorkMatchesDraft(fresh.detail.item.work,current)&&fresh.detail.item.membership===(current.membership??'LISTED')){confirmedCanonical(fresh.detail,current);return;}
    if(fresh.detail){if(fresh.detail.revision===current.revision&&fresh.detail.item.revision===current.workRevision){releasePending(current);setNotice('На сервере этой версии пока нет. Можно повторить сохранение.');return;}releasePending({...current,requestKey:undefined});compareCanonical(fresh);setConflict(true);setError('Работа или порядок портфолио изменились. Сравните актуальную версию.');return;}
    if(fresh.revision===current.revision){releasePending(current);setNotice('Работа ещё не создана. Можно повторить тот же запрос.');return;}
    releasePending({...current,requestKey:undefined});compareCanonical(fresh);setConflict(true);setError('Портфолио изменилось. Подтвердите сохранение работы.');return;
   }catch{/* Unknown is not proof of failure. Keep the exact pending request. */}
   if(alive.current)setError('Не удалось проверить сохранение. Текст остаётся в редакторе. Повторите проверку, когда появится связь.');return;
  }
  try{
   const response=await readFreshStudioCabinet<{items:StudioCabinetCard[]}>();
   if(!alive.current)return;
   const fresh=Array.isArray(response.items)?response.items.find(c=>verifiedStudioCabinet(c,card.id,true)):undefined;
   const state=studioSaveReceipt(fresh,card.id,current);
   if(fresh&&state==='confirmed'){confirmed(fresh,current);return}
   if(fresh&&state==='conflict'){releasePending(current);compare(fresh);setConflict(true);setError('Кабинет изменился. Сравните версии перед сохранением.');return}
   if(state==='unchanged'){releasePending(current);if(conflictMessage)setError(conflictMessage);else setNotice('На сервере этой версии пока нет. Можно повторить сохранение.');return}
  }catch{/* An unavailable read is not evidence that the write failed. */}
  if(alive.current)setError('Не удалось проверить сохранение. Текст остаётся в редакторе. Повторите проверку, когда появится связь.');
 }
 async function save(){
  if(conflict||archiveUnknown||saveLock.current||activeUpload.current||replaceLock.current)return;
  const current=syncStudioProjectLink(draftRef.current);
  setError('');setNotice('');
  if(current.pendingSave){
   saveLock.current=true;setSaving(true);
   try{await reconcile(current)}finally{saveLock.current=false;if(alive.current)setSaving(false)}
   return;
  }
  const document=writerPayload(current),problem=writerLengthProblem(document);
  if(!document.title||!document.blocks.length||problem||current.url&&!studioContact(current.url)||!current.url&&!document.blocks.some(b=>b.kind==='image')){
   setError(problem||(!document.title?'Напишите название работы.':!document.blocks.length?'Добавьте текст или фотографию.':current.url?'Проверьте ссылку на проект (HTTPS).':'Добавьте фотографию или ссылку на проект.'));return;
  }
  const attempt={...current,pendingSave:mode,...(canonical?{requestKey:current.requestKey??crypto.randomUUID(),membership:current.membership??'LISTED'}:undefined)};
  saveLock.current=true;setSaving(true);setUncertain(true);dirty.current=true;draftRef.current=attempt;setDraft(attempt);storeCopy(attempt);
  try{
   if(canonical){
    const next=parseOwnerWork(await apiPatch<unknown>(ownerPortfolioEndpoint(card.id)+'/'+encodeURIComponent(current.workId)+'/document',{revision:current.revision,mode,...(mode==='edit'?{workRevision:current.workRevision}:{}),requestKey:attempt.requestKey,title:document.title,url:current.url.trim()||undefined,blocks:document.blocks}),current.workId);
    if(!alive.current)return;if(next&&next.item.membership===(attempt.membership??'LISTED')&&studioWorkMatchesDraft(next.item.work,current))confirmedCanonical(next,current);else await reconcile(attempt);return;
   }
   const next=await apiPatch<StudioCabinetCard>('/studio-applications/me/cabinet/'+encodeURIComponent(card.id)+'/works/'+encodeURIComponent(current.workId)+'/document',
    {revision:current.revision,mode,title:document.title,url:current.url.trim()||undefined,blocks:document.blocks});
   if(!alive.current)return;
   if(studioSaveReceipt(next,card.id,current)==='confirmed')confirmed(next,current);
   else await reconcile(attempt);
  }catch(e){
   if(!alive.current)return;
   const status=(e as {status?:number}).status;
   if(status!==undefined&&status>=400&&status<500&&status!==408&&status!==409){releasePending(canonical?{...attempt,requestKey:undefined}:attempt);setError(e instanceof Error?e.message:'Сохранение отклонено. Текст остаётся в редакторе.')}
   else await reconcile(attempt,status===409&&e instanceof Error?e.message:undefined);
  }finally{saveLock.current=false;if(alive.current)setSaving(false)}
 }
 const photos=draft.blocks.filter((b):b is Photo=>b.kind==='image');
 const reading=previewing?writerPayload(syncStudioProjectLink(draft)):null;
 return <>{reading&&<main className="usd usd-studio-private-preview">
  <header><button type="button" className="u-text-link" onClick={resume}>← Вернуться к тексту</button>
   <h1 tabIndex={-1} ref={previewTitle}>Предпросмотр работы</h1></header>
  <StudioWorkArticle studioId={card.id} studioName={card.name} work={{title:reading.title||'Без названия',url:studioContact(draft.url),articleFormat:2,articleBlocks:reading.blocks}}
   previewPhoto={({id,alt,caption,hero})=><figure className={'usd-studio-work-figure'+(hero?' usd-studio-work-hero':'')}>
    <PhotoPreview studioId={card.id} photo={{id,caption:alt}}/>{caption&&<figcaption>{caption}</figcaption>}</figure>}/>
 </main>}
 <article className="usd-studio-manuscript" hidden={previewing}>
  <header ref={header}><Link className="u-back" to={studioCabinetPath} aria-label="Кабинет студии">Кабинет студии</Link>
  <button type="button" className="u-btn u-primary" disabled={saving||archiveUnknown||!!pending||replacing||conflict} onClick={()=>void save()}>{saving?'Сохраняем…':uncertain?'Проверить сохранение':canonical&&membership==='ARCHIVED'?'Сохранить в архиве':publicPortfolio(card)?(mode==='create'?'Опубликовать работу':'Сохранить на сайте'):'Сохранить работу'}</button></header>
  <section className="usd-studio-writing-column"><p className="usd-studio-byline">{card.name} · Портфолио</p>
  {uncertain&&!saving&&<div className="usd-studio-save-recovery">
   <p role={error?'alert':'status'}>{error||notice||'Проверьте, сохранилась ли работа на сайте.'}</p>
   {!canonical&&<button type="button" className="usd-studio-preview-toggle" onClick={()=>{releasePending(draftRef.current);setError('');setNotice('Можно продолжить писать. При сохранении проверим версию на сайте.')}}>Продолжить редактирование</button>}</div>}
  <textarea ref={titleField} rows={1} className="usd-studio-title" aria-label="Название работы" placeholder="Название работы" maxLength={100} disabled={locked} value={draft.title} onChange={e=>change({title:e.target.value.replace(/\r?\n/g,' ')})}/>
  <button className="usd-studio-preview-toggle" type="button" disabled={saving||archiveUnknown||!!pending||replacing}
   onPointerDown={e=>{if(e.button===0)e.preventDefault()}} onClick={e=>{const focused=document.activeElement;returnTarget.current=focused instanceof HTMLElement&&focused!==document.body?focused:e.currentTarget;showPreview()}}>Предпросмотр</button>
  <div hidden={previewing}><UnifiedArticleDocument key={documentKey} theme="dark" blocks={draft.blocks} readOnly={locked} stickyHeader={()=>header.current} onMount={value=>{engine.current=value}}
    onChange={blocks=>change({blocks})} renderPhoto={preview} onFiles={files} suspended={previewing}/></div>
  {pending&&<div role={pending.error?'alert':'status'}>{pending.error??'Загружаем фотографии…'}{!busy&&<>
   <button type="button" onClick={()=>void upload(pending)}>Повторить загрузку</button>
   <button type="button" onClick={()=>{engine.current?.cancelPhotos(pending.anchor);activeUpload.current=undefined;setPending(undefined)}}>Отменить вставку</button></>}</div>}
  <details className="usd-studio-writing-disclosure"><summary>Фотографии и ссылка на проект</summary>
   {photos.length>0&&<fieldset disabled={locked}><legend>Обложка работы</legend>
    {photos.map((p,i)=><div className="usd-studio-photo-settings" key={p.assetId}><label><input type="radio" name="studio-cover" checked={photos.some(x=>x.cover)?!!p.cover:i===0}
      onChange={()=>engine.current?.setCover(p.assetId)}/>{p.caption||'Фото '+(i+1)}</label>
     <label>Описание фото {i+1} для незрячих<input maxLength={180} value={p.alt} onChange={e=>modifyPhoto(p.assetId,{alt:e.target.value})}/></label>
     <label>Заменить фото {i+1}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!pending||replacing}
      onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void replacePhoto(p.assetId,file)}}/></label>
     <button type="button" disabled={replacing} className="u-text-link" onClick={()=>modifyPhoto(p.assetId,null)}>Убрать фото {i+1}</button></div>)}</fieldset>}
   <label>Ссылка на проект<input type="url" disabled={locked} value={draft.url} maxLength={500} onChange={e=>change({url:e.target.value})}/></label>
  </details>
  {canonical&&mode==='edit'&&<p className="usd-studio-byline">{membership==='ARCHIVED'?'Работа в архиве. Восстановить можно в кабинете.':'Работа в портфолио. Перенести в архив можно в кабинете.'}</p>}
  {!canonical&&mode==='edit'&&work?.articleFormat===2&&<details className="usd-studio-writing-disclosure"><summary>Публикация работы</summary>
   {archiveUnknown?<div className="usd-studio-save-recovery">
    <p role="alert">{error||'Проверяем, где работа.'}</p>
    <button className="usd-studio-preview-toggle" type="button" disabled={saving} onClick={()=>void withdraw()}>Проверить, где работа</button></div>:!archiveConfirm?<button className="usd-studio-preview-toggle" type="button" disabled={saving||dirty.current||!!pending||replacing||conflict} onClick={()=>askArchive(true)}>Убрать в архив</button>:
    <><p>Работа исчезнет из портфолио. Текст и фото останутся в архиве кабинета.</p>
    <button className="usd-studio-preview-toggle" type="button" disabled={saving||dirty.current||!!pending||replacing||conflict} onClick={()=>void withdraw()}>Подтвердить перенос в архив</button>
    <button className="usd-studio-preview-toggle" type="button" disabled={saving} onClick={()=>askArchive(false)}>Оставить в портфолио</button></>}</details>}
  {conflict&&<section aria-label="Сверка версий"><h3>{canonical?'Работа изменена':'Кабинет изменился'}</h3>
   {!(canonical?canonicalComparison:comparison)?<button type="button" disabled={checking} onClick={()=>void readFresh()}>Сравнить с текущей версией</button>:<>
    {freshWork?<><h4>Сейчас на сайте: {freshWork.title}</h4><ArticleBody articleFormat={freshWork.articleFormat} blocks={openWork(freshWork,(canonical?canonicalComparison?.revision:comparison?.revision)!).blocks} renderPhoto={p=><PhotoPreview studioId={card.id} photo={{id:p.assetId,caption:p.alt}}/>}/></>:<p>{comparison?.archivedWorks?.some(w=>w.id===draft.workId)?'Работа теперь в архиве. Ваш текст остался в черновике.':'Этой работы больше нет в портфолио.'}</p>}
    <button type="button" onClick={()=>resolveConflict(true)}>{freshWork?'Оставить мою версию для сохранения':canonical?'Подтвердить новую работу':'Подготовить как новую работу'}</button>
    {freshWork&&<button type="button" onClick={()=>resolveConflict(false)}>Отказаться от моих правок и открыть текущую</button>}</>}
   </section>}
  {storageFailed&&<p role="alert">Копия черновика недоступна на устройстве. Не закрывайте страницу до сохранения.</p>}
  {!uncertain&&!archiveUnknown&&error&&<p role="alert">{error}</p>}{!uncertain&&notice&&<p role="status">{notice}</p>}
  </section></article></>;
}
