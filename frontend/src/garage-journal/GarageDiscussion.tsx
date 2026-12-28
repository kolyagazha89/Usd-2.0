import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {Flag,Heart,MessageCircle} from 'lucide-react';
import {apiDelete,apiPost,apiPut} from '../api';
import {Link} from '../public/PremiumUI';
import {journalCarPath,journalLink,journalMessage,type JournalPage,useJournalPage} from './journal-api';
import GarageCommentThread,{type GarageComment,type CommentReaction} from './GarageCommentThread';
import './garage-discussion.css';

type Thread=JournalPage<GarageComment>&{likes:number;liked?:boolean;canComment?:boolean};
type Report={commentId?:string;reason:'SPAM'|'ABUSE'|'OTHER';note:string};

function readableThread(value:Thread):boolean{
 return Array.isArray(value.items)&&(value.likes==null||Number.isSafeInteger(value.likes))&&value.items.every(row=>
  row!=null&&typeof row.id==='string'&&typeof row.body==='string'&&typeof row.author==='string'&&
  typeof row.createdAt==='string'&&typeof row.updatedAt==='string'&&
  (row.replyToAuthor==null||typeof row.replyToAuthor==='string')&&(row.likes==null||Number.isSafeInteger(row.likes)));
}

export default function GarageDiscussion({carId,entryId,accountId}:{carId:string;entryId:string;accountId?:string}){
 return <ArticleDiscussion base={journalCarPath(carId)+'/articles/'+encodeURIComponent(entryId)} returnPath={journalLink(carId,entryId)} accountId={accountId}/>;
}

