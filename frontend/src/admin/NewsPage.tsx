import {newWikiEditorial,wikiTopics,wikiEditorialRows,type WikiEditorialScope} from '../wiki/wiki-model';
import {WikiEditorialFields} from '../wiki/WikiEditorialFields';
import {WikiByline,WikiSources} from '../wiki/PublicWiki';
import './content-draft.css';
import CollapsibleFilters from '../CollapsibleFilters';
import {useEditorScroll} from './view-state';
import {useEffect,useState} from 'react';
import {AlertTriangle,Bell,Plus,Pencil,Trash2} from 'lucide-react';
import {getSiteSettings,updateSiteSettings,uploadSiteAsset} from '../api';
import {validateImageUpload} from './upload-validation';
import {newNewsDraft,prepareNewsItem,switchNewsPublication} from './news-content-lifecycle';
import {filterNewsItems,type NewsPublicationFilter} from './admin-communications-utils';
import './news-workbench.css';

function NewsPage({PageFrame,PanelTitle,LoadingPage,Empty,formatDate,initialScope='all',go}: {
 PageFrame:React.ComponentType<any>;PanelTitle:React.ComponentType<any>;
 LoadingPage:React.ComponentType<any>;Empty:React.ComponentType<any>;
 formatDate:(value:string)=>string;initialScope?:WikiEditorialScope;go?:(path:string)=>void;
}){
 const [settings,setSettings]=useState<any|null>(null),[items,setItems]=useState<any[]>([]);
 const [editing,setEditing]=useState<any|null>(null),[preview,setPreview]=useState(false);
 const [editorBaseline,setEditorBaseline]=useState(''),[pendingEditor,setPendingEditor]=useState<{value:any}|null>(null);
 const dirty=editing!==null&&JSON.stringify(editing)!==editorBaseline;
 const [previewPhoto,setPreviewPhoto]=useState('');
 const [confirmDeleteId,setConfirmDeleteId]=useState('');
 const [scope,setScope]=useState<WikiEditorialScope>(initialScope);
 useEffect(()=>setScope(initialScope),[initialScope]);
 const [query,setQuery]=useState(''),[publicationFilter,setPublicationFilter]=useState<NewsPublicationFilter>('all');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
 useEditorScroll('news',editing!==null,!loading);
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
 const persist=async(next:any[])=>{
  if(!settings)throw new Error('Сначала загрузите новости.');
  // An unchanged revision is required even for toggles and deletion. On
  // conflict the editor remains open: no lost ADMIN draft or bulk overwrite.
  const response=await updateSiteSettings({_newsRevision:settings._newsRevision,news:next});
  setSettings(response.settings);
  setItems(Array.isArray(response.settings?.news)?response.settings.news:next);
 };
 const showError=(e:unknown)=>setError(e instanceof Error?e.message:'Не удалось сохранить изменения. Обновите страницу.');
 const save=async()=>{
  if(!settings||!editing||saving)return;
  setSaving(true);setPendingEditor(null);setError('');
  try{
   const id=editing.id??crypto.randomUUID();
   let item=prepareNewsItem(editing,id,new Date().toISOString());
   if(editing.file instanceof File){
    const uploadError=validateImageUpload(editing.file);
    if(uploadError)throw new Error(uploadError);
    const uploaded=await uploadSiteAsset('news-'+id,editing.file);
    item={...item,photoUrl:uploaded.publicPath};
   }
   const next=editing.id?items.map((x:any)=>x.id===id?item:x):[item,...items];
   await persist(next);
   setEditing(null);setPreview(false);
  }catch(e){showError(e)}finally{setSaving(false)}
 };
 const toggle=async(item:any)=>{
  if(!settings||saving)return;
  setSaving(true);setError('');
  try{
   const updated=switchNewsPublication(item,new Date().toISOString());
   await persist(items.map((x:any)=>x.id===item.id?updated:x));
  }catch(e){showError(e)}finally{setSaving(false)}
 };
 const remove=async(item:any)=>{
  if(!settings||saving)return;
  setSaving(true);setError('');
  try{
   await persist(items.filter((x:any)=>x.id!==item.id));
   setConfirmDeleteId('');
  }catch(e){showError(e)}finally{setSaving(false)}
 };
 const applyEditor=(item:any)=>{setError('');setPreview(false);setEditing(item?{...item}:null);setEditorBaseline(item?JSON.stringify(item):'');setPendingEditor(null)};
 const openEditor=(item:any)=>{if(saving)return;if(dirty){setPendingEditor({value:item});return}applyEditor(item)};
 const previewImage=previewPhoto||editing?.photoUrl;
 const scoped=wikiEditorialRows(items,scope,'');
 const visibleItems=filterNewsItems(wikiEditorialRows(scoped,'all',query),'',publicationFilter);
 const publishedCount=scoped.filter(item=>item.isPublished!==false).length;
 const wikiPaused=settings?.featureControls?.wiki===false;
 return <PageFrame title="Новости" subtitle="Новости USD и база знаний: черновики, предпросмотр, публикация"
  action={<button type="button" className="primary-button compact" disabled={saving||loading||!settings}
   onClick={()=>openEditor(scope==='wiki'?{...newNewsDraft(),wiki:newWikiEditorial()}:newNewsDraft())}><Plus size={15}/>{scope==='wiki'?'Создать статью':'Создать новость'}</button>}>
  {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/><span>{error}</span>{!settings&&<button type="button" className="secondary-button compact" disabled={loading} onClick={()=>void load()}>Повторить загрузку новостей</button>}</div>}
  {pendingEditor&&<div className="content-draft-warning" role="alert"><strong>Есть несохранённая новость</strong><p>Продолжите редактирование или отбросьте изменения перед переходом.</p><div className="page-actions"><button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setPendingEditor(null)}>Продолжить редактирование</button><button type="button" className="danger-button compact" disabled={saving} onClick={()=>applyEditor(pendingEditor.value)}>Отбросить изменения</button></div></div>}
  {editing&&<div className="panel news-editor"><fieldset className="content-draft-fields" disabled={saving}>
   <PanelTitle title={editing.wiki?(editing.id?'Редактировать статью Wiki':'Новая статья Wiki · черновик'):(editing.id?'Редактировать новость':'Новая новость · черновик')} icon={Bell}/>
   <p className="settings-help">Новая новость не появляется на сайте до явной публикации. Сначала проверьте текст и изображение.</p>
   <div className="settings-form-grid">
    <WikiEditorialFields value={editing.wiki??null} onChange={wiki=>setEditing({...editing,wiki})}/>
    <label>Заголовок<input value={editing.title??''} maxLength={160} required
     onChange={e=>setEditing({...editing,title:e.target.value})}/></label>
    {!editing.wiki&&<label>Ссылка на материал (HTTPS)<input type="url" value={editing.url??''} placeholder="https://…"
     onChange={e=>setEditing({...editing,url:e.target.value})}/></label>}
    <label className="settings-field-wide">Краткое описание<textarea rows={3} maxLength={500}
     value={editing.excerpt??''} onChange={e=>setEditing({...editing,excerpt:e.target.value})}/></label>
    <label className="settings-field-wide">Полный текст<textarea rows={6}
     value={editing.body??''} onChange={e=>setEditing({...editing,body:e.target.value})}/></label>
    <label>Обложка новости<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving}
     onChange={e=>setEditing({...editing,file:e.target.files?.[0]??null})}/></label>
    <label className="checkbox-row"><input type="checkbox" checked={editing.isPublished!==false}
     onChange={e=>setEditing({...editing,isPublished:e.target.checked})}/>Опубликована на сайте</label>
   </div>
   <div className="page-actions">
    <button type="button" className="secondary-button compact" aria-pressed={preview}
     onClick={()=>setPreview(x=>!x)}>{preview?'Закрыть предпросмотр':'Предпросмотр'}</button>
   </div>
   {preview&&<section className="panel" aria-label="Предпросмотр новости">
    <span className="eyebrow">{editing.isPublished!==false?'ПРОВЕРКА ПУБЛИКАЦИИ':'ЧЕРНОВИК · НЕ ВИДЕН ГОСТЯМ'}</span>
    {previewImage&&<img src={previewImage} alt="Предпросмотр обложки" style={{width:'100%',maxHeight:320,objectFit:'contain',borderRadius:12}}/>}
    <h3>{String(editing.title??'').trim()||'Заголовок новости'}</h3>
    {editing.excerpt&&<p>{editing.excerpt}</p>}
    {editing.body&&<p style={{whiteSpace:'pre-wrap'}}>{editing.body}</p>}
    {editing.wiki&&<><WikiByline editorial={editing.wiki}/><WikiSources editorial={editing.wiki}/></>}
   </section>}
   <div className="page-actions">
    <button type="button" className="primary-button compact" disabled={saving}
     onClick={()=>void save()}>{saving?'Сохраняем…':editing.isPublished!==false?'Сохранить и опубликовать':'Сохранить черновик'}</button>
    <button type="button" className="secondary-button compact" disabled={saving}
     onClick={()=>openEditor(null)}>Отмена</button>
   </div>
  </fieldset></div>}
  <div className="panel news-workbench">
   <nav className="page-actions" aria-label="Тип публикации">
    {([{key:'all',name:'Все материалы'},{key:'news',name:'Новости USD'},{key:'wiki',name:'USD Wiki'}] as const).map(tab=>
     <button type="button" className={(scope===tab.key?'primary':'secondary')+'-button compact'} aria-pressed={scope===tab.key}
      key={tab.key} onClick={()=>setScope(tab.key)}>{tab.name}</button>)}
   </nav>
   {scope==='wiki'&&wikiPaused&&<div className="settings-help" role="status">База знаний скрыта для посетителей. Статьи и их статусы сохранены. {go&&<button type="button" className="secondary-button compact" disabled={editing!==null} onClick={()=>go('/admin/site-settings?section=featureControls')}>Функции сайта</button>}</div>}
   <div className="news-workbench-toolbar" role="search" aria-label="Поиск и фильтры новостей">
    <label>Поиск<input type="search" aria-label="Поиск новостей" value={query} onChange={e=>setQuery(e.target.value)} placeholder={scope==='wiki'?'Заголовок, автор или текст':'Заголовок или текст'} autoComplete="off"/></label>
    <CollapsibleFilters activeCount={Number(publicationFilter!=='all')}><label>Публикация<select aria-label="Статус публикации новости" value={publicationFilter} onChange={e=>setPublicationFilter(e.target.value as NewsPublicationFilter)}><option value="all">Все новости</option><option value="published">Опубликованные</option><option value="draft">Черновики</option></select></label></CollapsibleFilters>
    {(query||publicationFilter!=='all')&&<button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setPublicationFilter('all')}}>Сбросить фильтры новостей</button>}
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
     <button type="button" className="secondary-button compact" disabled={saving}
      onClick={()=>openEditor(n)}><Pencil size={14}/>Изменить</button>
     <button type="button" className="secondary-button compact" disabled={saving}
      onClick={()=>void toggle(n)}>{n.isPublished===false?'Опубликовать':'Скрыть'}</button>
     {confirmDeleteId===n.id?<span className="inline-confirm-actions"><span>Удалить новость?</span>
      <button type="button" className="danger-button compact" disabled={saving}
       onClick={()=>void remove(n)}>Подтвердить</button>
      <button type="button" className="secondary-button compact" disabled={saving}
       onClick={()=>setConfirmDeleteId('')}>Отмена</button></span>
      :<button type="button" className="icon-button" disabled={saving}
       onClick={()=>setConfirmDeleteId(n.id)} title="Удалить"><Trash2 size={14}/></button>}
    </td>
   </tr>)}</tbody>
  </table>:!settings?null:items.length?<div className="news-workbench-empty"><Empty text="По выбранным фильтрам новости не найдены."/><button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setPublicationFilter('all');setScope('all')}}>{scope==='wiki'?'Показать все материалы':'Показать все новости'}</button></div>:<Empty text="Новостей пока нет. Создайте первую публикацию."/>}</div>
 </PageFrame>
}

export default NewsPage;
