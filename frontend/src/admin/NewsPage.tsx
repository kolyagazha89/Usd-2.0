import UnifiedEditorialComposer from './UnifiedEditorialComposer';
import {fromArticleBlocks,toSavedArticleBlocks,type DocumentBlock} from '../garage-journal/document-engine/model';
import {clearEditorialDraft,clearEditorialScopeDraft,editorialDraftKey,readEditorialDraft,readEditorialScopeDraft,storeEditorialDraft,type EditorialDraftScope} from './news-editor-recovery';
import {useJournalWriterExit} from '../garage-journal/journal-writer-exit';
import EditorialBody from '../public/EditorialBody';
import {EditorialComposer,EditorialCover} from './EditorialArticle';
import {cleanEditorialBlocks,editableNewsBlocks,editorialBlockBody,editorialPhoto,newEditorialAssetId} from './news-article-model';
import type {ArticleBlock} from '../garage-journal/journal-api';
import {newWikiEditorial,wikiTopics,wikiEditorialRows,type WikiEditorialScope} from '../wiki/wiki-model';
import {WikiEditorialFields} from '../wiki/WikiEditorialFields';
import {WikiByline,WikiSources} from '../wiki/PublicWiki';
import {WikiModeration} from '../wiki/WikiModeration';
import './content-draft.css';
import CollapsibleFilters from '../CollapsibleFilters';
import {useEditorScroll} from './view-state';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AlertTriangle,Bell,Plus,Pencil,Trash2} from 'lucide-react';
import {getSiteSettings,updateSiteSettings,uploadSiteAsset} from '../api';
import {validateImageUpload} from './upload-validation';
import {newNewsDraft,prepareNewsItem,switchNewsPublication} from './news-content-lifecycle';
import {filterNewsItems,type NewsPublicationFilter} from './admin-communications-utils';
import './news-workbench.css';

