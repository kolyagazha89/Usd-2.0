import {useEffect,useRef,useState} from 'react';
import {Download} from 'lucide-react';
import {QRCodeCanvas} from 'qrcode.react';
import {drawPoster,type ShareCard} from './poster-layout';
import {getPublicMediaApiBase} from './public-entity-photo-url';
export type {ShareCard} from './poster-layout';

type Photo={id:string;name:string;url:string};
type Props={name:string;profilePath:string;photos:Photo[];cards:ShareCard[];profileStamp:string;participantPhotoUrl?:string;
 confirmOwner:(signal:AbortSignal)=>Promise<boolean>;loadTitles?:()=>void;loadAwards?:()=>void;retryTitles?:()=>void;retryAwards?:()=>void;loadingMore:boolean};
export const profileRevision=(p:any)=>JSON.stringify([p.id,p.firstName,p.lastName,p.middleName,p.team,p.city,p.representedCountry,p.isPublic,p.photoUrl,p.cars,p.sportAwardsVisible,p.registrations]);

async function readPublic(path:string,signal:AbortSignal){
 const response=await fetch(getPublicMediaApiBase()+path,{credentials:'omit',cache:'no-store',signal});
 if(!response.ok)throw new Error('stale');
 return response.json();
}
async function loadImage(src:string,signal:AbortSignal){
 const response=await fetch(src,{credentials:'omit',cache:'no-store',signal});
 if(!response.ok)throw new Error('image');
 const blob=await response.blob();
 const image=new Image(),url=URL.createObjectURL(blob);
 try{image.src=url;await image.decode();return image}finally{URL.revokeObjectURL(url)}
}

