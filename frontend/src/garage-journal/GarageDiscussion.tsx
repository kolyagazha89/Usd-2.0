import {useId,useRef,useState,type FormEvent} from 'react';
import {Flag,Heart,MessageCircle} from 'lucide-react';
import {apiDelete,apiPatch,apiPost,apiPut} from '../api';
import {Link} from '../public/PremiumUI';
import {journalCarPath,journalDate,journalLink,journalMessage,type JournalPage,useJournalPage} from './journal-api';
import './garage-discussion.css';

type Comment={id:string;body:string;author:string;createdAt:string;updatedAt:string;mine?:true;version?:number};
type Thread=JournalPage<Comment>&{likes:number;liked?:boolean};
type Reaction={likes:number;liked:boolean};
type Report={commentId?:string;reason:'SPAM'|'ABUSE'|'OTHER';note:string};

export default function GarageDiscussion({carId,entryId,accountId}:{carId:string;entryId:string;accountId?:string}){
 const base=journalCarPath(carId)+'/articles/'+encodeURIComponent(entryId),titleId=useId(),reportId=useId(),editId=useId();
 const [page,setPage]=useState(0),[body,setBody]=useState(''),[edit,setEdit]=useState<{comment:Comment;body:string}|null>(null);
 const [report,setReport]=useState<Report|null>(null),[remove,setRemove]=useState<Comment|null>(null);
 const [reaction,setReaction]=useState<Reaction|null>(null),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState('');
 const requestKey=useRef<string|null>(null);
 const {data,error,refresh}=useJournalPage<Comment,Thread>(base+'/discussion'+(accountId?'/me':'')+'?page='+page);
 const returnTo='/login?next='+encodeURIComponent(journalLink(carId,entryId));
 const liked=reaction?.liked??data?.liked??false;
 const likes=reaction?.likes??data?.likes??0;

 async function run(action:()=>Promise<string>){
  if(busy)return;
  setBusy(true);setFeedback('');setFailure('');
  try{setFeedback(await action())}
  catch(e){setFailure(journalMessage(e,'Не удалось выполнить действие. Повторите попытку.'))}
  finally{setBusy(false)}
 }
 function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!body.trim())return;
  void run(async()=>{
   requestKey.current??=crypto.randomUUID();
   await apiPost(base+'/comments',{body:body.trim(),requestKey:requestKey.current});
   requestKey.current=null;setBody('');setPage(0);refresh();
   return 'Комментарий опубликован.';
  });
 }
 function changeComment(comment:Comment,action:'EDIT'|'REMOVE',value?:string){
  if(!comment.mine||!comment.version)return;
  void run(async()=>{
   await apiPatch(base+'/comments/'+encodeURIComponent(comment.id),{action,version:comment.version,...(value?{body:value.trim()}:{})});
   setEdit(null);setRemove(null);refresh();
   return action==='REMOVE'?'Комментарий удалён.':'Комментарий обновлён.';
  });
 }
 const notFound=(error as {status?:number}|null)?.status===404;
 if(notFound)return null;
 return <section className="p-section garage-discussion" aria-labelledby={titleId} aria-busy={busy}>
  <header className="garage-journal-heading garage-reader-heading">
   <div><h2 id={titleId}>Обсуждение</h2><p>Вопросы и опыт по этой сборке.</p></div>
   {data&&<div className="garage-journal-actions">
    {accountId?<button type="button" className={'u-btn '+(liked?'u-primary':'u-quiet')} aria-label={'Отметка «Нравится», '+likes}
     aria-pressed={liked} disabled={busy} onClick={()=>void run(async()=>{
      setReaction(liked?await apiDelete<Reaction>(base+'/reaction'):await apiPut<Reaction>(base+'/reaction',{}));
      return '';
     })}><Heart size={17} aria-hidden fill={liked?'currentColor':'none'}/> {likes} <span>Нравится</span></button>:
     <Link className="u-btn u-quiet" to={returnTo}><Heart size={17} aria-hidden/> {likes} <span>Войти и оценить</span></Link>}
    {accountId&&<button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setReport({reason:'SPAM',note:''})}>
     <Flag size={16} aria-hidden/> Пожаловаться на статью
    </button>}
   </div>}
  </header>
  {!data&&!error&&<p role="status">Загружаем обсуждение…</p>}
  {Boolean(error)&&<p role="alert">Не удалось загрузить обсуждение. <button type="button" className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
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
  {accountId&&data&&<form className="u-panel garage-discussion-form" onSubmit={send} aria-label="Новый комментарий">
   <label>Комментарий<textarea value={body} rows={3} maxLength={1200} required disabled={busy}
    placeholder="Например, хорошо ли держится новый короб?" onChange={event=>setBody(event.target.value)} /></label>
   <button type="submit" className="u-btn u-primary" disabled={busy||!body.trim()}><MessageCircle size={16} aria-hidden/> Отправить комментарий</button>
  </form>}
  {data?.items.length===0&&<p>Комментариев пока нет. Можно начать обсуждение.</p>}
  <ol className="garage-discussion-list">{data?.items.map(comment=><li key={comment.id} className="u-panel">
   <div className="garage-journal-heading">
    <strong>{comment.author}{comment.mine?' · вы':''}</strong>
    <small>{journalDate(comment.createdAt)}{comment.updatedAt!==comment.createdAt?' · изменён':''}</small>
   </div>
   {edit?.comment.id===comment.id?<form className="garage-discussion-edit" onSubmit={event=>{event.preventDefault();changeComment(comment,'EDIT',edit.body)}}>
    <label htmlFor={editId}>Текст комментария</label><textarea id={editId} value={edit.body} rows={3} maxLength={1200} disabled={busy} required
     onChange={event=>setEdit({...edit,body:event.target.value})}/>
    <div className="garage-journal-actions"><button type="submit" className="u-btn u-primary" disabled={busy||!edit.body.trim()}>Сохранить</button>
     <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setEdit(null)}>Отмена</button></div>
   </form>:<p>{comment.body}</p>}
   {accountId&&edit?.comment.id!==comment.id&&<div className="garage-journal-actions">
    {remove?.id===comment.id?<><span>Удалить ваш комментарий?</span><button type="button" className="u-btn u-primary"
     disabled={busy} onClick={()=>changeComment(comment,'REMOVE')}>Удалить</button>
     <button type="button" className="u-btn u-quiet" onClick={()=>setRemove(null)} disabled={busy}>Отмена</button></>:comment.mine?
     <><button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setEdit({comment,body:comment.body})}>Изменить комментарий</button>
     <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>setRemove(comment)}>Удалить комментарий</button></>:
     <button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>{setReport({commentId:comment.id,reason:'SPAM',note:''});
      requestAnimationFrame(()=>document.getElementById(reportId)?.scrollIntoView({block:'center',behavior:'smooth'}));}}>
      <Flag size={16} aria-hidden/> Пожаловаться на комментарий
     </button>}
   </div>}
  </li>)}</ol>
  {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы обсуждения">
   <button type="button" className="u-btn u-quiet" disabled={busy||!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="u-btn u-quiet" disabled={busy||!data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
