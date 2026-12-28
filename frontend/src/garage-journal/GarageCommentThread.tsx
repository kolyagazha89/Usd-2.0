import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {ChevronDown,Flag,Heart,MessageCircle} from 'lucide-react';
import {apiDelete,apiGet,apiPatch,apiPost,apiPut} from '../api';
import {Link} from '../public/PremiumUI';
import {journalDate,journalMessage,type JournalPage} from './journal-api';

export type CommentReaction={likes:number;liked:boolean};
export type GarageComment={
 id:string;body:string;author:string;authorParticipantId?:string;createdAt:string;updatedAt:string;mine?:true;version?:number;
 likes?:number;liked?:boolean;replyCount?:number;replyToAuthor?:string;
};
type Feedback={text:string;failed?:true};
type Draft={body:string;attempt?:{body:string;key:string}};

function commentPath(base:string,id:string){return base+'/comments/'+encodeURIComponent(id)}
function statusOf(error:unknown){return (error as {status?:number}|null)?.status}
function unavailable(error:unknown){return [401,403,404].includes(statusOf(error)??0)}
const replyLabel=(count:number)=>count%100>=11&&count%100<=14?'ответов':count%10===1?'ответ':count%10>=2&&count%10<=4?'ответа':'ответов';

function CommentLine({comment,base,member,social,canComment,replyBusy,onReply,onReport,onChange}:{
 comment:GarageComment;base:string;member:boolean;social:boolean;canComment:boolean;replyBusy:boolean;onReply:()=>void;onReport:()=>void;onChange:(removed:boolean)=>void;
}){
 const initial={likes:comment.likes??0,liked:comment.liked??false};
 const [reaction,setReaction]=useState<CommentReaction|null>(null);
 const [edit,setEdit]=useState<string|null>(null),[confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState<Feedback|null>(null);
 const submitting=useRef(false),editField=useRef<HTMLTextAreaElement>(null),editButton=useRef<HTMLButtonElement>(null);
 const editing=edit!==null;
 const {liked,likes}=reaction??initial;
 const path=commentPath(base,comment.id);
 useEffect(()=>{setReaction(null)},[comment.likes,comment.liked]);
 useEffect(()=>{if(editing)editField.current?.focus()},[editing]);

 async function run(action:()=>Promise<void>){
  if(submitting.current)return;
  submitting.current=true;setBusy(true);setFeedback(null);
  try{await action()}
  catch(error){
   setFeedback({text:journalMessage(error,'Не удалось выполнить действие. Повторите попытку.'),failed:true});
   if(unavailable(error))onChange(false);
  }finally{submitting.current=false;setBusy(false)}
 }
 async function mutate(action:'EDIT'|'REMOVE'){
  if(!comment.mine||!comment.version)return;
  await run(async()=>{
   await apiPatch(path,{action,version:comment.version,...(action==='EDIT'?{body:edit?.trim()}:{})});
   setEdit(null);setConfirm(false);
   setFeedback({text:'Комментарий обновлён.'});
   onChange(action==='REMOVE');
   if(action==='EDIT')requestAnimationFrame(()=>editButton.current?.focus());
  });
 }
 return <div className="garage-comment-line">
  <div className="garage-comment-meta">
   <strong>{comment.authorParticipantId?<Link to={'/participants/'+encodeURIComponent(comment.authorParticipantId)}>{comment.author}</Link>:comment.author}{comment.mine&&comment.author!=='Вы'?' · вы':''}</strong>
   <time dateTime={comment.createdAt}>{journalDate(comment.createdAt)}{comment.updatedAt!==comment.createdAt?' · изменён':''}</time>
  </div>
  {comment.replyToAuthor&&<span className="garage-comment-target"><MessageCircle size={13} aria-hidden/> В ответ: {comment.replyToAuthor}</span>}
  {editing?<form className="garage-discussion-edit" onSubmit={event=>{event.preventDefault();void mutate('EDIT')}}>
   <label>Текст комментария<textarea ref={editField} value={edit} rows={3} maxLength={1200} readOnly={busy} required
    onChange={event=>setEdit(event.target.value)}/></label>
   <div className="garage-journal-actions"><button type="submit" className="u-btn u-primary" disabled={busy||!edit.trim()}>Сохранить</button>
    <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>{setEdit(null);requestAnimationFrame(()=>editButton.current?.focus())}}>Отмена</button></div>
  </form>:<p className="garage-comment-body">{comment.body}</p>}
  {member&&!editing&&!confirm&&<div className="garage-comment-actions">
   {social&&canComment&&<><button type="button" className="garage-discussion-action" aria-label="Нравится комментарий" aria-pressed={liked} disabled={busy}
    onClick={()=>void run(async()=>{
     setReaction(liked?await apiDelete<CommentReaction>(path+'/reaction'):await apiPut<CommentReaction>(path+'/reaction',{}));
    })}><Heart size={17} aria-hidden fill={liked?'currentColor':'none'}/><span aria-live="polite">{likes}</span></button>
   <button type="button" className="garage-discussion-action" disabled={busy||replyBusy} onClick={onReply}>Ответить</button></>}
   <div className="garage-comment-manage">{comment.mine?<>
    <button ref={editButton} type="button" className="garage-discussion-action" aria-label="Изменить комментарий" disabled={busy} onClick={()=>setEdit(comment.body)}>Изменить</button>
    <button type="button" className="garage-discussion-action" aria-label="Удалить комментарий" disabled={busy} onClick={()=>setConfirm(true)}>Удалить</button>
   </>:<button type="button" className="garage-discussion-action" disabled={busy} onClick={onReport}
    aria-label="Пожаловаться на комментарий" title="Пожаловаться на комментарий"><Flag size={16} aria-hidden/></button>}</div>
  </div>}
  {(!member||!canComment)&&likes>0&&<span className="garage-comment-likes" aria-label={likes+' отметок «Нравится»'}><Heart size={15} aria-hidden/> {likes}</span>}
  {confirm&&<div className="garage-journal-actions">
   <span>Удалить ваш комментарий?</span><button type="button" className="u-btn u-primary" disabled={busy} onClick={()=>void mutate('REMOVE')}>Удалить</button>
   <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setConfirm(false)}>Отмена</button>
  </div>}
  {feedback&&<p className="garage-discussion-feedback" role={feedback.failed?'alert':'status'}>{feedback.text}</p>}
 </div>;
}

