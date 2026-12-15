import {useEffect,useId,useRef,useState} from 'react';
import ArticleBody from './ArticleBody';
import {ArticleComposer,type EditorDocument} from './ArticleComposer';

export type {EditorDocument} from './ArticleComposer';
export default function JournalEditor({document,change,addPhotos,save,saveCheckpoint,publish,close,busy,published,canPublish,
 pendingPhotos,nextPhoto,editorError,retryPhotos,skipPhoto}:{
 pendingPhotos:number;nextPhoto?:string;editorError:string;retryPhotos:()=>void;skipPhoto:()=>void;
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[],position:number,preparedDocument?:EditorDocument)=>void;
 save:()=>void;saveCheckpoint:()=>void;publish:()=>void;close:()=>void;busy:boolean;published:boolean;canPublish:boolean;
}){
 const titleId=useId(),[preview,setPreview]=useState(false);
 const {title,blocks}=document;
 const warning=useRef<HTMLDivElement>(null),incomplete=pendingPhotos>0;
 useEffect(()=>{
  if(!busy&&(editorError||incomplete))warning.current?.focus();
 },[busy,editorError,incomplete]);
 return <section className="garage-journal-form garage-editor" aria-labelledby={titleId}>
  <header className="garage-journal-heading"><div><span className="eyebrow">USD GARAGE</span><h3 id={titleId}>Редактор статьи</h3></div>
   <button type="button" className="secondary-button" aria-pressed={preview} disabled={busy} onClick={()=>setPreview(!preview)}>{preview?'К редактированию':'Предпросмотр'}</button></header>
  {preview?<div className="garage-editor-preview"><h3>{title||'Без заголовка'}</h3><ArticleBody blocks={blocks} privatePreview/></div>:<ArticleComposer document={document} change={change} addPhotos={addPhotos} busy={busy} incomplete={incomplete}/>}
  {!busy&&(incomplete||editorError)&&<div ref={warning} className="garage-journal-warning" tabIndex={-1}>
   <div role="alert">{editorError}{incomplete&&<p>Осталось загрузить фото: {pendingPhotos}. {nextPhoto&&<>Следующее: <bdi>{nextPhoto}</bdi>. </>}Уже добавленные фото и подписи остались в редакторе.</p>}</div>
   {incomplete&&<div className="garage-journal-actions">
    <button type="button" className="secondary-button" onClick={retryPhotos}>Повторить загрузку</button>
    <button type="button" className="secondary-button" onClick={skipPhoto}>Пропустить это фото</button>
    {!published&&<button type="button" className="secondary-button" disabled={!title.trim()} onClick={saveCheckpoint}>Сохранить текст и загруженные фото</button>}
   </div>}
  </div>}
  <div className="garage-journal-actions">
   {!published&&canPublish&&<button type="button" className="primary-button" disabled={busy||incomplete||!title.trim()} onClick={publish}>Опубликовать</button>}
   <button type="button" className={published?'primary-button':'secondary-button'} disabled={busy||incomplete||!title.trim()} onClick={save}>{published?'Сохранить изменения':'Сохранить черновик'}</button>
   <button type="button" className="secondary-button" onClick={close} disabled={busy||incomplete}>Закрыть без сохранения</button>
  </div>
 </section>;
}
