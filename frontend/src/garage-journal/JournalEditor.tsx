import {Save} from 'lucide-react';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {hasJournalText,journalContentError,journalLengthError} from './journal-editing';
import JournalCoverPicker from './JournalCoverPicker';
import JournalStory from './JournalStory';
import JournalWriterBack from './JournalWriterBack';
import {ArticleComposer,type EditorDocument,type PendingPhotoGap} from './ArticleComposer';

export type {EditorDocument} from './ArticleComposer';
export default function JournalEditor({document,change,addPhotos,save,saveCheckpoint,publish,close,busy,uploading=false,published,canPublish,
 pending,editorError,skipMissing,photosAllowed,canSend,checkingPublication,sessionExpired}:{
 pending?:PendingPhotoGap;editorError:string;skipMissing?:()=>void;photosAllowed:boolean;canSend:boolean;checkingPublication:boolean;sessionExpired:boolean;
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[],position:number,preparedDocument?:EditorDocument)=>void;
 save:()=>void;saveCheckpoint:()=>void;publish:()=>void;close:()=>void;busy:boolean;uploading?:boolean;published:boolean;canPublish:boolean;
}){
 const [preview,setPreview]=useState(false),[opened,setOpened]=useState(false);
 const {title,blocks}=document;
 const warning=useRef<HTMLDivElement>(null),view=useRef<HTMLDivElement>(null),lastField=useRef<HTMLElement|null>(null);
 const previousScroll=useRef(0),incomplete=Boolean(pending);
 const needsPhotoConsent=!photosAllowed&&blocks.some(block=>block.kind==='image');
 const lengthIssue=journalLengthError(blocks),issue=journalContentError(blocks,lengthIssue),hasTitle=hasJournalText(title),lengthId=useId();
 const waiting=busy||uploading;
 const publishBlocked=!canSend||checkingPublication||waiting||incomplete||Boolean(skipMissing)||!canPublish||!hasTitle||Boolean(issue)||needsPhotoConsent;
 useEffect(()=>{
  if(!waiting&&editorError&&!incomplete&&!view.current?.contains(window.document.activeElement)&&!lastField.current?.matches(':focus'))warning.current?.focus();
 },[waiting,editorError,incomplete]);
 useLayoutEffect(()=>{
  if(!opened)return;
  if(preview){window.scrollTo({top:0,behavior:'instant'});view.current?.focus({preventScroll:true})}
  else{
   window.scrollTo({top:previousScroll.current,behavior:'instant'});
   const control=lastField.current;
   if(control?.isConnected){
    control.focus({preventScroll:true});
    control.dispatchEvent(new Event('usd:composer-resume',{bubbles:true}));
   }
  }
 },[opened,preview]);
 const toggle=()=>{
  if(!preview){
   previousScroll.current=window.scrollY;
   lastField.current?.dispatchEvent(new Event('usd:composer-preview',{bubbles:true}));
  }
  setOpened(true);setPreview(!preview);
 };
 return <section className="garage-journal-form garage-editor" aria-label="Редактор статьи">
  <header className="journal-writer-header" data-writing-toolbar>
   <JournalWriterBack close={close} disabled={waiting||incomplete}/>
   <h1 className="journal-writer-brand">{preview?'Предпросмотр':'Бортжурнал'}</h1>
   <div className="journal-writer-actions">
    {!published&&<button type="button" className="secondary-button journal-writer-plain journal-writer-draft" aria-label="Сохранить черновик" title="Сохранить черновик"
     disabled={!canSend||waiting||incomplete||Boolean(skipMissing)||!hasTitle||!!lengthIssue} aria-describedby={lengthIssue?lengthId:undefined} onClick={save}><Save className="journal-writer-draft-icon" size={18} aria-hidden="true"/><span className="journal-writer-draft-label">В черновики</span></button>}
    <button type="button" className="secondary-button journal-writer-plain" aria-label={preview?'К редактированию':'Предпросмотр'}
     aria-pressed={preview} disabled={busy||sessionExpired&&!preview} onPointerDown={event=>{
      if(!preview&&lastField.current===window.document.activeElement)event.preventDefault();
     }} onClick={toggle}>{preview?'Править':'Просмотр'}</button>
    {!published&&canPublish&&<button type="button" className="primary-button" disabled={publishBlocked} aria-describedby={lengthIssue?lengthId:undefined} onClick={publish}>Опубликовать</button>}
    {published&&<button type="button" className="primary-button" aria-label="Сохранить изменения" disabled={publishBlocked} aria-describedby={lengthIssue?lengthId:undefined} onClick={save}>Сохранить</button>}
   </div>
  </header>
  <div hidden={preview} onFocusCapture={event=>{
   if(event.target instanceof window.HTMLElement&&event.target.matches('textarea,input:not([type=file])'))lastField.current=event.target;
  }}>
   <JournalCoverPicker blocks={blocks} disabled={busy||sessionExpired} onChange={id=>change({...document,blocks:blocks.map(block=>{
    if(block.kind!=='image')return block;
    const {cover,...photo}=block;void cover;
    return photo.assetId===id?{...photo,cover:true}:photo;
   })})}/>
   <ArticleComposer workspaceTools wrapTitle autoFocus={false} allowUpload={canSend} document={document} change={change} addPhotos={addPhotos} busy={busy} uploading={uploading} incomplete={incomplete} pending={pending}/>
  </div>
  {preview&&<div className="garage-editor-preview" tabIndex={-1} ref={view}><JournalStory title={title||'Без заголовка'} blocks={blocks} privatePreview/></div>}
  {uploading&&<p role="status">Фото загружаются. Можно продолжать писать.</p>}
  {!waiting&&(incomplete||editorError)&&<div ref={warning} className="garage-journal-warning" tabIndex={-1}>
   <div role="alert">{editorError}{incomplete&&<p>Перед публикацией загрузите или пропустите оставшиеся фото в тексте статьи.</p>}</div>
   {incomplete&&<div className="garage-journal-actions">
    {!published&&<button type="button" className="secondary-button" disabled={!canSend||!hasTitle||!!lengthIssue} aria-describedby={lengthIssue?lengthId:undefined} onClick={saveCheckpoint}>Сохранить текст и загруженные фото</button>}
   </div>}
  </div>}
  {!waiting&&skipMissing&&<div className="garage-journal-actions">
   <button type="button" className="secondary-button" onClick={skipMissing}>Продолжить без незагруженных фото</button>
  </div>}
  {canPublish&&needsPhotoConsent&&<p role="status">Для статьи с фото проверьте <a href="/participant?tab=profile&section=consents">разрешение на публикацию фотографий автомобиля</a>.</p>}
  {lengthIssue&&<p id={lengthId} role="status">{lengthIssue}</p>}
  {issue&&!lengthIssue&&!busy&&!incomplete&&!skipMissing&&(hasTitle||published)&&<p role="status">{issue}{published?' На сайте остаётся прежняя версия.':''}</p>}
 </section>;
}
