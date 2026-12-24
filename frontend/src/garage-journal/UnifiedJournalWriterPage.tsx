import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,Eye,Moon,Save,Sun} from 'lucide-react';
import {apiGet,apiPost,apiPut,getPrivateMediaObjectUrl,releasePrivateMediaUrl,uploadGarageJournalPhoto} from '../api';
import {UnifiedArticleDocument} from './UnifiedArticleDocument';
import ArticleBody from './ArticleBody';
import JournalCoverPicker from './JournalCoverPicker';
import JournalWriterBack from './JournalWriterBack';
import {hasJournalText} from './journal-editing';
import {allowJournalWriterExit,useJournalWriterExit} from './journal-writer-exit';
import {journalCarPath,journalLink,journalMessage,type JournalEntry,type JournalPage} from './journal-api';
import {type mountDocument} from './document-engine/view';
import type {DocumentBlock} from './document-engine/model';
import {readUnifiedEditorRecovery,commitUnifiedEditorRecovery,clearUnifiedEditorRecovery,readLegacyEditorRecovery,type RecoveryPhoto,type UnifiedRecoverySnapshot} from './unified-editor-recovery';
import {readTabDraft,writeTabDraft,clearTabDraft,writerPayload,writerLengthProblem,writerPublicationProblem,sameJournalRevision,
 type JournalAuthorDraft,type JournalManuscript,type JournalRemoteVersion,type JournalPublishRequest,type JournalWriterIdentity,type JournalTabDraft} from './unified-journal-writer-model';
import './unified-journal-writer.css';

type Engine=ReturnType<typeof mountDocument>;
type Photo=Extract<DocumentBlock,{kind:'image'}>;
type PendingPhoto={id:string;file:File;asset?:Photo};
type Queue={anchor:string;photos:PendingPhoto[];galleryId?:string;recoveredAt?:number};
type Permission=JournalPage<JournalEntry>&{unifiedEditor?:boolean};
type Props={scope:JournalWriterIdentity;permission:Permission;offlineCapability?:boolean;onVerifyCapability?:()=>void;sessionExpired:boolean;close:(notice?:string)=>void};
type RecoveryChoice={manuscript:JournalManuscript;requestKey:string;version?:JournalRemoteVersion;article?:UnifiedRecoverySnapshot['article'];
 publication?:JournalPublishRequest;pending:RecoveryPhoto[];source:'tab'|'device'|'legacy'};
