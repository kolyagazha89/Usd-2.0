import {useState} from 'react';
import {apiPatch} from '../api';
import {journalDate,journalLink,journalMessage,useJournalPage} from './journal-api';
import './garage-discussion.css';

type Report={id:string;reason:'SPAM'|'ABUSE'|'OTHER';note:string;createdAt:string;commentId:string|null;
 entry:{id:string;title:string;status:string;version:number;car:{id:string;brand:string;model:string}};
 comment:{body:string;state:string}|null};
const reasons={SPAM:'Спам',ABUSE:'Оскорбление',OTHER:'Другая причина'} as const;

export default function GarageDiscussionModeration({onChange}:{onChange:()=>void}){
 const [page,setPage]=useState(0),[request,setRequest]=useState<{id:string;action:'DISMISS'|'HIDE';note:string}|null>(null);
 const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState<{failed:boolean;text:string}|null>(null);
 const {data,error,refresh}=useJournalPage<Report>('/garage-journal/admin/reports?page='+page);
 async function resolve(){
  if(!request||busy||!request.note.trim())return;
  setBusy(true);setFeedback(null);
  try{
   await apiPatch('/garage-journal/admin/reports/'+encodeURIComponent(request.id),{action:request.action,note:request.note.trim()});
   setRequest(null);refresh();onChange();setFeedback({failed:false,text:'Жалоба обработана.'});
  }catch(e){setFeedback({failed:true,text:journalMessage(e,'Не удалось обработать жалобу.')})}
  finally{setBusy(false)}
 }
 return <div aria-busy={busy}>
  {!data&&!error&&<p role="status">Загружаем жалобы…</p>}
  {Boolean(error)&&<p role="alert">Не удалось загрузить жалобы. <button type="button" className="secondary-button" onClick={refresh}>Повторить</button></p>}
  {feedback&&<p role={feedback.failed?'alert':'status'}>{feedback.text}</p>}
  {data?.items.length===0&&<p>Открытых жалоб нет.</p>}
  <ul className="garage-journal-list">{data?.items.map(item=><li key={item.id}>
   <small>{item.entry.car.brand} {item.entry.car.model} · {journalDate(item.createdAt)}</small>
   <h3>{item.entry.title}</h3>
   <p>{item.commentId?'Комментарий':'Статья'} · {reasons[item.reason]}</p>
   {item.comment?.state==='VISIBLE'&&<blockquote className="garage-report-quote">{item.comment.body}</blockquote>}
   {item.note&&<p className="garage-journal-text">{item.note}</p>}
   <div className="garage-journal-actions">
    {item.entry.status==='PUBLISHED'&&<a href={journalLink(item.entry.car.id,item.entry.id)} className="secondary-button" target="_blank" rel="noopener noreferrer">Открыть статью</a>}
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>setRequest({id:item.id,action:'DISMISS',note:''})}>Отклонить жалобу</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>setRequest({id:item.id,action:'HIDE',note:''})}>
     {item.commentId?'Скрыть комментарий':'Снять статью'}
    </button>
   </div>
   {request?.id===item.id&&<form className="garage-journal-form" onSubmit={event=>{event.preventDefault();void resolve()}}>
    <label>Причина решения<textarea rows={3} maxLength={600} required value={request.note} disabled={busy}
     onChange={event=>setRequest({...request,note:event.target.value})}/></label>
    <div className="garage-journal-actions"><button type="submit" className="primary-button" disabled={busy||!request.note.trim()}>
     {request.action==='HIDE'?(item.commentId?'Подтвердить скрытие':'Подтвердить снятие'):'Подтвердить отклонение'}
    </button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setRequest(null)}>Отмена</button></div>
   </form>}
  </li>)}</ul>
  {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы жалоб">
   <button type="button" className="secondary-button" disabled={busy||!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="secondary-button" disabled={busy||!data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </div>;
}
