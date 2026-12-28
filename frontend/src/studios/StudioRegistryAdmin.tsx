import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiPatch,apiReadStudioCatalog} from '../api';
import {studioCardPath} from './studio-model';
import {parseStudioRegistryItem,parseStudioRegistryPage,studioRegistryPath,type StudioRegistryItem,type StudioRegistryPage} from './studio-social-model';
import {StudioAdminOwner} from './StudioPeople';
import './studio-social.css';

export function StudioRegistryAdmin({refresh,selected,onClose}:{refresh:number;selected:StudioRegistryItem|null;onClose:()=>void}){
 const [page,setPage]=useState(0),[revision,retry]=useState(0),[snapshot,setSnapshot]=useState<StudioRegistryPage>(),[error,setError]=useState(false),[loading,setLoading]=useState(true),[off,setOff]=useState(false);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  let alive=true;setLoading(true);setError(false);setSnapshot(undefined);
  apiReadStudioCatalog<unknown>(studioRegistryPath+'?page='+page).then(raw=>{
   if(!alive)return;const parsed=parseStudioRegistryPage(raw,page);setSnapshot(parsed??undefined);setError(!parsed);setOff(parsed?.enabled===false);setLoading(false);
  },cause=>{if(alive){setError((cause as {status?:number})?.status!==404);setOff((cause as {status?:number})?.status===404);setLoading(false)}});
  return()=>{alive=false};
 },[page,revision,refresh]);
 useEffect(()=>{if(selected)heading.current?.focus({preventScroll:true});},[selected]);
 function changed(item:StudioRegistryItem){setSnapshot(previous=>previous?{...previous,items:previous.items.map(row=>row.id===item.id?item:row)}:previous)}
 // A legacy backend without the registry route retains its original editor unchanged.
 if(!selected&&(off||loading&&!snapshot&&page===0&&revision===0&&refresh===0))return null;
 const rows=selected?[selected]:snapshot?.items??[];
 return <section className="panel studio-registry-admin" aria-label="Реестр самостоятельных студий"><h2 ref={heading} tabIndex={-1}>{selected?'Управление студией':'Самостоятельные студии'}</h2><p>Карточки из отдельного реестра. Партнёры USD и их редакционные карточки остаются в основном списке.</p>
  {selected&&<button type="button" className="secondary-button" onClick={onClose}>К списку студий</button>}
  {!selected&&loading&&<p role="status">Загружаем реестр…</p>}
  {!selected&&error?<p role="alert">Не удалось загрузить реестр. <button type="button" className="secondary-button" onClick={()=>retry(x=>x+1)}>Повторить</button></p>:null}
  {!selected&&snapshot&&!rows.length&&<p>На этой странице пока нет самостоятельных студий.</p>}
  <ul className="studio-registry-list">{rows.map(item=><RegistryEditor key={item.id} item={item} onChange={changed}/>)}</ul>
  {!selected&&snapshot&&(page>0||snapshot.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы реестра студий"><button type="button" className="secondary-button" disabled={!page||loading} onClick={()=>setPage(value=>Math.max(0,value-1))}>Назад</button><span>Страница {page+1}</span><button type="button" className="secondary-button" disabled={!snapshot.hasMore||loading} onClick={()=>setPage(value=>value+1)}>Дальше</button></nav>}
 </section>;
}
function RegistryEditor({item,onChange}:{item:StudioRegistryItem;onChange:(item:StudioRegistryItem)=>void}){
 const [current,setCurrent]=useState(item),[published,setPublished]=useState(item.isPublished),[active,setActive]=useState(item.isActive),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[unknown,setUnknown]=useState(false);
 const lock=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 function accept(next:StudioRegistryItem){setCurrent(next);setPublished(next.isPublished);setActive(next.isActive);setUnknown(false);}
 async function refresh(){
  const next=parseStudioRegistryItem(await apiReadStudioCatalog<unknown>(studioRegistryPath+'/'+encodeURIComponent(item.id)));
  if(!next||next.id!==item.id)throw Error();return next;
 }
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(lock.current||unknown||published===current.isPublished&&active===current.isActive)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const next=parseStudioRegistryItem(await apiPatch<unknown>(studioRegistryPath+'/'+encodeURIComponent(current.id)+'/visibility',{revision:current.revision,isPublished:published,isActive:active}));
   if(!next||next.id!==current.id||next.isPublished!==published||next.isActive!==active)throw Error();
   if(mounted.current){accept(next);setNotice('Редакционная видимость сохранена.');onChange(next)}
  }catch{
   try{const next=await refresh();if(mounted.current){accept(next);setError('Получено актуальное состояние карточки. Проверьте его перед повторной правкой.')}}
   catch{if(mounted.current){setError('Состояние не подтверждено. Обновите карточку перед повторным сохранением.');setUnknown(true)}}
  }finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function recover(){if(lock.current)return;lock.current=true;setBusy(true);try{const next=await refresh();if(mounted.current){accept(next);setError('')}}catch{if(mounted.current)setError('Не удалось проверить актуальную карточку.')}finally{lock.current=false;if(mounted.current)setBusy(false)}}
 return <li><div className="studio-registry-item-title"><div><h3>{current.name}</h3><p>{current.city}</p></div><span className={'badge '+(current.isPublished&&current.isActive&&!current.ownerHidden?'good':'')}>{current.ownerHidden?'Скрыта владельцем':!current.isActive?'Неактивна':current.isPublished?'Разрешена к публикации':'Снята с публикации'}</span></div>
  <StudioAdminOwner key={current.id} studioId={current.id}/>
  {current.description&&<p className="studio-registry-description">{current.description}</p>}
  {current.ownerHidden&&<p className="form-hint">Редакционное разрешение не отменяет скрытие владельцем.</p>}
  <form onSubmit={event=>void submit(event)}><fieldset className="studio-registry-flags" disabled={busy||unknown}><label><input type="checkbox" checked={published} onChange={event=>setPublished(event.target.checked)}/>Разрешить публикацию</label><label><input type="checkbox" checked={active} onChange={event=>setActive(event.target.checked)}/>Активна</label><button type="submit" className="primary-button compact" disabled={published===current.isPublished&&active===current.isActive}>{busy?'Сохраняем…':'Сохранить видимость'}</button></fieldset></form>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}{unknown&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void recover()}>Обновить карточку</button>}
  {current.isPublished&&current.isActive&&!current.ownerHidden&&<a href={studioCardPath(current.id)} target="_blank" rel="noopener noreferrer" className="secondary-button">Открыть публичную карточку</a>}
 </li>;
}
