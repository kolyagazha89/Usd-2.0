import {useEffect,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import {ArrowRight,Bookmark,Heart,MapPin,MessageCircle,Search,SlidersHorizontal} from 'lucide-react';
import {apiDelete,apiPut,apiReadStudioCatalog} from '../api';
import {Link} from '../public/PremiumUI';
import {studioCabinetPath,studioCardPath,studioPath} from './studio-model';
import {studioWorkPhotoUrl} from './StudioPortfolio';
import {StudioWorkThumbnail} from './StudioWorkThumbnail';
import {canFollowStudio,parseStudioFeed,parseStudioFollow,parseStudioSocialStatus,studioFeedFilters,studioFeedKey,studioFeedPath,studioFeedRequest,studioFeedWorkPath,studioFollowPath,type StudioFeedWork,type StudioFollow} from './studio-social-model';
import './studio-social.css';

// A fresh capability read does not expose a link to a dormant/old backend.
export function useStudioSocialStatus(needed:boolean){
 const [snapshot,setSnapshot]=useState<{status:'loading'|'ready'|'off'|'error'}>({status:'loading'});
 const [revision,retry]=useState(0);
 useEffect(()=>{
  if(!needed)return;
  let alive=true;
  setSnapshot({status:'loading'});
  apiReadStudioCatalog<unknown>('/studio-social/status').then(raw=>{
   if(!alive)return;
   const value=parseStudioSocialStatus(raw);
   setSnapshot({status:value===true?'ready':value===false?'off':'error'});
  },error=>{if(alive)setSnapshot({status:(error as {status?:number})?.status===404?'off':'error'});});
  return()=>{alive=false};
 },[needed,revision]);
 return {...snapshot,retry:()=>retry(value=>value+1)};
}
export function StudioSocialNav({feed}:{feed:boolean}){
 return <nav className="studio-social-nav" aria-label="Раздел студий">
  <Link to="/partners">Партнёры USD</Link>
  <Link to={studioPath} aria-current={!feed?'page':undefined}>Каталог студий</Link>
  <Link to={studioFeedPath()} aria-current={feed?'page':undefined}>Работы студий</Link>
 </nav>;
}
const loginFor=(path:string)=>'/login?next='+encodeURIComponent(path);
const followButtonLabel=(name:string,following:boolean)=>`${following?'Отписаться от студии':'Подписаться на студию'}: ${name}`;
function FollowControl({name,following,busy,onClick}:{name:string;following:boolean;busy:boolean;onClick:()=>void}){
 return <button type="button" className="studio-follow-button" aria-label={followButtonLabel(name,following)} aria-pressed={following} disabled={busy} onClick={onClick}><Bookmark size={17} fill={following?'currentColor':'none'} aria-hidden/>{busy?'Сохраняем…':following?'В подписках':'Подписаться'}</button>;
}
async function readFollow(id:string){const value=parseStudioFollow(await apiReadStudioCatalog<unknown>(studioFollowPath(id)));if(!value)throw Error();return value;}
async function writeFollow(id:string,current:boolean){
 const path=studioFollowPath(id),value=parseStudioFollow(await (current?apiDelete<unknown>(path):apiPut<unknown>(path,{})));
 if(!value||value.following===current)throw Error();return value;
}
export function StudioProfileFollow({id,name,accountId,returnPath}:{id:string;name:string;accountId?:string;returnPath:string}){
 const [value,setValue]=useState<StudioFollow>(),[error,setError]=useState(false),[busy,setBusy]=useState(false),[revision,retry]=useState(0);
 const alive=useRef(false),locked=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  if(!accountId)return;let active=true;setValue(undefined);setError(false);
  void readFollow(id).then(result=>{if(active)setValue(result)},()=>{if(active)setError(true)});return()=>{active=false};
 },[accountId,id,revision]);
 async function toggle(){
  if(!value||locked.current)return;locked.current=true;setBusy(true);setError(false);
  try{const result=await writeFollow(id,value.following);if(alive.current)setValue(result);}
  catch{try{const result=await readFollow(id);if(alive.current){setValue(result);setError(result.following===value.following)}}catch{if(alive.current){setValue(undefined);setError(true)}}}
  finally{locked.current=false;if(alive.current)setBusy(false)}
 }
 if(!accountId)return <Link className="studio-follow-button" to={loginFor(returnPath)}><Bookmark size={17} aria-hidden/>Подписаться</Link>;
 return <div className="studio-profile-follow">{value?<><FollowControl name={name} following={value.following} busy={busy} onClick={()=>void toggle()}/><small>{value.followers} подписчиков</small></>:error?<button className="studio-follow-button" type="button" onClick={()=>retry(x=>x+1)}>Проверить подписку</button>:<span role="status">Проверяем подписку…</span>}{error&&<small role="alert">Не удалось подтвердить подписку. Проверьте соединение.</small>}</div>;
}
function FeedWork({item,accountId,returnPath,following,busy,onFollow,onOpen,first}:{item:StudioFeedWork;accountId?:string;returnPath:string;following?:boolean;busy:boolean;onFollow:()=>void;onOpen:(event:MouseEvent<HTMLAnchorElement>,work:string)=>void;first:boolean}){
 const work=studioFeedWorkPath(item),destination=work||studioCardPath(item.studioId);
 const formatted=item.publishedAt?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(new Date(item.publishedAt)):'';
 return <li><article className="studio-feed-card">
  <div className="studio-feed-byline"><div><Link className="studio-feed-studio" to={studioCardPath(item.studioId)}>{item.studioName}</Link><p><MapPin size={14} aria-hidden/>{item.city}{formatted&&<> · <time dateTime={item.publishedAt!}>{formatted}</time></>}</p></div>
   {canFollowStudio(item.studioId)&&accountId&&following!==undefined?<FollowControl name={item.studioName} following={following} busy={busy} onClick={onFollow}/>:canFollowStudio(item.studioId)&&!accountId?<Link className="studio-follow-button" to={loginFor(returnPath)}><Bookmark size={16} aria-hidden/>Подписаться</Link>:null}</div>
  <Link to={destination} className="studio-feed-work" onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(work)onOpen(event,work)}}>
   {item.coverPhotoId&&<StudioWorkThumbnail src={studioWorkPhotoUrl(item.studioId,item.coverPhotoId)} className="studio-feed-photo" eager={first}/>}
   <div className="studio-feed-copy"><h3>{item.title}</h3>{item.excerpt&&<p>{item.excerpt}</p>}{item.services.length>0&&<small className="studio-feed-service-line">{item.services.slice(0,3).join(' · ')}</small>}<span>{work?'Читать работу':'Открыть студию'} <ArrowRight size={17} aria-hidden/></span></div>
  </Link>
  {(item.likes!==null||item.commentCount!==null)&&<p className="studio-feed-interactions" aria-label="Активность работы">{item.likes!==null&&<span><Heart size={16} fill={item.liked?'currentColor':'none'} aria-hidden/>{item.likes} <span className="studio-sr">лайков</span></span>}{item.commentCount!==null&&<span><MessageCircle size={16} aria-hidden/>{item.commentCount} <span className="studio-sr">комментариев</span></span>}</p>}
 </article></li>;
}
export function StudioFeed({path,accountId,go,hasCabinet,onOpen}:{path:string;accountId?:string;go:(path:string)=>void;hasCabinet:boolean;onOpen:(work:string)=>void}){
 const filters=studioFeedFilters(new URLSearchParams(path.split('?')[1]??''));
 const [draft,setDraft]=useState(filters),[expanded,setExpanded]=useState(Boolean(filters.city||filters.service)),[items,setItems]=useState<StudioFeedWork[]>([]),[next,setNext]=useState<string|null>(null),[status,setStatus]=useState<'loading'|'ready'|'error'|'off'>('loading');
 const [busy,setBusy]=useState(false),[failedMore,setFailedMore]=useState(false),[followError,setFollowError]=useState(''),[following,setFollowing]=useState(new Map<string,boolean>()),[busyStudio,setBusyStudio]=useState('');
 const alive=useRef(false),requestLocked=useRef(false),requestVersion=useRef(0),followLocked=useRef(false),seenCursors=useRef(new Set<string>());
 const results=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{alive.current=true;void load(null);return()=>{alive.current=false}},[]);
 useEffect(()=>{
  const restore=(event:PageTransitionEvent)=>{if(event.persisted){void load(null,true)}};
  const foreground=()=>{if(document.visibilityState==='visible')void load(null,true)};
  window.addEventListener('pageshow',restore);document.addEventListener('visibilitychange',foreground);window.addEventListener('usd:participant-publication-changed',foreground);return()=>{window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('usd:participant-publication-changed',foreground)};
 },[]);
 async function load(cursor:string|null,force=false){
  if(!force&&requestLocked.current||filters.following&&!accountId)return;
  const version=++requestVersion.current;requestLocked.current=true;setBusy(true);setFailedMore(false);
  if(!cursor){setStatus('loading');setItems([]);setNext(null);seenCursors.current.clear();setFollowing(new Map());}
  try{
   const result=parseStudioFeed(await apiReadStudioCatalog<unknown>(studioFeedRequest(filters,Boolean(accountId),cursor??undefined)),Boolean(accountId));
   if(!result||result.nextCursor&&(result.nextCursor===cursor||seenCursors.current.has(result.nextCursor)))throw Error();
   if(!alive.current||version!==requestVersion.current)return;
   if(!result.enabled){setStatus('off');setItems([]);setNext(null);return;}
   if(cursor)seenCursors.current.add(cursor);
   setItems(previous=>cursor?[...new Map([...previous,...result.items].map(item=>[studioFeedKey(item),item])).values()]:result.items);
   setNext(result.nextCursor);setStatus('ready');
  }catch{if(alive.current&&version===requestVersion.current){if(cursor)setFailedMore(true);else setStatus('error')}}
  finally{if(version===requestVersion.current){requestLocked.current=false;if(alive.current)setBusy(false)}}
 }
 async function toggle(item:StudioFeedWork){
  const current=following.get(item.studioId)??item.following;
  if(current===undefined||!accountId||followLocked.current||busy)return;
  followLocked.current=true;setBusyStudio(item.studioId);setFollowError('');
  let result:StudioFollow|undefined;
  try{result=await writeFollow(item.studioId,current)}catch{try{result=await readFollow(item.studioId)}catch{/* unknown */}}
  if(alive.current){
   if(result){setFollowing(previous=>new Map(previous).set(item.studioId,result!.following));if(result.following===current)setFollowError('Подписка не изменилась. Попробуйте ещё раз.');else if(filters.following&&!result.following)void load(null);}
   else{setFollowError('Не удалось подтвердить подписку. Обновите ленту перед повтором.');void load(null);}
   setBusyStudio('');
  }
  followLocked.current=false;
 }
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const url=studioFeedPath(draft);if(url!==path)go(url);else results.current?.focus();}
 function switchScope(following:boolean){const url=studioFeedPath({...filters,following});go(url)}
 return <section className="studio-social-feed" aria-label="Лента работ студий"><StudioSocialNav feed/>
  <div className="studio-feed-header"><div className="studio-feed-scope" role="group" aria-label="Какие работы показывать"><button type="button" aria-pressed={!filters.following} onClick={()=>switchScope(false)}>Все работы</button><button type="button" aria-pressed={filters.following} onClick={()=>switchScope(true)}>Мои подписки</button></div><Link className="studio-owner-link" to={hasCabinet?studioCabinetPath:studioPath+'&apply=1'}>{hasCabinet?'Кабинет студии':'Добавить студию'} <ArrowRight size={16} aria-hidden/></Link></div>
  <form role="search" className="studio-feed-filters" onSubmit={submit} aria-label="Поиск работ студий"><label className="studio-feed-search"><span className="studio-sr">Поиск</span><Search size={18} aria-hidden/><input type="search" maxLength={100} value={draft.q} onChange={event=>setDraft({...draft,q:event.target.value})} placeholder="Студия или работа"/></label><button type="button" className="studio-filter-toggle" aria-expanded={expanded} aria-controls="studio-extra-filters" onClick={()=>setExpanded(value=>!value)}><SlidersHorizontal size={18} aria-hidden/><span>Фильтры{filters.city||filters.service?' ('+(Number(Boolean(filters.city))+Number(Boolean(filters.service)))+')':''}</span></button><button type="submit" className="u-btn u-primary" aria-label="Найти"><Search size={18} aria-hidden/><span>Найти</span></button><div className="studio-feed-extra" id="studio-extra-filters" hidden={!expanded}><label>Город<input maxLength={80} value={draft.city} onChange={event=>setDraft({...draft,city:event.target.value})} placeholder="Все города"/></label><label>Услуга<input maxLength={64} value={draft.service} onChange={event=>setDraft({...draft,service:event.target.value})} placeholder="Все услуги"/></label></div></form>
  {(filters.city||filters.q||filters.service)&&<Link className="studio-hub-text-link" to={studioFeedPath({following:filters.following})}>Сбросить фильтры</Link>}
  {filters.following&&!accountId?<div className="studio-feed-state"><h3>Войдите, чтобы видеть свои подписки</h3><p>Сохраняйте любимые студии и возвращайтесь к их работам.</p><Link className="u-btn u-primary" to={loginFor(path)}>Войти в USD</Link></div>:<>
   {status==='loading'&&<div className="studio-feed-state" role="status">Загружаем работы студий…</div>}
   {status==='error'&&<div className="studio-feed-state" role="alert"><p>Не удалось загрузить ленту работ.</p><button className="u-btn u-quiet" type="button" onClick={()=>void load(null)}>Повторить</button></div>}
   {status==='off'&&<div className="studio-feed-state"><p>Лента работ временно недоступна.</p><Link className="u-btn u-quiet" to={studioPath}>К каталогу</Link></div>}
   {status==='ready'&&<><p ref={results} role="status" tabIndex={-1} className="studio-feed-count">Показано работ: {items.length}</p>
    {!items.length&&!next&&<div className="studio-feed-state"><h3>{filters.following?'В подписках пока нет работ':'Работ по запросу нет'}</h3><p>{filters.following?'Подпишитесь на студию из каталога или общей ленты.':'Попробуйте изменить фильтры или вернуться к каталогу.'}</p><Link className="u-btn u-quiet" to={filters.following?studioFeedPath():studioPath}>{filters.following?'Все работы':'К каталогу'}</Link></div>}
    {followError&&<p role="alert" className="studio-feed-feedback">{followError}</p>}
    {items.length>0&&<ul className="studio-feed-grid" aria-label="Опубликованные работы">{items.map((item,index)=><FeedWork key={studioFeedKey(item)} item={item} accountId={accountId} returnPath={path} following={following.get(item.studioId)??item.following} first={index===0} busy={Boolean(busyStudio)||busy} onFollow={()=>void toggle(item)} onOpen={(event,work)=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey)onOpen(work)}}/>)}</ul>}
    {next&&<div className="studio-feed-more">{failedMore&&<p role="alert">Следующая страница не загрузилась.</p>}<button type="button" className="u-btn u-quiet" disabled={busy||Boolean(busyStudio)} onClick={()=>void load(next)}>{busy?'Загружаем…':failedMore?'Повторить загрузку':'Загрузить ещё'}</button></div>}
   </>}
  </>}
 </section>;
}
