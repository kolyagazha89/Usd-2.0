import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {COMPOSER_PHOTO_AFTER,COMPOSER_PHOTO_BEFORE} from './composer-caret';
import {apiGet,apiPatch,apiPost,readMountedJournalCapabilities,uploadGarageJournalPhoto} from '../api';
import {journalCarPath,journalDate,journalLink,journalMessage,journalStatus,type JournalEntry,type JournalPage,type JournalWriterSeed,useJournalPage} from './journal-api';
import JournalWriterBack from './JournalWriterBack';
import JournalEditor,{type EditorDocument} from './JournalEditor';
import ArticleBody from './ArticleBody';
import './garage-journal.css';
import {journalContentError,insertArticlePhoto,journalEditorBlocks,journalLengthError} from './journal-editing';
import {PageSkeleton} from '../ui/PageSkeleton';
import {allowJournalWriterExit,useJournalWriterExit} from './journal-writer-exit';
import {clearJournalRecovery,journalRecoveryKey,readJournalRecovery,writeJournalRecoveryDetail} from './journal-recovery';

type Editor=EditorDocument&{entry?:JournalEntry;requestKey:string;recoveryId:string;editRevision:string;dirty?:boolean;keepOnDevice?:boolean};
type QueuedPhoto={name:string;size?:number;file?:File};
type JournalScope={carId:string;accountId?:string;noticeFromWriter?:string}
 & ({writer:{entryId:string;close:(message?:string)=>void;seed?:JournalWriterSeed;verifiedPermission?:JournalPage<JournalEntry>;sessionExpired?:boolean};openEditor?:never;page?:never;changePage?:never}
   |{writer?:never;openEditor:(entryId:string,seed:JournalWriterSeed)=>void;page?:number;changePage?:(page:number)=>void});
