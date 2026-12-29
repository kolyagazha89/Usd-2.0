import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useJournalWriterExit} from '../garage-journal/journal-writer-exit';
import {Flag,Layers,MessageCircle} from 'lucide-react';
import {apiGet,apiPatch,apiPostOnce,apiPut} from '../api';
import ArticleBody from '../garage-journal/ArticleBody';
import {AdminEntityLink} from '../admin/AdminEntityLink';
import type {DocumentBlock} from '../garage-journal/document-engine/model';
import type {ForumCategory} from './forum-api';
import './wiki-forum-admin.css';

const base='/wiki/forum/admin';
const stateLabel:Record<string,string>={VISIBLE:'Открыта',HIDDEN:'Скрыта модератором',REMOVED:'Удалена автором',OPEN:'Открыта',DISMISSED:'Отклонена',RESOLVED:'Рассмотрена',SPAM:'Спам',ABUSE:'Оскорбления',UNSAFE:'Опасный совет',OTHER:'Другое'};
type AdminAuthor={participantId:string;name:string}|null;
function ForumAuthor({author}:{author:AdminAuthor|undefined}){return <p className="wiki-forum-admin-author">Автор: {author?<AdminEntityLink kind="participant" id={author.participantId}>{author.name}</AdminEntityLink>:'Профиль автора недоступен'}</p>}
type Report={id:string;threadId:string;postId:string|null;reason:string;note:string;createdAt:string;version:number;targetVersion:number;thread:{title:string;state:string;locked:boolean;version:number;author:AdminAuthor};post:{plainText:string;state:string;version:number;author:AdminAuthor}|null};
type Thread={id:string;title:string;state:string;locked:boolean;version:number;createdAt:string;category:{title:string};author:AdminAuthor;document?:DocumentBlock[];_count?:{reports:number}};
type Post={id:string;document:DocumentBlock[];state:string;version:number;createdAt:string;replyToId:string|null;author:AdminAuthor};
type Promotion={eligible:true;title:string;excerpt:string;topic:string;source:{label:string;href:string};threadVersion:number;postId:string;postVersion:number;existing:{id:string;revision:number;state:string}|null};
function PromotionPanel({threadId,blocked,onBusyChange}:{threadId:string;blocked:boolean;onBusyChange:(busy:boolean)=>void}){
 const [preview,setPreview]=useState<Promotion|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(false);const running=useRef(false);
 const route=base+'/threads/'+encodeURIComponent(threadId)+'/promotion';
 const check=async()=>{if(busy||blocked||running.current)return;running.current=true;setBusy(true);onBusyChange(true);setError('');setPreview(null);try{setPreview(await apiGet<Promotion>(route))}catch(e){setError(reason(e))}finally{running.current=false;setBusy(false);onBusyChange(false)}};
 const create=async()=>{if(!preview||preview.existing||busy||blocked||running.current)return;running.current=true;setBusy(true);onBusyChange(true);setError('');try{await apiPostOnce(route,{threadVersion:preview.threadVersion,postId:preview.postId,postVersion:preview.postVersion});setCreated(true);setPreview(null)}catch(e){if(stale(e)){setPreview(null);setError(reason(e)+' Повторно проверьте принятое решение.')}else setError(reason(e))}finally{running.current=false;setBusy(false);onBusyChange(false)}};
 return <section className="panel wiki-forum-promotion" aria-label="Подготовка статьи из обсуждения"><h3>В базу знаний</h3><p>Создайте личный черновик для автора принятого решения. Автор доработает статью и отправит редакции; автоматической публикации нет.</p>{created?<p role="status">Черновик подготовлен и доступен автору принятого ответа.</p>:preview?<><p><strong>{preview.title}</strong></p><p>{preview.excerpt}</p><p><a href={preview.source.href}>{preview.source.label}</a></p>{preview.existing?<p role="status">{preview.existing.state==='DISCARDED'?'Автор архивировал черновик; повторная передача не создаёт новую статью':'Из этого обсуждения уже подготовлена статья. Повторный черновик не создаётся.'}</p>:<div className="actions"><button type="button" className="primary-button" onClick={create} disabled={busy||blocked}>{busy?'Создаём…':'Создать черновик автору'}</button><button type="button" className="secondary-button" onClick={()=>setPreview(null)} disabled={busy||blocked}>Отмена</button></div>}</>:<button type="button" className="secondary-button" onClick={check} disabled={busy||blocked}>{busy?'Проверяем…':'Проверить принятое решение'}</button>}{error&&<><p role="alert">{error}</p>{preview&&<button type="button" className="secondary-button" onClick={check} disabled={busy||blocked}>Обновить проверку</button>}</>}</section>
}
type Decision={title:string;action:string;receipt:string;submit:(note:string)=>Promise<void>};
const dt=(date:string)=>Number.isFinite(Date.parse(date))?new Date(date).toLocaleString('ru-RU'):'Дата недоступна';
const reason=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить действие';
const stale=(e:unknown)=>[404,409].includes((e as {status?:number}|null)?.status??0);
type Snapshot<T>={key:string;data?:T;error?:string};
// Compute readiness from the request identity before effects run. A previous
// page/detail response cannot leave stale moderation buttons active.
function useAdminRead<T>(path:string|null,revision:number){
 const key=JSON.stringify([path,revision]);const [snapshot,setSnapshot]=useState<Snapshot<T>>();
 useEffect(()=>{if(!path)return;let active=true;void apiGet<T>(path).then(data=>{if(active)setSnapshot({key,data})},error=>{if(active)setSnapshot({key,error:reason(error)})});return()=>{active=false}},[key]);
 const current=snapshot?.key===key?snapshot:undefined;
 return {data:current?.data,error:current?.error,loading:!!path&&!current};
}
function DecisionForm({decision,busy,onBusyChange,onClose,onDone,onStale}:{decision:Decision;busy:boolean;onBusyChange:(busy:boolean)=>void;onClose:()=>void;onDone:()=>void;onStale:(error:string)=>void}){
 const [note,setNote]=useState(''),[error,setError]=useState('');const running=useRef(false);const text=note.normalize('NFC').trim(),valid=text.length>=3&&text.length<=600;
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy||running.current||!valid)return;running.current=true;onBusyChange(true);setError('');try{await decision.submit(text);onDone()}catch(e){if(stale(e))onStale(reason(e));else setError(reason(e))}finally{running.current=false;onBusyChange(false)}};
 return <form className="panel wiki-forum-admin-decision" onSubmit={submit} aria-label="Подтверждение модерации"><h3>{decision.title}</h3><p>Причина обязательна и сохранится в журнале аудита.</p><label>Причина<textarea value={note} onChange={e=>setNote(e.target.value)} minLength={3} maxLength={600} required rows={3} disabled={busy}/><small>От 3 до 600 символов. {text.length}/600</small></label>{error&&<p role="alert">{error}</p>}<div className="actions"><button type="submit" className="primary-button" disabled={busy||!valid}>{busy?'Сохраняем…':decision.action}</button><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Отмена</button></div></form>
}
function AdminPager({page,hasMore,disabled,onPage}:{page:number;hasMore:boolean;disabled:boolean;onPage:(p:number)=>void}){return <div className="actions wiki-forum-admin-pager"><button className="secondary-button" disabled={disabled||!page} onClick={()=>onPage(page-1)}>Назад</button><span>Страница {page+1}</span><button className="secondary-button" disabled={disabled||!hasMore} onClick={()=>onPage(page+1)}>Далее</button></div>}
function CategoryForm({value,busy,onBusyChange,onSaved,onCancel,onStale}:{value?:ForumCategory;busy:boolean;onBusyChange:(busy:boolean)=>void;onSaved:()=>void;onCancel:()=>void;onStale:(error:string)=>void}){
 const [slug,setSlug]=useState(value?.slug??''),[title,setTitle]=useState(value?.title??''),[description,setDescription]=useState(value?.description??''),[order,setOrder]=useState(String(value?.sortOrder??0)),[active,setActive]=useState(value?.isActive??true),[error,setError]=useState('');const running=useRef(false);
 const save=async(e:FormEvent)=>{e.preventDefault();if(busy||running.current)return;running.current=true;onBusyChange(true);setError('');try{await apiPut(base+'/categories',{slug,title,description,sortOrder:Number(order),isActive:active,...(value?{version:value.version}:{})});onSaved()}catch(e){if(stale(e))onStale(reason(e));else setError(reason(e))}finally{running.current=false;onBusyChange(false)}};
 return <form className="panel" aria-label="Категория форума" onSubmit={save}><h3>{value?'Изменить категорию':'Новая категория'}</h3><label>Код раздела<input required pattern="[a-z0-9][a-z0-9-]{0,63}" maxLength={64} disabled={!!value||busy} value={slug} onChange={e=>setSlug(e.target.value)} placeholder="audio-install"/></label><label>Название<input required maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} disabled={busy}/></label><label>Описание<textarea maxLength={300} value={description} onChange={e=>setDescription(e.target.value)} disabled={busy}/></label><label>Порядок<input type="number" min={0} max={1000} required value={order} onChange={e=>setOrder(e.target.value)} disabled={busy}/></label><label><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)} disabled={busy}/> Публичная категория</label><p>При скрытии категории темы сохраняются, но исключаются из публичного списка и поиска.</p>{error&&<p role="alert">{error}</p>}<div className="actions"><button className="primary-button" disabled={busy}>Сохранить</button><button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Отмена</button></div></form>
}
export function WikiForumAdmin({PageFrame}:{PageFrame:React.ComponentType<any>}){
 const [tab,setTab]=useState<'reports'|'threads'|'categories'>('reports'),[page,setPage]=useState(0),[threadId,setThreadId]=useState<string|null>(null),[threadPage,setThreadPage]=useState(0),[categoryForm,setCategoryForm]=useState<ForumCategory|'new'|null>(null),[decision,setDecision]=useState<Decision|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[actionError,setActionError]=useState(''),[rev,setRev]=useState(0),[detailRev,setDetailRev]=useState(0);
 useJournalWriterExit(busy||!!decision||!!categoryForm,'Есть незавершённое решение или редактирование форума. При переходе форма сбросится. Выйти?');
 const reload=()=>setRev(v=>v+1),retryDetail=()=>setDetailRev(v=>v+1);
 const list=useAdminRead<{items:Report[]|Thread[]|ForumCategory[];hasMore?:boolean}>(threadId?null:base+'/'+tab+(tab==='categories'?'':'?page='+page),rev);
 const detailRead=useAdminRead<{thread:Thread;posts:Post[];hasMore:boolean}>(threadId?base+'/threads/'+encodeURIComponent(threadId)+'?page='+threadPage:null,detailRev);
 const detail=detailRead.data,locked=busy||!!decision||!!categoryForm;
 const clearMessages=()=>{setNotice('');setActionError('')};
 const showThread=(id:string)=>{if(locked)return;clearMessages();setThreadId(id);setThreadPage(0);retryDetail()};
 const closeThread=()=>{if(locked)return;clearMessages();setThreadId(null);reload()};
 const switchTab=(next:typeof tab)=>{if(locked)return;clearMessages();setTab(next);setPage(0);setThreadId(null);setCategoryForm(null);setDecision(null);reload()};
 const changePage=(next:number)=>{if(locked)return;clearMessages();setPage(next);reload()};
 const changeThreadPage=(next:number)=>{if(locked)return;clearMessages();setThreadPage(next);retryDetail()};
 useEffect(()=>{if(!locked&&!threadId&&tab!=='categories'&&page>0&&list.data&&!list.data.items.length){setPage(p=>Math.max(0,p-1));reload()}},[locked,threadId,tab,page,list.data]);
 useEffect(()=>{if(!locked&&detail&&threadPage>0&&!detail.posts.length){setThreadPage(p=>Math.max(0,p-1));retryDetail()}},[locked,detail,threadPage]);
 const staleAction=(error:string)=>{setDecision(null);setCategoryForm(null);setActionError(error+' Данные обновляются. Выберите актуальную запись и повторно проверьте действие.');setNotice('');reload();retryDetail()};
 const finish=(receipt:string)=>{setDecision(null);setCategoryForm(null);setNotice(receipt);setActionError('');reload();retryDetail()};
 const moderation=(thread:Thread,post:Post|null,action:'HIDE'|'RESTORE'|'LOCK'|'UNLOCK')=>{
  if(locked)return;clearMessages();const label={HIDE:'Скрыть',RESTORE:'Восстановить',LOCK:'Закрыть ответы',UNLOCK:'Открыть ответы'}[action];
  const title=action==='LOCK'||action==='UNLOCK'?label:label+(post?' сообщение':' тему');
  const receipt=action==='LOCK'?'Ответы в теме закрыты.':action==='UNLOCK'?'Ответы в теме открыты.':post?(action==='HIDE'?'Сообщение скрыто.':'Сообщение восстановлено.'):(action==='HIDE'?'Тема скрыта.':'Тема восстановлена.');
  const target=post??thread;setDecision({title,action:label,receipt,submit:async note=>{await apiPatch(base+'/threads/'+encodeURIComponent(thread.id)+(post?'/posts/'+encodeURIComponent(post.id):''),{action,version:target.version,note})}});
 };
 const validTarget=(report:Report)=>Number.isSafeInteger(report.targetVersion)&&report.targetVersion>0&&report.targetVersion===(report.postId?report.post?.version:report.thread.version);
 const reportDecision=(report:Report,action:'DISMISS'|'HIDE')=>{if(locked||action==='HIDE'&&!validTarget(report))return;clearMessages();setDecision({title:action==='HIDE'?'Скрыть объект жалобы':'Отклонить жалобу',action:action==='HIDE'?'Скрыть и закрыть жалобу':'Отклонить',receipt:action==='HIDE'?'Объект скрыт, жалоба закрыта.':'Жалоба отклонена.',submit:async note=>{await apiPatch(base+'/reports/'+encodeURIComponent(report.id),{action,version:report.version,...(action==='HIDE'?{targetVersion:report.targetVersion}:{}),note})}})};
 const button=(label:string,action:()=>void,disabled=locked)=> <button type="button" className="secondary-button" disabled={disabled} onClick={action}>{label}</button>;
 const editCategory=(value:ForumCategory|'new')=>{if(locked)return;clearMessages();setCategoryForm(value)};
 return <PageFrame className="wiki-forum-admin" title="Форум базы знаний" subtitle="Модерация обсуждений и категории">
  <div className="wiki-forum-admin-tabs" role="group" aria-label="Разделы модерации"><button className={tab==='reports'?'primary-button':'secondary-button'} aria-pressed={tab==='reports'} disabled={locked} onClick={()=>switchTab('reports')}><Flag size={16}/> Жалобы</button><button className={tab==='threads'?'primary-button':'secondary-button'} aria-pressed={tab==='threads'} disabled={locked} onClick={()=>switchTab('threads')}><MessageCircle size={16}/> Темы</button><button className={tab==='categories'?'primary-button':'secondary-button'} aria-pressed={tab==='categories'} disabled={locked} onClick={()=>switchTab('categories')}><Layers size={16}/> Категории</button></div>
  {notice&&<p className="wiki-forum-admin-receipt" role="status">{notice}</p>}
  {actionError&&<p className="wiki-forum-admin-error" role="alert">{actionError}</p>}
  {decision&&<DecisionForm decision={decision} busy={busy} onBusyChange={setBusy} onClose={()=>setDecision(null)} onDone={()=>finish(decision.receipt)} onStale={staleAction}/>}
  {threadId?<section className="panel wiki-forum-admin-thread" aria-busy={detailRead.loading}>
   <div className="wiki-forum-admin-thread-head"><div><h2>{detail?.thread.title??'Обсуждение'}</h2>{detail&&<p>{detail.thread.category.title} · {stateLabel[detail.thread.state]} · {detail.thread.locked?'Ответы закрыты':'Ответы открыты'}</p>}</div><div className="actions">{button('К списку',closeThread)}</div></div>
   {detailRead.error?<div className="wiki-forum-admin-error" role="alert"><p>Не удалось загрузить обсуждение. {detailRead.error}</p>{button('Повторить',retryDetail)}</div>:detailRead.loading?<p role="status">Загружается тема…</p>:detail?<>
    <ForumAuthor author={detail.thread.author}/><ArticleBody blocks={detail.thread.document} articleFormat={2} headingLevel={4}/>
    {detail.thread.state!=='REMOVED'&&<div className="actions">{button(detail.thread.state==='VISIBLE'?'Скрыть тему':'Восстановить тему',()=>moderation(detail.thread,null,detail.thread.state==='VISIBLE'?'HIDE':'RESTORE'))}{button(detail.thread.locked?'Открыть ответы':'Закрыть ответы',()=>moderation(detail.thread,null,detail.thread.locked?'UNLOCK':'LOCK'))}</div>}
    {detail.thread.state==='VISIBLE'&&<PromotionPanel key={detail.thread.id+':'+detail.thread.version} threadId={detail.thread.id} blocked={locked} onBusyChange={setBusy}/>}
    <h3>Сообщения</h3>{detail.posts.length?detail.posts.map(p=><article key={p.id} className="panel wiki-forum-admin-message"><p>{dt(p.createdAt)} · {stateLabel[p.state]}</p><ForumAuthor author={p.author}/><ArticleBody blocks={p.document} articleFormat={2} headingLevel={4}/>{p.state!=='REMOVED'&&button(p.state==='VISIBLE'?'Скрыть сообщение':'Восстановить сообщение',()=>moderation(detail.thread,p,p.state==='VISIBLE'?'HIDE':'RESTORE'))}</article>):<p>На этой странице сообщений нет.</p>}
   </>:null}
   {(threadPage>0||detail?.hasMore)&&<AdminPager page={threadPage} hasMore={!!detail?.hasMore} disabled={locked} onPage={changeThreadPage}/>}
  </section>:<div className="wiki-forum-admin-queue" aria-busy={list.loading}>
   {list.error?<div className="panel wiki-forum-admin-error" role="alert"><p>Не удалось загрузить список. {list.error}</p>{button('Повторить',reload)}</div>:list.loading?<p role="status">Загрузка…</p>:tab==='reports'?((list.data?.items as Report[]|undefined)?.length?(list.data!.items as Report[]).map(r=><section className="panel wiki-forum-admin-row" key={r.id}><h3>{stateLabel[r.reason]} · {r.thread.title}</h3><p className="wiki-forum-admin-meta">{dt(r.createdAt)} · {r.postId?'Жалоба на сообщение':'Жалоба на тему'}</p><ForumAuthor author={r.postId?r.post?.author:r.thread.author}/>{r.note&&<p>{r.note}</p>}{r.post&&<p>{r.post.plainText}</p>}{!validTarget(r)&&<p role="status">Версия объекта недоступна. Обновите список перед скрытием.</p>}<div className="actions">{button('Открыть обсуждение',()=>showThread(r.threadId))}{button('Отклонить',()=>reportDecision(r,'DISMISS'))}{button('Скрыть',()=>reportDecision(r,'HIDE'),locked||!validTarget(r))}</div></section>):<section className="panel"><p>Открытых жалоб нет.</p></section>):tab==='threads'?((list.data?.items as Thread[]|undefined)?.length?(list.data!.items as Thread[]).map(t=><section className="panel wiki-forum-admin-row" key={t.id}><h3>{t.title}</h3><p className="wiki-forum-admin-meta">{t.category.title} · {stateLabel[t.state]} · {t.locked?'Ответы закрыты':'Ответы открыты'} · Жалоб: {t._count?.reports??0}</p><ForumAuthor author={t.author}/>{button('Открыть тему',()=>showThread(t.id))}</section>):<section className="panel"><p>Тем пока нет.</p></section>):<>
    <div className="actions">{button('Новая категория',()=>editCategory('new'))}</div>
    {categoryForm&&<CategoryForm key={categoryForm==='new'?'new':categoryForm.id+':'+categoryForm.version} value={categoryForm==='new'?undefined:categoryForm} busy={busy} onBusyChange={setBusy} onCancel={()=>setCategoryForm(null)} onSaved={()=>finish('Категория сохранена.')} onStale={staleAction}/>}
    {(list.data?.items as ForumCategory[]|undefined)?.map(c=><section className="panel wiki-forum-admin-row" key={c.id}><h3>{c.title}</h3><p>{c.description} · {c.isActive?'Публичная':'Скрыта'} · Порядок {c.sortOrder}</p>{button('Настроить',()=>editCategory(c))}</section>)}
   </>}
   {tab!=='categories'&&(page>0||list.data?.hasMore)&&<AdminPager page={page} hasMore={!!list.data?.hasMore} disabled={locked} onPage={changePage}/>}
  </div>}
 </PageFrame>
}
export default WikiForumAdmin;
