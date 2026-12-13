import {GarageLabDesk} from './GarageLab';
import {useState,type ComponentType} from 'react';
import {apiPatch} from '../api';
import {journalDate,journalMessage,type ModeratorEntry,useJournalPage} from './journal-api';
import GarageDiscussionModeration from './GarageDiscussionModeration';
import ArticleBody from './ArticleBody';
import './garage-journal.css';

export default function GarageJournalModeration({PageFrame}:{PageFrame:ComponentType<any>}){
 const [tab,setTab]=useState<'articles'|'reports'|'lab'>('articles');
 const [page,setPage]=useState(0),{data,error,refresh}=useJournalPage<ModeratorEntry>(tab==='articles'?'/garage-journal/admin?page='+page:'');
 const [selected,setSelected]=useState<string|null>(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState<{error:boolean;text:string}|null>(null);
 async function hide(entry:ModeratorEntry){
  if(busy||!reason.trim())return;setBusy(true);setFeedback(null);
  try{
   await apiPatch('/garage-journal/admin/'+encodeURIComponent(entry.id),{action:'HIDE',version:entry.version,reason});
   setSelected(null);setReason('');setFeedback({error:false,text:'Статья снята с публикации.'});refresh();
  }catch(e){setFeedback({error:true,text:journalMessage(e,'Не удалось снять статью.')})}
  finally{setBusy(false)}
 }
 return <PageFrame title="Модерация бортжурнала" subtitle="Опубликованные статьи владельцев автомобилей">
  <section className="panel garage-journal" aria-busy={busy}>
   <nav className="garage-journal-actions" aria-label="Вкладки модерации">
    <button type="button" className={tab==='articles'?'primary-button':'secondary-button'} aria-pressed={tab==='articles'} disabled={busy} onClick={()=>setTab('articles')}>Статьи</button>
    <button type="button" className={tab==='reports'?'primary-button':'secondary-button'} aria-pressed={tab==='reports'} disabled={busy} onClick={()=>setTab('reports')}>Жалобы</button>
    <button type="button" className={tab==='lab'?'primary-button':'secondary-button'} aria-pressed={tab==='lab'} disabled={busy} onClick={()=>setTab('lab')}>Замеры Lab</button>
   </nav>
   {tab==='lab'?<GarageLabDesk/>:tab==='reports'?<GarageDiscussionModeration onChange={refresh}/>:<>
   {!data&&!error&&<p role="status">Загружаем статьи…</p>}
   {Boolean(error)&&<p role="alert">Не удалось загрузить статьи. <button className="secondary-button" onClick={refresh}>Повторить</button></p>}
   {data&&!data.enabled&&<p>Пилот бортжурнала пока отключён.</p>}
   {data?.enabled&&<>
    {feedback&&<p role={feedback.error?'alert':'status'}>{feedback.text}</p>}
    {!data.items.length&&<p>Опубликованных статей пока нет.</p>}
    <ul className="garage-journal-list">{data.items.map(entry=><li key={entry.id}>
     <small>{entry.car.brand} {entry.car.model} · {journalDate(entry.publishedAt)}</small><h3>{entry.title}</h3>
     <details><summary>Читать статью</summary><ArticleBody body={entry.body} blocks={entry.blocks} privatePreview/></details>
     {selected===entry.id?<form className="garage-journal-form" onSubmit={event=>{event.preventDefault();void hide(entry)}}>
      <label>Причина для владельца<textarea rows={3} maxLength={600} required value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
      <div className="garage-journal-actions"><button className="primary-button" disabled={busy||!reason.trim()}>Снять статью</button>
       <button type="button" className="secondary-button" disabled={busy} onClick={()=>setSelected(null)}>Отмена</button></div>
     </form>:<button type="button" className="secondary-button" disabled={busy} onClick={()=>{setSelected(entry.id);setReason('')}}>Снять с публикации</button>}
    </li>)}</ul>
    {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы модерации">
     <button type="button" disabled={busy||!page} className="secondary-button" onClick={()=>setPage(page-1)}>Назад</button>
     <button type="button" disabled={busy||!data.hasMore} className="secondary-button" onClick={()=>setPage(page+1)}>Дальше</button>
    </nav>}
   </>}
   </>}
  </section>
 </PageFrame>;
}