const endpoint=(base:string,id:string)=>base+'/entries/'+encodeURIComponent(id);
const documentEndpoint=(base:string,id:string)=>endpoint(base,id)+'/document';
const acceptsPhoto=(file:File)=>['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size>0&&file.size<=10*1024*1024;
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
function remoteVersion({id,draftRevision,legacyVersion}:JournalRemoteVersion){return {id,draftRevision,legacyVersion}}
function validateVersion(response:JournalRemoteVersion&{format:2},expectedId:string){
 if(response.format!==2||response.id!==expectedId||!Number.isSafeInteger(response.legacyVersion)||response.legacyVersion<1||
  !Number.isSafeInteger(response.draftRevision)||response.draftRevision<0)throw Error('Сервер не подтвердил версию статьи.');
 return remoteVersion(response);
}
function choiceFromTab(draft:JournalTabDraft):RecoveryChoice{
 return {manuscript:{title:draft.title,blocks:draft.blocks},requestKey:draft.requestKey,
  ...(draft.remote?{version:draft.remote}:{}),...(draft.pendingPublication?{publication:draft.pendingPublication}:{}),
  pending:draft.photos??[],source:'tab'};
}
function choiceFromDevice(snapshot:UnifiedRecoverySnapshot,source:'device'|'legacy'):RecoveryChoice{
 return {manuscript:{title:snapshot.title,blocks:snapshot.document.blocks},requestKey:snapshot.requestKey,
  ...(snapshot.article?{article:snapshot.article}:{}),pending:snapshot.pendingPhotos,source};
}
const blank=():JournalManuscript=>({title:'',blocks:[]});

export default function UnifiedJournalWriterPage({scope,permission,offlineCapability=false,onVerifyCapability,sessionExpired,close}:Props){
 const base=journalCarPath(scope.carId),localScope={...scope,entryId:scope.entryId||null};
 const [draft,setDraft]=useState(blank),[opened,setOpened]=useState(false),[revision,replace]=useState(0);
 const [loadError,setLoadError]=useState(''),[loadAttempt,reload]=useState(0);
 const [status,setStatus]=useState(''),[error,setError]=useState(''),[blocked,setBlocked]=useState(false);
 const [editingBlocked,setEditingBlocked]=useState(false),[comparison,setComparison]=useState<JournalAuthorDraft|null>(null);
 const [copy,setCopy]=useState<RecoveryChoice|null>(null),[preview,setPreview]=useState(false);
 const [theme,setTheme]=useState<'light'|'dark'>(()=>window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
 const [dirty,setDirty]=useState(false),[tabStored,setTabStored]=useState(false),[device,setDevice]=useState(false),[deviceStatus,setDeviceStatus]=useState('');
 const [saving,setSaving]=useState(false),[publishing,setPublishing]=useState(false),[published,setPublished]=useState(false),[changedSincePublication,setChangedSincePublication]=useState(true);
 const [uncertain,setUncertain]=useState(false),[uploading,setUploading]=useState(false),[photosLeft,setPhotosLeft]=useState(0);
 const [reselect,setReselect]=useState<RecoveryPhoto[]>([]);
 const live=useRef(false),current=useRef(draft),serial=useRef(0),savedSerial=useRef(0);
 const remote=useRef<JournalRemoteVersion|undefined>(undefined),requestKey=useRef<string>(crypto.randomUUID());
 const entryCreate=useRef<Promise<JournalRemoteVersion>|null>(null),writeLock=useRef(false),publication=useRef<JournalPublishRequest|undefined>(undefined);
 const enabled=useRef(!sessionExpired&&permission.canPrepareDraft===true),engine=useRef<Engine|null>(null);
 const queue=useRef<Queue|null>(null),replacing=useRef(false),reselection=useRef<RecoveryPhoto[]>([]),recoveryGap=useRef<number|undefined>(undefined);
 const deviceToken=useRef<string|null>(null),diskTask=useRef<Promise<unknown>>(Promise.resolve());
 const title=useRef<HTMLTextAreaElement>(null),header=useRef<HTMLElement>(null),resumePicker=useRef<HTMLInputElement>(null);
 const previewReturn=useRef<{y:number;focus:boolean}|null>(null);
 const recoveredDisk=useRef<RecoveryChoice|null>(null),seenBackup=useRef(false);
 enabled.current=!sessionExpired&&!offlineCapability&&permission.canPrepareDraft===true&&!editingBlocked;
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const guard=dirty&&(!tabStored||sessionExpired)||publishing;
 useJournalWriterExit(guard);

 const applyDocument=(next:JournalManuscript)=>{
  current.current=next;setDraft(next);replace(n=>n+1);
 };
 const restored=(pending:RecoveryPhoto[])=>{reselection.current=pending;setReselect(pending)};
 const pendingRows=()=>{
  const job=queue.current;
  const at=job&&engine.current?.photoGap(job.anchor);
  return [...reselection.current,...(job?job.photos.map(p=>({id:p.id,at:at??current.current.blocks.length,name:p.file.name,size:p.file.size,file:p.file})):[])];
 };
 const tab=()=>{
  const draft=current.current;
  const result=writeTabDraft(scope,{title:draft.title,blocks:draft.blocks,requestKey:requestKey.current,
   ...(remote.current?{remote:remote.current}:{}),...(publication.current?{pendingPublication:publication.current}:{}),
   photos:pendingRows().map(({file,...metadata})=>{void file;return metadata})});
  if(live.current)setTabStored(result);
  return result;
 };
 const changed=(next:JournalManuscript)=>{
  current.current=next;setDraft(next);serial.current++;setChangedSincePublication(true);setDirty(true);setStatus('');tab();
 };
 const readRemote=async(id:string)=>{
  const outcome=await apiGet<JournalAuthorDraft>(documentEndpoint(base,id));
  validateVersion(outcome,id);
  if(outcome.document?.format!==2||!Array.isArray(outcome.document.blocks)||typeof outcome.title!=='string')throw Error('Формат статьи не распознан.');
  return outcome;
 };
 useEffect(()=>{
  let active=true;
  const initialize=async()=>{
   setLoadError('');
   let browserDraft=readTabDraft(scope);
   const id=scope.entryId||browserDraft?.remote?.id;
   const disk=readUnifiedEditorRecovery(localScope);
   if(offlineCapability){
    if(browserDraft){
     requestKey.current=browserDraft.requestKey;remote.current=browserDraft.remote;
     applyDocument(browserDraft);restored(browserDraft.photos??[]);
     publication.current=browserDraft.pendingPublication;setUncertain(Boolean(publication.current));
     serial.current++;setDirty(true);setTabStored(true);setOpened(true);
     setStatus('Локальная копия открыта. Сохранение на сервере и публикация доступны после проверки доступа.');
    }
    const available=await disk;if(!active)return;
    if(available.status==='found'){
     deviceToken.current=available.revision;recoveredDisk.current=choiceFromDevice(available.snapshot,'device');
     if(!browserDraft){setOpened(true);setCopy(recoveredDisk.current)}
    }else if(!browserDraft)setLoadError('Нет доступной локальной копии. Подключитесь к интернету, чтобы открыть статью.');
    return;
   }
   try{
    const article=id?await readRemote(id):null;
    if(!active)return;
    if(opened&&serial.current>savedSerial.current){
     browserDraft={...current.current,requestKey:requestKey.current,...(remote.current?{remote:remote.current}:{}),
      ...(publication.current?{pendingPublication:publication.current}:{}),
      photos:pendingRows().map(({file,...metadata})=>{void file;return metadata})};
    }
    const start=article?{title:article.title,blocks:article.document.blocks}:blank();
    if(article){remote.current=remoteVersion(article);setPublished(article.published);setChangedSincePublication(article.hasDraft!==false)}
    applyDocument(start);setOpened(true);
    if(article?.conflict){setBlocked(true);setComparison(article)}
    if(browserDraft){
     if(!article&&!browserDraft.remote||article&&!article.conflict&&sameJournalRevision(browserDraft.remote,article)){
      requestKey.current=browserDraft.requestKey;applyDocument(browserDraft);restored(browserDraft.photos??[]);
      publication.current=browserDraft.pendingPublication;setUncertain(Boolean(publication.current));
      const changedSinceSave=!article||browserDraft.pendingPublication||browserDraft.photos?.length||
       JSON.stringify(writerPayload(browserDraft))!==JSON.stringify(writerPayload(start));
      if(changedSinceSave){
       serial.current++;setChangedSincePublication(true);setDirty(true);setStatus('Черновик восстановлен из этой вкладки.');
      }else if(article)setStatus('Черновик сохранён.');
      setTabStored(true);
     }else{
      // A publication response can be lost. Retry exactly the locked revision
      // and the same request key; the server decides whether it already committed.
      const prior=browserDraft.pendingPublication;
      if(article&&!article.conflict&&prior&&prior.id===article.id&&prior.draftRevision===article.draftRevision&&article.legacyVersion===prior.legacyVersion+1&&article.published){
       requestKey.current=browserDraft.requestKey;applyDocument(browserDraft);publication.current=prior;
       remote.current=remoteVersion(prior);setUncertain(true);setDirty(true);setTabStored(true);
      }else setCopy(choiceFromTab(browserDraft));
     }
    }
   }catch(e){
    if(!active)return;
    if(browserDraft&&statusOf(e)!==401&&statusOf(e)!==403&&statusOf(e)!==404){
     requestKey.current=browserDraft.requestKey;remote.current=browserDraft.remote;applyDocument(browserDraft);restored(browserDraft.photos??[]);
     publication.current=browserDraft.pendingPublication;setUncertain(Boolean(publication.current));serial.current++;setDirty(true);setTabStored(true);
     setOpened(true);setBlocked(true);setError('Серверная версия пока недоступна. Копия вкладки открыта; после подключения сравните версии.');
    }else setLoadError(journalMessage(e,'Не удалось открыть статью.'));
   }
   const local=await disk;
   if(!active)return;
   if(local.status==='found'){
    deviceToken.current=local.revision;
    recoveredDisk.current=choiceFromDevice(local.snapshot,'device');
    if(!browserDraft)setCopy(recoveredDisk.current);
   }else if(!browserDraft&&!seenBackup.current){
    const legacy=readLegacyEditorRecovery(localScope);
    if(legacy.status==='found')setCopy(choiceFromDevice(legacy.snapshot,'legacy'));
   }
   seenBackup.current=true;
  };
  void initialize();
  return()=>{active=false};
  // This effect represents opening the article, not editing or looking at a preview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[loadAttempt,scope.accountId,scope.carId,scope.entryId,offlineCapability]);
 useLayoutEffect(()=>{
  const el=title.current;if(!el)return;el.style.height='auto';el.style.height=el.scrollHeight+'px';
 },[draft.title,preview,revision,opened]);

 useEffect(()=>{
  if(!dirty||!device||!enabled.current)return;
  const timer=window.setTimeout(()=>{
   const expectedContent=serial.current;
   diskTask.current=diskTask.current.then(async()=>{
    if(!live.current||!enabled.current)return;
    const value=current.current;
    const snapshot:UnifiedRecoverySnapshot={title:value.title,requestKey:requestKey.current,
     document:{format:2,blocks:value.blocks},pendingPhotos:pendingRows(),
     ...(remote.current?{article:{id:remote.current.id,version:remote.current.legacyVersion}}:{})};
    if(recoveredDisk.current){
     setDeviceStatus('Сначала сравните с существующей копией. Её не перезаписали.');
     return;
    }
    const result=await commitUnifiedEditorRecovery(localScope,deviceToken.current,snapshot);
    if(!live.current)return;
    if(result.status==='committed'){deviceToken.current=result.revision;if(expectedContent===serial.current)setDeviceStatus('Копия сохранена на устройстве.')}
    else setDeviceStatus(result.status==='conflict'?'Копия изменена в другой вкладке. Её не перезаписали.':'Не удалось сохранить копию на устройстве.');
   });
  },500);
  return()=>window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[device,draft,dirty,photosLeft,reselect,sessionExpired,editingBlocked]);

 const ensureEntry=async(value:JournalManuscript)=>{
  if(remote.current)return remote.current;
  if(entryCreate.current)return entryCreate.current;
  const key=requestKey.current;
  const promise=(async()=>{
   const r=await apiPost<JournalEntry>(base+'/entries',{requestKey:key,title:value.title.trim().slice(0,120)||'Без заголовка',body:''});
   if(!live.current||!enabled.current)throw Error('Редактор закрыт. Ваша копия не изменена.');
   if(r.status!=='DRAFT'||r.version!==1)throw Error('Этот черновик уже изменён. Сравните с серверной версией.');
   const doc=await readRemote(r.id);
   if(!live.current||!enabled.current)throw Error('Редактор закрыт. Ваша копия не изменена.');
   if(doc.conflict||doc.draftRevision!==0||doc.legacyVersion!==1)throw Error('Этот черновик уже изменён. Сравните с серверной версией.');
   remote.current=remoteVersion(doc);tab();return remote.current;
  })();
  entryCreate.current=promise;
  try{return await promise}finally{if(entryCreate.current===promise)entryCreate.current=null}
 };
 const persist=async(value:JournalManuscript,at:number)=>{
  const data=writerPayload(value);
  const issue=writerLengthProblem(data);if(issue)throw Error(issue);
  const before=await ensureEntry(value);
  if(!live.current||!enabled.current)throw Error('Сохранение остановлено.');
  const result=await apiPut<JournalRemoteVersion&{format:2}>(documentEndpoint(base,before.id),{format:2,...data,draftRevision:before.draftRevision,legacyVersion:before.legacyVersion});
  const after=validateVersion(result,before.id);
  if(after.legacyVersion!==before.legacyVersion||after.draftRevision!==before.draftRevision+1)throw Error('Сервер не подтвердил сохранение новой версии.');
  if(live.current){
   remote.current=after;savedSerial.current=at;
   tab();
   if(at===serial.current&&!queue.current&&!reselection.current.length)setDirty(false);
  }
  return after;
 };
 const showError=(e:unknown,fallback:string)=>{
  if(!live.current)return;
  if(statusOf(e)===409){setBlocked(true);if(remote.current)void readRemote(remote.current.id).then(result=>{if(live.current)setComparison(result)}).catch(()=>{})}
  if(statusOf(e)===403||statusOf(e)===404){setBlocked(true);setEditingBlocked(true)}
  setError(journalMessage(e,fallback));
 };
 const save=async(manual:boolean)=>{
  if(writeLock.current||!enabled.current||blocked||publication.current)return;
  const data=current.current,at=serial.current;
  if(!manual&&(!hasJournalText(data.title)&&!data.blocks.length||at===savedSerial.current))return;
  writeLock.current=true;setSaving(true);setError('');
  try{
   await persist(data,at);
   if(live.current&&at===serial.current)setStatus(queue.current||reselection.current.length?'Текст сохранён. Остались незагруженные фото.':'Черновик сохранён.');
  }catch(e){if(live.current)setBlocked(true);showError(e,'Не удалось сохранить черновик.')}
  finally{writeLock.current=false;if(live.current)setSaving(false)}
 };
 useEffect(()=>{
  if(!opened||!dirty||blocked||saving||publishing||uncertain||sessionExpired||writerLengthProblem(writerPayload(draft)))return;
  const timer=window.setTimeout(()=>void save(false),1100);
  return()=>window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[opened,draft,dirty,blocked,saving,publishing,uncertain,sessionExpired]);
 const publish=async()=>{
  if(writeLock.current||!enabled.current||queue.current||replacing.current||reselection.current.length||
   !publication.current&&(blocked||published&&!changedSincePublication))return;
  const data=writerPayload(current.current);
  const issue=writerLengthProblem(data)||writerPublicationProblem(data,permission.canSubmit===true,permission.canPublishPhotos===true);
  if(issue&&!publication.current){setError(issue);return}
  writeLock.current=true;setPublishing(true);setError('');
  try{
   let intent=publication.current;
   if(!intent){
    const next=await persist(current.current,serial.current);
    if(!live.current||!enabled.current)return;
    intent={...next,requestKey:crypto.randomUUID()};publication.current=intent;tab();
   }
   const result=await apiPut<JournalRemoteVersion&{format:2;published:true}>(endpoint(base,intent.id)+'/publication',
    {format:2,draftRevision:intent.draftRevision,legacyVersion:intent.legacyVersion,requestKey:intent.requestKey});
   const after=validateVersion(result,intent.id);
   if(!result.published||after.legacyVersion!==intent.legacyVersion+1||after.draftRevision!==intent.draftRevision)throw Error('Публикация ещё не подтверждена сервером.');
   if(!live.current)return;
   publication.current=undefined;remote.current=after;setPublished(true);setChangedSincePublication(false);setUncertain(false);setBlocked(false);
   tab();setDirty(false);setStatus('Статья опубликована.');
  }catch(e){
   if(!live.current)return;
   const code=statusOf(e),intent=publication.current;
   if(intent&&(code===undefined||code>=500)){setUncertain(true);setDirty(true);tab();setError('Подтверждение публикации не получено. Повторите запрос: он не создаст вторую публикацию.')}
   else{publication.current=undefined;setUncertain(false);tab();showError(e,'Не удалось опубликовать статью.')}
  }finally{writeLock.current=false;if(live.current)setPublishing(false)}
 };

 const sendPhotos=async()=>{
  const batch=queue.current;
  if(!batch||!enabled.current||uploading||publication.current)return;
  setUploading(true);setError('');
  try{
   const entry=await ensureEntry(current.current);
   const galleryId=batch.galleryId;
   for(const p of batch.photos){
    if(!live.current||!enabled.current||queue.current!==batch)return;
    if(!p.asset){
     const assetId=await uploadGarageJournalPhoto(entry.id,p.file);
     p.asset={kind:'image',assetId,alt:'',caption:'',...(galleryId?{galleryId}:{})};
    }
    if(live.current)setPhotosLeft(batch.photos.filter(p=>!p.asset).length);
   }
   if(!live.current||!enabled.current||queue.current!==batch)return;
   const editor=engine.current;
   if(!editor||editor.photoGap(batch.anchor)===null)throw Error('Место вставки удалено. Выберите новое место для этих фото.');
   queue.current=null;
   if(!editor?.insertPhotos(batch.anchor,batch.photos.map(p=>p.asset!))){queue.current=batch;throw Error('Не удалось вставить фото.')}
   if(batch.recoveredAt!==undefined){
    const from=batch.recoveredAt;
    restored(reselection.current.map(photo=>photo.at>=from?{...photo,at:photo.at+batch.photos.length}:photo));
   }
   setPhotosLeft(0);setStatus(batch.photos.length===1?'Фото добавлено.':'Фотографии добавлены.');tab();
  }catch(e){showError(e,'Не удалось загрузить фото. Повторите попытку.')}
  finally{if(live.current)setUploading(false)}
 };
 const queuePhotos=(files:File[],anchor:string)=>{
  if(queue.current||replacing.current||!enabled.current||publication.current||reselection.current.length&&recoveryGap.current===undefined){
   engine.current?.cancelPhotos(anchor);setError('Сначала завершите текущую загрузку.');return;
  }
  if(files.some(file=>!acceptsPhoto(file))){engine.current?.cancelPhotos(anchor);setError('Подойдут JPG, PNG и WebP, до 10 МБ на фото.');return}
  if(current.current.blocks.filter(b=>b.kind==='image').length+files.length+reselection.current.length>8){
   engine.current?.cancelPhotos(anchor);setError('В статье может быть не больше 8 фотографий.');return;
  }
  queue.current={anchor,photos:files.map(file=>({id:crypto.randomUUID(),file})),...(files.length>1?{galleryId:crypto.randomUUID()}:{}),
   ...(recoveryGap.current!==undefined?{recoveredAt:recoveryGap.current}:{})};
  setPhotosLeft(files.length);setDirty(true);tab();void sendPhotos();
 };
 const resumePhotos=(files:File[])=>{
  const batch=reselection.current;
  if(!batch.length||queue.current||!enabled.current)return;
  const first=batch[0],available=[...files],ordered:File[]=[];
  for(const slot of batch){
   if(slot.at!==first.at)break;
   if(slot.file){ordered.push(slot.file);continue}
   const index=available.findIndex(f=>f.name===slot.name&&(slot.size===null||f.size===slot.size));
   if(index<0)break;
   ordered.push(...available.splice(index,1));
  }
  if(!ordered.length){setError('Выберите тот же файл: '+first.name);return}
  if(ordered.some(f=>!acceptsPhoto(f))){setError('Подойдут JPG, PNG и WebP, до 10 МБ на фото.');return}
  if(files.length>1&&ordered.some((file,index)=>ordered.slice(index+1).some(other=>other.name===file.name&&other.size===file.size))){
   setError('У нескольких фото совпадает имя и размер. Выберите их по одному в порядке статьи.');return;
  }
  recoveryGap.current=first.at;
  restored(batch.slice(ordered.length));
  if(!engine.current?.startPhotos(ordered,Math.min(first.at,current.current.blocks.length)))restored(batch);
  recoveryGap.current=undefined;
  tab();
 };
 const cancelUpload=()=>{
  const job=queue.current;
  if(job)engine.current?.cancelPhotos(job.anchor);
  queue.current=null;setUploading(false);setPhotosLeft(0);setError('');tab();
 };
 const renderPhoto=(photo:Photo)=>{
  const container=document.createElement('div'),image=document.createElement('img'),label=document.createElement('span');
  container.className='journal-rich-photo';image.alt=photo.alt;image.decoding='async';image.loading='lazy';image.hidden=true;
  label.textContent='Фото загружается…';container.append(image,label);
  let mounted=true,url='';const button=document.createElement('button');button.textContent='Повторить';button.type='button';button.hidden=true;container.append(button);
  const load=()=>{button.hidden=true;label.hidden=false;label.textContent='Фото загружается…';
   void getPrivateMediaObjectUrl('SITE_ASSET',photo.assetId).then(src=>{
    if(!mounted){releasePrivateMediaUrl(src);return}
    if(url)releasePrivateMediaUrl(url);url=src;image.src=src;image.hidden=false;label.hidden=true;
   }).catch(()=>{if(mounted){label.textContent='Фото недоступно.';button.hidden=false}})};
  button.onclick=load;
  if(enabled.current)load();else label.textContent='Фото появится после подключения.';
  const options=document.createElement('details'),summary=document.createElement('summary');
  options.className='journal-rich-photo-menu';summary.textContent='Настройки фото';options.append(summary);
  const text=document.createElement('label'),alt=document.createElement('input');
  text.textContent='Описание для тех, кто не видит фото';alt.type='text';alt.maxLength=180;alt.value=photo.alt;text.append(alt);options.append(text);
  const photoPosition=(editor:Engine)=>{
   let match=-1;editor.view.state.doc.forEach((node,offset)=>{if(node.type.name==='photo'&&node.attrs.assetId===photo.assetId)match=offset});
   return match;
  };
  const replacePicker=document.createElement('input');replacePicker.type='file';replacePicker.setAttribute('aria-label','Выбрать новое фото');replacePicker.accept='image/jpeg,image/png,image/webp';replacePicker.hidden=true;
  const replaceButton=document.createElement('button');replaceButton.type='button';replaceButton.textContent='Заменить фото';replaceButton.onclick=()=>replacePicker.click();
  replacePicker.onchange=()=>{
   const file=replacePicker.files?.[0];replacePicker.value='';
   if(!file||!enabled.current||replacing.current||queue.current||writeLock.current||publication.current)return;
   if(!acceptsPhoto(file)){setError('Подойдут JPG, PNG и WebP, до 10 МБ на фото.');return}
   replacing.current=true;setUploading(true);setPhotosLeft(1);setError('');
   void (async()=>{
    try{
     const entry=await ensureEntry(current.current);
     if(!live.current||!enabled.current)return;
     const assetId=await uploadGarageJournalPhoto(entry.id,file);
     if(!live.current||!enabled.current||!engine.current||engine.current.view.isDestroyed)return;
     const editor=engine.current,position=photoPosition(editor),tr=editor.view.state.tr;
     if(position<0)throw Error('Это фото уже удалено из статьи.');
     const old=tr.doc.nodeAt(position);
     if(!old)throw Error('Это фото уже удалено из статьи.');
     editor.view.dispatch(tr.setNodeMarkup(position,undefined,{...old.attrs,assetId}));setStatus('Фото заменено.');
    }catch(e){showError(e,'Не удалось заменить фото. Старое осталось в статье.')}
    finally{replacing.current=false;if(live.current){setPhotosLeft(0);setUploading(false)}}
   })();
  };
  options.append(replaceButton,replacePicker);
  const move=(direction:-1|1)=>{
   const editor=engine.current;
   if(!editor||!editor.view.editable||editor.view.isDestroyed)return;
   const tr=editor.view.state.tr,position=photoPosition(editor);
   if(position<0)return;
   const at=tr.doc.resolve(position),index=at.index(0);
   if(direction<0?index<1:index>=tr.doc.childCount-1)return;
   const first=tr.doc.maybeChild(direction<0?index-1:index),second=tr.doc.maybeChild(direction<0?index:index+1);
   if(!first||!second)return;
   const start=direction<0?position-first.nodeSize:position;
   editor.view.dispatch(tr.replaceWith(start,start+first.nodeSize+second.nodeSize,[second,first]));editor.view.focus();
  };
  for(const [label,direction] of [['Выше',-1],['Ниже',1]] as const){
   const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=()=>move(direction);options.append(button);
  }
  const update=(remove:boolean)=>{
   const editor=engine.current;
   if(!editor||!editor.view.editable||editor.view.isDestroyed)return;
   const match=photoPosition(editor);
   if(match<0)return;
   const tr=editor.view.state.tr,node=tr.doc.nodeAt(match);
   if(!node)return;
   if(remove)tr.delete(match,match+node.nodeSize);
   else tr.setNodeMarkup(match,undefined,{...node.attrs,alt:alt.value.trim()});
   editor.view.dispatch(tr);editor.view.focus();
  };
  for(const [text,remove] of [['Сохранить описание',false],['Удалить фото',true]] as const){
   const action=document.createElement('button');action.type='button';action.textContent=text;action.onclick=()=>update(remove);options.append(action);
  }
  container.append(options);
  return {element:container,dispose:()=>{mounted=false;if(url)releasePrivateMediaUrl(url)}};
 };
 const restoreCopy=()=>{
  if(!copy)return;
  if(!offlineCapability&&(copy.version&&!sameJournalRevision(copy.version,remote.current)||copy.article&&copy.article.id!==remote.current?.id)) {
   setError('Копия относится к другой версии. Её можно открыть для сравнения и скопировать текст.');return;
  }
  // An old snapshot without the v2 draft revision is shown first. This
  // explicit button is the only way it may become the manuscript.
  if(offlineCapability&&copy.article&&copy.article.id!==remote.current?.id){
   setError('Для этой копии пока неизвестна последняя серверная версия. Скопируйте нужные фрагменты или восстановите соединение.');return;
  }
  requestKey.current=copy.requestKey;publication.current=copy.publication;setUncertain(Boolean(copy.publication));
  restored(copy.pending);applyDocument(copy.manuscript);setCopy(null);changed(copy.manuscript);
  if(copy.source==='device'){recoveredDisk.current=null;setDevice(true)}
  setStatus('Локальная копия открыта.');
 };
 const compare=async()=>{
  const id=remote.current?.id;
  if(!id){setBlocked(false);void save(true);return}
  try{
   const found=await readRemote(id);if(!live.current)return;
   if(found.conflict||!sameJournalRevision(found,remote.current)){setComparison(found);return}
   setBlocked(false);setError('');
  }catch(e){showError(e,'Серверная версия пока недоступна.')}
 };
 const switchDevice=async(keep:boolean)=>{
  setDevice(keep);setDeviceStatus('');
  if(!keep){
   await diskTask.current;
   const token=deviceToken.current;
   if(!token||recoveredDisk.current)return;
   const result=await clearUnifiedEditorRecovery(localScope,token);
   if(!live.current)return;
   if(result.status==='cleared'||result.status==='missing'){deviceToken.current=null;setDeviceStatus('Копия с этого устройства удалена.')}
   else setDeviceStatus('Не удалось удалить копию с устройства. Возможно, она обновлена в другой вкладке.');
  }
 };
 const togglePreview=()=>{
  if(!preview){
   previewReturn.current={y:window.scrollY,focus:!!engine.current?.view.hasFocus()};
   engine.current?.saveSelection();setPreview(true);
  }else setPreview(false);
 };
 useLayoutEffect(()=>{
  if(preview){window.scrollTo({top:0,behavior:'instant'});return}
  const back=previewReturn.current;
  if(!back)return;previewReturn.current=null;
  engine.current?.restoreSelection(back.focus);
  window.scrollTo({top:back.y,behavior:'instant'});
 },[preview]);
 const headerBar=<header className="journal-writer-header" ref={header}>
  <JournalWriterBack close={()=>{if(allowJournalWriterExit()){if(!dirty&&!queue.current)clearTabDraft(scope);close()}}} disabled={publishing}/>
  <h1 className="journal-writer-brand">Бортжурнал</h1>
  {opened&&!loadError&&<div className="journal-writer-actions">
   <button type="button" className="secondary-button journal-writer-plain" onClick={()=>setTheme(t=>t==='light'?'dark':'light')} aria-label={theme==='light'?'Тёмная тема':'Светлая тема'}>{theme==='light'?<Moon size={16}/>:<Sun size={16}/>}</button>
   <button type="button" className="secondary-button journal-writer-plain" aria-label="Предпросмотр" aria-pressed={preview} onPointerDown={event=>{if(engine.current?.view.hasFocus())event.preventDefault()}} onClick={togglePreview}><Eye size={18}/></button>
   <button type="button" className={'secondary-button journal-writer-plain'+(!offlineCapability&&!blocked?' journal-rich-save':'')}
    aria-label={offlineCapability?'Проверить связь':blocked?'Сравнить':'Сохранить'}
    disabled={saving||publishing||sessionExpired||editingBlocked||uncertain&&!offlineCapability}
    onClick={()=>offlineCapability?onVerifyCapability?.():void (blocked?compare():save(true))}>
    {offlineCapability?'Проверить связь':blocked?'Сравнить':<><Save size={17} aria-hidden/><span>Сохранить</span></>}
   </button>
   {!offlineCapability&&(!blocked||uncertain)&&<button type="button" className="primary-button" disabled={saving||publishing||sessionExpired||editingBlocked||offlineCapability||Boolean(queue.current)||uploading||reselect.length>0||blocked&&!uncertain||!uncertain&&(published&&!changedSincePublication||!permission.canSubmit||Boolean(writerLengthProblem(writerPayload(draft))||writerPublicationProblem(writerPayload(draft),true,Boolean(permission.canPublishPhotos))))}
    onClick={()=>void publish()}>{uncertain?'Проверить публикацию':published?'Обновить статью':'Опубликовать'}</button>}
  </div>}
 </header>;
 const validation=opened&&writerLengthProblem(writerPayload(draft));
 if(!opened||loadError)return <>{headerBar}{loadError?<section className="journal-writer-state" role="alert">
  <h2>Не удалось открыть статью</h2><p>{loadError}</p><button className="secondary-button" type="button" onClick={()=>offlineCapability?onVerifyCapability?.():reload(v=>v+1)}>Повторить</button>
 </section>:<p className="journal-writer-state" role="status">Открываем редактор…</p>}</>;
 return <div className="journal-writing-surface journal-rich-writer" data-writer-theme={theme}>
  {headerBar}
  {sessionExpired&&<p role="alert">Сеанс закончился. Сохраните локальную копию прежде, чем выйти.</p>}
  {copy&&<details className="journal-rich-recovery" open><summary>Найдена локальная копия</summary><p>{copy.manuscript.title||'Без заголовка'}</p>
   <ArticleBody blocks={copy.manuscript.blocks.filter(b=>b.kind!=='image')} articleFormat={2} headingLevel={2}/>
   <button type="button" className="secondary-button" onClick={restoreCopy} disabled={publishing||blocked}>Продолжить с этой копией</button>
   <button type="button" className="secondary-button" onClick={()=>setCopy(null)}>Закрыть сравнение</button>
  </details>}
  {comparison&&<details className="journal-rich-recovery" open><summary>Версия на сервере</summary>
   <p>{comparison.current?.title??comparison.title}</p>
   <ArticleBody blocks={(comparison.current?.document.blocks??comparison.document.blocks).filter(b=>b.kind!=='image')} articleFormat={2} headingLevel={2}/>
   <p>Ваш текст не перезаписан. Скопируйте нужные фрагменты перед тем, как загружать серверную версию.</p>
   {!comparison.conflict&&<button type="button" className="secondary-button" onClick={()=>{
    if(!window.confirm('Открыть серверную версию вместо текста в редакторе?'))return;
    if(queue.current)cancelUpload();restored([]);clearTabDraft(scope);setTabStored(false);setDirty(false);setUncertain(false);publication.current=undefined;
    remote.current=remoteVersion(comparison);applyDocument({title:comparison.title,blocks:comparison.document.blocks});
    setPublished(comparison.published);setChangedSincePublication(comparison.hasDraft!==false);setBlocked(false);setComparison(null);setError('');
   }}>Открыть серверную версию</button>}
  </details>}
  <div hidden={preview}>
   <label className="journal-writer-only-label" htmlFor="journal-rich-title">Заголовок статьи</label>
   <textarea id="journal-rich-title" ref={title} className="journal-rich-title" rows={1} placeholder="Заголовок" value={draft.title}
    readOnly={sessionExpired||editingBlocked||publishing||uncertain} onChange={event=>changed({...current.current,title:event.currentTarget.value.replace(/\n/g,' ')})}/>
   <JournalCoverPicker blocks={draft.blocks} offline={offlineCapability} disabled={sessionExpired||editingBlocked||publishing||uncertain}
    onChange={id=>{engine.current?.setCover(id)}}/>
   <UnifiedArticleDocument key={revision} blocks={draft.blocks} readOnly={sessionExpired||editingBlocked||publishing||uncertain} suspended={preview}
    theme={theme} stickyHeader={()=>header.current} onMount={value=>{engine.current=value}}
    onChange={blocks=>changed({...current.current,blocks})} renderPhoto={renderPhoto} onFiles={offlineCapability?undefined:queuePhotos}/>
  </div>
  {preview&&<article className="journal-rich-preview"><h2>{draft.title||'Без заголовка'}</h2><ArticleBody articleFormat={2} blocks={writerPayload(draft).blocks} privatePreview headingLevel={2} renderPhoto={offlineCapability?()=> <p>Фото появится после подключения.</p>:undefined}/></article>}
  <footer className="journal-writer-foot">
   {error&&<p role="alert">{error}</p>}
   {validation&&<p>{validation}</p>}
   <p role="status">{publishing?'Отправляем статью…':saving?'Сохраняем черновик…':uploading?'Загружаем фото. Осталось: '+photosLeft:status||
    (dirty?(tabStored?'Копия сохранена в этой вкладке.':'Есть несохранённые изменения.'):'')}</p>
   {queue.current&&!uploading&&<div className="journal-rich-photo-commands">
    <button type="button" className="secondary-button" onClick={()=>void sendPhotos()} disabled={!enabled.current}>Повторить загрузку</button>
    <button type="button" className="secondary-button" onClick={cancelUpload}>Отменить загрузку</button>
   </div>}
   {reselect.length>0&&<div className="journal-rich-photo-commands"><p>Осталось добавить: {reselect[0].name}.</p>
    <button type="button" className="secondary-button" disabled={uploading||Boolean(queue.current)||!enabled.current}
     onClick={()=>reselect[0].file?resumePhotos([]):resumePicker.current?.click()}>{reselect[0].file?'Восстановить фото':'Выбрать файл'}</button>
    <button type="button" className="secondary-button" disabled={uploading} onClick={()=>{restored(reselect.slice(1));tab()}}>Пропустить фото</button>
    <input ref={resumePicker} aria-label="Выбрать недостающие фото" multiple type="file" accept="image/jpeg,image/png,image/webp" hidden
     onChange={e=>{resumePhotos([...(e.currentTarget.files??[])]);e.currentTarget.value=''}}/>
   </div>}
   {published&&remote.current&&<a href={journalLink(scope.carId,remote.current.id)} className="u-text-link">Открыть опубликованную статью <ArrowUpRight size={14} aria-hidden/></a>}
   <details><summary>Черновик и доступ</summary>
    <label className="garage-journal-consent"><input type="checkbox" checked={device} disabled={sessionExpired||offlineCapability} onChange={event=>void switchDevice(event.currentTarget.checked)}/> Хранить копию на этом устройстве</label>
    {deviceStatus&&<p role="status">{deviceStatus}</p>}
    {recoveredDisk.current&&!copy&&<button type="button" className="secondary-button" onClick={()=>setCopy(recoveredDisk.current)}>Посмотреть копию с устройства</button>}
    {writerPublicationProblem(writerPayload(draft),permission.canSubmit===true,permission.canPublishPhotos===true)&&
     <p>{writerPublicationProblem(writerPayload(draft),permission.canSubmit===true,permission.canPublishPhotos===true)}</p>}
   </details>
  </footer>
 </div>;
}