export function ArticleDiscussion({base,returnPath,accountId,studio=false}:{base:string;returnPath:string;accountId?:string;studio?:boolean}){
 const titleId=useId(),reportId=useId();
 const [page,setPage]=useState(0),[body,setBody]=useState('');
 const [report,setReport]=useState<Report|null>(null);
 const [reaction,setReaction]=useState<CommentReaction|null>(null),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState('');
 const request=useRef<{key:string;body:string}|null>(null),submitting=useRef(false);
 // Comments are public only while their author remains eligible. Do not retain
 // an old response when a revalidation fails; refetch on return to the tab.
 const {data:response,error,refresh}=useJournalPage<GarageComment,Thread>(base+'/discussion'+(accountId?'/me':'')+'?page='+page);
 const refreshRef=useRef(refresh);refreshRef.current=refresh;
 useEffect(()=>{
  const visible=()=>{if(document.visibilityState==='visible')refreshRef.current();};
  const restored=(event:PageTransitionEvent)=>{if(event.persisted)refreshRef.current();};
  const changed=()=>refreshRef.current();
  document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restored);window.addEventListener('usd:participant-publication-changed',changed);
  return()=>{document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restored);window.removeEventListener('usd:participant-publication-changed',changed);};
 },[]);
 // The optional discussion must never take down the published article when an
 // older/caching proxy supplies an incompatible 200 response.
 const invalid=response!=null&&!readableThread(response);
 const data=invalid?null:response;
 useEffect(()=>{setReaction(null)},[data?.likes,data?.liked,data?.canComment]);
 const canComment=Boolean(accountId&&data?.canComment===true);
 const returnTo='/login?next='+encodeURIComponent(returnPath);
 const liked=reaction?.liked??data?.liked??false;
 const likes=reaction?.likes??data?.likes??0;

 async function run(action:()=>Promise<string>){
  if(submitting.current)return;
  submitting.current=true;setBusy(true);setFeedback('');setFailure('');
  try{setFeedback(await action())}
  catch(e){setFailure(journalMessage(e,'Не удалось выполнить действие. Повторите попытку.'));if((e as {status?:number}|null)?.status===403)refresh()}
  finally{submitting.current=false;setBusy(false)}
 }
 function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const text=body.trim();
  if(!canComment||!text)return;
  void run(async()=>{
   if(request.current?.body!==text)request.current={body:text,key:crypto.randomUUID()};
   await apiPost(base+'/comments',{body:text,requestKey:request.current.key});
   request.current=null;setBody('');setPage(0);refresh();
   return 'Комментарий опубликован.';
  });
 }
 function reportComment(commentId:string){
  setReport({commentId,reason:'SPAM',note:''});
  requestAnimationFrame(()=>document.getElementById(reportId+'-reason')?.focus());
 }
 const notFound=(error as {status?:number}|null)?.status===404;
 if(notFound)return null;
 return <section className={studio?"studio-work-discussion garage-discussion":"p-section garage-discussion"} aria-labelledby={titleId} aria-busy={busy}>
  <header className="garage-journal-heading garage-reader-heading">
   <h2 id={titleId}>Обсуждение</h2>
   {data&&<div className="garage-journal-actions">
    {accountId&&canComment?<button type="button" className={'u-btn '+(studio?'u-quiet studio-work-like':liked?'u-primary':'u-quiet')} aria-label={'Отметка «Нравится», '+likes}
     aria-pressed={liked} disabled={busy} onClick={()=>void run(async()=>{
      setReaction(liked?await apiDelete<CommentReaction>(base+'/reaction'):await apiPut<CommentReaction>(base+'/reaction',{}));
      return '';
     })}><Heart size={17} aria-hidden fill={liked?'currentColor':'none'}/> {likes} <span>Нравится</span></button>:
     accountId?<span className="u-btn u-quiet"><Heart size={17} aria-hidden/> {likes} <span>Нравится</span></span>:
     <Link className="u-btn u-quiet" to={returnTo}><Heart size={17} aria-hidden/> {likes} <span>Войти и оценить</span></Link>}
    {accountId&&!studio&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setReport({reason:'SPAM',note:''})}>
     <Flag size={16} aria-hidden/> Пожаловаться на статью
    </button>}
   </div>}
  </header>
  {!data&&!error&&!invalid&&<p role="status">Загружаем обсуждение…</p>}
  {(Boolean(error)||invalid)&&<p role="alert">Не удалось загрузить обсуждение. <button type="button" className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
  {feedback&&<p role="status">{feedback}</p>}
  {failure&&<p role="alert">{failure}</p>}
  {report&&<form className="u-panel garage-discussion-form" aria-labelledby={reportId} onSubmit={event=>{
   event.preventDefault();
   const payload=report;
   void run(async()=>{await apiPost(base+'/reports',payload);setReport(null);return 'Жалоба отправлена модератору.'});
  }}>
   <h3 id={reportId}>{report.commentId?'Жалоба на комментарий':'Жалоба на статью'}</h3>
   <label htmlFor={reportId+'-reason'}>Причина жалобы</label><select id={reportId+'-reason'} value={report.reason} disabled={busy} onChange={event=>setReport({...report,reason:event.target.value as Report['reason']})}>
    <option value="SPAM">Спам</option><option value="ABUSE">Оскорбление</option><option value="OTHER">Другое</option>
   </select>
   <label htmlFor={reportId+'-note'}>Дополнение</label><textarea id={reportId+'-note'} value={report.note} maxLength={600} rows={2} placeholder="Необязательно" disabled={busy}
    onChange={event=>setReport({...report,note:event.target.value})}/>
   <div className="garage-journal-actions"><button type="submit" className="u-btn u-primary" disabled={busy}>Отправить жалобу</button>
    <button type="button" className="u-btn u-quiet" onClick={()=>setReport(null)} disabled={busy}>Отмена</button></div>
  </form>}
  {accountId&&data&&data.canComment===false&&<div className="garage-discussion-feedback" role="status">
   <p className="garage-discussion-profile-hint">Чтобы писать комментарии, отвечать и оставлять реакции, откройте публичный профиль участника USD.</p>
   <div className="garage-discussion-profile-links">
    <Link to="/participant?tab=profile&section=personal">Настройки профиля</Link>
    <Link to="/participant?tab=profile&section=consents">Согласия на публикацию</Link>
   </div>
  </div>}
  {accountId&&data&&data.canComment===undefined&&<p className="garage-discussion-feedback" role="status">Проверка доступа к комментариям недоступна. <button type="button" className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
  {canComment&&<form className="garage-discussion-form" onSubmit={send} aria-label="Новый комментарий">
   <label>Комментарий<textarea value={body} rows={3} maxLength={1200} required readOnly={busy}
    placeholder={studio?'Что думаете об этой работе?':'Что думаете об этой сборке?'} onChange={event=>setBody(event.target.value)} /></label>
   <button type="submit" className={studio&&!body.trim()?"u-btn u-quiet":"u-btn u-primary"} disabled={busy||!body.trim()}><MessageCircle size={16} aria-hidden/> Отправить комментарий</button>
  </form>}
  {data?.items.length===0&&<p>Комментариев пока нет.{canComment?' Можно начать обсуждение.':''}</p>}
  <ol className="garage-discussion-list" aria-label="Комментарии">{data?.items.map(comment=><GarageCommentThread key={comment.id}
   root={comment} base={base} member={Boolean(accountId)} canComment={canComment} onReport={reportComment} onRefresh={refresh}/>)}</ol>
  {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы обсуждения">
   <button type="button" className="u-btn u-quiet" disabled={busy||!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="u-btn u-quiet" disabled={busy||!data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
