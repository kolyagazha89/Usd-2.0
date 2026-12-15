import {useEffect,useId,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ImagePlus,Trash2} from 'lucide-react';
import type {ArticleBlock} from './journal-api';
import ArticleBody,{JournalPhoto} from './ArticleBody';

export type EditorDocument={title:string;blocks:ArticleBlock[]};
export default function JournalEditor({document,change,addPhotos,save,saveCheckpoint,publish,close,busy,published,canPublish,
 pendingPhotos,nextPhoto,editorError,retryPhotos,skipPhoto}:{
 pendingPhotos:number;nextPhoto?:string;editorError:string;retryPhotos:()=>void;skipPhoto:()=>void;
 document:EditorDocument;change:(document:EditorDocument)=>void;addPhotos:(files:File[])=>void;
 save:()=>void;saveCheckpoint:()=>void;publish:()=>void;close:()=>void;busy:boolean;published:boolean;canPublish:boolean;
}){
 const titleId=useId(),[preview,setPreview]=useState(false);
 const {title,blocks}=document;
 const warning=useRef<HTMLDivElement>(null),titleInput=useRef<HTMLInputElement>(null);
 const incomplete=pendingPhotos>0;
 const insertLocked=busy||blocks.length+pendingPhotos>=40;
 useEffect(()=>{
  const input=titleInput.current;
  if(!input||!input.getClientRects().length)return;
  input.focus({preventScroll:true});
  const rect=input.getBoundingClientRect();
  if(rect.top<96||rect.bottom>window.innerHeight-96)input.scrollIntoView({block:'center',behavior:'instant'});
 },[]);
 useEffect(()=>{
  if(!busy&&(editorError||incomplete))warning.current?.focus();
 },[busy,editorError,incomplete]);
 const update=(index:number,block:ArticleBlock)=>change({...document,blocks:blocks.map((row,i)=>i===index?block:row)});
 const move=(index:number,delta:number)=>{
  const next=blocks.slice();[next[index],next[index+delta]]=[next[index+delta],next[index]];
  change({...document,blocks:next});
 };
 const names={paragraph:'Абзац',heading:'Подзаголовок',quote:'Цитата',list:'Список',link:'Ссылка',image:'Фотография'} as const;
 const add=(kind:'paragraph'|'heading'|'quote'|'list'|'link')=>{
  const block:ArticleBlock=kind==='list'?{kind,items:['']}:kind==='link'?{kind,text:'',href:''}:{kind,text:''};
  change({...document,blocks:[...blocks,block]});
 };
 return <section className="garage-journal-form garage-editor" aria-labelledby={titleId} onDragOver={event=>{
  if(event.dataTransfer.types.includes('Files'))event.preventDefault();
 }} onDrop={event=>{
  if(!event.dataTransfer.files.length)return;
  event.preventDefault();
  const images=Array.from(event.dataTransfer.files).filter(file=>file.type.startsWith('image/'));
  if(images.length&&!busy&&!preview&&!incomplete)addPhotos(images);
 }} onPaste={event=>{
  const images=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));
  if(images.length&&!busy&&!preview&&!incomplete){event.preventDefault();addPhotos(images)}
 }}>
  <header className="garage-journal-heading"><div><span className="eyebrow">USD GARAGE</span><h3 id={titleId}>Редактор статьи</h3></div>
   <button type="button" className="secondary-button" aria-pressed={preview} disabled={busy} onClick={()=>setPreview(!preview)}>{preview?'К редактированию':'Предпросмотр'}</button></header>
  {preview?<div className="garage-editor-preview"><h3>{title||'Без заголовка'}</h3><ArticleBody blocks={blocks} privatePreview/></div>:<>
   <label>Заголовок статьи<input ref={titleInput} maxLength={120} value={title} disabled={busy} placeholder="Например, первый запуск новой системы" onChange={event=>change({...document,title:event.target.value})}/></label>
   <div className="garage-editor-blocks">{blocks.map((block,index)=><div className="garage-editor-block" key={block.kind==='image'?block.assetId:index}>
    <div className="garage-editor-block-head"><small>{index+1}. {names[block.kind]}</small>
     <div className="garage-editor-tools">
      <button type="button" disabled={busy||index===0} aria-label={'Переместить блок '+(index+1)+' выше'} onClick={()=>move(index,-1)}><ArrowUp size={17}/></button>
      <button type="button" disabled={busy||index===blocks.length-1} aria-label={'Переместить блок '+(index+1)+' ниже'} onClick={()=>move(index,1)}><ArrowDown size={17}/></button>
      <button type="button" disabled={busy} aria-label={'Удалить блок '+(index+1)} onClick={()=>change({...document,blocks:blocks.filter((_,i)=>i!==index)})}><Trash2 size={17}/></button>
     </div></div>
    {block.kind==='image'?<>
     <JournalPhoto block={{...block,caption:''}} privatePreview/>
     <label>Подпись к фото<input value={block.caption} maxLength={240} disabled={busy} onChange={event=>update(index,{...block,caption:event.target.value})}/></label>
     <label>Описание фото для доступности<input value={block.alt} maxLength={180} disabled={busy} onChange={event=>update(index,{...block,alt:event.target.value})}/></label>
    </>:block.kind==='list'?<>
     {block.items.map((value,pos)=><div className="garage-editor-list-row" key={pos}><label>Пункт {pos+1} блока {index+1}<input value={value}
      maxLength={240} disabled={busy} onChange={event=>update(index,{...block,items:block.items.map((row,k)=>k===pos?event.target.value:row)})}/></label>
      <button type="button" className="secondary-button" disabled={busy||block.items.length<=1} aria-label={'Убрать пункт '+(pos+1)+' блока '+(index+1)}
       onClick={()=>update(index,{...block,items:block.items.filter((_,k)=>k!==pos)})}><Trash2 size={16} aria-hidden/></button></div>)}
     <button type="button" className="secondary-button" disabled={busy||block.items.length>=12}
      onClick={()=>update(index,{...block,items:[...block.items,'']})}>Добавить пункт</button>
    </>:block.kind==='link'?<>
     <label>Текст ссылки {index+1}<input value={block.text} maxLength={140} disabled={busy}
      onChange={event=>update(index,{...block,text:event.target.value})}/></label>
     <label>HTTPS-ссылка {index+1}<input type="url" value={block.href} maxLength={1000} disabled={busy}
      onChange={event=>update(index,{...block,href:event.target.value})}/></label>
    </>:block.kind==='quote'?<label>Цитата {index+1}<textarea rows={3} value={block.text} maxLength={1000} disabled={busy}
      onChange={event=>update(index,{...block,text:event.target.value})}/></label>:
    block.kind==='heading'?<label>Подзаголовок {index+1}<input value={block.text} maxLength={120} disabled={busy} onChange={event=>update(index,{...block,text:event.target.value})}/></label>:
     <label>Абзац {index+1}<textarea rows={4} maxLength={2500} value={block.text} disabled={busy} placeholder="Расскажите, что сделали и что получилось" onChange={event=>update(index,{...block,text:event.target.value})}/></label>}
   </div>)}</div>
   <div className="garage-journal-actions garage-editor-insert">
    <button type="button" className="secondary-button" disabled={insertLocked} onClick={()=>add('paragraph')}>Добавить абзац</button>
    <button type="button" className="secondary-button" disabled={insertLocked} onClick={()=>add('heading')}>Добавить подзаголовок</button>
    <button type="button" className="secondary-button" disabled={insertLocked} onClick={()=>add('list')}>Добавить список</button>
    <button type="button" className="secondary-button" disabled={insertLocked} onClick={()=>add('quote')}>Добавить цитату</button>
    <button type="button" className="secondary-button" disabled={insertLocked} onClick={()=>add('link')}>Добавить ссылку</button>
    <label className="secondary-button garage-editor-file"><ImagePlus size={17}/>Добавить фото<input type="file" aria-label="Добавить фото" multiple accept="image/jpeg,image/png,image/webp" disabled={insertLocked||incomplete} onChange={event=>{addPhotos(Array.from(event.target.files??[]));event.target.value=''}}/></label>
   </div>
   <small>Фото можно перетащить в редактор или вставить из буфера. До 8 фото, каждое до 10 МБ.</small>
  </>}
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
