import {useEffect,useRef,useState} from 'react';
import {hasJournalText,journalContentError} from './journal-editing';
import JournalStory from './JournalStory';
import {ArticleComposer,type EditorDocument,type PendingPhotoGap} from './ArticleComposer';

export type {EditorDocument} from './ArticleComposer';
export default function JournalEditor({document,change,addPhotos,save,saveCheckpoint,publish,close,busy,published,canPublish,
 pending,editorError,skipMissing,photosAllowed}:{
 pending?:PendingPhotoGap;editorError:string;skipMissing?:()=>void;photosAllowed:boolean;
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[],position:number,preparedDocument?:EditorDocument)=>void;
 save:()=>void;saveCheckpoint:()=>void;publish:()=>void;close:()=>void;busy:boolean;published:boolean;canPublish:boolean;
}){
 const [preview,setPreview]=useState(false);
 const {title,blocks}=document;
 const warning=useRef<HTMLDivElement>(null),incomplete=Boolean(pending);
 const needsPhotoConsent=!photosAllowed&&blocks.some(block=>block.kind==='image');
 const issue=journalContentError(blocks),hasTitle=hasJournalText(title);
 const publishBlocked=busy||incomplete||Boolean(skipMissing)||!canPublish||!hasTitle||Boolean(issue)||needsPhotoConsent;
 useEffect(()=>{
  if(!busy&&editorError&&!incomplete)warning.current?.focus();
 },[busy,editorError,incomplete]);
 return <section className="garage-journal-form garage-editor" aria-label="Редактор статьи">
  <header className="garage-journal-heading"><h2>{preview?'Предпросмотр':'Редактор статьи'}</h2>
   <button type="button" className="secondary-button" aria-pressed={preview} disabled={busy} onClick={()=>setPreview(!preview)}>{preview?'К редактированию':'Предпросмотр'}</button></header>
  {preview?<div className="garage-editor-preview"><JournalStory title={title||'Без заголовка'} blocks={blocks} privatePreview/></div>:<ArticleComposer wrapTitle document={document} change={change} addPhotos={addPhotos} busy={busy} incomplete={incomplete} pending={pending}/>}
  {!busy&&(incomplete||editorError)&&<div ref={warning} className="garage-journal-warning" tabIndex={-1}>
   <div role="alert">{editorError}{incomplete&&<p>Перед публикацией загрузите или пропустите оставшиеся фото в тексте статьи.</p>}</div>
   {incomplete&&<div className="garage-journal-actions">
    {!published&&<button type="button" className="secondary-button" disabled={!hasTitle} onClick={saveCheckpoint}>Сохранить текст и загруженные фото</button>}
   </div>}
  </div>}
  {!busy&&skipMissing&&<div className="garage-journal-actions">
   <button type="button" className="secondary-button" onClick={skipMissing}>Продолжить без незагруженных фото</button>
  </div>}
  {canPublish&&needsPhotoConsent&&<p role="status">Для статьи с фото проверьте <a href="/participant?tab=profile&section=consents">разрешение на публикацию фотографий автомобиля</a>.</p>}
  {issue&&!busy&&!incomplete&&!skipMissing&&(hasTitle||published)&&<p role="status">{issue}{published?' На сайте остаётся прежняя версия.':''}</p>}
  <div className="garage-journal-actions">
   {!published&&canPublish&&<button type="button" className="primary-button" disabled={publishBlocked} onClick={publish}>Опубликовать</button>}
   <button type="button" className={published?'primary-button':'secondary-button'} disabled={published?publishBlocked:busy||incomplete||Boolean(skipMissing)||!hasTitle} onClick={save}>{published?'Сохранить изменения':'Сохранить черновик'}</button>
   <button type="button" className="secondary-button" onClick={close} disabled={busy||incomplete}>К списку статей</button>
  </div>
 </section>;
}
