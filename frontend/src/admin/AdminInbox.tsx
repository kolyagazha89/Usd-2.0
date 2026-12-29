import {useCallback,useEffect,useRef,useState} from 'react';
import {Bell,Check,CheckCheck,ChevronRight,RefreshCw} from 'lucide-react';
import {apiGet,apiPatch,markAdminInboxReadOnce} from '../api';
import InternalLink from '../navigation/InternalLink';
import {legacyWikiNotificationPath} from './wiki-admin-route';
import './admin-inbox.css';

const changed='usd:admin-inbox-changed';
const notify=()=>window.dispatchEvent(new Event(changed));
const sections={
 '/admin/components':{title:'Комплектующие и запросы',paths:['/admin/components','/admin/components?tab=requests']},
 '/admin/profile-links':{title:'Привязка профилей',paths:['/admin/profile-links']},
 '/admin/participants':{title:'Участники',paths:['/admin/participants']},
 '/admin/car-merges':{title:'Объединение автомобилей',paths:['/admin/car-merges']},
 '/admin/wiki?tab=moderation':{title:'База знаний',paths:['/admin/wiki?tab=moderation']},
 '/admin/partners?section=usd-pro':{title:'Студии автозвука',paths:['/admin/partners?section=usd-pro']},
 '/admin/wiki?tab=forum':{title:'Форум',paths:['/admin/wiki?tab=forum']},
} as const;
type Section=keyof typeof sections;
export type AdminInboxSummary={unread:number;bySection:Partial<Record<Section,number>>};
const nonnegative=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const canonicalSection=(section:unknown):unknown=>section==='/admin/news'?'/admin/wiki?tab=moderation':section==='/admin/wiki-forum'?'/admin/wiki?tab=forum':section;
const sectionOf=(path:unknown):Section|undefined=>(Object.keys(sections) as Section[]).find(section=>(sections[section].paths as readonly unknown[]).includes(path));
function parseSummary(raw:unknown):AdminInboxSummary{
 if(!raw||typeof raw!=='object')throw new Error('Недоступен счётчик');
 const {unread,bySection}=raw as {unread?:unknown;bySection?:unknown};
 if(!nonnegative(unread))throw new Error('Недоступен счётчик');
 // Older API may supply the total alone during a rolling release.
 if(bySection===undefined)return {unread,bySection:{}};
 if(!bySection||typeof bySection!=='object'||Array.isArray(bySection))throw new Error('Недоступен счётчик');
 const result:AdminInboxSummary={unread,bySection:{}};
 let sum=0;
 for(const [rawSection,value] of Object.entries(bySection)){
  const section=canonicalSection(rawSection);
  if(typeof section!=='string'||!Object.hasOwn(sections,section)||Object.hasOwn(result.bySection,section)||!nonnegative(value))throw new Error('Недоступен счётчик');
  result.bySection[section as Section]=value;sum+=value;
 }
 if(sum>unread)throw new Error('Недоступен счётчик');
 return result;
}
export function useAdminInboxSummary(adminId:string|null){
 const [snapshot,setSnapshot]=useState<{id:string;summary?:AdminInboxSummary;failed:boolean}>();
 useEffect(()=>{
  if(!adminId)return;
  let active=true,busy=false,queued=false;
  async function load(force=false){
   if(!active||document.visibilityState==='hidden')return;
   if(busy){queued||=force;return;}
   busy=true;
   try{const data=parseSummary(await apiGet<unknown>('/admin/inbox/summary'));if(active)setSnapshot({id:adminId!,summary:data,failed:false})}
   catch{if(active)setSnapshot({id:adminId!,failed:true})}
   finally{busy=false;if(queued&&active){queued=false;void load()}}
  }
  const ordinary=()=>void load(),changedNow=()=>void load(true);
  ordinary();const timer=window.setInterval(ordinary,45000);
  window.addEventListener(changed,changedNow);window.addEventListener('focus',ordinary);document.addEventListener('visibilitychange',ordinary);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener(changed,changedNow);window.removeEventListener('focus',ordinary);document.removeEventListener('visibilitychange',ordinary)};
 },[adminId]);
 return snapshot?.id===adminId?snapshot:{summary:undefined,failed:false};
}
export function inboxSectionCount(summary:AdminInboxSummary|undefined,path:string){
 return path==='/admin/inbox'?summary?.unread??0:summary?.bySection[path as Section]??0;
}
export function AdminInboxCount({value}:{value:number}){
 return value>0?<span aria-hidden="true" className="admin-nav-unread">{value>99?'99+':value}</span>:null;
}
export function AdminInboxBell({go,summary,failed}:{go:(path:string)=>void;summary?:AdminInboxSummary;failed:boolean}){
 const unread=summary?.unread;
 return <InternalLink href="/admin/inbox" go={go} className="admin-inbox-bell" aria-label={failed?'Уведомления — счётчик временно недоступен':unread===undefined?'Уведомления':`Уведомления: ${unread} непросмотренных`} title={failed?'Не удалось обновить счётчик. Открыть уведомления':'Центр уведомлений'}>
  <Bell size={19} aria-hidden="true"/>{unread!==undefined&&unread>0&&<span className="admin-inbox-badge" aria-hidden="true">{unread>99?'99+':unread}</span>}{failed&&<span className="admin-inbox-count-error" aria-hidden="true">!</span>}
 </InternalLink>;
}