export default function GarageCommentThread({root,base,member,canComment,onReport,onRefresh}:{
 root:GarageComment;base:string;member:boolean;canComment:boolean;onReport:(commentId:string)=>void;onRefresh:()=>void;
}){
 const [expanded,setExpanded]=useState(false);
 const [query,setQuery]=useState({pages:1,revision:0});
 const [remote,setRemote]=useState<{items:GarageComment[];hasMore:boolean;revision:number;pages:number}|null>(null);
 const [error,setError]=useState<unknown>(null);
 const [target,setTarget]=useState<string|null>(null);
 const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 const [feedback,setFeedback]=useState<Feedback|null>(null),[busy,setBusy]=useState(false);
 const [justPublished,setJustPublished]=useState<GarageComment[]>([]);
 const submitting=useRef(false),replyField=useRef<HTMLTextAreaElement>(null);
 const lastAnswerButton=useRef<HTMLElement|null>(null),repliesToggle=useRef<HTMLButtonElement>(null);
 const regionId=useId(),path=commentPath(base,root.id)+'/replies'+(member?'/me':'');
 const {revision,pages}=query;
 // A mixed-version deployment must preserve existing comments and article likes.
 const social=typeof root.likes==='number'&&typeof root.replyCount==='number';
 const requestCache=useRef<{revision:number;results:JournalPage<GarageComment>[]}|null>(null);
 const refreshReplies=()=>setQuery(q=>({...q,revision:q.revision+1}));

 useEffect(()=>{
  if(!canComment)setJustPublished([]);
 },[canComment]);
 useEffect(()=>{
  if(!expanded)return;
  const refresh=()=>setQuery(q=>({...q,revision:q.revision+1}));
  const visible=()=>{if(document.visibilityState==='visible')refresh();};
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)refresh();};
  document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);window.addEventListener('usd:participant-publication-changed',refresh);
  return()=>{document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);window.removeEventListener('usd:participant-publication-changed',refresh);};
 },[expanded]);

 useEffect(()=>{
  if(!expanded)return;
  let live=true;
  const cached=requestCache.current;
  const previous=cached?.revision===revision?cached.results.slice(0,pages):[];
  // Fetch only the next page when expanding; on mutation revalidate the visible
  // window so a removed reply does not leave a stale or duplicated row.
  async function load(){
   const results=[...previous];
   while(live&&results.length<pages&&(results.at(-1)?.hasMore??true)){
    // Bound revalidation bursts for long threads.
    const batch=Math.min(3,pages-results.length),start=results.length;
    const next=await Promise.all(Array.from({length:batch},(_,i)=>apiGet<JournalPage<GarageComment>>(path+'?page='+(start+i))));
    const last=next.findIndex(result=>!result.hasMore);
    results.push(...(last===-1?next:next.slice(0,last+1)));
   }
   return results;
  }
  load().then(results=>{
   if(!live)return;
   requestCache.current={revision,results};
   const items=[...new Map(results.flatMap(result=>result.items).map(item=>[item.id,item])).values()];
   setRemote({items,hasMore:results.at(-1)?.hasMore??false,revision,pages});setError(null);
   const ids=new Set(items.map(item=>item.id));
   setJustPublished(local=>local.filter(item=>!ids.has(item.id)&&results.at(-1)?.hasMore));
  }).catch(reason=>{
   if(!live)return;
   requestCache.current=null;setRemote(null);setJustPublished([]);
   setError(reason);
  });
  return()=>{live=false};
 },[expanded,path,pages,revision]);
 useEffect(()=>{if(target)replyField.current?.focus()},[target]);

 const replyItems=[...(remote?.items??[]),...justPublished.filter(local=>!remote?.items.some(item=>item.id===local.id))];
 const loadedTarget=target===root.id?root:replyItems.find(item=>item.id===target);
 const draft=target?drafts[target]:undefined;
 const count=Math.max(root.replyCount??0,replyItems.length);
 const loading=expanded&&!error&&(remote?.revision!==revision||remote?.pages!==pages);
 const lost=unavailable(error);
 function openReply(id:string){
  if(!canComment||submitting.current)return;
  lastAnswerButton.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  setExpanded(true);setTarget(id);setFeedback(null);
  if(target===id)replyField.current?.focus();
 }
 function closeReply(focus=true){
  if(!target)return;
  setDrafts(previous=>{const next={...previous};delete next[target];return next});
  setTarget(null);
  if(focus)requestAnimationFrame(()=>lastAnswerButton.current?.focus());
 }
 function changeDraft(body:string){
  if(!target)return;
  setDrafts(previous=>({...previous,[target]:{...previous[target],body}}));
 }
 function toggle(){
  if(expanded){
   // Collapsing the thread does not discard a partially typed reply.
   setExpanded(false);
  }else{
   setError(null);setRemote(null);setQuery(q=>({pages:target?q.pages:1,revision:q.revision+1}));setExpanded(true);
  }
 }
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const body=draft?.body.trim();
  if(!canComment||!target||!loadedTarget||lost||!body||submitting.current)return;
  const replyToId=target;
  const requestKey=draft?.attempt?.body===body?draft.attempt.key:crypto.randomUUID();
  submitting.current=true;setBusy(true);setFeedback(null);
  setDrafts(previous=>({...previous,[replyToId]:{body:draft?.body??'',attempt:{body,key:requestKey}}}));
  try{
   const saved=await apiPost<{id:string;version:number}>(base+'/comments',{body,replyToId,requestKey});
   // The server accepted this ID. Show the author's confirmed reply even when
   // it is on a not-yet-loaded page; avoid rendering a second copy once read.
   const createdAt=new Date().toISOString();
   setJustPublished(local=>[...local.filter(item=>item.id!==saved.id),{id:saved.id,body,author:'Вы',createdAt,updatedAt:createdAt,mine:true,version:saved.version}]);
   closeReply(false);refreshReplies();onRefresh();setFeedback({text:'Ответ опубликован.'});
   requestAnimationFrame(()=>lastAnswerButton.current?.focus({preventScroll:true}));
  }catch(reason){
   setFeedback({text:journalMessage(reason,'Не удалось отправить ответ. Текст сохранён.'),failed:true});
   if(unavailable(reason)){refreshReplies();onRefresh()}
  }finally{submitting.current=false;setBusy(false)}
 }
 const composer=canComment&&target&&<form className="garage-discussion-edit garage-reply-form" aria-label="Новый ответ" onSubmit={send} aria-busy={busy}>
  <label>{loadedTarget&&!lost?'В ответ: '+loadedTarget.author:'Комментарий больше недоступен'}
   <textarea ref={replyField} value={draft?.body??''} onChange={event=>changeDraft(event.target.value)}
    placeholder="Написать ответ…" rows={2} maxLength={1200} required readOnly={busy}/></label>
  <div className="garage-journal-actions">
   <button type="submit" className="u-btn u-primary" disabled={busy||lost||!loadedTarget||!draft?.body.trim()}>{busy?'Отправляем…':'Отправить ответ'}</button>
   <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>closeReply()}>Отмена</button>
  </div>
   {feedback?.failed&&<p role="alert" className="garage-discussion-feedback">{feedback.text}</p>}
 </form>;
 return <li className="garage-comment-thread">
  <CommentLine key={root.id} base={base} comment={root} member={member} social={social} canComment={canComment} replyBusy={busy} onReply={()=>openReply(root.id)}
   onReport={()=>onReport(root.id)} onChange={()=>{onRefresh();if(expanded)refreshReplies()}}/>
  {Boolean(count||expanded)&&<button ref={repliesToggle} type="button" className="garage-discussion-action garage-reply-toggle"
   aria-expanded={expanded} aria-controls={regionId} disabled={busy} onClick={toggle}>
   <ChevronDown size={16} aria-hidden/>{expanded?'Скрыть ответы':count+' '+replyLabel(count)}
  </button>}
  <div id={regionId} hidden={!expanded} className="garage-comment-branch">
   {loading&&!remote&&<p role="status" className="garage-discussion-feedback">Загружаем ответы…</p>}
   {Boolean(error)&&<p role="alert" className="garage-discussion-feedback">{lost?'Ответы больше недоступны.':'Не удалось загрузить ответы.'}
    {!lost&&<button type="button" className="garage-discussion-action" onClick={()=>{setError(null);refreshReplies()}}>Повторить</button>}</p>}
   {target===root.id&&!lost&&composer}
   {replyItems.length>0&&<ol className="garage-reply-list" aria-label="Ответы">{replyItems.map(reply=><li key={reply.id}>
    <CommentLine base={base} comment={reply} member={member} social={social} canComment={canComment} replyBusy={busy} onReply={()=>openReply(reply.id)} onReport={()=>onReport(reply.id)}
     onChange={removed=>{if(removed)setJustPublished(local=>local.filter(item=>item.id!==reply.id));refreshReplies();onRefresh()}}/>
    {target===reply.id&&!lost&&composer}
   </li>)}</ol>}
   {!loading&&!error&&!replyItems.length&&!target&&<p className="garage-discussion-feedback">Ответов пока нет.</p>}
   {remote?.hasMore&&!error&&<button type="button" className="garage-discussion-action garage-reply-toggle" disabled={loading||busy}
    onClick={()=>setQuery(q=>({...q,pages:q.pages+1}))}>{loading?'Загружаем…':'Ещё ответы'}</button>}
   {(!loadedTarget||lost)&&composer}
   {feedback&&!feedback.failed&&<p role="status" className="garage-discussion-feedback">{feedback.text}</p>}
  </div>
 </li>;
}
