import {useId,useState} from 'react';
import {apiPatch,apiPost,uploadGarageJournalPhoto} from '../api';
import {journalCarPath,journalDate,journalLink,journalMessage,journalStatus,type JournalEntry,useJournalPage} from './journal-api';
import JournalEditor,{type EditorDocument} from './JournalEditor';
import './garage-journal.css';

type Editor=EditorDocument&{entry?:JournalEntry;requestKey:string};
export default function MemberGarageJournal({carId}:{carId:string}){
 const base=journalCarPath(carId),titleId=useId();
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<JournalEntry>(base+'/mine?page='+page);
 const [editor,setEditor]=useState<Editor|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');
 const run=async(action:()=>Promise<string>)=>{
  if(busy)return;setBusy(true);setFailure('');setNotice('');
  try{setNotice(await action());refresh()}
  catch(e){setFailure(journalMessage(e,'Не удалось сохранить статью. Повторите попытку.'))}
  finally{setBusy(false)}
 };
 const action=(entry:JournalEntry,type:'PUBLISH'|'WITHDRAW')=>apiPatch<JournalEntry>(base+'/entries/'+encodeURIComponent(entry.id),
  {action:type,version:entry.version});
 const ensureDraft=(draft:Editor)=>draft.entry?Promise.resolve(draft.entry):apiPost<JournalEntry>(base+'/entries',{
  requestKey:draft.requestKey,title:draft.title.trim()||'Без заголовка',body:'Черновик статьи',
 });
 const save=(publish:boolean)=>{
  if(!editor)return;
  void run(async()=>{
   const blocks=editor.blocks.flatMap((block):typeof editor.blocks=>{
    if(block.kind==='image')return [block];
    if(block.kind==='list'){
     const items=block.items.map(row=>row.trim()).filter(Boolean);return items.length?[{...block,items}]:[];
    }
    if(block.kind==='link')return block.text.trim()||block.href.trim()?[{...block,text:block.text.trim(),href:block.href.trim()}]:[];
    return block.text.trim()?[block]:[];
   });
   if(editor.title.trim().length>120)throw new Error('Сократите заголовок до 120 символов.');
   if(publish&&!blocks.length)throw new Error('Добавьте в статью текст или фото.');
   const draft=await ensureDraft(editor);
   setEditor({...editor,entry:draft});
   const saved=await apiPatch<JournalEntry>(base+'/entries/'+encodeURIComponent(draft.id),
    {action:'EDIT',version:draft.version,title:editor.title,blocks});
   setEditor({...editor,entry:saved});
   const result=publish&&saved.status!=='PUBLISHED'?await action(saved,'PUBLISH'):saved;
   setEditor(null);setPage(0);
   return result.status==='PUBLISHED'?(draft.status==='PUBLISHED'?'Изменения опубликованы.':'Статья опубликована.'):'Черновик сохранён.';
  });
 };
 const photos=(files:File[])=>{
  if(!editor||!files.length||busy)return;
  void run(async()=>{
   const available=Math.min(8-editor.blocks.filter(block=>block.kind==='image').length,40-editor.blocks.length);
   if(files.length>available)throw new Error('В статье помещается до 8 фотографий и 40 блоков.');
   const draft=await ensureDraft(editor);
   const blocks=[...editor.blocks];
   try{
    for(const file of files){
     const assetId=await uploadGarageJournalPhoto(draft.id,file);
     blocks.push({kind:'image',assetId,caption:'',alt:'Фото к статье «'+(editor.title.trim().slice(0,120)||'Бортжурнал')+'»'});
    }
   }finally{setEditor({...editor,entry:draft,blocks})}
   return files.length===1?'Фото добавлено.':'Фотографии добавлены.';
  });
 };
 if(!data&&!error)return null;
 if(!data&&error)return <section className="participant-section garage-journal"><h2>Бортжурнал</h2><p role="alert">Не удалось загрузить записи.</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;
 return <section className="participant-section garage-journal" aria-labelledby={titleId} aria-busy={busy}>
  <header className="garage-journal-heading"><div><span className="eyebrow">USD GARAGE</span><h2 id={titleId}>Бортжурнал</h2>
   <p>Покажите, как менялась система: текст, фото и история сборки.</p></div>
   {!editor&&<button type="button" className="primary-button" disabled={busy} onClick={()=>{setEditor({title:'',blocks:[{kind:'paragraph',text:''}],requestKey:crypto.randomUUID()});setFailure('')}}>Новая статья</button>}</header>
  {notice&&<p role="status">{notice}</p>}
  {failure&&<p role="alert" className="garage-journal-warning">{failure} <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>Обновить список</button></p>}
  {editor&&<JournalEditor key={editor.requestKey} document={editor} change={d=>setEditor({...editor,...d})} addPhotos={photos}
   save={()=>save(false)} publish={()=>save(true)} close={()=>setEditor(null)} busy={busy} published={editor.entry?.status==='PUBLISHED'} canPublish={Boolean(data.canSubmit)}/>}
  {!data.canSubmit&&<p className="garage-journal-warning">Сейчас доступны черновики. Чтобы публиковать, откройте профиль и автомобиль.</p>}
  {!data.items.length&&!editor&&<p>Статей пока нет. Начните с того, что собрали или поменяли в машине.</p>}
  <ul className="garage-journal-list">{data.items.filter(entry=>entry.id!==editor?.entry?.id).map(entry=><li key={entry.id}>
   <small>{journalStatus[entry.status]} · {journalDate(entry.updatedAt)}</small><h3>{entry.title}</h3>
   {entry.body&&<p className="garage-article-excerpt">{entry.body}</p>}
   {entry.reviewReason&&<p className="garage-journal-warning">Снято администратором: {entry.reviewReason}</p>}
   <div className="garage-journal-actions">
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditor({
     entry,title:entry.title,blocks:entry.blocks??[{kind:'paragraph',text:entry.body}],requestKey:crypto.randomUUID(),
    })}>Редактировать</button>
    {entry.status!=='PUBLISHED'&&data.canSubmit&&!entry.reviewReason&&<button type="button" className="primary-button" disabled={busy}
     onClick={()=>void run(async()=>{await action(entry,'PUBLISH');return 'Статья опубликована.'})}>Опубликовать</button>}
    {entry.status==='PUBLISHED'&&<>
     <a className="secondary-button" href={journalLink(carId,entry.id)}>Открыть статью</a>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>void run(async()=>{await action(entry,'WITHDRAW');return 'Статья скрыта.'})}>Снять с публикации</button>
    </>}
   </div>
  </li>)}</ul>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" disabled={!page||busy} className="secondary-button" onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" disabled={!data.hasMore||busy} className="secondary-button" onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
