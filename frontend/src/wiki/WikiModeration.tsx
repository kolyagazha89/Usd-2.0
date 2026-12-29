import {useEffect,useRef,useState} from 'react';
import {useJournalWriterExit} from '../garage-journal/journal-writer-exit';
import {apiPatch,apiPost} from '../api';
import {AdminEntityLink} from '../admin/AdminEntityLink';
import {safeHref} from '../public/premium-model';
import ArticleBody from '../garage-journal/ArticleBody';
import {useWikiRead} from './use-wiki-read';
import {WikiPhoto} from './WikiPhoto';
import {wikiStates,type WikiDraft,type WikiManuscript,type WikiPage} from './wiki-contribution-model';
import {wikiTopics} from './wiki-model';
import './wiki.css';
import './wiki-moderation.css';

type Author={name:string;participantId:string};
type Pending=WikiManuscript&{author:Author|null};
type Published={id:string;revision:number;title:string;publishedAt:string|null;state:WikiManuscript['state'];author:Author|null};
type ReviewRow=Pending|Published;
type Approved={id:string;revision:number;publishedRevision:number;publishedAt:string|null;publishedReviewedAt:string|null;draft:WikiDraft;author:Author|null;withdrawn:boolean};
type Action='ACCEPT'|'RETURN'|'REJECT'|'WITHDRAW';
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось сохранить решение.';
const status=(error:unknown)=>(error as {status?:number}|null)?.status;
const date=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'Дата недоступна';
const validReason=(reason:string,required:boolean)=>reason.length<=1000&&(!required||!!reason)&&!/[\x00-\x1f\x7f]/.test(reason);
function ReviewAuthor({author}:{author:Author|null}){
 return <p className="usd-wiki-muted">Автор: {author?<AdminEntityLink kind="participant" id={author.participantId}>{author.name}</AdminEntityLink>:'Профиль автора недоступен'}</p>;
}
function RevisionInfo({row}:{row:ReviewRow}){
 return <div className="wiki-review-meta"><span>{'draft' in row?'Подана':'Опубликована'}: {date('draft' in row?row.submittedAt:row.publishedAt)}</span><span>{'draft' in row?'Версия заявки':'Текущая редакция'} №{row.revision}</span></div>;
}
function PreviousPublication({row,onOpen}:{row:Pending;onOpen:()=>void}){
 return row.hasPublished?<div className="wiki-review-previous"><button className="secondary-button" type="button" onClick={onOpen}>Посмотреть принятую статью{row.publishedRevision!==null?' (версия №'+row.publishedRevision+')':''}</button><small>Эта версия сохраняется до принятия новой.</small></div>:null;
}
function ReviewDocument({id,draft,scope}:{id:string;draft:WikiDraft;scope:'admin'|'admin-published'}){
 return <>{draft.excerpt&&<p className="usd-wiki-muted">{draft.excerpt}</p>}<ArticleBody blocks={draft.blocks} headingLevel={2} articleFormat={2} renderPhoto={photo=><WikiPhoto id={id} scope={scope} photo={photo}/>}/><div className="wiki-review-sources"><h3>Источники</h3><ol>{draft.sources.map(source=><li key={source.href}>{safeHref(source.href)?<a href={safeHref(source.href)} target="_blank" rel="noopener noreferrer">{source.label}</a>:source.label}</li>)}</ol></div></>;
}
export function WikiModeration(){
 const [tab,T]=useState<'queue'|'published'>('queue'),[page,P]=useState(0),[chosen,S]=useState<{id:string;revision:number}|null>(null),[reason,R]=useState(''),[checked,C]=useState(false),[busy,B]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[confirmed,W]=useState<Action|null>(null),[showApproved,A]=useState(false);
 const running=useRef(false);
 useJournalWriterExit(busy||Boolean(confirmed)||checked||Boolean(reason.trim()),'Есть незавершённое решение по статье. При переходе комментарий и отметка проверки сбросятся. Выйти?');
 const read=useWikiRead<WikiPage<ReviewRow>>('/wiki/admin'+(tab==='published'?'/published':'')+'?page='+page,'admin');
 const items=Array.isArray(read.data?.items)?read.data.items:[],selected=chosen?items.find(r=>r.id===chosen.id&&r.revision===chosen.revision):undefined;
 const current=selected&&'draft' in selected?selected:null;
 const approvedView=!!selected&&(tab==='published'||showApproved&&current?.hasPublished===true);
 const published=useWikiRead<Approved>(approvedView&&selected?'/wiki/admin/'+encodeURIComponent(selected.id)+'/published':'','admin-published:'+String(selected?.revision??''));
 const approved=published.data;
 const approvedExact=!!selected&&!!approved&&approved.id===selected.id&&approved.revision===selected.revision&&Number.isSafeInteger(approved.publishedRevision)&&approved.publishedRevision>0&&approved.publishedRevision<=approved.revision&&approved.withdrawn===false&&(!current||approved.publishedRevision===current.publishedRevision);
 const reset=()=>{S(null);R('');C(false);W(null);A(false)};
 const choose=(row:ReviewRow|null,accepted=false)=>{S(row?{id:row.id,revision:row.revision}:null);R('');C(false);W(null);A(accepted);E('');N('');published.retry()};
 const toggleApproved=(value:boolean)=>{if(busy)return;A(value);W(null);E('');if(value)published.retry()};
 const transition=(next:'queue'|'published')=>{if(running.current)return;T(next);P(0);choose(null);read.retry()};
 // A renewed read is a new authority boundary: a confirmation cannot silently
 // move to another revision, including a refresh on BFCache restore.
 useEffect(()=>{
  if(busy||!chosen)return;
  if(read.loading){reset();N('Список обновляется. Повторно откройте нужную версию статьи.');return}
  if(read.data&&!selected){reset();N('Статья изменилась или уже рассмотрена. Выберите актуальную версию.');}
 },[chosen,read.loading,read.data,selected,busy]);
 useEffect(()=>{if(!busy&&!chosen&&page>0&&read.data&&!read.loading&&!read.failed&&!items.length){P(p=>Math.max(0,p-1));read.retry();}},[busy,chosen,page,read.data,read.loading,read.failed,items.length]);
 useEffect(()=>{if(!busy&&approvedView&&(published.loading||published.failed||!approvedExact))W(null)},[busy,approvedView,published.loading,published.failed,approvedExact]);
 const trimmed=reason.trim(),validOptional=validReason(trimmed,false),validRequired=validReason(trimmed,true);
 const allowed=(action:Action)=>!busy&&!read.loading&&!read.failed&&!!selected&&(action==='WITHDRAW'?tab==='published'&&approvedView&&!published.loading&&!published.failed&&approvedExact:!!current&&!approvedView&&read.data?.enabled!==false)&&(action==='ACCEPT'?checked&&validOptional:validRequired);
 const decide=async()=>{
  if(!selected||!confirmed||running.current||!allowed(confirmed))return;
  const target=selected,outcome=confirmed;
  running.current=true;B(true);E('');N('');
  try{
   if(outcome==='WITHDRAW')await apiPost('/wiki/admin/'+encodeURIComponent(target.id)+'/withdraw',{revision:target.revision,reason:trimmed});
   else await apiPatch('/wiki/admin/'+encodeURIComponent(target.id),{revision:target.revision,action:outcome,reason:trimmed,...(outcome==='ACCEPT'?{sourcesChecked:true}:{})});
   reset();read.retry();N(outcome==='ACCEPT'?'Версия проверена и опубликована.':outcome==='RETURN'?'Статья возвращена автору с комментарием.':outcome==='REJECT'?'Статья отклонена.':'Статья снята с публикации.');
  }catch(e){if(status(e)===409||status(e)===404){reset();read.retry();E(message(e)+' Повторно откройте актуальную статью и проверьте её.')}else{E(message(e));W(null)}}finally{running.current=false;B(false)}
 };
 return <section className="panel usd-wiki-moderation" aria-label="Модерация статей участников" aria-busy={read.loading||busy}>
  <div className="wiki-review-header"><h2>Статьи участников</h2><p className="usd-wiki-muted">Проверяйте профиль автора, содержание и HTTPS-источники. Новая версия не заменяет принятую статью до решения.</p></div>
  <div className="usd-wiki-main-tabs" role="group" aria-label="Состояние редакции"><button type="button" className={tab==='queue'?'active':''} aria-pressed={tab==='queue'} disabled={busy} onClick={()=>transition('queue')}>На проверке</button><button type="button" className={tab==='published'?'active':''} aria-pressed={tab==='published'} disabled={busy} onClick={()=>transition('published')}>Опубликованы</button></div>
  {read.data?.enabled===false&&<p className="wiki-review-info" role="status">База знаний отключена. Черновики сохранены; публикация недоступна.</p>}
  {notice&&<p className="wiki-review-receipt" role="status">{notice}</p>}{error&&<div role="alert" className="wiki-review-error"><p>{error}</p><button type="button" className="secondary-button compact" disabled={busy} onClick={()=>{choose(null);read.retry()}}>Обновить список</button></div>}
  {read.loading?<p role="status" className="wiki-review-info">Загружаем статьи…</p>:read.failed?<div className="wiki-review-error" role="alert"><p>Не удалось загрузить список статей.</p><button type="button" className="secondary-button" onClick={read.retry}>Повторить</button></div>:!selected?<>
   {items.length?<div className="usd-wiki-list">{items.map(row=><article className="usd-wiki-card" key={row.id}><small>{wikiStates[row.state]}{'draft' in row?' · '+wikiTopics[row.draft.topic]:''}</small><h3>{'draft' in row?row.draft.title:row.title}</h3><RevisionInfo row={row}/><ReviewAuthor author={row.author}/>{'draft' in row&&<PreviousPublication row={row} onOpen={()=>choose(row,true)}/>}
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>choose(row)}>{tab==='queue'?'Проверить статью':'Управление публикацией'}</button></article>)}</div>:<p className="wiki-review-info">{tab==='queue'?'Нет заявок на проверку.':'Нет опубликованных статей участников.'}</p>}
   {(page>0||read.data?.hasMore)&&<div className="wiki-review-pager"><button className="secondary-button" disabled={busy||page===0} onClick={()=>{choose(null);P(p=>p-1);read.retry()}}>Назад</button><span>Страница {page+1}</span><button className="secondary-button" disabled={busy||!read.data?.hasMore} onClick={()=>{choose(null);P(p=>p+1);read.retry()}}>Дальше</button></div>}
  </>:<section className="usd-wiki-review" aria-label="Решение по статье">
   <div className="wiki-review-detail-head"><div><h2>{current?current.draft.title:'Управление публикацией'}</h2>{current?<><RevisionInfo row={selected}/><ReviewAuthor author={selected.author}/></>:<span className="wiki-review-meta">Текущая редакция №{selected.revision}</span>}</div><button type="button" className="secondary-button" disabled={busy} onClick={()=>choose(null)}>К списку</button></div>
   {current?.hasPublished&&<div className="wiki-review-versions" role="group" aria-label="Версия статьи"><button type="button" className={approvedView?'secondary-button':'primary-button'} aria-pressed={!approvedView} disabled={busy} onClick={()=>toggleApproved(false)}>Новая заявка · №{current.revision}</button><button type="button" className={approvedView?'primary-button':'secondary-button'} aria-pressed={approvedView} disabled={busy} onClick={()=>toggleApproved(true)}>Принятая версия · №{current.publishedRevision}</button></div>}
   {approvedView?<section className="wiki-review-approved" aria-label="Принятая версия статьи" aria-busy={published.loading}>
     {published.loading?<p role="status">Загружаем принятую версию…</p>:published.failed?<div className="wiki-review-error" role="alert"><p>Не удалось загрузить принятую версию.</p><button className="secondary-button" type="button" disabled={busy} onClick={()=>{W(null);published.retry()}}>Повторить</button></div>:!approvedExact||!approved?<div className="wiki-review-error" role="alert"><p>Запись изменилась или статья снята. Откройте актуальную версию из списка.</p><button type="button" className="secondary-button" disabled={busy} onClick={()=>{choose(null);read.retry()}}>Обновить список</button></div>:<>
      <div className="wiki-review-approved-head"><h3>{approved.draft.title}</h3><div className="wiki-review-meta"><span>Принятая версия №{approved.publishedRevision}</span><span>Опубликована: {date(approved.publishedAt)}</span><span>Проверена: {date(approved.publishedReviewedAt)}</span></div><ReviewAuthor author={approved.author}/></div>
      <ReviewDocument id={approved.id} draft={approved.draft} scope="admin-published"/>
     </>}
    </section>:current?<><ReviewDocument id={current.id} draft={current.draft} scope="admin"/><label className="usd-wiki-check wiki-review-source-check"><input type="checkbox" checked={checked} disabled={busy||!!confirmed} onChange={event=>C(event.target.checked)}/> Источники проверены, содержание готово к публикации</label></>:null}
   {/* Pending decision inputs remain in state when comparing an accepted snapshot,
       but only the new draft can be approved. A withdrawal needs a fresh matching published read. */}
   {(!approvedView||tab==='published'&&approvedExact)&&
   <div className="wiki-review-decision"><label className="usd-wiki-reason">Комментарий для автора<textarea maxLength={1000} value={reason} disabled={busy||!!confirmed} onChange={e=>R(e.target.value)}/><small>{current?'Для публикации необязателен. Для возврата и отклонения обязателен.':'Причина снятия обязательна.'} От 1 до 1000 символов, без переноса строки. {trimmed.length}/1000</small></label>
   {!validOptional&&<p role="alert" className="wiki-review-error">Уберите переносы строк и управляющие символы из комментария.</p>}
   {!confirmed?<div className="page-actions">{current?<><button className="primary-button" disabled={!allowed('ACCEPT')} onClick={()=>W('ACCEPT')}>Принять и опубликовать</button><button className="secondary-button" disabled={!allowed('RETURN')} onClick={()=>W('RETURN')}>Вернуть на доработку</button><button className="danger-button" disabled={!allowed('REJECT')} onClick={()=>W('REJECT')}>Отклонить</button></>:<button className="danger-button" disabled={!allowed('WITHDRAW')} onClick={()=>W('WITHDRAW')}>Снять с публикации</button>}</div>:
    <div className="wiki-review-confirm"><p>{confirmed==='ACCEPT'?'Принятая проверенная версия станет публичной.':confirmed==='WITHDRAW'?'Статья исчезнет из публичного каталога. Текст и история сохранятся.':'Решение и комментарий будут доступны автору.'}</p><div className="page-actions"><button className="primary-button" disabled={!allowed(confirmed)} onClick={()=>void decide()}>{busy?'Сохраняем…':'Подтвердить решение'}</button><button className="secondary-button" disabled={busy} onClick={()=>W(null)}>Отмена</button></div></div>}
   </div>}
  </section>}
 </section>;
}
