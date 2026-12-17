import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {apiGet,apiPatch,apiPost,uploadGarageJournalPhoto} from '../api';
import {journalCarPath,journalDate,journalLink,journalMessage,journalStatus,type JournalEntry,useJournalPage} from './journal-api';
import JournalEditor,{type EditorDocument} from './JournalEditor';
import ArticleBody from './ArticleBody';
import './garage-journal.css';
import {journalContentError,insertArticlePhoto,journalEditorBlocks} from './journal-editing';
import {clearJournalRecovery,journalRecoveryKey,readJournalRecovery,writeJournalRecovery} from './journal-recovery';

type Editor=EditorDocument&{entry?:JournalEntry;requestKey:string;recoveryId:string;dirty?:boolean;keepOnDevice?:boolean};
type JournalScope={carId:string;accountId?:string};
export default function MemberGarageJournal(props:JournalScope){
 // Remount the whole editor before state or an effect can see a different owner or car.
 return <MemberGarageJournalScope key={JSON.stringify([props.accountId,props.carId])} {...props}/>;
}
function MemberGarageJournalScope({carId,accountId}:JournalScope){
 const base=journalCarPath(carId);
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<JournalEntry>(base+'/mine?page='+page,{keepOnFailure:true});
 const recoveryKey=journalRecoveryKey(accountId,carId);
 const [recovery,setRecovery]=useState(()=>readJournalRecovery(recoveryKey));
 const [editor,setEditor]=useState<Editor|null>(null);
 // Pending file contents always remain in memory. Only the text and references
 // to completed uploads enter an account/car-scoped recovery snapshot.
 const [remaining,setRemaining]=useState<File[]>([]);
 const photoPosition=useRef(0);
 const [reselect,setReselect]=useState(false),[confirmDiscard,setConfirmDiscard]=useState(false);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');
 const [storageFailed,setStorageFailed]=useState(false);
 const pendingRecovery=recovery?.snapshot;
 const previousArticle=pendingRecovery?.article;
 const [verification,setVerification]=useState<{article?:JournalEntry;problem?:'unavailable'|'network'}|null>(null);
 const [verifyAttempt,setVerifyAttempt]=useState(0),[showBackup,setShowBackup]=useState(false);
 const lookupId=previousArticle?.id;
 const canCheck=data?.enabled===true&&!editor;
 useEffect(()=>{
  if(!lookupId||!canCheck)return;
  let live=true;
  apiGet<JournalEntry>(base+'/mine/'+encodeURIComponent(lookupId))
   .then(article=>{if(live)setVerification({article})})
   .catch(error=>{if(live)setVerification({problem:error?.status===404?'unavailable':'network'})});
  return()=>{live=false};
 },[base,lookupId,canCheck,verifyAttempt,pendingRecovery?.recoveryId]);
 const currentArticle=verification?.article;
 const recoveryConflict=Boolean(previousArticle&&currentArticle&&currentArticle.version!==previousArticle.version);
 const canRestore=!previousArticle||currentArticle?.id===previousArticle.id&&currentArticle.version===previousArticle.version;
 const discardRecovery=()=>{
  if(pendingRecovery)clearJournalRecovery(recoveryKey,pendingRecovery.recoveryId);
  setRecovery(readJournalRecovery(recoveryKey));setVerification(null);setShowBackup(false);setConfirmDiscard(false);
 };
 const restore=()=>{
  if(!pendingRecovery||!data?.enabled||!canRestore)return;
  const {requestKey,title,blocks,reselectPhotos,recoveryId}=pendingRecovery;
  setReselect(reselectPhotos);setEditor({title,blocks,
   recoveryId,requestKey,entry:previousArticle?currentArticle:undefined,dirty:true,keepOnDevice:recovery?.keepOnDevice});
  setFailure('');setShowBackup(false);setConfirmDiscard(false);
  setNotice(reselectPhotos?'Черновик восстановлен. Незагруженные фото выберите заново.':'Черновик восстановлен.');
 };
 useLayoutEffect(()=>{
  if(!recoveryKey||!editor?.dirty)return;
  setStorageFailed(!writeJournalRecovery(recoveryKey,{
   recoveryId:editor.recoveryId,requestKey:editor.requestKey,title:editor.title,blocks:editor.blocks,article:editor.entry?{id:editor.entry.id,version:editor.entry.version}:undefined,
   reselectPhotos:reselect||remaining.length>0,savedAt:Date.now(),
  },Boolean(editor.keepOnDevice)));
 },[recoveryKey,editor,remaining.length,busy,reselect]);
 const run=async(action:()=>Promise<string>,reloadList=true)=>{
  if(busy)return;setBusy(true);setFailure('');setNotice('');
  try{setNotice(await action());if(reloadList)refresh()}
  catch(e){setFailure(journalMessage(e,'Не удалось сохранить статью. Повторите попытку.'))}
  finally{setBusy(false)}
 };
 const action=(entry:JournalEntry,type:'PUBLISH'|'WITHDRAW')=>apiPatch<JournalEntry>(base+'/entries/'+encodeURIComponent(entry.id),
  {action:type,version:entry.version});
 const ensureDraft=async(draft:Editor)=>{
  if(draft.entry)return draft.entry;
  const entry=await apiPost<JournalEntry>(base+'/entries',{
   requestKey:draft.requestKey,title:draft.title.trim()||'Без заголовка',
   body:data?.canPrepareDraft?'':'Черновик статьи', // Compatible with a previous API during rollout.
  });
  // A retried create may return an article already changed in another tab.
  if(entry.status!=='DRAFT'||entry.version!==1)throw new Error('Статья изменилась на сервере. Локальная копия сохранена.');
  return entry;
 };
 const save=(publish:boolean,checkpoint=false)=>{
  if(!editor||reselect||remaining.length&&(!checkpoint||editor.entry?.status==='PUBLISHED'))return;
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
   clearJournalRecovery(recoveryKey,editor.recoveryId);setRecovery(readJournalRecovery(recoveryKey));setVerification(null);setEditor(null);setPage(0);setReselect(false);
   return result.status==='PUBLISHED'?(draft.status==='PUBLISHED'?'Изменения опубликованы.':'Статья опубликована.'):'Черновик сохранён.';
  });
 };
 const photos=(files:File[],position:number,preparedDocument?:EditorDocument)=>{
  if(!editor||!files.length||busy)return;
  const source={...editor,...preparedDocument};
  void run(async()=>{
   const available=Math.min(8-source.blocks.filter(block=>block.kind==='image').length,40-source.blocks.length);
   if(files.length>available)throw new Error('В статье помещается до 8 фотографий и 40 блоков.');
   let blocks=[...source.blocks];
   photoPosition.current=position;setReselect(true);
   setEditor({...source,dirty:true});
   let draft=editor.entry;
   let uploaded=0;
   try{
    draft=await ensureDraft(editor);
    for(const file of files){
     const assetId=await uploadGarageJournalPhoto(draft.id,file);
     blocks=insertArticlePhoto(blocks,photoPosition.current,{kind:'image',assetId,caption:'',alt:'Фото к статье «'+(editor.title.trim().slice(0,120)||'Бортжурнал')+'»'});
     photoPosition.current++;
     uploaded++;
     setEditor({...source,entry:draft,blocks,dirty:true});
    }
   }finally{
    setReselect(false);
    setEditor({...source,entry:draft,blocks,dirty:true});
    setRemaining(files.slice(uploaded));
   }
   return files.length===1?'Фото добавлено.':'Фотографии добавлены.';
  },false);
 };
 if(!data&&!error)return null;
 if(!data&&error)return <section className="participant-section garage-journal"><h2>Бортжурнал</h2><p role="alert">Не удалось загрузить записи.</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;
 const photosAllowed=data.canPublishPhotos!==false;
 const stories=data.items.filter(entry=>!(entry.id===lookupId&&entry.status==='DRAFT'&&entry.version===previousArticle?.version&&!recoveryConflict));
 const localPhotos=pendingRecovery?.blocks.filter(block=>block.kind==='image').length??0;
 return <section className="participant-section garage-journal" aria-label="Бортжурнал" aria-busy={busy}>
  {!editor&&<header className="garage-journal-heading"><h2>Бортжурнал</h2>
   {!recovery&&<button type="button" className="primary-button" disabled={busy} onClick={()=>{setEditor({title:'',blocks:[{kind:'paragraph',text:''}],requestKey:crypto.randomUUID(),recoveryId:crypto.randomUUID()});setFailure('');setNotice('')}}>Новая статья</button>}</header>}
  {notice&&<p role="status">{notice}</p>}
  {!editor&&pendingRecovery&&<div className="garage-journal-recovery">
   <small>Есть несохранённый черновик</small>
   <h3>{pendingRecovery.title||'Без заголовка'}</h3>
   <p role="status">{recoveryConflict?'Статья изменилась на сервере. Локальная копия с фото и подписями сохранена. Мы не будем заменять более свежую версию.'
    :verification?.problem==='unavailable'?'Статья недоступна. Локальная копия с фото и подписями сохранена.'
    :verification?.problem==='network'?'Не удалось проверить версию статьи. Локальная копия не изменилась.'
    :canRestore?<>{recovery.keepOnDevice?'Копия на этом устройстве':'Копия только в этой вкладке'}{localPhotos>0?' · '+localPhotos+' фото':''}.{pendingRecovery.reselectPhotos?' Незагруженные фото выберите заново.':''}</>:'Проверяем версию статьи…'}</p>
   {confirmDiscard?<div role="group" aria-label="Удаление локальной копии">
    <p>Удалить несохранённые изменения? Статья на сервере не изменится.</p>
    <div className="garage-journal-actions">
     <button type="button" className="secondary-button" onClick={()=>setConfirmDiscard(false)}>Отмена</button>
     <button type="button" className="secondary-button" onClick={discardRecovery}>Удалить копию</button>
    </div>
   </div>:<div className="garage-journal-actions">
    {canRestore&&<button type="button" className="primary-button" onClick={restore}>Восстановить черновик</button>}
    {verification?.problem&&<button type="button" className="secondary-button" onClick={()=>{setVerification(null);setVerifyAttempt(n=>n+1)}}>Проверить ещё раз</button>}
    {!canRestore&&<button type="button" className="secondary-button" aria-expanded={showBackup} onClick={()=>setShowBackup(value=>!value)}>{showBackup?'Скрыть локальную копию':'Посмотреть локальную копию'}</button>}
    <button type="button" className="secondary-button" onClick={()=>setConfirmDiscard(true)}>Удалить локальную копию</button>
   </div>}
   {showBackup&&<div className="garage-editor-preview"><h3>{pendingRecovery.title||'Без заголовка'}</h3><ArticleBody blocks={pendingRecovery.blocks} privatePreview/></div>}
  </div>}
  {Boolean(error)&&<p role="alert" className="garage-journal-warning">Не удалось обновить список статей. <button type="button" className="secondary-button" onClick={refresh}>Повторить</button></p>}
  {failure&&!editor&&<p role="alert" className="garage-journal-warning">{failure} <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>Обновить список</button></p>}
  {editor&&storageFailed&&<p role="status">Браузер не разрешил восстановление. Сохраните черновик перед выходом.</p>}
  {editor&&<JournalEditor key={editor.requestKey} document={editor} change={d=>setEditor({...editor,...d,dirty:true})} addPhotos={photos}
   photosAllowed={photosAllowed} skipMissing={reselect?()=>{setReselect(false);setNotice('')}:undefined}
   editorError={failure} pending={remaining.length?{at:photoPosition.current,count:remaining.length,nextName:remaining[0]?.name,retry:()=>photos(remaining,photoPosition.current),
    skip:()=>{setFailure('');setRemaining(remaining.slice(1))},shift:at=>{photoPosition.current=at}}:undefined}
   save={()=>save(false)} saveCheckpoint={()=>save(false,true)} publish={()=>save(true)} close={()=>{setRecovery(readJournalRecovery(recoveryKey));setVerification(null);setEditor(null);setRemaining([]);setReselect(false);setFailure('');setNotice('');refresh()}} busy={busy} published={editor.entry?.status==='PUBLISHED'} canPublish={Boolean(data.canSubmit)}/>}
  {editor&&recoveryKey&&<label className="garage-journal-consent">
   <input type="checkbox" checked={Boolean(editor.keepOnDevice)} disabled={busy} onChange={event=>setEditor({...editor,keepOnDevice:event.target.checked,dirty:true})}/>
   Хранить копию 7 дней на этом устройстве</label>}
  {!data.canSubmit&&<p className="garage-journal-warning">Сейчас доступны черновики. Чтобы публиковать, откройте профиль и автомобиль.</p>}
  {!data.items.length&&!editor&&!pendingRecovery&&<p>Статей пока нет. Начните с того, что собрали или поменяли в машине.</p>}
  {!editor&&<>
  {stories.length>0&&<ul className="garage-journal-list">{stories.map(entry=>{
   const blocks=journalEditorBlocks(entry);
   const ready=!journalContentError(blocks)&&(photosAllowed||!blocks.some(block=>block.kind==='image'));
   return <li key={entry.id}>
   <small>{journalStatus[entry.status]} · {journalDate(entry.updatedAt)}</small><h3>{entry.title}</h3>
   {entry.body&&blocks.length>0&&<p className="garage-article-excerpt">{entry.body}</p>}
   {entry.reviewReason&&<p className="garage-journal-warning">Снято администратором: {entry.reviewReason}</p>}
   <div className="garage-journal-actions">
    <button type="button" className="secondary-button" disabled={busy||Boolean(recovery)} onClick={()=>{setFailure('');setNotice('');setEditor({
     entry,title:entry.title,blocks,requestKey:crypto.randomUUID(),recoveryId:crypto.randomUUID(),
    })}}>Редактировать</button>
    {entry.status!=='PUBLISHED'&&data.canSubmit&&ready&&!pendingRecovery&&!entry.reviewReason&&<button type="button" className="primary-button" disabled={busy}
     onClick={()=>void run(async()=>{await action(entry,'PUBLISH');return 'Статья опубликована.'})}>Опубликовать</button>}
    {entry.status==='PUBLISHED'&&<>
     <a className="secondary-button" href={journalLink(carId,entry.id)}>Открыть статью</a>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>void run(async()=>{await action(entry,'WITHDRAW');return 'Статья скрыта.'})}>Снять с публикации</button>
    </>}
   </div>
  </li>})}</ul>}
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" disabled={!page||busy} className="secondary-button" onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" disabled={!data.hasMore||busy} className="secondary-button" onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
  </>}
 </section>;
}
