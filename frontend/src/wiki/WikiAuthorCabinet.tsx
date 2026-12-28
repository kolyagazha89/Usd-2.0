import {useEffect,useRef,useState} from 'react';
import {apiPatch,apiPost,uploadWikiContributionPhoto,getPrivateWikiContributionPhoto} from '../api';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import UnifiedEditorialComposer from '../admin/UnifiedEditorialComposer';
import ArticleBody from '../garage-journal/ArticleBody';
import {WikiPhoto} from './WikiPhoto';
import {wikiPath,wikiTopics,type WikiSource} from './wiki-model';
import {wikiArticleId,wikiArticlePath,wikiAuthorPath,wikiDraftPayload,wikiStates,type WikiDraft,type WikiManuscript,type WikiPage} from './wiki-contribution-model';
import {useWikiRead} from './use-wiki-read';

const privatePath=(id:string)=>'/wiki/me/'+encodeURIComponent(id);
const recoveryKey=(accountId:string,id:string)=>'usd-wiki-draft:'+accountId+':'+id;
function recovery(key:string):{revision:number;draft:WikiDraft}|undefined{
 try{const data=JSON.parse(sessionStorage.getItem(key)??'null');if(Number.isInteger(data?.revision)&&data.draft&&Array.isArray(data.draft.blocks)&&Array.isArray(data.draft.sources))return data}catch{/* Storage unavailable */}
}
function recover(key:string,revision:number){const value=recovery(key);return value?.revision===revision?value.draft:undefined;}
function clearRecovery(key:string){try{sessionStorage.removeItem(key)}catch{/* optional */}}
function remember(key:string,revision:number,draft:WikiDraft){try{sessionStorage.setItem(key,JSON.stringify({revision,draft}))}catch{/* optional */}}
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось сохранить статью.';

function SourcesEditor({sources,change,disabled}:{sources:WikiSource[];change:(rows:WikiSource[])=>void;disabled:boolean}){
 const rows=sources.length?sources:[{label:'',href:''}];
 const update=(i:number,patch:Partial<WikiSource>)=>change(rows.map((row,index)=>index===i?{...row,...patch}:row));
 return <section className="usd-wiki-source-editor" aria-label="Источники статьи">
  <h3>Источники</h3><p className="usd-wiki-muted">Добавьте от 1 до 5 ссылок на инструкции, исследования или материалы производителя. Редакция проверит их перед публикацией.</p>
  {rows.map((row,i)=><div className="usd-wiki-source-fields" key={i}>
   <label>Название источника {i+1}<input value={row.label} maxLength={120} disabled={disabled} onChange={e=>update(i,{label:e.target.value})}/></label>
   <label>HTTPS-ссылка {i+1}<input type="url" value={row.href} maxLength={2048} disabled={disabled} onChange={e=>update(i,{href:e.target.value})}/></label>
   {rows.length>1&&<button type="button" className="u-btn u-quiet" disabled={disabled} onClick={()=>change(rows.filter((_,index)=>index!==i))}>Убрать источник {i+1}</button>}
  </div>)}
  {rows.length<5&&<button type="button" className="u-btn u-quiet" disabled={disabled} onClick={()=>change([...rows,{label:'',href:''}])}>Добавить источник</button>}
 </section>;
}

