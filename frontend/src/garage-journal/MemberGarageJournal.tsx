import {useId,useState} from 'react';
import {apiPatch,apiPost} from '../api';
import {journalCarPath,journalDate,journalMessage,journalStatus,type JournalEntry,useJournalPage} from './journal-api';
import './garage-journal.css';

type Editor={entry?:JournalEntry;title:string;body:string;requestKey?:string};
export default function MemberGarageJournal({carId}:{carId:string}){
 const base=journalCarPath(carId),titleId=useId();
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<JournalEntry>(base+'/mine?page='+page);
 const [editor,setEditor]=useState<Editor|null>(null),[submit,setSubmit]=useState<JournalEntry|null>(null),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');
 const run=async(action:()=>Promise<unknown>,message:string,done?:()=>void)=>{
  if(busy)return;setBusy(true);setFailure('');setNotice('');
  try{await action();done?.();setNotice(message);refresh();}
  catch(e){setFailure(journalMessage(e,'Не удалось сохранить запись. Проверьте соединение и повторите.'))}
  finally{setBusy(false)}
 };
 const action=(entry:JournalEntry,type:'SUBMIT'|'WITHDRAW',publicationConfirmed=false)=>apiPatch(base+'/entries/'+encodeURIComponent(entry.id),
  {action:type,version:entry.version,...(type==='SUBMIT'?{publicationConfirmed}:{})});
 if(!data&&!error)return null;
 if(!data&&error)return <section className="participant-section garage-journal"><h2>Бортжурнал</h2><p role="alert">Не удалось загрузить записи.</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;
 return <section className="participant-section garage-journal" aria-labelledby={titleId} aria-busy={busy}>
  <header className="garage-journal-heading"><div><span className="eyebrow">USD GARAGE</span><h2 id={titleId}>Бортжурнал</h2>
   <p>Пишите, как менялась система. Записи не меняют конфигурации и результаты соревнований.</p></div>
   {!editor&&<button type="button" className="primary-button" disabled={busy} onClick={()=>{setEditor({title:'',body:'',requestKey:crypto.randomUUID()});setSubmit(null);setFailure('')}}>Новая запись</button>}</header>
  {notice&&<p role="status">{notice}</p>}
  {failure&&<p role="alert" className="garage-journal-warning">{failure} <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>Обновить список</button></p>}
  {editor&&<form className="garage-journal-form" onSubmit={event=>{
   event.preventDefault();
   const body={title:editor.title,body:editor.body};
   const savedDraft=editor.entry;
   void run(()=>savedDraft?apiPatch(base+'/entries/'+encodeURIComponent(savedDraft.id),{action:'EDIT',version:savedDraft.version,...body}):
    apiPost(base+'/entries',{requestKey:editor.requestKey,...body}),'Черновик сохранён.',()=>{setEditor(null);setPage(0)});
  }}>
   <h3>{editor.entry?'Изменить запись':'Новый черновик'}</h3>
   {editor.entry?.status!=='DRAFT'&&editor.entry&&<p className="garage-journal-warning">Сохранение вернёт запись в черновики. Чтобы показать исправления, отправьте её на проверку заново.</p>}
   <label>Заголовок<input required maxLength={120} value={editor.title} disabled={busy} onChange={event=>setEditor({...editor,title:event.target.value})}/></label>
   <label>Что изменилось<textarea required rows={5} maxLength={4000} value={editor.body} disabled={busy} onChange={event=>setEditor({...editor,body:event.target.value})}/></label>
   <small>Не указывайте личные телефоны, адреса и госномера.</small>
   <div className="garage-journal-actions"><button className="primary-button" disabled={busy}>Сохранить черновик</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setEditor(null);setFailure('')}}>Закрыть</button></div>
  </form>}
  {!data.canSubmit&&<p className="garage-journal-warning">Черновики доступны. Для отправки на проверку сделайте профиль и автомобиль публичными и проверьте согласия на публикацию.</p>}
  {!data.items.length&&!editor&&<p>Записей пока нет. Начните с того, что собрали или поменяли в машине.</p>}
  <ul className="garage-journal-list">{data.items.map(entry=><li key={entry.id}>
   <small>{journalStatus[entry.status]} · {journalDate(entry.updatedAt)}</small><h3>{entry.title}</h3>
   <p className="garage-journal-text">{entry.body}</p>
   {entry.reviewReason&&<p className="garage-journal-warning">Комментарий модератора: {entry.reviewReason}</p>}
   <div className="garage-journal-actions">
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setEditor({entry,title:entry.title,body:entry.body});setSubmit(null)}}>Редактировать</button>
    {entry.status==='DRAFT'&&data.canSubmit&&<button type="button" className="primary-button" disabled={busy} onClick={()=>{setConfirmed(false);setSubmit(entry);setEditor(null)}}>Отправить на проверку</button>}
    {entry.status!=='DRAFT'&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void run(()=>action(entry,'WITHDRAW'),'Запись возвращена в черновики.')}>{entry.status==='PENDING'?'Отозвать с проверки':'Снять с публикации'}</button>}
   </div>
   {submit?.id===entry.id&&<form className="garage-journal-form" onSubmit={event=>{event.preventDefault();if(confirmed)void run(()=>action(submit,'SUBMIT',true),'Запись отправлена на проверку.',()=>setSubmit(null))}}>
    <label className="garage-journal-consent"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/>Разрешаю показать эту запись в публичной карточке моей машины после проверки.</label>
    <div className="garage-journal-actions"><button className="primary-button" disabled={busy||!confirmed}>Подтвердить отправку</button>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>setSubmit(null)}>Отмена</button></div>
   </form>}
  </li>)}</ul>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" disabled={!page||busy} className="secondary-button" onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" disabled={!data.hasMore||busy} className="secondary-button" onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
