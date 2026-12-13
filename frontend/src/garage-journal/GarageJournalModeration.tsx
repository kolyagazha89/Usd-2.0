import {useState,type ComponentType} from 'react';
import {apiPatch} from '../api';
import {journalDate,journalMessage,type ModeratorEntry,useJournalPage} from './journal-api';
import './garage-journal.css';

export default function GarageJournalModeration({PageFrame}:{PageFrame:ComponentType<any>}){
 const [mode,setMode]=useState<'pending'|'published'>('pending'),[page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<ModeratorEntry>('/garage-journal/admin?mode='+mode+'&page='+page);
 const [reject,setReject]=useState<string|null>(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState<{error:boolean;text:string}|null>(null);
 async function decide(entry:ModeratorEntry,action:'APPROVE'|'REJECT'){
  if(busy)return;setBusy(true);setFeedback(null);
  try{
   await apiPatch('/garage-journal/admin/'+encodeURIComponent(entry.id),{action,version:entry.version,...(action==='REJECT'?{reason}:{})});
   setReject(null);setReason('');setFeedback({error:false,text:action==='APPROVE'?'Запись опубликована.':'Запись возвращена автору.'});refresh();
  }catch(e){setFeedback({error:true,text:journalMessage(e,'Не удалось сохранить решение.')})}
  finally{setBusy(false)}
 }
 return <PageFrame title="Модерация бортжурнала" subtitle="Записи владельцев о сборке автомобилей">
  <section className="panel garage-journal" aria-busy={busy}>
   {!data&&!error&&<p role="status">Загружаем записи…</p>}
   {Boolean(error)&&<p role="alert">Не удалось загрузить записи. <button className="secondary-button" onClick={refresh}>Повторить</button></p>}
   {data&&!data.enabled&&<p>Пилот бортжурнала пока отключён.</p>}
   {data?.enabled&&<>
    <div className="garage-journal-actions" aria-label="Раздел проверки">
     <button className="secondary-button" disabled={busy} aria-pressed={mode==='pending'} onClick={()=>{setMode('pending');setPage(0);setReject(null)}}>На проверке</button>
     <button className="secondary-button" disabled={busy} aria-pressed={mode==='published'} onClick={()=>{setMode('published');setPage(0);setReject(null)}}>Опубликованные</button>
    </div>
    {feedback&&<p role={feedback.error?'alert':'status'}>{feedback.text}</p>}
    {!data.items.length&&<p>В этом разделе пока нет записей.</p>}
    <ul className="garage-journal-list">{data.items.map(entry=><li key={entry.id}>
     <small>{entry.car.brand} {entry.car.model} · {journalDate(entry.submittedAt)}</small>
     <h3>{entry.title}</h3><p className="garage-journal-text">{entry.body}</p>
     {reject===entry.id?<form className="garage-journal-form" onSubmit={event=>{event.preventDefault();if(reason.trim())void decide(entry,'REJECT')}}>
      <label>Причина для владельца<textarea rows={3} maxLength={600} required value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
      <div className="garage-journal-actions"><button className="primary-button" disabled={busy||!reason.trim()}>Вернуть автору</button>
       <button type="button" className="secondary-button" disabled={busy} onClick={()=>setReject(null)}>Отмена</button></div>
     </form>:<div className="garage-journal-actions">
      {mode==='pending'&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void decide(entry,'APPROVE')}>Опубликовать</button>}
      <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setReject(entry.id);setReason('')}}>{mode==='pending'?'Отклонить':'Снять с публикации'}</button>
     </div>}
    </li>)}</ul>
    {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы модерации">
     <button type="button" disabled={busy||!page} className="secondary-button" onClick={()=>setPage(page-1)}>Назад</button>
     <button type="button" disabled={busy||!data.hasMore} className="secondary-button" onClick={()=>setPage(page+1)}>Дальше</button>
    </nav>}
   </>}
  </section>
 </PageFrame>;
}