type Notice={id:string;title:string;body:string;path:string|null;section?:string|null;kind?:string;createdAt:string;status:'UNREAD'|'READ'|'DONE';completedAt:string|null};
type Counts={unread:number;read:number;done:number;total:number};
type Inbox={items:Notice[];counts:Counts;nextCursor:string|null};
const labels={UNREAD:'Новое',READ:'Просмотрено',DONE:'Обработано'};
const requestKinds=new Set(['CATALOG_REQUEST','PROFILE_LINK_REQUEST','CAR_MERGE_REQUEST','STUDIO_APPLICATION']);
const moderationKinds=new Set(['WIKI_REVIEW','WIKI_FORUM_REPORT']);
const typeLabel=(notice:Notice)=>requestKinds.has(notice.kind??'')?'Заявка':moderationKinds.has(notice.kind??'')?'Модерация':'Информация';
const validCounts=(value:unknown):value is Counts=>!!value&&typeof value==='object'&&['unread','read','done','total'].every(key=>nonnegative((value as Record<string,unknown>)[key]))&&
 (value as Counts).unread+(value as Counts).read+(value as Counts).done===(value as Counts).total;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validNotice=(row:unknown):row is Notice=>{
 if(!row||typeof row!=='object')return false;
 const n=row as Notice;
 return typeof n.id==='string'&&uuid.test(n.id)&&typeof n.title==='string'&&typeof n.body==='string'&&
  (n.path===null||typeof n.path==='string')&&Object.hasOwn(labels,n.status)&&typeof n.createdAt==='string'&&Number.isFinite(Date.parse(n.createdAt))&&
  (n.completedAt===null||typeof n.completedAt==='string'&&Number.isFinite(Date.parse(n.completedAt)));
};
function parseInbox(raw:Inbox):Inbox{
 if(!raw||!Array.isArray(raw.items)||raw.items.length>30||!raw.items.every(validNotice)||new Set(raw.items.map(item=>item.id)).size!==raw.items.length||
  !validCounts(raw.counts)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&uuid.test(raw.nextCursor)))throw new Error('Некорректный ответ центра уведомлений');
 return raw;
}
function noticeDestination(notice:Notice){
 const wikiPath=legacyWikiNotificationPath(notice.kind,notice.path);
 // Wiki routes (including legacy aliases) must match their exact event kind.
 if(['/admin/news?section=wiki','/admin/wiki-forum','/admin/wiki?tab=moderation','/admin/wiki?tab=forum'].includes(notice.path??'')&&!wikiPath)return undefined;
 const path=wikiPath??notice.path,section=sectionOf(path);
 // A mismatched category from the API is never a navigable deep link.
 return path&&section&&(notice.section===undefined||canonicalSection(notice.section)===section)?{path,section}:undefined;
}
const dateLabel=(date:string)=>new Date(date).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const visible=()=>document.visibilityState==='visible';
export default function AdminInboxPage({go,PageFrame}:{go:(path:string)=>void;PageFrame:React.ComponentType<any>}){
 const [items,setItems]=useState<Notice[]>([]),[counts,setCounts]=useState<Counts|null>(null),[cursor,setCursor]=useState<string|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[readError,setReadError]=useState(false);
 const mounted=useRef(false),generation=useRef(0),loadingRef=useRef(false),pages=useRef(1),latest=useRef<Notice[]>([]);
 const unreadOnArrival=useRef(new Set<string>()),confirmed=useRef(new Set<string>()),queued=useRef(new Set<string>()),failed=useRef(new Set<string>()),inFlight=useRef(false),timer=useRef<number|undefined>(undefined),readRevision=useRef(0);
 const list=useRef<HTMLDivElement>(null),cursorRef=useRef<string|null>(null);
 latest.current=items;cursorRef.current=cursor;
 const load=useCallback(async(more=false,background=false)=>{
  if(loadingRef.current||more&&!cursorRef.current)return;
  loadingRef.current=true;
  const request=++generation.current,receiptVersion=readRevision.current;
  if(!background){setLoading(true);setError('')}
  try{
   const data=parseInbox(await apiGet<Inbox>('/admin/inbox?status=all'+(more?'&cursor='+encodeURIComponent(cursorRef.current!):'')));
   if(!mounted.current||request!==generation.current)return;
   for(const row of data.items)if(row.status==='UNREAD')unreadOnArrival.current.add(row.id);
   const received=data.items.map(row=>confirmed.current.has(row.id)&&row.status==='UNREAD'?{...row,status:'READ' as const}:row);
   setItems(old=>more?[...old,...received.filter(row=>!old.some(item=>item.id===row.id))]:
    background&&pages.current>1?[...received,...old.filter(row=>!received.some(item=>item.id===row.id))].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||b.id.localeCompare(a.id)):received);
   if(more)pages.current++;
   else if(!background)pages.current=1;
   if(!background||pages.current===1)setCursor(data.nextCursor);
   if(receiptVersion===readRevision.current)setCounts(data.counts);setError('');
  }catch{if(mounted.current&&request===generation.current)setError('Не удалось загрузить уведомления. Повторите попытку.')}
  finally{if(request===generation.current){loadingRef.current=false;if(mounted.current)setLoading(false)}}
 },[]);
 const flush=useCallback(async():Promise<void>=>{
  if(inFlight.current||!mounted.current||!visible())return;
  const eligible=new Set(latest.current.filter(row=>row.status==='UNREAD').map(row=>row.id));
  const ids=[...queued.current].filter(id=>eligible.has(id)&&!confirmed.current.has(id)&&!failed.current.has(id)).slice(0,30);
  for(const id of [...queued.current])if(ids.includes(id)||!eligible.has(id)||confirmed.current.has(id)||failed.current.has(id))queued.current.delete(id);
  if(!ids.length)return;
  inFlight.current=true;
  try{
   let result:{readIds:string[];counts?:Counts};
   try{result=await apiPatch('/admin/inbox/read',{ids})}
   catch(error){
    // Compatibility while the previously deployed API is still serving.
    if(!mounted.current||![400,404].includes((error as {status?:number})?.status??0))throw error;
    const succeeded:string[]=[];
    for(const id of ids){if(!mounted.current)break;await apiPatch('/admin/inbox/'+encodeURIComponent(id),{status:'READ'});succeeded.push(id)}
    result={readIds:succeeded};
   }
   if(!Array.isArray(result?.readIds)||result.readIds.some(id=>!ids.includes(id))||new Set(result.readIds).size!==result.readIds.length||
      result.counts!==undefined&&!validCounts(result.counts))throw new Error('Некорректное подтверждение');
   readRevision.current++;
   for(const id of result.readIds)confirmed.current.add(id);
   if(mounted.current){
    setItems(old=>old.map(row=>confirmed.current.has(row.id)&&row.status==='UNREAD'?{...row,status:'READ' as const}:row));
    if(result.counts)setCounts(result.counts);
    else setCounts(previous=>previous?{...previous,unread:Math.max(0,previous.unread-result.readIds.length),read:previous.read+Math.min(previous.unread,result.readIds.length)}:previous);
    for(const id of ids)if(!confirmed.current.has(id))failed.current.add(id);
    setReadError(failed.current.size>0);
   }
   notify();
  }catch{if(mounted.current){for(const id of ids)if(!confirmed.current.has(id))failed.current.add(id);setReadError(failed.current.size>0)}}
  finally{inFlight.current=false;if(mounted.current&&queued.current.size)void flush()}
 },[]);
 const enqueue=useCallback((ids:string[])=>{
  if(!mounted.current||!visible())return;
  for(const id of ids)if(!confirmed.current.has(id)&&!failed.current.has(id))queued.current.add(id);
  if(timer.current!==undefined)window.clearTimeout(timer.current);
  timer.current=window.setTimeout(()=>{timer.current=undefined;void flush()},120);
 },[flush]);
 useEffect(()=>{
  mounted.current=true;void load();
  const refresh=()=>{if(visible())void load(false,true)};
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{mounted.current=false;generation.current++;loadingRef.current=false;window.clearTimeout(timer.current);queued.current.clear();window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)};
 },[load]);
 useEffect(()=>{
  if(!list.current)return;
  const elements=[...list.current.querySelectorAll<HTMLElement>('[data-unread-id]')];
  const inViewport=(element:HTMLElement)=>{const box=element.getBoundingClientRect();return box.bottom>0&&box.top<window.innerHeight&&box.right>0&&box.left<window.innerWidth&&!element.closest('[inert]')};
  const scan=()=>{if(visible())enqueue(elements.filter(inViewport).map(el=>el.dataset.unreadId!))};
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
   if(visible())enqueue(entries.filter(entry=>entry.isIntersecting&&inViewport(entry.target as HTMLElement)).map(entry=>(entry.target as HTMLElement).dataset.unreadId!));
  }):undefined;
  elements.forEach(el=>observer?.observe(el));
  scan();window.addEventListener('focus',scan);document.addEventListener('visibilitychange',scan);if(!observer)window.addEventListener('scroll',scan,true);
  return()=>{observer?.disconnect();window.removeEventListener('focus',scan);document.removeEventListener('visibilitychange',scan);window.removeEventListener('scroll',scan,true)};
 },[items,enqueue]);
 const markClicked=(notice:Notice)=>{
  if(notice.status!=='UNREAD'||!mounted.current||confirmed.current.has(notice.id))return;
  // Navigation must not abandon the clicked receipt when an earlier batch is
  // delayed. Admit this idempotent request synchronously before route change.
  // The API helper never retries after a 401 and fences auth generation.
  queued.current.delete(notice.id);
  void markAdminInboxReadOnce(notice.id).then(result=>{
   if(result?.success!==true)throw new Error('Недоступно подтверждение');
   confirmed.current.add(notice.id);readRevision.current++;
   if(mounted.current){setItems(old=>old.map(row=>row.id===notice.id&&row.status==='UNREAD'?{...row,status:'READ' as const}:row));void load(false,true)}
   notify();
  }).catch(()=>{if(mounted.current){failed.current.add(notice.id);setReadError(true)}});
 };
 const retryReads=()=>{const retry=[...failed.current];failed.current.clear();setReadError(false);enqueue(retry)};
 const content=(notice:Notice,section:Section|undefined)=><>
   <div className="admin-inbox-card-heading"><span className="admin-inbox-section">{section?sections[section].title:'Системное событие'} <small>{typeLabel(notice)}</small></span><time dateTime={notice.createdAt}>{dateLabel(notice.createdAt)}</time></div>
   <h2>{notice.title}</h2><p>{notice.body}</p>
   <div className="admin-inbox-meta"><span className="admin-inbox-status">{notice.status==='DONE'?<CheckCheck size={14}/>:notice.status==='READ'?<Check size={14}/>:<Bell size={14}/>} {labels[notice.status]}</span>{notice.completedAt&&<small>Обработано {dateLabel(notice.completedAt)}</small>}</div>
   {section&&<ChevronRight className="admin-inbox-chevron" size={18} aria-hidden="true"/>}
 </>;
 return <PageFrame title="Уведомления" subtitle="Заявки и события платформы USD">
  <section className="admin-inbox" aria-label="Центр уведомлений">
   <div className="admin-inbox-toolbar"><div className="admin-inbox-overview"><span className="admin-inbox-overview-icon"><Bell size={21}/></span><div><h2>Центр обновлений</h2><p>{counts?counts.unread+' новых · '+counts.total+' всего':'Лента событий для администраторов'}</p></div></div>
    <button type="button" className="secondary-button" disabled={loading} onClick={()=>void load()}><RefreshCw size={16}/>Обновить</button></div>
   <p className="admin-inbox-help">Просмотр отмечается автоматически при появлении уведомления на экране. Заявки обрабатываются в соответствующем разделе.</p>
   {error&&<p className="form-error" role="alert">{error}</p>}
   {readError&&<div className="admin-inbox-read-error" role="alert">Не удалось сохранить просмотр. <button type="button" className="secondary-button compact" onClick={retryReads}>Повторить отметку</button></div>}
   {loading&&<p role="status">Загружаем уведомления…</p>}
   {!loading&&!error&&!items.length&&<div className="admin-inbox-empty"><Bell size={30}/><h2>Уведомлений нет</h2><p>Новые заявки, редакционные задачи и события платформы появятся здесь.</p></div>}
   <div className="admin-inbox-list" ref={list}>{items.map(notice=>{
    const destination=noticeDestination(notice),section=destination?.section,className='admin-inbox-card is-'+notice.status.toLowerCase()+(notice.status==='READ'&&unreadOnArrival.current.has(notice.id)?' was-new':''),unreadId=notice.status==='UNREAD'?notice.id:undefined;
    return destination?<InternalLink key={notice.id} href={destination.path} go={go} className={className} data-unread-id={unreadId}
     onClick={()=>markClicked(notice)}>{content(notice,section)}</InternalLink>:
     <article key={notice.id} className={className} data-unread-id={unreadId}>{content(notice,undefined)}</article>
   })}</div>
   {cursor&&<button type="button" className="secondary-button" disabled={loading} onClick={()=>void load(true)}>Показать ещё</button>}
  </section>
 </PageFrame>;
}
