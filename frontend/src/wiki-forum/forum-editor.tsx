import {lazy,Suspense,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import type {DocumentBlock} from '../garage-journal/document-engine/model';
import type {ForumCategory} from './forum-api';
const Editor=lazy(()=>import('../garage-journal/UnifiedArticleDocument').then(m=>({default:m.UnifiedArticleDocument})));
export const emptyDocument=():DocumentBlock[]=>[{kind:'paragraph',text:''}];
export function usableDocument(blocks:DocumentBlock[]){
 // The canonical editor emits empty paragraphs while typing. Do not send
 // blank formatting nodes or private media IDs to the forum API.
 return blocks.filter(block=>block.kind!=='image'&&(block.kind==='list'?block.items.some(i=>i.trim()):block.text.trim())).map(block=>block.kind==='list'?{...block,items:block.items.filter(i=>i.trim()),...(block.itemRuns?{itemRuns:block.itemRuns.filter((_,i)=>block.items[i].trim())}:{})}:block);
}
export function ForumEditor({initial,titleLabel,categories,category,initialTitle='',initialTags=[],replyLabel,onCancel,onSend,onLockChange,editing=false,submitLabel='Опубликовать'}:{
 initial?:DocumentBlock[];titleLabel?:boolean;categories?:ForumCategory[];category?:string;initialTitle?:string;initialTags?:string[];replyLabel?:string;onCancel?:()=>void;onLockChange?:(locked:boolean)=>void;
 onSend:(data:{requestKey:string;document:DocumentBlock[];title?:string;category?:string;tags?:string[]})=>Promise<void>;editing?:boolean;submitLabel?:string;
}){
 const categoryId=useId();
 const [title,setTitle]=useState(initialTitle),[cat,setCat]=useState(category??''),[tags,setTags]=useState(initialTags.join(', ')),[blocks,setBlocks]=useState(initial??emptyDocument());
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const pending=useRef<Parameters<typeof onSend>[0]|null>(null),requestKey=useRef(crypto.randomUUID());
 const send=async(event:FormEvent)=>{
  event.preventDefault();if(busy)return;
  const document=usableDocument(blocks);
  if(!pending.current&&(!document.length||(titleLabel&&title.trim().length<5)||(categories&&!cat))){setError('Заполните заголовок, категорию и текст.');return}
  const parsedTags=tags.split(',').map(s=>s.trim()).filter(Boolean);
  if(parsedTags.length>6){setError('Можно добавить не более шести тегов.');return}
  const data=pending.current??{requestKey:requestKey.current,document,...(titleLabel?{title:title.trim(),tags:parsedTags}:{}),...(categories?{category:cat}:{})};
  pending.current=data;setBusy(true);setError('');
  try{await onSend(data);pending.current=null;requestKey.current=crypto.randomUUID();setUncertain(false)}
  catch(e){const status=(e as Error&{status?:number}).status;
   if(status&&status<500){pending.current=null;requestKey.current=crypto.randomUUID();setUncertain(false);setError(e instanceof Error?e.message:'Не удалось сохранить.')}
   else{setUncertain(true);setError('Ответ сервера не подтверждён. Повторите отправку без изменения текста — это не создаст дубль.')}
  } finally {setBusy(false)}
 };
 const locked=busy||uncertain;
 useEffect(()=>{onLockChange?.(locked);return()=>onLockChange?.(false)},[locked,onLockChange]);
 return <form className="wiki-forum-editor" onSubmit={send} aria-label={titleLabel?'Редактор темы':'Редактор ответа'}>
  {replyLabel&&<p className="forum-reply-reference">Ответ участнику <strong>{replyLabel}</strong></p>}
  {titleLabel&&<label>Заголовок<input maxLength={140} required disabled={locked} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Коротко сформулируйте вопрос"/></label>}
  {categories&&<label htmlFor={categoryId}>Категория<select id={categoryId} aria-label="Категория" required disabled={locked} value={cat} onChange={e=>setCat(e.target.value)}><option value="">Выберите раздел</option>{categories.map(c=><option key={c.id} value={c.slug}>{c.title}</option>)}</select></label>}
  {titleLabel&&<label>Теги <span className="forum-field-hint">до 6, через запятую</span><input disabled={locked} value={tags} maxLength={150} onChange={e=>setTags(e.target.value)} placeholder="dsp, акустика, настройка"/></label>}
  <div className="forum-document-label">Текст</div>
  <div className="forum-rich-editor"><Suspense fallback={<p role="status">Загружается редактор…</p>}><Editor theme="dark" blocks={blocks} onChange={setBlocks} readOnly={locked}/></Suspense></div>
  {!editing&&<p className="forum-editor-help">Используйте форматирование, списки и безопасные HTTPS-ссылки. Не публикуйте личные данные и опасные советы.</p>}
  {error&&<p className="forum-error" role="alert">{error}</p>}
  <div className="forum-action-row"><button type="submit" className="forum-primary" disabled={busy}>{busy?'Отправляем…':uncertain?'Повторить отправку':submitLabel}</button>{onCancel&&<button type="button" className="forum-secondary" onClick={onCancel} disabled={busy||uncertain}>Отмена</button>}</div>
 </form>
}
