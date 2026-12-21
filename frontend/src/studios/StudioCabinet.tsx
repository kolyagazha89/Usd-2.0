import {validPhoto,preparePhoto} from './studio-photo-preparation';
import {StudioReadOnlyWork} from './StudioReadOnlyWork';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiPatch,getPrivateStudioWorkPhoto,releasePrivateMediaUrl,uploadStudioWorkPhoto} from '../api';
import {Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {studioCabinetPath,studioCardPath,studioContact,studioPath,type StudioProfile,type StudioWork} from './studio-model';

const endpoint='/studio-applications/me/cabinet';
type DraftPhoto={key:string;id?:string;file?:File;caption:string};
type DraftWork=Omit<StudioWork,'photos'>&{key:number;photos:DraftPhoto[]};
const photoLimit=6,studioPhotoLimit=24;

export function PhotoPreview({photo,studioId}:{photo:DraftPhoto;studioId:string}){
 const [src,setSrc]=useState(''),[failed,setFailed]=useState(false),[reload,retry]=useState(0);
 useEffect(()=>{
  let active=true;let url='';
  setSrc('');setFailed(false);
  if(photo.file){url=URL.createObjectURL(photo.file);setSrc(url);return ()=>URL.revokeObjectURL(url);}
  if(photo.id)void getPrivateStudioWorkPhoto(studioId,photo.id).then(result=>{
   if(!active){releasePrivateMediaUrl(result);return;}
   url=result;setSrc(url);
  }).catch(()=>{if(active)setFailed(true);});
  return ()=>{active=false;if(url)releasePrivateMediaUrl(url);};
 },[photo.file,photo.id,studioId,reload]);
 if(failed)return <button type="button" className="u-btn u-quiet" onClick={()=>retry(n=>n+1)}>Повторить просмотр</button>;
 return src?<img src={src} alt={photo.caption||'Предпросмотр работы'}/>:<span role="status">Загружаем фото…</span>;
}

export type StudioCabinetCard={canComposeStudioWork?:boolean;archivedWorks?:{id:string;title:string}[];id:string;revision?:string;name:string;description:string;profile:StudioProfile;isPublished:boolean;isActive:boolean};
type Card=StudioCabinetCard;
export function useStudioCabinet(accountId?:string){
 const resource=usePublicResource<{items:Card[]}>(accountId?endpoint:'');
 // A mismatched API response must not break browsing or imply that ownership was lost.
 if(accountId&&!Array.isArray(resource.data?.items)){
  return {...resource,data:undefined,failed:!resource.loading};
 }
 return resource;
}

export function StudioCabinet({accountId,resource}:{accountId?:string;resource:ReturnType<typeof useStudioCabinet>}){
 return <section className="p-section usd-studio-cabinet" aria-label="Кабинет студии">
  <Link className="u-back" to={studioPath}>Каталог студий автозвука</Link>
  <h2 data-studio-heading tabIndex={-1}>Кабинет студии</h2>
  {!accountId?<><p>Кабинет доступен владельцу после подтверждения заявки.</p><Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(studioCabinetPath)}>Войти в USD</Link></>:
   resource.loading&&!resource.data?<p role="status">Загружаем ваши студии…</p>:
   resource.failed&&!resource.data?<p role="alert">Не удалось загрузить кабинет. <button className="u-btn u-quiet" onClick={resource.retry}>Повторить</button></p>:
   !resource.data?.items.length?<p>Подтверждённых студий пока нет. <Link className="u-text-link" to={studioPath+'&apply=1'}>Открыть мои заявки</Link></p>:
   resource.data.items.map(card=><StudioEditor key={card.id} card={card}/>)}
 </section>;
}

