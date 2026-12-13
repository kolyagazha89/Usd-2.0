import {useId,useState} from 'react';
import {ArrowDown,ArrowUp,ImagePlus,Trash2} from 'lucide-react';
import type {ArticleBlock} from './journal-api';
import ArticleBody,{JournalPhoto} from './ArticleBody';

export type EditorDocument={title:string;blocks:ArticleBlock[]};
export default function JournalEditor({document,change,addPhotos,save,publish,close,busy,published,canPublish}:{
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[])=>void;
 save:()=>void;publish:()=>void;close:()=>void;busy:boolean;published:boolean;canPublish:boolean;
}){
 const titleId=useId(),[preview,setPreview]=useState(false);
 const {title,blocks}=document;
 const update=(index:number,block:ArticleBlock)=>change({...document,blocks:blocks.map((row,i)=>i===index?block:row)});
 const move=(index:number,delta:number)=>{
  const next=blocks.slice();[next[index],next[index+delta]]=[next[index+delta],next[index]];
  change({...document,blocks:next});
 };
 const add=(kind:'paragraph'|'heading')=>change({...document,blocks:[...blocks,{kind,text:''}]});
 return <section className="garage-journal-form garage-editor" aria-labelledby={titleId} onPaste={event=>{
  const images=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));
  if(images.length&&!busy){event.preventDefault();addPhotos(images)}
 }}>
  <header className="garage-journal-heading"><div><span className="eyebrow">USD GARAGE</span><h3 id={titleId}>Редактор статьи</h3></div>
   <button type="button" className="secondary-button" aria-pressed={preview} disabled={busy} onClick={()=>setPreview(!preview)}>{preview?'К редактированию':'Предпросмотр'}</button></header>
  {preview?<div className="garage-editor-preview"><h3>{title||'Без заголовка'}</h3><ArticleBody blocks={blocks} privatePreview/></div>:<>
   <label>Заголовок статьи<input maxLength={120} value={title} disabled={busy} placeholder="Например, первый запуск новой системы" onChange={event=>change({...document,title:event.target.value})}/></label>
   <div className="garage-editor-blocks">{blocks.map((block,index)=><div className="garage-editor-block" key={block.kind==='image'?block.assetId:index}>
    <div className="garage-editor-block-head"><small>{index+1}. {block.kind==='image'?'Фотография':block.kind==='heading'?'Подзаголовок':'Абзац'}</small>
     <div className="garage-editor-tools">
      <button type="button" disabled={busy||index===0} aria-label={'Переместить блок '+(index+1)+' выше'} onClick={()=>move(index,-1)}><ArrowUp size={17}/></button>
      <button type="button" disabled={busy||index===blocks.length-1} aria-label={'Переместить блок '+(index+1)+' ниже'} onClick={()=>move(index,1)}><ArrowDown size={17}/></button>
      <button type="button" disabled={busy} aria-label={'Удалить блок '+(index+1)} onClick={()=>change({...document,blocks:blocks.filter((_,i)=>i!==index)})}><Trash2 size={17}/></button>
     </div></div>
    {block.kind==='image'?<>
     <JournalPhoto block={{...block,caption:''}} privatePreview/>
     <label>Подпись к фото<input value={block.caption} maxLength={240} disabled={busy} onChange={event=>update(index,{...block,caption:event.target.value})}/></label>
     <label>Описание фото для доступности<input value={block.alt} maxLength={180} disabled={busy} onChange={event=>update(index,{...block,alt:event.target.value})}/></label>
    </>:block.kind==='heading'?<label>Подзаголовок {index+1}<input value={block.text} maxLength={120} disabled={busy} onChange={event=>update(index,{...block,text:event.target.value})}/></label>:
     <label>Абзац {index+1}<textarea rows={4} maxLength={2500} value={block.text} disabled={busy} placeholder="Расскажите, что сделали и что получилось" onChange={event=>update(index,{...block,text:event.target.value})}/></label>}
   </div>)}</div>
   <div className="garage-journal-actions garage-editor-insert">
    <button type="button" className="secondary-button" disabled={busy||blocks.length>=40} onClick={()=>add('paragraph')}>Добавить абзац</button>
    <button type="button" className="secondary-button" disabled={busy||blocks.length>=40} onClick={()=>add('heading')}>Добавить подзаголовок</button>
    <label className="secondary-button garage-editor-file"><ImagePlus size={17}/>Добавить фото<input type="file" aria-label="Добавить фото" multiple accept="image/jpeg,image/png,image/webp" disabled={busy||blocks.length>=40} onChange={event=>{addPhotos(Array.from(event.target.files??[]));event.target.value=''}}/></label>
   </div>
   <small>Фото можно вставить из буфера. До 8 фото, каждое до 10 МБ.</small>
  </>}
  <div className="garage-journal-actions">
   {!published&&canPublish&&<button type="button" className="primary-button" disabled={busy||!title.trim()} onClick={publish}>Опубликовать</button>}
   <button type="button" className={published?'primary-button':'secondary-button'} disabled={busy||!title.trim()} onClick={save}>{published?'Сохранить изменения':'Сохранить черновик'}</button>
   <button type="button" className="secondary-button" onClick={close} disabled={busy}>Закрыть</button>
  </div>
 </section>;
}