function NewsPage({PageFrame,PanelTitle,LoadingPage,Empty,formatDate,accountId,initialScope='all',fixedScope,go}: {
 accountId:string;
 PageFrame:React.ComponentType<any>;PanelTitle:React.ComponentType<any>;
 LoadingPage:React.ComponentType<any>;Empty:React.ComponentType<any>;
 formatDate:(value:string)=>string;initialScope?:WikiEditorialScope;fixedScope?:EditorialDraftScope;go?:(path:string)=>void;
}){
 const [settings,setSettings]=useState<any|null>(null),[items,setItems]=useState<any[]>([]);
 const [editing,setEditing]=useState<any|null>(null),[preview,setPreview]=useState(false);
 const [editorBaseline,setEditorBaseline]=useState(''),[pendingEditor,setPendingEditor]=useState<{value:any}|null>(null);
 const [pendingPhotos,setPendingPhotos]=useState<{files:File[];at:number}|null>(null);
 const [richPending,setRichPending]=useState(false);
 const unified=settings?._newsArticleFormat===2;
 const unavailableRich=Boolean(editing&&!unified&&(editing.articleFormat===2||editing.draftFormat===2));
 const dirty=editing!==null&&(richPending||Boolean(pendingPhotos)||JSON.stringify(editing)!==editorBaseline);
 useEffect(()=>{
  if(!dirty)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[dirty]);
 const [previewPhoto,setPreviewPhoto]=useState('');
 const recoveryKey=editorialDraftKey(accountId,fixedScope);
 const readRecovery=()=>fixedScope?readEditorialScopeDraft(accountId,fixedScope):readEditorialDraft(recoveryKey);
 const clearRecovery=()=>fixedScope?clearEditorialScopeDraft(accountId,fixedScope):clearEditorialDraft(recoveryKey);
 const [recovery,setRecovery]=useState(readRecovery);
 const [recoveryNote,setRecoveryNote]=useState('');
 const [tabSaved,setTabSaved]=useState(false);
 const [photoBusy,setPhotoBusy]=useState(false),[saving,setSaving]=useState(false);
 // A request belongs to this editor instance, not to the storage key that a
 // later instance can reuse after navigation. Layout cleanup fences late writes.
 const live=useRef(false);
 useLayoutEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 useJournalWriterExit(saving||dirty&&(!tabSaved||photoBusy||!!pendingPhotos||richPending||editing.file instanceof File),saving?'Сохранение ещё выполняется. Если выйти сейчас, результат может быть неизвестен; локальный черновик останется. Всё равно выйти?':'В редакторе есть правки или незагруженные файлы, которые нельзя полностью восстановить. Выйти из редактора?');
 useEffect(()=>{
  if(!editing||(!dirty&&!pendingPhotos&&!photoBusy))return;
  setTabSaved(storeEditorialDraft(recoveryKey,editing,editorBaseline,Boolean(editing.file||pendingPhotos||photoBusy||richPending)));
 },[editing,dirty,editorBaseline,pendingPhotos,photoBusy,richPending,recoveryKey]);
 const [confirmDeleteId,setConfirmDeleteId]=useState('');
 const [selectedScope,setScope]=useState<WikiEditorialScope>(initialScope);
 const scope=fixedScope??selectedScope;
 const [moderationOpen,setModerationOpen]=useState(false);
 useEffect(()=>{setScope(initialScope);setModerationOpen(false)},[initialScope]);
 const [query,setQuery]=useState(''),[publicationFilter,setPublicationFilter]=useState<NewsPublicationFilter>('all');
 const [loading,setLoading]=useState(true),[error,setError]=useState('');
 useEditorScroll(fixedScope==='wiki'?'wiki-news':'news',editing!==null,!loading);
 const load=async()=>{
  setLoading(true);setError('');
  try{
   const r=await getSiteSettings();
   if(!r?.settings||typeof r.settings!=='object'||Array.isArray(r.settings))throw new Error('Настройки новостей недоступны');
   setSettings(r.settings);
   setItems(Array.isArray(r.settings?.news)?r.settings.news:[]);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить новости')}
  finally{setLoading(false)}
 };
 useEffect(()=>{void load()},[]);
 useEffect(()=>{
  const file=editing?.file;
  if(!(file instanceof File)){setPreviewPhoto('');return}
  const url=URL.createObjectURL(file);
  setPreviewPhoto(url);
  return()=>URL.revokeObjectURL(url);
 },[editing?.file]);
 const persist=async(next:any[],snapshot=settings)=>{
  if(!snapshot)throw new Error('Сначала загрузите новости.');
  // An unchanged revision is required even for toggles and deletion. On
  // conflict the editor remains open: no lost ADMIN draft or bulk overwrite.
  const response=await updateSiteSettings({_newsRevision:snapshot._newsRevision,...(unified?{_newsWriterVersion:2}:{}),news:next});
  if(!live.current)return;
  setSettings(response.settings);
  setItems(Array.isArray(response.settings?.news)?response.settings.news:next);
 };
 const showError=(e:unknown)=>setError(e instanceof Error?e.message:'Не удалось сохранить изменения. Обновите страницу.');
 const save=async()=>{
  if(!settings||!editing||saving||photoBusy||pendingPhotos||richPending||unavailableRich)return;
  if(fixedScope&&Boolean(editing.wiki)!==(fixedScope==='wiki')){setError('Тип публикации не соответствует этому разделу. Внесённые изменения сохранены в редакторе.');return;}
  setSaving(true);setPendingEditor(null);setError('');
  try{
   const {editorialId:id,draftBlocks,draftFormat:localFormat,...fields}=editing;
   void localFormat;
   const blocks=draftBlocks===undefined?undefined:unified?toSavedArticleBlocks(fromArticleBlocks(draftBlocks)):cleanEditorialBlocks(draftBlocks);
   // Older media-library readers recognize targetId; assetId is the typed editor key.
   const linkedBlocks=blocks?.map(block=>block.kind==='image'?{...block,targetId:block.assetId}:block);
   let item=prepareNewsItem(blocks===undefined?fields:{...fields,...(unified?{articleFormat:2}:{}),blocks:linkedBlocks,body:editorialBlockBody(blocks)},id,new Date().toISOString());
   if(editing.file instanceof File){
    const uploadError=validateImageUpload(editing.file);
    if(uploadError)throw new Error(uploadError);
    const uploaded=await uploadSiteAsset(await newEditorialAssetId(id),editing.file);
    if(!live.current)return;
    item={...item,photoUrl:uploaded.publicPath};
    setEditing((current:any)=>current?.editorialId===id?{...current,photoUrl:uploaded.publicPath,file:null}:current);
   }
   const replace=(rows:any[])=>editing.id?rows.map((x:any)=>x.id===id?item:x):[item,...rows];
   try{await persist(replace(items));}
   catch(conflict){
    if(!live.current)return;
    if((conflict as {status?:number}|null)?.status!==409)throw conflict;
    const fresh=(await getSiteSettings())?.settings;
    if(!live.current)return;
    // A race on another material can be merged without reopening this one.
    // If this exact article changed or disappeared, preserve the editor and never overwrite.
    if(!Array.isArray(fresh?.news)||typeof fresh._newsRevision!=='string'||fresh._newsRevision===settings._newsRevision)throw conflict;
    const previous=items.find((x:any)=>x.id===id),current=fresh.news.find((x:any)=>x.id===id);
    if(JSON.stringify(previous)!==JSON.stringify(current))
     throw new Error('Эту статью изменили в другом окне. Ваш текст остался в редакторе; сначала сравните обе версии.');
    await persist(replace(fresh.news),fresh);
   }
   if(!live.current)return;
   setRichPending(false);clearRecovery();setRecovery(null);setRecoveryNote('');setEditing(null);setPreview(false);
  }catch(e){if(live.current)showError(e)}finally{if(live.current)setSaving(false)}
 };
 const toggle=async(item:any)=>{
  if(!settings||saving||photoBusy||dirty||fixedScope&&Boolean(item.wiki)!==(fixedScope==='wiki'))return;
  setSaving(true);setError('');
  try{
   const updated=switchNewsPublication(item,new Date().toISOString());
   await persist(items.map((x:any)=>x.id===item.id?updated:x));
  }catch(e){showError(e)}finally{setSaving(false)}
 };
 const remove=async(item:any)=>{
  if(!settings||saving||photoBusy||dirty||fixedScope&&Boolean(item.wiki)!==(fixedScope==='wiki'))return;
  setSaving(true);setError('');
  try{
   await persist(items.filter((x:any)=>x.id!==item.id));
   setConfirmDeleteId('');
  }catch(e){showError(e)}finally{setSaving(false)}
 };
 const applyEditor=(item:any)=>{
  const updated=item?{...item,editorialId:item.id??crypto.randomUUID()}:null;
  clearRecovery();setRecovery(null);setRecoveryNote('');setTabSaved(false);
  setError('');setPreview(false);setEditing(updated);setEditorBaseline(updated?JSON.stringify(updated):'');
  setPendingEditor(null);setPendingPhotos(null);setRichPending(false);
 };
 const original=recovery?.editing.id?items.find(row=>row.id===recovery.editing.id):null;
 const recoveryConflicts=Boolean(recovery?.editing.id&&(!original||JSON.stringify({...original,editorialId:original.id})!==recovery.baseline));
 const resume=()=>{
  if(!recovery)return;
  if(recoveryConflicts){
   const snapshot=recovery.editing;
   const body=snapshot.draftBlocks?editorialBlockBody(snapshot.draftBlocks):snapshot.body??'';
   const copy={...newNewsDraft(),title:snapshot.title,excerpt:snapshot.excerpt,url:snapshot.url,
    body,wiki:snapshot.wiki,editorialId:crypto.randomUUID()};
   setEditorBaseline('');
   setEditing(copy);
   setRecoveryNote('Создана отдельная текстовая копия. Исходная версия с сайта и её фото не изменились. Добавьте фото к копии заново.');
  }else{
   setEditing(recovery.editing);setEditorBaseline(recovery.baseline);
   setRecoveryNote(recovery.chooseFilesAgain?'Текст и загруженные фото вернулись. Если выбирали незагруженные файлы, добавьте их заново.':'Черновик из этой вкладки восстановлен.');
  }
  setRecovery(null);setError('');setPreview(false);
 };
 const openEditor=(item:any)=>{if(saving||photoBusy||recovery||item&&fixedScope&&Boolean(item.wiki)!==(fixedScope==='wiki'))return;if(dirty){setPendingEditor({value:item});return}applyEditor(item)};
 const blocks:ArticleBlock[]=editing?.draftBlocks??editableNewsBlocks(editing??{});
 const uploadPhotos=async(files:File[],at:number,prepared?:{title:string;blocks:ArticleBlock[]})=>{
  if(saving||photoBusy||!editing||!files.length)return;
  const insertionBlocks=prepared?.blocks??blocks;
  if(insertionBlocks.length+files.length>40||insertionBlocks.filter(block=>block.kind==='image').length+files.length>8){
   setError('В статье помещается до 40 блоков и 8 фотографий.');return;
  }
  const validation=files.map(validateImageUpload).find(Boolean);
  if(validation){setError(validation);return;}
  setPhotoBusy(true);setError('');setPendingPhotos(null);
  const id=editing.editorialId;
  if(prepared)setEditing((current:any)=>current?.editorialId===id?{...current,draftBlocks:insertionBlocks}:current);
  let index=at;
  try{
   for(let i=0;i<files.length;i++){
    const file=files[i];
    try{
     const assetId=await newEditorialAssetId(id);
     await uploadSiteAsset(assetId,file);
     const block=editorialPhoto(assetId,file),position=index++;
     setEditing((current:any)=>{
      if(current?.editorialId!==id)return current;
      const next=[...(current.draftBlocks??editableNewsBlocks(current))];
      next.splice(position,0,block);
      return {...current,draftBlocks:next};
     });
    }catch(error){setPendingPhotos({files:files.slice(i),at:index});throw error;}
   }
  }catch(e){showError(e)}finally{setPhotoBusy(false)}
 };
 const scoped=wikiEditorialRows(items,scope,'');
 const visibleItems=filterNewsItems(wikiEditorialRows(scoped,'all',query),'',publicationFilter);
 const publishedCount=scoped.filter(item=>item.isPublished!==false).length;
 const wikiPaused=settings?.featureControls?.wiki===false||settings?.features?.wiki===false;
 if(!fixedScope&&moderationOpen&&!editing)return <PageFrame title="База знаний USD" subtitle="Редакционная проверка статей участников" action={<button type="button" className="secondary-button" onClick={()=>setModerationOpen(false)}>К материалам редакции</button>}><WikiModeration/></PageFrame>;
 return <PageFrame title={scope==='wiki'?'База знаний USD':'Новости'} subtitle={scope==='wiki'?'Статьи, черновики и редакционная проверка':fixedScope?'Новости чемпионата: черновики, предпросмотр, публикация':'Новости USD и база знаний: черновики, предпросмотр, публикация'}
  action={<div className="page-actions">{!fixedScope&&scope==='wiki'&&!editing&&<button type="button" className="secondary-button compact" onClick={()=>setModerationOpen(true)}>Заявки участников</button>}<button type="button" className="primary-button compact" disabled={saving||loading||!settings||Boolean(recovery)}
   onClick={()=>openEditor(scope==='wiki'?{...newNewsDraft(),wiki:newWikiEditorial()}:newNewsDraft())}><Plus size={15}/>{scope==='wiki'?'Создать статью':'Создать новость'}</button></div>}>
  {!editing&&error&&<div className="form-error" role="alert"><AlertTriangle size={16}/><span>{error}</span>{!settings&&<button type="button" className="secondary-button compact" disabled={loading} onClick={()=>void load()}>Повторить загрузку {scope==='wiki'?'статей':'новостей'}</button>}</div>}
  {!loading&&settings&&recovery&&<section className="content-draft-warning" aria-label="Восстановление статьи">
   <strong>В этой вкладке есть незавершённая статья{recovery.editing.title?' «'+recovery.editing.title+'»':''}</strong>
   <p>{recoveryConflicts?'На сервере версия уже другая. Можно восстановить текст отдельной копией, не затрагивая оригинал.':'Можно продолжить с места, где остановились.'}</p>
   <div className="page-actions">
    <button type="button" className="primary-button compact" onClick={resume}>{recoveryConflicts?'Восстановить как отдельную копию':'Продолжить статью'}</button>
    <button type="button" className="secondary-button compact" onClick={()=>{clearRecovery();setRecovery(null);}}>Отбросить локальную копию</button>
   </div>
  </section>}
  {pendingEditor&&<div className="content-draft-warning" role="alert"><strong>{editing?.wiki?'Есть несохранённая статья':'Есть несохранённая новость'}</strong><p>Продолжите редактирование или отбросьте изменения перед переходом.</p><div className="page-actions"><button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setPendingEditor(null)}>Продолжить редактирование</button><button type="button" className="danger-button compact" disabled={saving} onClick={()=>applyEditor(pendingEditor.value)}>Отбросить изменения</button></div></div>}
  {unavailableRich&&<section className="panel news-editor" aria-label="Статья только для чтения">
   <h2>{editing.title||'Новая статья'}</h2><p role="status">Сервер пока не поддерживает это оформление. Текст и фотографии сохранены без изменений.</p>
   <EditorialBody articleFormat={2} blocks={editing.draftBlocks??editing.blocks} body={editing.body} privatePreview/>
   <button type="button" className="secondary-button compact" onClick={()=>{setEditing(null);setRecovery(readRecovery())}}>К материалам</button>
  </section>}
  {editing&&!unavailableRich&&<div className="panel news-editor"><fieldset className="content-draft-fields" disabled={saving||photoBusy}>
   <PanelTitle title={editing.wiki?(editing.id?'Редактировать статью базы знаний':'Новая статья · черновик'):(editing.id?'Редактировать новость':'Новая новость · черновик')} icon={Bell}/>
   {recoveryNote&&<p role="status">{recoveryNote}</p>}
   {dirty&&tabSaved&&!saving&&<p className="settings-help">Несохранённые правки остаются в этой вкладке. Чтобы открыть черновик с другого устройства, нажмите «Сохранить черновик».</p>}
   <p className="settings-help">{editing.wiki?'Новая статья появится в базе знаний только после явной публикации.':'Новая новость не появляется на сайте до явной публикации. Сначала проверьте текст и изображение.'}</p>
   <div className="settings-form-grid">
    {unified?<UnifiedEditorialComposer key={editing.editorialId} id={editing.editorialId}
     title={editing.title??''} blocks={blocks as DocumentBlock[]} readOnly={saving}
     onTitle={title=>setEditing((row:any)=>({...row,title}))}
     onBody={draftBlocks=>setEditing((row:any)=>({...row,draftBlocks,draftFormat:2}))} onPending={setRichPending}/>:
    <EditorialComposer document={{title:editing.title??'',blocks}}
     change={doc=>setEditing({...editing,title:doc.title,...(doc.blocks===blocks?{}:{draftBlocks:doc.blocks})})}
     addPhotos={(files,position,prepared)=>void uploadPhotos(files,position,prepared)} busy={saving||photoBusy} incomplete={Boolean(pendingPhotos)}
     pending={pendingPhotos?{at:pendingPhotos.at,count:pendingPhotos.files.length,nextName:pendingPhotos.files[0]?.name,
      retry:()=>void uploadPhotos(pendingPhotos.files,pendingPhotos.at),
      skip:()=>{setError('');setPendingPhotos(pendingPhotos.files.length>1?{...pendingPhotos,files:pendingPhotos.files.slice(1)}:null)},
      shift:at=>setPendingPhotos(current=>current?{...current,at}:null)}:undefined}/>}
    {photoBusy&&<p className="settings-field-wide" role="status">Загружаем фотографии в статью…</p>}
    {fixedScope!=='news'&&<WikiEditorialFields value={editing.wiki??null} locked={fixedScope==='wiki'} onChange={wiki=>setEditing({...editing,wiki})}/>}
    {!editing.wiki&&<label>Ссылка на материал (HTTPS)<input type="url" value={editing.url??''} placeholder="https://…"
     onChange={e=>setEditing({...editing,url:e.target.value})}/></label>}
    <label className="settings-field-wide">Краткое описание<textarea rows={3} maxLength={500}
     value={editing.excerpt??''} onChange={e=>setEditing({...editing,excerpt:e.target.value})}/></label>
    <label>{fixedScope==='wiki'?'Обложка статьи':'Обложка новости'}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving||photoBusy}
     onChange={e=>setEditing({...editing,file:e.target.files?.[0]??null})}/></label>
    {(editing.file||editing.photoUrl)&&<div>
     <EditorialCover url={editing.photoUrl} localUrl={previewPhoto}/>
     <button type="button" className="secondary-button" disabled={photoBusy} onClick={()=>setEditing({...editing,file:null,photoUrl:null})}>Убрать обложку</button>
    </div>}
    <label className="checkbox-row"><input type="checkbox" checked={editing.isPublished!==false}
     onChange={e=>setEditing({...editing,isPublished:e.target.checked})}/>Опубликована на сайте</label>
   </div>
   <div className="page-actions">
    <button type="button" className="secondary-button compact" aria-pressed={preview}
     onClick={()=>setPreview(x=>!x)}>{preview?'Закрыть предпросмотр':'Предпросмотр'}</button>
   </div>
   {preview&&<section className="panel" aria-label={fixedScope==='wiki'?'Предпросмотр статьи':'Предпросмотр новости'}>
    <span className="eyebrow">{editing.isPublished!==false?'ПРОВЕРКА ПУБЛИКАЦИИ':'ЧЕРНОВИК · НЕ ВИДЕН ГОСТЯМ'}</span>
    <EditorialCover url={editing.photoUrl} localUrl={previewPhoto}/>
    <h3>{String(editing.title??'').trim()||(fixedScope==='wiki'?'Заголовок статьи':'Заголовок новости')}</h3>
    {editing.excerpt&&<p>{editing.excerpt}</p>}
    <EditorialBody articleFormat={unified||editing.articleFormat===2?2:undefined} blocks={editing.draftBlocks??(Array.isArray(editing.blocks)?blocks:null)} body={editing.body} privatePreview/>
    {editing.wiki&&<><WikiByline editorial={editing.wiki}/><WikiSources editorial={editing.wiki}/></>}
   </section>}
   {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/><span>{error}</span></div>}
   <div className="page-actions">
    <button type="button" className="primary-button compact" disabled={saving||photoBusy||Boolean(pendingPhotos)||richPending}
     onClick={()=>void save()}>{saving?'Сохраняем…':editing.isPublished!==false?'Сохранить и опубликовать':'Сохранить черновик'}</button>
    <button type="button" className="secondary-button compact" disabled={saving}
     onClick={()=>openEditor(null)}>Отмена</button>
   </div>
  </fieldset></div>}
  {(!editing||!unified)&&<><div className="panel news-workbench">
   {!fixedScope&&<nav className="page-actions" aria-label="Тип публикации">
    {([{key:'all',name:'Все материалы'},{key:'news',name:'Новости USD'},{key:'wiki',name:'База знаний'}] as const).map(tab=>
     <button type="button" className={(scope===tab.key?'primary':'secondary')+'-button compact'} aria-pressed={scope===tab.key}
      key={tab.key} onClick={()=>setScope(tab.key)}>{tab.name}</button>)}
   </nav>}
   {scope==='wiki'&&wikiPaused&&<div className="settings-help" role="status">База знаний скрыта для посетителей. Статьи и их статусы сохранены. {go&&<button type="button" className="secondary-button compact" disabled={editing!==null} onClick={()=>go('/admin/site-settings?section=featureControls')}>Функции сайта</button>}</div>}
   <div className="news-workbench-toolbar" role="search" aria-label={scope==='wiki'?'Поиск и фильтры статей':'Поиск и фильтры новостей'}>
    <label>Поиск<input type="search" aria-label={scope==='wiki'?'Поиск статей':'Поиск новостей'} value={query} onChange={e=>setQuery(e.target.value)} placeholder={scope==='wiki'?'Заголовок, автор или текст':'Заголовок или текст'} autoComplete="off"/></label>
    <CollapsibleFilters activeCount={Number(publicationFilter!=='all')}><label>Публикация<select aria-label={scope==='wiki'?'Статус публикации статьи':'Статус публикации новости'} value={publicationFilter} onChange={e=>setPublicationFilter(e.target.value as NewsPublicationFilter)}><option value="all">{scope==='wiki'?'Все статьи':'Все новости'}</option><option value="published">Опубликованные</option><option value="draft">Черновики</option></select></label></CollapsibleFilters>
    {(query||publicationFilter!=='all')&&<button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setPublicationFilter('all')}}>{scope==='wiki'?'Сбросить фильтры статей':'Сбросить фильтры новостей'}</button>}
   </div>
   <p className="news-workbench-count" role="status">Показано {visibleItems.length} из {scoped.length} · Опубликовано {publishedCount} · Черновиков {scoped.length-publishedCount}</p>
  </div>
  <div className="panel table-wrap news-workbench-results">{loading?<LoadingPage small/>:visibleItems.length?<table className="data-table">
   <thead><tr><th>Заголовок</th><th>Дата</th><th>Статус</th><th>Действия</th></tr></thead>
   <tbody>{visibleItems.map((n:any)=><tr key={n.id}>
    <td data-label="Заголовок"><strong>{n.title}</strong><small className="table-sub">{n.wiki?[wikiTopics[n.wiki.topic as keyof typeof wikiTopics],n.wiki.author,n.excerpt].filter(Boolean).join(' · '):n.excerpt}</small></td>
    <td data-label="Дата">{n.publishedAt?formatDate(n.publishedAt):'Не опубликована'}</td>
    <td data-label="Статус"><span className={'badge '+(n.isPublished!==false?'good':'')}>{n.isPublished===false?'Черновик':n.wiki&&wikiPaused?'Опубликована · раздел скрыт':'Опубликована'}</span></td>
    <td className="row-actions">
     <button type="button" className="secondary-button compact" disabled={saving||Boolean(recovery)}
      onClick={()=>openEditor(n)}><Pencil size={14}/>Изменить</button>
     <button type="button" className="secondary-button compact" disabled={saving||photoBusy||dirty}
      onClick={()=>void toggle(n)}>{n.isPublished===false?'Опубликовать':'Скрыть'}</button>
     {confirmDeleteId===n.id?<span className="inline-confirm-actions"><span>{scope==='wiki'?'Удалить статью?':'Удалить новость?'}</span>
      <button type="button" className="danger-button compact" disabled={saving||photoBusy||dirty}
       onClick={()=>void remove(n)}>Подтвердить</button>
      <button type="button" className="secondary-button compact" disabled={saving}
       onClick={()=>setConfirmDeleteId('')}>Отмена</button></span>
      :<button type="button" className="icon-button" disabled={saving||photoBusy||dirty}
       onClick={()=>setConfirmDeleteId(n.id)} title="Удалить"><Trash2 size={14}/></button>}
    </td>
   </tr>)}</tbody>
  </table>:!settings?null:scoped.length?<div className="news-workbench-empty"><Empty text={scope==='wiki'?'По выбранным фильтрам статьи не найдены.':'По выбранным фильтрам новости не найдены.'}/><button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setPublicationFilter('all');if(!fixedScope)setScope('all')}}>{scope==='wiki'?(fixedScope?'Показать все статьи':'Показать все материалы'):'Показать все новости'}</button></div>:<Empty text={scope==='wiki'?'Статей пока нет. Создайте первый материал.':'Новостей пока нет. Создайте первую публикацию.'}/>}</div> </>}
 </PageFrame>
}

export default NewsPage;