function WikiAuthorEditor({initial,accountId,go,reload}:{initial:WikiManuscript;accountId:string;go:(path:string)=>void;reload:()=>void}){
 const [row,setRow]=useState(initial),[draft,setDraft]=useState(()=>recover(recoveryKey(accountId,initial.id),initial.revision)??initial.draft);
 const [editorEpoch,EE]=useState(0);
 const [conflict,RC]=useState(()=>{const data=recovery(recoveryKey(accountId,initial.id));return data&&data.revision!==initial.revision?data.draft:undefined});
 const [busy,B]=useState(false),[pending,P]=useState(false),[notice,N]=useState(''),[error,E]=useState(''),[preview,V]=useState(false),[discard,D]=useState(false),[confirmSubmit,C]=useState(false);
 const key=recoveryKey(accountId,row.id),dirty=JSON.stringify(draft)!==JSON.stringify(row.draft);
 const update=(part:Partial<WikiDraft>)=>setDraft(old=>({...old,...part}));
 useEffect(()=>{
  if(!dirty&&!pending)return;
  remember(key,row.revision,draft);
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[dirty,pending,key,row.revision,draft]);
 const save=async(submit=false)=>{
  if(busy||pending||!row.canWrite)return;
  B(true);E('');N('');
  try{
   let saved=row;
   if(dirty||row.state!=='DRAFT'){
    saved=await apiPatch<WikiManuscript>(privatePath(row.id),{revision:row.revision,draft:wikiDraftPayload(draft)});
    setRow(saved);setDraft(saved.draft);clearRecovery(key);
   }
   if(submit){
    const receipt=await apiPost<WikiManuscript>(privatePath(row.id)+'/submit',{revision:saved.revision});
    setRow(receipt);setDraft(receipt.draft);clearRecovery(key);C(false);N('Статья отправлена редакции. Вы увидите решение в кабинете.');
   }else N('Черновик сохранён.');
  }catch(e){E(message(e));}
  finally{B(false)}
 };
 const discardDraft=async()=>{
  if(busy||pending)return;B(true);E('');
  try{await apiPost(privatePath(row.id)+'/discard',{revision:row.revision});clearRecovery(key);go(wikiAuthorPath())}
  catch(e){E(message(e));}finally{B(false)}
 };
 const disabled=!row.canWrite||busy,articleId=row.id;
 return <section className="usd-wiki-author" aria-label="Редактор статьи Wiki">
  <div className="u-actions"><Link className="u-back" to={wikiAuthorPath()}>Мои статьи</Link><span className="usd-wiki-state">{wikiStates[row.state]}</span>{row.hasPublished&&<Link className="u-text-link" to={wikiArticlePath(row.id)}>Открыть принятую версию</Link>}</div>
  {row.hasPublished&&row.state!=='PUBLISHED'&&<p className="usd-wiki-muted">Прежняя принятая редакция останется доступна до нового решения редакции.</p>}
  {row.withdrawn&&<p role="status">Редакция сняла статью с публикации.</p>}
  {row.decisionReason&&<p className="u-panel" role="status"><strong>Комментарий редакции</strong><br/>{row.decisionReason}</p>}
  {!row.canWrite&&<p role="status" className="usd-wiki-muted">{row.state==='SUBMITTED'?'Статья на проверке. Пока редакция не ответит, редактирование закрыто.':'Редактирование недоступно. Проверьте публичность профиля и состояние USD Wiki.'}</p>}
  {row.sourceThreadId&&<p className="usd-wiki-muted">Черновик создан из обсуждения форума. Перед отправкой обязательно проверьте содержание и источники.</p>}
  <div className="usd-wiki-editor-toolbar"><button type="button" className="u-btn u-quiet" onClick={()=>V(!preview)} disabled={pending}>{preview?'К редактированию':'Предпросмотр'}</button>
   <button type="button" className="u-btn u-quiet" disabled={disabled||pending} onClick={()=>void save(false)}>Сохранить черновик</button>
   <button type="button" className="u-btn u-primary" disabled={disabled||pending} onClick={()=>C(true)}>Отправить редакции</button></div>
  {confirmSubmit&&<section className="u-panel" aria-label="Подтверждение отправки"><p>Редакция проверит текст и источники. До решения нельзя менять отправленную редакцию; опубликованный материал не изменится.</p>
   <div className="u-actions"><button type="button" className="u-btn u-primary" disabled={busy||pending} onClick={()=>void save(true)}>Подтвердить отправку</button><button type="button" className="u-btn u-quiet" disabled={busy} onClick={()=>C(false)}>Отмена</button></div></section>}
  {conflict&&row.canWrite&&<section className="u-panel" aria-label="Восстановление черновика"><p>В этой вкладке сохранилась другая редакция черновика. На сервере версия уже изменилась. Вы можете восстановить местный текст как рабочую копию, не отправляя его автоматически.</p><div className="u-actions"><button type="button" className="u-btn u-quiet" onClick={()=>{setDraft(conflict);EE(value=>value+1);RC(undefined)}}>Восстановить местную копию</button><button type="button" className="u-btn u-quiet" onClick={()=>{clearRecovery(key);RC(undefined)}}>Отбросить местную копию</button></div></section>}
  {error&&<p role="alert" className="form-error">{error} <button type="button" className="u-btn u-quiet" disabled={busy||pending} onClick={reload}>Получить актуальную версию</button></p>}{notice&&<p role="status">{notice}</p>}
  {preview||!row.canWrite?<article className="p-article usd-wiki-reader"><h2>{draft.title||'Без заголовка'}</h2>{draft.excerpt&&<p className="p-lead">{draft.excerpt}</p>}
   <ArticleBody blocks={draft.blocks} articleFormat={2} headingLevel={2} renderPhoto={photo=><WikiPhoto id={articleId} photo={photo} scope="me"/>}/>
   <h3>Источники</h3><ul>{draft.sources.map((s,i)=><li key={i}>{s.label} · {s.href}</li>)}</ul>
  </article>:<>
   <div className="usd-wiki-source-fields"><label>Тема<select aria-label="Тема статьи" value={draft.topic} disabled={disabled} onChange={e=>update({topic:e.target.value as WikiDraft['topic']})}>{Object.entries(wikiTopics).map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></label>
    <label>Краткое описание<input value={draft.excerpt} maxLength={400} disabled={disabled} onChange={e=>update({excerpt:e.target.value})}/></label></div>
   <div className="usd-wiki-composer"><UnifiedEditorialComposer key={articleId+':'+editorEpoch} id={articleId} title={draft.title} blocks={draft.blocks} readOnly={disabled}
     onTitle={title=>update({title})} onBody={blocks=>update({blocks})} onPending={P}
     photoAdapter={{upload:async file=>(await uploadWikiContributionPhoto(articleId,file)).id,read:asset=>getPrivateWikiContributionPhoto('me',articleId,asset)}}/></div>
   <p className="usd-wiki-muted">До 40 блоков, 12 000 знаков и 8 фотографий.</p>
   <SourcesEditor sources={draft.sources} change={sources=>update({sources})} disabled={disabled}/>
  </>}
  {!row.publishedAt&&row.state!=='SUBMITTED'&&row.state!=='DISCARDED'&&<div className="u-actions">{discard?<><p>Убрать неопубликованный черновик из списка?</p><button className="u-btn u-quiet" disabled={busy||pending} onClick={()=>void discardDraft()}>Подтвердить удаление черновика</button><button className="u-btn u-quiet" disabled={busy} onClick={()=>D(false)}>Отмена</button></>:<button className="u-btn u-quiet" disabled={busy||pending} onClick={()=>D(true)}>Удалить черновик</button>}</div>}
 </section>;
}

export function WikiAuthorCabinet({accountId,path,go}:{accountId?:string;path:string;go:(path:string)=>void}){
 const params=new URLSearchParams(path.split('?')[1]??''),id=params.get('article'),page=Number(params.get('wikiPage')??0);
 const index=Number.isSafeInteger(page)&&page>=0?Math.min(page,10000):0;
 const read=useWikiRead<WikiPage<WikiManuscript>>(accountId&&!id?'/wiki/me?page='+index:'',accountId);
 const selected=useWikiRead<WikiManuscript>(accountId&&wikiArticleId(id)?privatePath(id):'',accountId);
 const createKey='usd-wiki-create:'+(accountId??'guest');
 const requestKey=useRef<string|null>(null),[busy,B]=useState(false),[error,E]=useState('');
 const create=async()=>{
  if(busy)return;B(true);E('');
  try{
   if(!requestKey.current){try{const stored=sessionStorage.getItem(createKey);if(wikiArticleId(stored))requestKey.current=stored}catch{/* optional */}
    requestKey.current??=crypto.randomUUID();try{sessionStorage.setItem(createKey,requestKey.current)}catch{/* optional */}}
   const item=await apiPost<WikiManuscript>('/wiki/me',{requestKey:requestKey.current});
   if(!wikiArticleId(item?.id))throw Error('Сервер не подтвердил создание черновика.');
   requestKey.current=null;try{sessionStorage.removeItem(createKey)}catch{/* optional */}go(wikiAuthorPath(item.id));
  }
  catch(e){E(message(e));}finally{B(false)}
 };
 if(!accountId)return <EmptyState title="Написать статью" action={<Button to={'/login?next='+encodeURIComponent(wikiAuthorPath())}>Войти в USD</Button>}>Публикации доступны участникам с открытым публичным профилем.</EmptyState>;
 if(id){
  if(selected.loading)return <p role="status">Загружаем черновик…</p>;
  if(!wikiArticleId(id)||!selected.data||selected.data.id!==id)return <EmptyState title="Статья недоступна" action={<Button to={wikiAuthorPath()} quiet>Мои статьи</Button>}/>;
  return <WikiAuthorEditor key={accountId+':'+id} initial={selected.data} accountId={accountId} go={go} reload={selected.retry}/>;
 }
 const newOnly=params.get('new')==='1';
 return <section className="usd-wiki-author" aria-label="Мои статьи Wiki">
  <div className="u-actions"><Link className="u-back" to={wikiPath}>К базе знаний</Link><button type="button" className="u-btn u-primary" disabled={busy||!read.data?.canWrite} onClick={()=>void create()}>{busy?'Создаём…':'Новая статья'}</button></div>
  <h2>{newOnly?'Написать статью':'Мои статьи'}</h2><p className="usd-wiki-muted">Черновики видны только вам. После проверки статья попадёт в общую базу знаний от вашего имени.</p>
  {read.loading&&<p role="status">Загружаем статьи…</p>}{read.failed&&<p role="alert">Не удалось загрузить статьи. <button className="u-btn u-quiet" onClick={read.retry}>Повторить</button></p>}
  {read.data&&!read.data.canWrite&&<p role="status">Чтобы написать статью, откройте публичный профиль участника и убедитесь, что USD Wiki доступна.</p>}
  {error&&<p role="alert">{error}</p>}
  {!newOnly&&read.data?.items?.length===0&&<EmptyState title="У вас пока нет статей">Создайте первый черновик и поделитесь полезным опытом.</EmptyState>}
  {newOnly?<Link className="u-text-link" to={wikiAuthorPath()}>Открыть мои статьи</Link>:<div className="usd-wiki-list">{read.data?.items?.map(row=><article className="usd-wiki-card" key={row.id}><small>{wikiStates[row.state]}{row.hasPublished?' · Есть принятая версия':''}</small><h3><Link to={wikiAuthorPath(row.id)}>{row.draft.title||'Без заголовка'}</Link></h3>{row.decisionReason&&<p>{row.decisionReason}</p>}</article>)}</div>}
  {!newOnly&&(index>0||read.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы моих статей">{index>0&&<Link className="u-btn u-quiet" to={wikiAuthorPath()+'&wikiPage='+(index-1)}>Назад</Link>}{read.data?.hasMore&&<Link className="u-btn u-quiet" to={wikiAuthorPath()+'&wikiPage='+(index+1)}>Дальше</Link>}</nav>}
 </section>;
}
