import {useState,type FormEvent} from 'react';
import {apiPatch} from '../api';
import {Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {studioCabinetPath,studioCardPath,studioContact,studioPath,type StudioProfile,type StudioWork} from './studio-model';

const endpoint='/studio-applications/me/cabinet';
type Card={id:string;name:string;description:string;profile:StudioProfile;isPublished:boolean;isActive:boolean};
export const useStudioCabinet=(accountId?:string)=>usePublicResource<{items:Card[]}>(accountId?endpoint:'');

export function StudioCabinet({accountId,resource}:{accountId?:string;resource:ReturnType<typeof useStudioCabinet>}){
 return <section className="p-section usd-studio-cabinet" aria-label="Кабинет студии USD Pro">
  <Link className="u-back" to={studioPath}>Каталог USD Pro</Link>
  <h2 data-studio-heading tabIndex={-1}>Кабинет студии</h2>
  {!accountId?<><p>Кабинет доступен владельцу после подтверждения заявки.</p><Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(studioCabinetPath)}>Войти в USD</Link></>:
   resource.loading&&!resource.data?<p role="status">Загружаем ваши студии…</p>:
   resource.failed&&!resource.data?<p role="alert">Не удалось загрузить кабинет. <button className="u-btn u-quiet" onClick={resource.retry}>Повторить</button></p>:
   !resource.data?.items.length?<p>Подтверждённых студий пока нет. <Link className="u-text-link" to={studioPath+'&apply=1'}>Открыть мои заявки</Link></p>:
   resource.data.items.map(card=><StudioEditor key={card.id} card={card}/>)}
 </section>;
}

function StudioEditor({card}:{card:Card}){
 const [saved,setSaved]=useState(card);
 const [description,setDescription]=useState(card.description),[services,setServices]=useState(card.profile.services.join('; '));
 const [works,setWorks]=useState((card.profile.works??[]).map((work,key)=>({...work,key}))),[nextKey,setNextKey]=useState(works.length);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const change=(key:number,patch:Partial<StudioWork>)=>setWorks(old=>old.map(work=>work.key===key?{...work,...patch}:work));
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  setNotice('');setError('');
  const list=services.split(';').map(value=>value.trim()).filter(Boolean);
  if(!list.length||list.length>8||list.some(value=>value.length>64)||new Set(list.map(value=>value.toLocaleLowerCase('ru'))).size!==list.length){
   setError('Укажите от 1 до 8 разных услуг. Разделяйте их точкой с запятой.');return;
  }
  if(works.some(work=>!work.title.trim()||!studioContact(work.url.trim()))){
   setError('Для каждой работы нужны название и ссылка, начинающаяся с https://.');return;
  }
  setBusy(true);
  try{
   const updated=await apiPatch<Card>(endpoint+'/'+encodeURIComponent(card.id),{description:description.trim(),services:list,works:works.map(({title,description,url})=>({title:title.trim(),description:description?.trim()??'',url:url.trim()}))});
   setSaved(updated);setNotice('Изменения сохранены.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить изменения.')}
  finally{setBusy(false)}
 }
 return <form className="u-panel usd-studio-card usd-studio-fields" onSubmit={save} aria-label={'Редактировать '+card.name}>
  <header><h3>{card.name}</h3><p>{card.profile.city} · {saved.isPublished&&saved.isActive?'Карточка опубликована':'Карточка скрыта редакцией'}</p>
   {saved.isPublished&&saved.isActive&&<Link className="u-text-link" to={studioCardPath(card.id)}>Открыть публичную страницу</Link>}</header>
  <label>О студии<textarea rows={4} maxLength={1000} value={description} onChange={event=>setDescription(event.target.value)} disabled={busy}/></label>
  <label>Услуги<input maxLength={530} value={services} onChange={event=>setServices(event.target.value)} required disabled={busy}/></label>
  <small>До 8 услуг через точку с запятой.</small>
  <section className="usd-studio-fields" aria-label="Примеры работ">
   <h4>Примеры работ</h4>
   {!works.length&&<p>Добавьте первую работу: например, установку системы в автомобиле клиента.</p>}
   {works.map((work,index)=><fieldset className="usd-studio-fields" key={work.key} disabled={busy}>
    <legend>Работа {index+1}</legend>
    <label>Название<input value={work.title} maxLength={100} onChange={event=>change(work.key,{title:event.target.value})} required/></label>
    <label>Что сделали<textarea rows={2} value={work.description??''} maxLength={500} onChange={event=>change(work.key,{description:event.target.value})}/></label>
    <label>Ссылка на фото, видео или проект<input type="url" maxLength={500} value={work.url} onChange={event=>change(work.key,{url:event.target.value})} placeholder="https://" required/></label>
    <button className="u-btn u-quiet" type="button" onClick={()=>setWorks(old=>old.filter(row=>row.key!==work.key))}>Убрать работу {index+1}</button>
   </fieldset>)}
   {works.length<8&&<button className="u-btn u-quiet" type="button" disabled={busy} onClick={()=>{setWorks(old=>[...old,{key:nextKey,title:'',description:'',url:''}]);setNextKey(old=>old+1)}}>Добавить работу</button>}
  </section>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <button className="u-btn u-primary" type="submit" disabled={busy}>{busy?'Сохраняем…':'Сохранить страницу студии'}</button>
 </form>
}