type Lookup={id:string;article?:JournalEntry;problem?:'unavailable'|'session'|'network'};
export default function MemberGarageJournal(props:JournalScope){
 // Remount the whole editor before state or an effect can see a different owner or car.
 return <MemberGarageJournalScope key={JSON.stringify([props.accountId,props.carId,props.writer?.entryId??null])} {...props}/>;
}
function MemberGarageJournalScope({carId,accountId,openEditor,writer,page=0,changePage,noticeFromWriter}:JournalScope){
 const base=journalCarPath(carId);
 const {data,error,refresh}=useJournalPage<JournalEntry>(base+'/mine?page='+page,{keepOnFailure:true,paused:writer?.sessionExpired,initialData:writer?.verifiedPermission??(writer?.seed?{...writer.seed.capabilities,items:[],hasMore:false}:undefined)});
 const recoveryKey=journalRecoveryKey(accountId,carId);
 const readRecovery=()=>readJournalRecovery(recoveryKey,writer);
 const [recovery,setRecovery]=useState(readRecovery);
 const [editor,setEditor]=useState<Editor|null>(null);
 const currentRevision=useRef<string|undefined>(undefined);currentRevision.current=editor?.editRevision;
 const [permission,setPermission]=useState<{
  data?:JournalWriterSeed['capabilities'];denial?:'disabled'|'session'|'access';pending?:boolean;
 }>(()=>writer?.seed?{pending:true}:{});
 const [permissionRetry,setPermissionRetry]=useState(0);
 const verifySeed=Boolean(writer?.seed);
 useEffect(()=>{
  if(writer?.sessionExpired||!verifySeed&&!permissionRetry)return;
  let live=true;
  readMountedJournalCapabilities<JournalPage<JournalEntry>>(base)
   .then(({enabled,canPrepareDraft,canSubmit,canPublishPhotos})=>{if(live)setPermission(enabled?
    {data:{enabled,canPrepareDraft,canSubmit,canPublishPhotos}}:{denial:'disabled'})})
   .catch(e=>{if(live)setPermission(e?.status===401?{denial:'session'}:e?.status===403||e?.status===404?{denial:'access'}:{})});
  return()=>{live=false};
 },[base,verifySeed,permissionRetry,writer?.sessionExpired]);
 const denial=writer?.sessionExpired?'session':permission.denial;
 const uploadDenied=useRef(false);
 useLayoutEffect(()=>{uploadDenied.current=Boolean(denial)},[denial]);
 const [showTextCopy,setShowTextCopy]=useState(false);
 // Pending file contents always remain in memory. Only the text and references
 // to completed uploads enter an account/car-scoped recovery snapshot.
 const [remaining,setRemaining]=useState<QueuedPhoto[]>([]);
 const restoredFiles=useRef<HTMLInputElement>(null);
 const photoPosition=useRef(0);
 const [reselect,setReselect]=useState(false),[confirmDiscard,setConfirmDiscard]=useState(false);
 const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[notice,setNotice]=useState(noticeFromWriter??''),[failure,setFailure]=useState('');
 const writeLock=useRef(false),uploadLock=useRef(false),mounted=useRef(false),autoRestoreUsed=useRef(false);
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const [savedCopy,setSavedCopy]=useState<false|'tab'|'device'>(false);
 const needsExitGuard=Boolean(writer&&editor?.dirty&&!savedCopy);
 useJournalWriterExit(needsExitGuard);
 const closeWriter=()=>{if(!uploadLock.current&&allowJournalWriterExit())writer?.close()};
 const pendingRecovery=recovery?.snapshot;
 const previousArticle=pendingRecovery?.article;
 const [verification,setVerification]=useState<Lookup|null>(null);
 const [verifyAttempt,setVerifyAttempt]=useState(0),[showBackup,setShowBackup]=useState(false);
 const lookupId=writer?.entryId||previousArticle?.id;
 const canCheck=data?.enabled===true&&!editor&&!writer?.sessionExpired;
 useEffect(()=>{
  if(!lookupId||!canCheck)return;
  let live=true;
  apiGet<JournalEntry>(base+'/mine/'+encodeURIComponent(lookupId))
   .then(article=>{if(live)setVerification({id:lookupId,article})})
   .catch(error=>{if(live)setVerification({id:lookupId,problem:error?.status===401?'session':error?.status===404||error?.status===403?'unavailable':'network'})});
  return()=>{live=false};
 },[base,lookupId,canCheck,verifyAttempt,pendingRecovery?.recoveryId]);
 const verified=verification?.id===lookupId?verification:null;
 const currentArticle=verified?.article;
 useEffect(()=>{
  if(!writer||!data?.enabled||editor||pendingRecovery||(lookupId&&!currentArticle))return;
  setEditor({
   entry:currentArticle,title:currentArticle?.title??'',blocks:currentArticle?journalEditorBlocks(currentArticle):[{kind:'paragraph',text:''}],
   requestKey:crypto.randomUUID(),recoveryId:crypto.randomUUID(),editRevision:crypto.randomUUID(),
  });
 },[writer,data?.enabled,editor,pendingRecovery,lookupId,currentArticle]);
 const recoveryConflict=Boolean(previousArticle&&currentArticle&&currentArticle.version!==previousArticle.version);
 const canRestore=!previousArticle||currentArticle?.id===previousArticle.id&&currentArticle.version===previousArticle.version;
 const discardRecovery=()=>{
  if(pendingRecovery)clearJournalRecovery(recoveryKey,pendingRecovery.recoveryId,{editRevision:pendingRecovery.editRevision,savedAt:pendingRecovery.savedAt});
  setRecovery(readRecovery());setVerification(null);setShowBackup(false);setConfirmDiscard(false);
 };
 const launch=(entryId='',restore=false)=>{
  if(!data?.enabled)return;
  const {enabled,canPrepareDraft,canSubmit,canPublishPhotos,unifiedEditor}=data;
  openEditor?.(entryId,{capabilities:{enabled,canPrepareDraft,canSubmit,canPublishPhotos,unifiedEditor},restore});
 };
 const restore=()=>{
  if(!pendingRecovery||!data?.enabled||!canRestore)return;
  if(!writer){launch(previousArticle?.id,true);return}
  const {requestKey,title,blocks,reselectPhotos,recoveryId}=pendingRecovery;
  const gap=pendingRecovery.pendingPhotoGap;
  photoPosition.current=gap?.at??blocks.length;
  setRemaining(gap?.names.map((name,i)=>({name,size:gap.sizes?.[i]??undefined}))??[]);
  setReselect(reselectPhotos&&!gap);setEditor({title,blocks,
   recoveryId,requestKey,editRevision:crypto.randomUUID(),entry:previousArticle?currentArticle:undefined,dirty:true,keepOnDevice:recovery?.keepOnDevice});
  setFailure('');setShowBackup(false);setConfirmDiscard(false);
  setNotice(gap?'Черновик восстановлен. Выберите недостающие фото в отмеченном месте.':reselectPhotos?'Черновик восстановлен. Незагруженные фото выберите заново.':'Черновик восстановлен.');
 };
 useEffect(()=>{
  if(!writer?.seed?.restore||editor||!pendingRecovery||!canRestore||autoRestoreUsed.current)return;
  autoRestoreUsed.current=true;restore();
 },[Boolean(writer?.seed?.restore),editor,pendingRecovery,canRestore]);
 useLayoutEffect(()=>{
  if(!recoveryKey||!editor?.dirty)return;
  setSavedCopy(writeJournalRecoveryDetail(recoveryKey,{
   recoveryId:editor.recoveryId,requestKey:editor.requestKey,editRevision:editor.editRevision,title:editor.title,blocks:editor.blocks,article:editor.entry?{id:editor.entry.id,version:editor.entry.version}:undefined,
   pendingPhotoGap:remaining.length?{at:photoPosition.current,names:remaining.map(p=>p.name),sizes:remaining.map(p=>p.size??null)}:undefined,
   reselectPhotos:reselect||remaining.length>0,savedAt:Date.now(),origin:writer&&!writer.entryId?'new':pendingRecovery?.origin,
  },Boolean(editor.keepOnDevice)));
 },[recoveryKey,editor,remaining,busy,reselect]);
 const run=async(action:()=>Promise<string>,reloadList=true)=>{
  if(writeLock.current||uploadLock.current)return;writeLock.current=true;setBusy(true);setFailure('');setNotice('');
  try{setNotice(await action());if(reloadList)refresh()}
  catch(e){setFailure(journalMessage(e,'Не удалось сохранить статью. Повторите попытку.'))}
  finally{writeLock.current=false;setBusy(false)}
 };
 const action=(entry:JournalEntry,type:'PUBLISH'|'WITHDRAW')=>apiPatch<JournalEntry>(base+'/entries/'+encodeURIComponent(entry.id),
  {action:type,version:entry.version});
 const ensureDraft=async(draft:Editor)=>{
  if(draft.entry)return draft.entry;
  const entry=await apiPost<JournalEntry>(base+'/entries',{
   requestKey:draft.requestKey,title:draft.title.trim()||'Без заголовка',
   body:(permission.data??data)?.canPrepareDraft?'':'Черновик статьи', // Compatible with a previous API during rollout.
  });
  // A retried create may return an article already changed in another tab.
  if(entry.status!=='DRAFT'||entry.version!==1)throw new Error('Статья изменилась на сервере. Локальная копия сохранена.');
  return entry;
 };
 const save=(publish:boolean,checkpoint=false)=>{
  if(!editor||denial||(publish&&permission.pending)||reselect||remaining.length&&(!checkpoint||editor.entry?.status==='PUBLISHED')||journalLengthError(editor.blocks))return;
  void run(async()=>{
   const blocks=editor.blocks.flatMap((block):typeof editor.blocks=>{
    if(block.kind==='image')return [block];
    if(block.kind==='list'){
     const items=block.items.map(row=>row.trim()).filter(Boolean);return items.length?[{...block,items}]:[];
    }
    if(block.kind==='link')return block.text.trim()||block.href.trim()?[{...block,text:block.text.trim(),href:block.href.trim()}]:[];
    return block.text.trim()?[block]:[];
   });
   if(editor.title.trim().length>120)throw new Error('Сократите заголовок до 120 символов.');
   const issue=journalContentError(blocks);
   if((publish||editor.entry?.status==='PUBLISHED')&&issue)throw new Error(issue);
   const draft=await ensureDraft(editor);
   setEditor({...editor,entry:draft});
   const saved=await apiPatch<JournalEntry>(base+'/entries/'+encodeURIComponent(draft.id),
    {action:'EDIT',version:draft.version,title:editor.title,blocks});
   setEditor({...editor,entry:saved});
   if(checkpoint)return 'Текст и загруженные фото сохранены в черновике. Остальные фото можно загрузить здесь.';
   const result=publish&&saved.status!=='PUBLISHED'?await action(saved,'PUBLISH'):saved;
   const message=result.status==='PUBLISHED'?(draft.status==='PUBLISHED'?'Изменения опубликованы.':'Статья опубликована.'):'Черновик сохранён.';
   // A late response from an old route must not erase a copy resumed after Back.
   if(mounted.current&&currentRevision.current===editor.editRevision){
    clearJournalRecovery(recoveryKey,editor.recoveryId,{editRevision:editor.editRevision});
    setEditor({...editor,entry:result,dirty:false});writer?.close(message);
   }
   return message;
  },checkpoint);
 };
 const uploadQueue=(queue:QueuedPhoto[],position:number,preparedDocument?:EditorDocument)=>{
  if(!editor||denial||!queue[0]?.file||uploadLock.current||writeLock.current)return;
  const source={...editor,title:preparedDocument?.title??editor.title,blocks:preparedDocument?.blocks??editor.blocks,editRevision:crypto.randomUUID()};
  const available=Math.min(8-source.blocks.filter(block=>block.kind==='image').length,40-source.blocks.length);
  if(queue.length>available){setFailure('В статье помещается до 8 фотографий и 40 блоков.');return}
  // The pending gap reserves capacity while the editor is typing. Do not lock text or
  // carry the pre-upload manuscript across awaits: every resolved photo joins the live draft.
  uploadLock.current=true;setUploading(true);setFailure('');setNotice('');
  photoPosition.current=position;setReselect(false);setRemaining(queue);
  setEditor({...source,dirty:true});
  const stopped=()=>new Error('Загрузка остановлена. Незагруженные фото остались в черновике.');
  void (async()=>{
   try{
    const draft=await ensureDraft(source);
    if(!mounted.current)return;
    if(uploadDenied.current)throw stopped();
    setEditor(current=>current?.requestKey===source.requestKey?{...current,entry:draft}:current);
    for(let index=0;index<queue.length;index++){
     if(!mounted.current)return;
     if(uploadDenied.current)throw stopped();
     const file=queue[index].file;
     if(!file)break; // A re-selected prefix can be restored in several visits.
     const assetId=await uploadGarageJournalPhoto(draft.id,file);
     if(!mounted.current)return;
     if(uploadDenied.current)throw stopped();
     const at=photoPosition.current++;
     const editRevision=crypto.randomUUID();
     const caretCanvas=window.document.activeElement?.closest('[data-writing-caret]');
     caretCanvas?.dispatchEvent(new CustomEvent(COMPOSER_PHOTO_BEFORE,{detail:at}));
     // Commit the new block and its new gap together before another input event
     // can produce an edit from older props. Synchronous commits occur only at
     // a completed network request, never while handling typing.
     flushSync(()=>{
      setEditor(current=>current?.requestKey===source.requestKey?{
       ...current,entry:draft,editRevision,dirty:true,blocks:insertArticlePhoto(current.blocks,at,{kind:'image',assetId,caption:'',
        alt:'Фото к статье «'+(current.title.trim().slice(0,120)||'Бортжурнал')+'»'}),
      }:current);
      setRemaining(queue.slice(index+1));
     });
     caretCanvas?.dispatchEvent(new CustomEvent(COMPOSER_PHOTO_AFTER,{detail:at}));
    }
    setNotice(queue.length===1?'Фото добавлено.':'Выбранные фотографии добавлены.');
   }catch(error){if(mounted.current)setFailure(journalMessage(error,'Не удалось загрузить фото. Повторите попытку.'))}
   finally{uploadLock.current=false;if(mounted.current)setUploading(false)}
  })();
 };
 const photos=(files:File[],position:number,preparedDocument?:EditorDocument)=>
  uploadQueue(files.map(file=>({name:file.name,size:file.size,file})),position,preparedDocument);
 const selectMissing=(files:File[])=>{
  if(!files.length||!remaining.length||uploadLock.current||writeLock.current||denial)return;
  // Match by filename, not picker order. Never shift a different picture into a reserved slot.
  const next=remaining.map(photo=>({...photo}));
  for(const file of files){
   const matches=next.filter(photo=>!photo.file&&photo.name===file.name&&(photo.size===undefined||photo.size===file.size));
   if(matches.length>1&&files.length>1){setFailure('У нескольких фото совпадают имя и размер. Выберите по одному в порядке статьи: '+file.name+'.');return}
   const slot=matches[0];
   if(!slot){setFailure('Этот файл не входит в незавершённую загрузку. Нужен '+remaining.find(p=>!p.file)?.name+'.');return}
   slot.file=file;
  }
  if(!next[0].file){setFailure('Сначала выберите '+next[0].name+'. Можно сразу выбрать все недостающие фото.');return}
  uploadQueue(next,photoPosition.current);
 };
 const listStatus=(error as {status?:number}|null)?.status;
 const updateVerification=()=>{setVerification(null);setVerifyAttempt(n=>n+1)};
 const writerBack=writer&&<header className="journal-writer-header"><JournalWriterBack close={closeWriter}/><h1 className="journal-writer-brand">Бортжурнал</h1></header>;
 const problem=verified?.problem??(error?(listStatus===401?'session':listStatus===403||listStatus===404?'unavailable':'network'):null);
 if(writer&&(!data||!data.enabled||!editor&&!pendingRecovery&&problem)){
  if(!data&&!problem)return <>{writerBack}<PageSkeleton layout="document" label="Открываем редактор" tone="dark"/></>;
  return <>{writerBack}<section className="journal-writer-state" role="alert"><h2>{problem==='session'?'Войдите, чтобы продолжить':problem==='network'?'Не удалось открыть редактор':'Статья недоступна'}</h2>
   <p>{problem==='session'?'Сеанс закончился. Войдите снова, чтобы вернуться к статье.':problem==='network'?'Проверьте соединение и попробуйте ещё раз.':'Бортжурнал отключён или у вас нет доступа к этой записи.'}</p>
   {problem==='network'&&<button type="button" className="secondary-button" onClick={()=>{if(!data)refresh();else updateVerification()}}>Повторить</button>}
   {problem==='session'&&<a className="secondary-button" href={'/login?next='+encodeURIComponent(location.pathname+location.search)}>Войти</a>}
  </section></>;
 }
 if(!data&&!error)return null;
 if(!data&&error)return <section className="participant-section garage-journal"><h2>Бортжурнал</h2><p role="alert">Не удалось загрузить записи.</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;
 const capabilities=permission.data??data;
 const photosAllowed=capabilities.canPublishPhotos!==false;
 const stories=data.items.filter(entry=>!(entry.id===lookupId&&entry.status==='DRAFT'&&entry.version===previousArticle?.version&&!recoveryConflict));
 const localPhotos=pendingRecovery?.blocks.filter(block=>block.kind==='image').length??0;
 return <section className={writer?'garage-journal journal-writing-surface':'participant-section garage-journal'} aria-label="Бортжурнал" aria-busy={busy}>
  {!writer&&<header className="garage-journal-heading"><h2>Бортжурнал</h2>
   {!recovery&&<button type="button" className="primary-button" disabled={busy} onClick={()=>launch()}>Новая статья</button>}</header>}
  {writer&&!editor&&writerBack}
  {writer&&!editor&&!pendingRecovery&&<PageSkeleton layout="document" label="Загружаем статью" tone="dark"/>}
  {notice&&(!writer||!editor)&&<p role="status">{notice}</p>}
  {!editor&&pendingRecovery&&<div className="garage-journal-recovery">
   <small>Есть несохранённый черновик</small>
   <h3>{pendingRecovery.title||'Без заголовка'}</h3>
   <p role="status">{recoveryConflict?'Статья изменилась на сервере. Локальная копия с фото и подписями сохранена. Мы не будем заменять более свежую версию.'
    :verified?.problem==='unavailable'?'Статья недоступна. Локальная копия с фото и подписями сохранена.'
    :verified?.problem==='network'||verified?.problem==='session'?'Не удалось проверить версию статьи. Локальная копия не изменилась.'
    :canRestore?<>{recovery.keepOnDevice?'Копия на этом устройстве':'Копия только в этой вкладке'}{localPhotos>0?' · '+localPhotos+' фото':''}.{pendingRecovery.reselectPhotos?' Незагруженные фото выберите заново.':''}</>:'Проверяем версию статьи…'}</p>
   {confirmDiscard?<div role="group" aria-label="Удаление локальной копии">
    <p>Удалить несохранённые изменения? Статья на сервере не изменится.</p>
    <div className="garage-journal-actions">
     <button type="button" className="secondary-button" onClick={()=>setConfirmDiscard(false)}>Отмена</button>
     <button type="button" className="secondary-button" onClick={discardRecovery}>Удалить копию</button>
    </div>
   </div>:<div className="garage-journal-actions">
    {canRestore&&<button type="button" className="primary-button" onClick={restore}>Восстановить черновик</button>}
    {verified?.problem&&<button type="button" className="secondary-button" onClick={updateVerification}>Проверить ещё раз</button>}
    {!canRestore&&<button type="button" className="secondary-button" aria-expanded={showBackup} onClick={()=>setShowBackup(value=>!value)}>{showBackup?'Скрыть локальную копию':'Посмотреть локальную копию'}</button>}
    <button type="button" className="secondary-button" onClick={()=>setConfirmDiscard(true)}>Удалить локальную копию</button>
   </div>}
   {showBackup&&<div className="garage-editor-preview"><h3>{pendingRecovery.title||'Без заголовка'}</h3><ArticleBody blocks={pendingRecovery.blocks} privatePreview/></div>}
  </div>}
  {Boolean(error)&&<p role="alert" className="garage-journal-warning">Не удалось обновить список статей. <button type="button" className="secondary-button" onClick={refresh}>Повторить</button></p>}
  {!writer&&failure&&!editor&&<p role="alert" className="garage-journal-warning">{failure} <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>Обновить список</button></p>}

  {needsExitGuard&&<p role="status">Браузер не разрешил восстановление. Сохраните черновик перед выходом.</p>}
  {denial&&editor&&<p role="status" className="garage-journal-warning">
   {denial==='session'?'Сеанс закончился. Текст остался в редакторе.':
    denial==='disabled'?'Бортжурнал отключён. Текст остался в редакторе.':'Доступ к статье изменился. Текст остался в редакторе.'}
   {' '}Сохранение и публикация недоступны. {denial==='session'?
    <><button type="button" className="secondary-button" aria-expanded={showTextCopy} onClick={()=>setShowTextCopy(value=>!value)}>{showTextCopy?'Скрыть копию':'Показать текст для копирования'}</button>
      <a className="secondary-button" href={'/login?next='+encodeURIComponent(window.location.pathname+window.location.search)} target="_blank" rel="noopener">Войти в новой вкладке</a></>:
    <button type="button" className="secondary-button" onClick={()=>setPermissionRetry(n=>n+1)}>Проверить ещё раз</button>}
  </p>}
  {showTextCopy&&denial==='session'&&editor&&<textarea className="journal-writer-copy" aria-label="Текст для копирования" readOnly
   value={[editor.title,...editor.blocks.map(block=>block.kind==='image'?block.caption:block.kind==='list'?block.items.join('\n'):block.kind==='link'?[block.text,block.href].join(' '):block.text)].join('\n\n')}
   onFocus={event=>event.currentTarget.select()}/>}
  {writer&&editor&&<JournalEditor key={editor.requestKey} document={editor} change={d=>{
   if(writeLock.current)return;
   const editRevision=crypto.randomUUID();
   setEditor(current=>current?.requestKey===editor.requestKey?{...current,title:d.title,blocks:d.blocks,editRevision,dirty:true}:current);
  }} addPhotos={photos}
   photosAllowed={photosAllowed} skipMissing={reselect?()=>{setReselect(false);setNotice('')}:undefined}
   editorError={failure} pending={remaining.length?{at:photoPosition.current,count:remaining.length,nextName:remaining[0]?.name,retryLabel:remaining[0]?.file?undefined:'Выбрать фото заново',
    retry:()=>{if(uploadLock.current||writeLock.current||denial)return;if(remaining[0]?.file)uploadQueue(remaining,photoPosition.current);else restoredFiles.current?.click()},
    skip:()=>{if(uploadLock.current||writeLock.current)return;setFailure('');setRemaining(remaining.slice(1))},shift:at=>{photoPosition.current=at}}:undefined}
   save={()=>save(false)} saveCheckpoint={()=>save(false,true)} publish={()=>save(true)} close={closeWriter} busy={busy} uploading={uploading} published={editor.entry?.status==='PUBLISHED'} canPublish={Boolean(capabilities.canSubmit)} canSend={!denial} sessionExpired={Boolean(writer.sessionExpired)} checkingPublication={Boolean(permission.pending)}/>}
  {writer&&editor&&remaining.some(photo=>!photo.file)&&<input hidden ref={restoredFiles} type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="Выбрать файлы для восстановления"
   onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';selectMissing(files)}}/>}
  {writer&&editor&&<footer className="journal-writer-foot">
   {notice&&<p role="status">{notice}</p>}
   {editor.dirty&&savedCopy&&<p className="journal-writer-status" role="status">{savedCopy==='device'?'Копия черновика на этом устройстве':'Копия черновика в этой вкладке'}</p>}
   <details><summary>О черновике и редакторе</summary>
    {recoveryKey&&<label className="garage-journal-consent"><input type="checkbox" checked={Boolean(editor.keepOnDevice)} disabled={busy}
     onChange={event=>{
      const keepOnDevice=event.target.checked,editRevision=crypto.randomUUID();
      setEditor(current=>current?.requestKey===editor.requestKey?{...current,keepOnDevice,editRevision,dirty:true}:current);
     }}/>Хранить копию 7 дней на этом устройстве</label>}
    <p>Фото можно вставить из буфера или перетащить в текст. До 8 фото по 10 МБ.</p>
    <p>С клавиатуры: Enter начинает абзац, Alt+I открывает инструменты, Esc возвращает к тексту.</p>
   </details>
  </footer>}
  {!writer&&editor&&recoveryKey&&<label className="garage-journal-consent">
   <input type="checkbox" checked={Boolean(editor.keepOnDevice)} disabled={busy} onChange={event=>{
      const keepOnDevice=event.target.checked,editRevision=crypto.randomUUID();
      setEditor(current=>current?.requestKey===editor.requestKey?{...current,keepOnDevice,editRevision,dirty:true}:current);
     }}/>
   Хранить копию 7 дней на этом устройстве</label>}
  {!capabilities.canSubmit&&!denial&&<p className="garage-journal-warning">Сейчас доступны черновики. Чтобы публиковать, откройте профиль и автомобиль.</p>}
  {!writer&&!data.items.length&&!pendingRecovery&&<p>Статей пока нет. Начните с того, что собрали или поменяли в машине.</p>}
  {!writer&&<>
  {stories.length>0&&<ul className="garage-journal-list">{stories.map(entry=>{
   const blocks=journalEditorBlocks(entry);
   const ready=!journalContentError(blocks)&&(photosAllowed||!blocks.some(block=>block.kind==='image'));
   return <li key={entry.id}>
   <small>{journalStatus[entry.status]} · {journalDate(entry.updatedAt)}</small><h3>{entry.title}</h3>
   {entry.body&&blocks.length>0&&<p className="garage-article-excerpt">{entry.body}</p>}
   {entry.reviewReason&&<p className="garage-journal-warning">Снято администратором: {entry.reviewReason}</p>}
   <div className="garage-journal-actions">
    <button type="button" className="secondary-button" disabled={busy||Boolean(recovery)} onClick={()=>launch(entry.id)}>Редактировать</button>
    {entry.status!=='PUBLISHED'&&data.canSubmit&&ready&&!pendingRecovery&&!entry.reviewReason&&<button type="button" className="primary-button" disabled={busy}
     onClick={()=>void run(async()=>{await action(entry,'PUBLISH');return 'Статья опубликована.'})}>Опубликовать</button>}
    {entry.status==='PUBLISHED'&&<>
     <a className="secondary-button" href={journalLink(carId,entry.id)}>Открыть статью</a>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>void run(async()=>{await action(entry,'WITHDRAW');return 'Статья скрыта.'})}>Снять с публикации</button>
    </>}
   </div>
  </li>})}</ul>}
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" disabled={!page||busy} className="secondary-button" onClick={()=>changePage?.(page-1)}>Назад</button>
   <button type="button" disabled={!data.hasMore||busy} className="secondary-button" onClick={()=>changePage?.(page+1)}>Дальше</button>
  </nav>}
  </>}
 </section>;
}
