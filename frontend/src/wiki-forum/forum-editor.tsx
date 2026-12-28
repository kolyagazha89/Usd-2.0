import {lazy,Suspense,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import type {DocumentBlock} from '../garage-journal/document-engine/model';
import {clearForumDraft,forumTagsInput,readForumDraft,saveForumDraft,type ForumPayload} from './forum-draft';
import type {ForumCategory} from './forum-api';
const Editor=lazy(()=>import('../garage-journal/UnifiedArticleDocument').then(m=>({default:m.UnifiedArticleDocument})));
export const emptyDocument=():DocumentBlock[]=>[{kind:'paragraph',text:''}];
export function usableDocument(blocks:DocumentBlock[]){
 // The canonical editor emits empty paragraphs while typing. Do not send
 // blank formatting nodes or private media IDs to the forum API.
 return blocks.filter(block=>block.kind!=='image'&&(block.kind==='list'?block.items.some(i=>i.trim()):block.text.trim())).map(block=>block.kind==='list'?{...block,items:block.items.filter(i=>i.trim()),...(block.itemRuns?{itemRuns:block.itemRuns.filter((_,i)=>block.items[i].trim())}:{})}:block);
}
export function ForumEditor({initial,titleLabel,categories,category,initialTitle='',initialTags=[],replyLabel,onCancel,onSend,onLockChange,editing=false,submitLabel='Опубликовать',draftKey,replyToId,replyAvailable=true}:{
 initial?:DocumentBlock[];titleLabel?:boolean;categories?:ForumCategory[];category?:string;initialTitle?:string;initialTags?:string[];replyLabel?:string;onCancel?:()=>void;onLockChange?:(locked:boolean)=>void;
 onSend:(data:ForumPayload)=>Promise<void>;editing?:boolean;submitLabel?:string;draftKey?:string;replyToId?:string;replyAvailable?:boolean;
}){
 const categoryId=useId();
 const [recovered]=useState(()=>readForumDraft(draftKey));
 const [title,setTitle]=useState(recovered?.title??initialTitle),[cat,setCat]=useState(recovered?.category??category??''),[tags,setTags]=useState(recovered?.tags??initialTags.join(', ')),[blocks,setBlocks]=useState(recovered?.blocks??initial??emptyDocument());
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(!!recovered?.pending),[abandon,setAbandon]=useState(false);
 const pending=useRef<ForumPayload|null>(recovered?.pending??null),requestKey=useRef(recovered?.requestKey??crypto.randomUUID());
 const completed=useRef(false);
 const pristine=JSON.stringify({title:initialTitle,category:category??'',tags:initialTags.join(', '),blocks:initial??emptyDocument()});
 const snapshot=()=>{if(!pending.current&&!replyToId&&JSON.stringify({title,category:cat,tags,blocks})===pristine){clearForumDraft(draftKey);return}saveForumDraft(draftKey,{title,category:cat,tags,blocks:blocks.filter(b=>b.kind!=='image'),requestKey:requestKey.current,...(replyToId?{replyToId}:{}),...(pending.current?{pending:pending.current}:{})})};
 useEffect(()=>{if(!completed.current)snapshot()},[title,cat,tags,blocks,replyToId,uncertain,busy]);
 const send=async(event:FormEvent)=>{
  event.preventDefault();if(busy||!replyAvailable)return;
  const document=usableDocument(blocks);
  const parsedTags=forumTagsInput(tags);
  if(!pending.current){
   if(titleLabel&&title.trim().length<5){setError('Заголовок должен содержать не менее 5 символов.');return}
   if(categories&&!categories.some(c=>c.slug===cat)){setError('Выберите доступную категорию.');return}
   if(!document.length){setError('Введите текст обсуждения.');return}
   if(document.length>40||document.map(b=>b.kind==='list'?b.items.join('\n'):b.kind==='image'?'':b.text).join('\n').length>12000){setError('До 40 блоков и 12 000 знаков.');return}
   if(!parsedTags){setError('До шести разных тегов, каждый до 24 символов: буквы, цифры, дефис или подчёркивание.');return}
  }
  const data=pending.current??{requestKey:requestKey.current,document,...(titleLabel?{title:title.trim(),tags:parsedTags}:{}),...(categories?{category:cat}:{}),...(replyToId?{replyToId}:{})};
  if(data.replyToId!==replyToId){setError('Получатель ответа изменился. Верните исходную ссылку.');return}
  pending.current=data;snapshot();setBusy(true);setError('');
  try{await onSend(data);completed.current=true;clearForumDraft(draftKey);pending.current=null;requestKey.current=crypto.randomUUID();setUncertain(false)}
  catch(e){const status=(e as Error&{status?:number}).status;
   if(status&&status<500&&!uncertain){pending.current=null;requestKey.current=crypto.randomUUID();setUncertain(false);setError(e instanceof Error?e.message:'Не удалось сохранить.')}
   else{setUncertain(true);setError(status&&status<500?'Не удалось подтвердить предыдущую отправку. Исходный запрос сохранён; проверьте доступность темы и профиля.':editing?'Ответ сервера не подтверждён. Проверьте актуальную версию перед изменением текста.':'Ответ сервера не подтверждён. Повторите отправку без изменения текста — это не создаст дубль.')}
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
  {!editing&&<p className="forum-editor-help">До 40 блоков и 12 000 знаков. Черновик сохраняется в этой вкладке. Не публикуйте личные данные и опасные советы.</p>}
  {recovered&&<p className="forum-muted" role="status">{recovered.pending&&uncertain?'Восстановлена неподтверждённая отправка. Повторится тот же запрос.':'Восстановлен ваш черновик.'}</p>}
  {uncertain&&<div className="forum-inline-confirm">{abandon?<><p>Предыдущая отправка могла пройти. Проверьте обсуждение перед новой отправкой, чтобы не создать дубль. Текст останется в черновике.</p><div className="forum-action-row"><button type="button" className="forum-secondary" disabled={busy} onClick={()=>{pending.current=null;requestKey.current=crypto.randomUUID();setUncertain(false);setAbandon(false);setError('');snapshot()}}>Оставить текст, прекратить повтор</button><button type="button" className="forum-quiet" onClick={()=>setAbandon(false)}>Назад</button></div></>:<button type="button" className="forum-quiet" disabled={busy} onClick={()=>setAbandon(true)}>Отказаться от повтора</button>}</div>}
  {error&&<p className="forum-error" role="alert">{error}</p>}
  <div className="forum-action-row"><button type="submit" className="forum-primary" disabled={busy||!replyAvailable}>{busy?'Отправляем…':uncertain?'Повторить отправку':submitLabel}</button>{onCancel&&<button type="button" className="forum-secondary" onClick={onCancel} disabled={busy||uncertain}>Отмена</button>}</div>
 </form>
}