export default function AchievementCardDownload({name,profilePath,photos,cards,profileStamp,participantPhotoUrl,confirmOwner,loadTitles,loadAwards,retryTitles,retryAwards,loadingMore}:Props){
 const [selected,setSelected]=useState(''),[format,setFormat]=useState('square');
 const [preview,setPreview]=useState(''),[photoId,setPhotoId]=useState('');
 const [withPhoto,setWithPhoto]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [withPortrait,setWithPortrait]=useState(true);
 const qr=useRef<HTMLCanvasElement>(null);
 const active=cards.find(card=>card.id===selected)??cards[0];
 const exactResultPhoto=Boolean(active?.resultPhotoOnly||active?.resultCarId!==undefined);
 const choices=exactResultPhoto?photos.filter(row=>row.id===active?.resultCarId):
  active?.finalPhotoId===undefined?photos:photos.filter(row=>row.id===active.finalPhotoId);
 const photo=withPhoto?choices.find(row=>row.id===photoId)??choices[0]:undefined;
 const portraitUrl=withPortrait?participantPhotoUrl:undefined;
 const url=new URL(profilePath,window.location.origin).href;
 const signature=JSON.stringify([profileStamp,active,format,photo,portraitUrl,url]);
 const last=useRef<{signature:string;blob:Blob} | null>(null);
 const task=useRef<AbortController|null>(null);
 useEffect(()=>{
  setMessage('');setBusy(false);setPreview('');last.current=null;
  return ()=>{task.current?.abort();task.current=null};
 },[signature]);
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview]);
 const render=async(mode:'preview'|'download')=>{
  if(!active||!qr.current||task.current)return;
  const controller=new AbortController(),signal=controller.signal;
  task.current=controller;setBusy(true);setMessage('');
  const timeout=window.setTimeout(()=>controller.abort(),20000);
  try{
   if(!await confirmOwner(signal))throw new Error('owner');
   const [person,official,site]=await Promise.all([
    readPublic(profilePath,signal),active.verifyPath?readPublic(active.verifyPath,signal):null,
    readPublic('/site-settings/public?view=site',signal),
   ]);
   if(site?.settings?.features?.sportPosters!==true)throw new Error('paused');
   if(profileRevision(person)!==profileStamp||person.isPublic===false||
    (active.verifyPath&&!official?.data?.some((row:unknown)=>JSON.stringify(row)===JSON.stringify(active.verifyRow))))throw new Error('stale');
   let blob=last.current?.signature===signature?last.current.blob:null;
   if(blob){
    // Revalidate both opted-in images before reusing a downloaded preview.
    const sources=[photo?.url,portraitUrl].filter((src):src is string=>Boolean(src));
    await Promise.all(sources.map(async src=>{
     const response=await fetch(src,{method:'HEAD',credentials:'omit',cache:'no-store',signal}).catch(()=>null);
     if(!response?.ok)throw new Error('photo');
    }));
   }
   if(!blob){
    const sample=[name,active.title,...active.detail,'USD ПАСПОРТ 123'].join(' ');
    const [emblem,image,participantImage]=await Promise.all([
     loadImage('/usd/usd-emblem-400.webp',signal),
     photo?loadImage(photo.url,signal).catch(()=>{throw new Error('photo')}):null,
     portraitUrl?loadImage(portraitUrl,signal).catch(()=>{throw new Error('photo')}):null,
     ...[500,750,900].map(weight=>document.fonts.load(weight+' 72px "Roboto Condensed"',sample)),
    ]);
    if(signal.aborted||!qr.current)return;
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=format==='portrait'?1920:1080;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('canvas');
    drawPoster(ctx,name,active,emblem,qr.current,image,photo?.name??'',Boolean(photo&&active.resultCarId&&photo.id!==active.resultCarId),participantImage);
    blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('png');
   }
   if(signal.aborted)return;
   last.current={signature,blob};
   const object=URL.createObjectURL(blob);
   if(mode==='preview'){setPreview(object);return}
   const link=document.createElement('a');
   link.href=object;
   link.download='USD-'+active.id.replace(/[^a-zA-Z0-9-]/g,'-')+'-'+(format==='portrait'?'9x16':'1x1')+'.png';
   document.body.append(link);link.click();link.remove();
   window.setTimeout(()=>URL.revokeObjectURL(object),30000);
   setMessage('Карточка скачана.');
  }catch(error){
   if(task.current!==controller)return;
   last.current=null;setPreview('');
   const reason=error instanceof Error?error.message:'';
   setMessage(reason==='paused'?'Карточки временно отключены организатором.':
    reason==='owner'?'Карточку может создать только владелец профиля. Войдите в свой аккаунт.':
    reason==='photo'?'Не удалось загрузить фото. Повторите попытку или снимите отметку для карточки без фото.':
    reason==='stale'?'Публичные данные изменились или недоступны. Обновите профиль перед скачиванием.':
    reason==='poster-overflow'?'Текст не помещается на карточке. Выберите другое содержание или формат.':
    'Не удалось создать карточку. Повторите попытку.');
  }finally{
   window.clearTimeout(timeout);
   if(task.current===controller){task.current=null;setBusy(false);if(signal.aborted)setMessage('Время ожидания истекло. Повторите попытку.')}
  }
 };
 if(!active)return null;
 const byGroup=new Map<string,ShareCard[]>();
 for(const card of cards){
  const group=card.group??'';
  const list=byGroup.get(group)??[];
  list.push(card);byGroup.set(group,list);
 }
 const option=(card:ShareCard)=><option key={card.id} value={card.id}>
  {[card.title,card.measure,...(card.id==='passport'?[]:card.detail)].filter(Boolean).join(' · ')}
 </option>;
 return <section className="participant-section ath-poster-builder" aria-labelledby="passport-poster-heading">
  <div className="member-poster-title"><Download size={20} aria-hidden/><h2 id="passport-poster-heading">Карточка для публикации</h2></div>
  <p>Создайте PNG для публикации или истории. На карточку попадут только данные вашего публичного паспорта.</p>
  <div className="ath-filter-row">
   <label>Содержание<select value={active.id} disabled={busy} onChange={event=>setSelected(event.target.value)}>{[...byGroup].map(([group,items])=>group?<optgroup key={group} label={group}>{items.map(option)}</optgroup>:items.map(option))}</select></label>
   <label>Формат<select value={format} disabled={busy} onChange={event=>setFormat(event.target.value)}><option value="square">1:1 · Публикация</option><option value="portrait">9:16 · История</option></select></label>
  </div>
  {active.verifyPath&&<small>{[active.measure,...active.detail].filter(Boolean).join(' · ')}</small>}
  {loadingMore&&<small role="status">Загружаем достижения и титулы…</small>}
  {(loadTitles||loadAwards||retryTitles||retryAwards)&&<div className="member-poster-actions">
   {(retryTitles||loadTitles)&&<button className="secondary-button" type="button" disabled={busy||loadingMore} onClick={retryTitles??loadTitles}>{retryTitles?'Не удалось загрузить титулы. Повторить':'Ещё титулы'}</button>}
   {(retryAwards||loadAwards)&&<button className="secondary-button" type="button" disabled={busy||loadingMore} onClick={retryAwards??loadAwards}>{retryAwards?'Не удалось загрузить награды. Повторить':'Ещё награды'}</button>}
  </div>}
  {participantPhotoUrl&&<label className="ath-share-photo"><input type="checkbox" checked={withPortrait} disabled={busy} onChange={event=>setWithPortrait(event.target.checked)}/> Добавить опубликованное фото участника</label>}
  {choices.length>0&&<label className="ath-share-photo"><input type="checkbox" checked={withPhoto} disabled={busy} onChange={event=>setWithPhoto(event.target.checked)}/> Добавить опубликованное фото автомобиля{exactResultPhoto?' из результата: '+choices[0].name:active.finalPhotoId?' с финала: '+choices[0].name:''}</label>}
  {!choices.length&&withPhoto&&(exactResultPhoto||active.finalPhotoId!==undefined)&&<small role="status">{active.resultPhotoOnly
   ?'У автомобиля из этого результата нет опубликованного фото. Карточка будет без фото машины.'
   :'Для этой карточки нет подтверждённого публичного фото автомобиля. Карточка будет без фото машины.'}</small>}
  {photo&&choices.length>1&&<div className="ath-filter-row"><label>Фото из гаража<select value={photo.id} disabled={busy} onChange={event=>setPhotoId(event.target.value)}>{choices.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label></div>}
  <div className="member-poster-actions"><button type="button" className="secondary-button" disabled={busy}
   onClick={()=>preview?setPreview(''):void render('preview')}>{preview?'Скрыть предпросмотр':'Предпросмотр'}</button>
   <button type="button" className="primary-button" disabled={busy} onClick={()=>void render('download')}>{busy?'Готовим карточку':'Скачать PNG'}</button></div>
  {preview&&last.current?.signature===signature&&<figure className="usd-share-card-preview"><img src={preview} alt={'Предпросмотр карточки: '+active.title+' · '+name}/></figure>}
  <span className="ath-share-status" role="status">{message}</span>
  <div hidden><QRCodeCanvas ref={qr} value={url} size={252} marginSize={4}/></div>
 </section>;
}
