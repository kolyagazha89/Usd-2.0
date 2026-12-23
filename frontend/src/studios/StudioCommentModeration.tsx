import {useState,type FormEvent} from 'react';
import {apiPatch} from '../api';
import {journalDate,journalMessage,useJournalPage} from '../garage-journal/journal-api';

type Report={id:string;reason:'SPAM'|'ABUSE'|'OTHER';note:string;createdAt:string;work:{title:string;studio:string;href:string}|null;comment:{state:string;body:string}};
const reasons={SPAM:'Спам',ABUSE:'Оскорбление',OTHER:'Другая причина'};
const base='/studio-discussions/admin/reports';

export function StudioCommentModeration(){
 const [open,setOpen]=useState(false);
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Жалобы на комментарии к работам</summary>{open&&<Queue/>}</details>;
}
function Queue(){
 const [page,setPage]=useState(0),[choice,setChoice]=useState<{id:string;action:'HIDE'|'DISMISS'}|null>(null);
 const [note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('');
 const resource=useJournalPage<Report>(base+'?page='+page);
 async function submit(e:FormEvent){
  e.preventDefault();if(!choice||busy||!note.trim())return;
  setBusy(true);setError('');setDone('');
  try{await apiPatch(base+'/'+encodeURIComponent(choice.id),{action:choice.action,note:note.trim()});
   setChoice(null);setNote('');setPage(0);resource.refresh();setDone('Жалоба обработана.');
  }catch(err){setError(journalMessage(err,'Не удалось обработать жалобу.'))}finally{setBusy(false)}
 }
 return <div aria-busy={busy}>
  {!resource.data&&!resource.error&&<p role="status">Загружаем жалобы…</p>}
  {Boolean(resource.error)&&<p role="alert">Не удалось загрузить жалобы. <button onClick={resource.refresh}>Повторить</button></p>}
  {error&&<p role="alert">{error}</p>}{done&&<p role="status">{done}</p>}
  {resource.data?.items.length===0&&<p>Открытых жалоб нет.</p>}
  {resource.data?.items.map(r=><article key={r.id}>
   {r.work?<p>{r.work.studio} · <a href={r.work.href} target="_blank" rel="noopener noreferrer">{r.work.title}</a></p>:<p>Работа больше не опубликована.</p>}
   <h3>{reasons[r.reason]}</h3><time dateTime={r.createdAt}>{journalDate(r.createdAt)}</time>
   {r.comment.state==='VISIBLE'?<blockquote>{r.comment.body}</blockquote>:<p>Комментарий уже недоступен.</p>}
   {r.note&&<p>{r.note}</p>}
   {choice?.id===r.id?<form onSubmit={submit}>
    <label>Причина решения<textarea maxLength={600} required value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
    <button className="primary-button" disabled={busy||!note.trim()}>{choice.action==='HIDE'?'Подтвердить скрытие':'Подтвердить отклонение'}</button>
    <button className="secondary-button" type="button" disabled={busy} onClick={()=>setChoice(null)}>Отмена</button>
   </form>:<div className="garage-journal-actions">{(['DISMISS','HIDE'] as const).map(action=>
    <button key={action} className="secondary-button" disabled={busy} onClick={()=>{setChoice({id:r.id,action});setNote('')}}>
     {action==='HIDE'?'Скрыть комментарий':'Отклонить жалобу'}
    </button>)}</div>}
  </article>)}
  {(page>0||resource.data?.hasMore)&&<nav aria-label="Страницы жалоб на комментарии">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>setPage(page-1)}>Назад</button>
   <button className="secondary-button" disabled={!resource.data?.hasMore||busy} onClick={()=>setPage(page+1)}>Дальше</button></nav>}
 </div>;
}