function StudioEditor({card}:{card:Card}){
 const [saved,setSaved]=useState(card),[archivedWorks,setArchivedWorks]=useState(card.archivedWorks??[]),[unsaved,setUnsaved]=useState(false);
 const guardWriterLink=(event:{preventDefault:()=>void})=>{if(unsaved&&!window.confirm('В кабинете есть несохранённые изменения. Открыть редактор без них?'))event.preventDefault()};
 const [description,setDescription]=useState(card.description),[services,setServices]=useState(card.profile.services.join('; '));
 const [works,setWorks]=useState<DraftWork[]>((card.profile.works??[]).map((work,key)=>({...work,key,photos:(work.photos??[]).map(photo=>({...photo,key:photo.id,caption:photo.caption??''}))})));
 const nextKey=useRef(works.length);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[progress,setProgress]=useState('');
 const submitting=useRef(false);
 const change=(key:number,patch:Partial<DraftWork>)=>{setUnsaved(true);setWorks(old=>old.map(work=>work.key===key?{...work,...patch}:work))};
 const writerLink=(id:string)=>'/participant/studio/write?author='+encodeURIComponent(card.id)+'&work='+encodeURIComponent(id);
 const photoCount=works.reduce((sum,work)=>sum+work.photos.length,0);
 async function restoreArticle(id:string){
  if(submitting.current||!saved.revision)return;
  if(works.length>=8){setError('В портфолио уже восемь работ.');return}
  submitting.current=true;setBusy(true);setError('');setNotice('');
  try{
   const updated=await apiPatch<Card>(endpoint+'/'+encodeURIComponent(card.id)+'/works/'+encodeURIComponent(id)+'/visibility',{revision:saved.revision,action:'restore'});
   const restored=updated.profile.works?.find(w=>w.id===id);
   if(!restored)throw new Error('Сервер не подтвердил возврат работы. Обновите кабинет.');
   const key=nextKey.current++;
   setWorks(old=>[...old,{...restored,key,photos:(restored.photos??[]).map(p=>({...p,key:p.id,caption:p.caption??''}))}]);
   setSaved(updated);setArchivedWorks(old=>old.filter(w=>w.id!==id));setNotice('Работа возвращена в портфолио.');
  }
  catch(e){setError(e instanceof Error?e.message:'Не удалось вернуть работу.')}
  finally{submitting.current=false;setBusy(false)}
 }
 function addPhotos(work:DraftWork,files:File[]){
  setError('');setNotice('');
  if(files.some(file=>!validPhoto(file))){setError('Выберите JPG, PNG или WebP до 10 МБ на файл.');return;}
  if(files.length>Math.min(photoLimit-work.photos.length,studioPhotoLimit-photoCount)){setError('До 6 фото на работу и до 24 на студию.');return;}
  change(work.key,{photos:[...work.photos,...files.map(file=>({key:crypto.randomUUID(),file,caption:''}))]});
 }
 function moveWork(index:number,step:number){
  setUnsaved(true);setWorks(previous=>{
   if(!previous[index+step])return previous;
   const next=[...previous];[next[index],next[index+step]]=[next[index+step],next[index]];return next;
  });
 }

 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(submitting.current)return;
  setNotice('');setError('');
  const list=services.split(';').map(value=>value.trim()).filter(Boolean);
  if(!list.length||list.length>8||list.some(value=>value.length>64)||new Set(list.map(value=>value.toLocaleLowerCase('ru'))).size!==list.length){
   setError('Укажите от 1 до 8 разных услуг. Разделяйте их точкой с запятой.');return;
  }
  if(works.some(work=>!work.title.trim()||(work.url?.trim()&&!studioContact(work.url.trim()))||(!work.photos.length&&!work.url?.trim()))){
   setError('Для каждой работы нужны название и хотя бы одно фото или ссылка.');return;
  }
  submitting.current=true;setBusy(true);
  try{
   const payload:StudioWork[]=[];
   const toUpload=works.flatMap(work=>work.photos).filter(photo=>!photo.id).length;let uploadIndex=0;
   for(const work of works){
    const photos=[];
    for(const photo of work.photos){
     let id=photo.id;
     if(!id&&photo.file){
      setProgress('Загружаем фото '+(++uploadIndex)+' из '+toUpload);
      id=(await uploadStudioWorkPhoto(card.id,await preparePhoto(photo.file))).id;
      if(!id)throw new Error('Сервер не подтвердил загрузку фото. Попробуйте сохранить ещё раз.');
      const uploadedId=id;
      setWorks(previous=>previous.map(row=>row.key!==work.key?row:{...row,photos:row.photos.map(item=>item.key!==photo.key?item:{...item,id:uploadedId})}));
     }
     if(!id)throw new Error('Добавьте фотографию ещё раз.');
     photos.push({id,caption:photo.caption.trim()});
    }
    payload.push({id:work.id??crypto.randomUUID(),title:work.title.trim(),description:work.description?.trim()??'',url:work.url?.trim()??'',...(photos.length?{photos}:{})});
   }
   setProgress('Сохраняем страницу…');
   const updated=await apiPatch<Card>(endpoint+'/'+encodeURIComponent(card.id),{description:description.trim(),services:list,works:payload,...(saved.revision?{revision:saved.revision}:{})});
   setWorks(previous=>previous.map((row,index)=>({...row,id:payload[index]?.id,photos:row.photos.map(({file,...photo})=>photo)})));
   setSaved(updated);setUnsaved(false);setNotice('Изменения сохранены.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить изменения.')}
  finally{submitting.current=false;setBusy(false);setProgress('');}
 }
 return <form className="u-panel usd-studio-card usd-studio-fields" onSubmit={save} onChangeCapture={()=>setUnsaved(true)} aria-label={'Редактировать '+card.name}>
  <header><h3>{card.name}</h3><p>{card.profile.city} · {saved.isPublished&&saved.isActive?'Карточка опубликована':'Карточка скрыта редакцией'}</p>
   {saved.isPublished&&saved.isActive&&<Link className="u-text-link" to={studioCardPath(card.id)}>Открыть публичную страницу</Link>}</header>
  <label>О студии<textarea rows={4} maxLength={1000} value={description} onChange={event=>setDescription(event.target.value)} disabled={busy}/></label>
  <label>Услуги<input maxLength={530} value={services} onChange={event=>setServices(event.target.value)} required disabled={busy}/></label>
  <small>До 8 услуг через точку с запятой.</small>
  <section className="usd-studio-fields" aria-label="Примеры работ">
   <h4>Примеры работ</h4>
   {!works.length&&<p>Добавьте первую работу: например, установку системы в автомобиле клиента.</p>}
   {works.map((work,index)=>work.articleBlocks?.length?
   <div key={work.key}>{saved.canComposeStudioWork&&work.id&&<Link className="u-text-link" onClick={guardWriterLink} to={writerLink(work.id)}>Редактировать статью «{work.title}»</Link>}
   <StudioReadOnlyWork work={work}
    photo={(id,caption)=><PhotoPreview studioId={card.id} photo={{key:id,id,caption}}/>}/></div>:<fieldset className="usd-studio-fields" key={work.key} disabled={busy}>
    <legend>Работа {index+1}</legend>
    {saved.canComposeStudioWork&&work.id&&saved.profile.works?.some(w=>w.id===work.id)&&<Link className="u-text-link" onClick={guardWriterLink} to={writerLink(work.id)}>Открыть в редакторе статей</Link>}
    <label>Название<input value={work.title} maxLength={100} onChange={event=>change(work.key,{title:event.target.value})} required/></label>
    <label>Что сделали<textarea rows={5} value={work.description??''} maxLength={4000} onChange={event=>change(work.key,{description:event.target.value})}/></label>
    <div className="usd-studio-photo-list" aria-label={'Фото работы '+(index+1)}>
     {work.photos.map((photo,position)=><div className="usd-studio-draft-photo" key={photo.key}>
      <PhotoPreview photo={photo} studioId={card.id}/>
      <label>Подпись к фото {position+1}<input maxLength={140} value={photo.caption} onChange={event=>change(work.key,{photos:work.photos.map(item=>item.key===photo.key?{...item,caption:event.target.value}:item)})}/></label>
      <div className="u-actions">{position>0&&<button type="button" className="u-btn u-quiet" onClick={()=>change(work.key,{photos:[photo,...work.photos.filter(item=>item.key!==photo.key)]})}>На обложку</button>}
       <button type="button" className="u-btn u-quiet" onClick={()=>change(work.key,{photos:work.photos.filter(item=>item.key!==photo.key)})}>Убрать фото {position+1}</button></div>
     </div>)}
    </div>
    {work.photos.length<photoLimit&&photoCount<studioPhotoLimit&&<label>Добавить фотографии<input type="file" accept="image/jpeg,image/png,image/webp" multiple
     onChange={event=>{addPhotos(work,[...event.currentTarget.files??[]]);event.currentTarget.value='';}}/></label>}
    <small>Первое фото будет обложкой. Фото появятся на странице после сохранения.</small>
    <label>Ссылка на фото, видео или проект<input type="url" maxLength={500} value={work.url??''} onChange={event=>change(work.key,{url:event.target.value})} placeholder="https://"/></label>
    <div className="u-actions">
     {index>0&&<button className="u-btn u-quiet" type="button" onClick={()=>moveWork(index,-1)}>Поднять работу {index+1}</button>}
     {index<works.length-1&&<button className="u-btn u-quiet" type="button" onClick={()=>moveWork(index,1)}>Опустить работу {index+1}</button>}
     <button className="u-btn u-quiet" type="button" onClick={()=>{setUnsaved(true);setWorks(old=>old.filter(row=>row.key!==work.key))}}>Убрать работу {index+1}</button>
    </div>
   </fieldset>)}
   {works.length<8&&saved.canComposeStudioWork&&<Link className="u-btn u-primary" onClick={guardWriterLink} to={writerLink('new')}>Написать о работе</Link>}
   {works.length<8&&<button className="u-btn u-quiet" type="button" disabled={busy} onClick={()=>{setUnsaved(true);const key=nextKey.current++,id=crypto.randomUUID();setWorks(old=>[...old,{key,id,title:'',description:'',url:'',photos:[]}]);}}>Добавить работу</button>}
  </section>
  {!!archivedWorks.length&&<details><summary>Архив работ</summary>{archivedWorks.map(w=><p key={w.id}>{w.title} <button type="button" className="u-text-link" disabled={busy} onClick={()=>void restoreArticle(w.id)}>Вернуть в портфолио</button></p>)}</details>}
  {error&&<p role="alert">{error}</p>}{(progress||notice)&&<p role="status">{progress||notice}</p>}
  <button className="u-btn u-primary" type="submit" disabled={busy}>{busy?'Сохраняем…':'Сохранить страницу студии'}</button>
 </form>
}
