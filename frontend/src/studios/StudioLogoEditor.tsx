import {useEffect,useId,useRef,useState} from 'react';
import {apiPatch,readFreshStudioCabinet,uploadStudioLogo} from '../api';
import {safePhotoSource} from '../public/photo-source';
import {isPrivateMediaUrl} from '../private-media-urls';
import type {StudioCabinetCard} from './StudioCabinet';
import {PhotoPreview} from './StudioPrivatePhoto';
import {preparePhoto,validPhoto} from './studio-photo-preparation';
import {isStudioLogoId,verifiedStudioCabinet,verifiedStudioLogoReceipt} from './studio-save-receipt';

type Draft={file?:File;stagedId?:string;remove?:boolean;revision:string};
type Props={card:StudioCabinetCard;disabled:boolean;onCommitted:(card:StudioCabinetCard)=>void;onBusy:(busy:boolean)=>void};
export default function StudioLogoEditor({card,disabled,onCommitted,onBusy}:Props){
 const heading=useId(),picker=useRef<HTMLInputElement>(null),alive=useRef(false),working=useRef(false);
 const listeners=useRef({onCommitted,onBusy});listeners.current={onCommitted,onBusy};
 const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const [thumb,setThumb]=useState<{file:File;url:string}>();
 const file=draft?.file,existing=card.profile.logoPhotoId,legacy=safePhotoSource(card.photoUrl,isPrivateMediaUrl);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  if(!file){setThumb(undefined);return}
  const url=URL.createObjectURL(file);setThumb({file,url});return()=>URL.revokeObjectURL(url);
 },[file]);
 function edit(next:Draft|null){setDraft(next);setMessage('');setError('');setUncertain(false)}
 function selected(next:File|undefined){
  if(!next)return;
  if(!validPhoto(next)){setMessage('');setError('Выберите JPG, PNG или WebP до 10 МБ.');return}
  edit({file:next,revision:card.revision!});
 }
 function accept(next:StudioCabinetCard,intent:Draft){
  listeners.current.onCommitted(next);edit(null);setMessage(intent.remove?'Логотип снят.':'Логотип сохранён.');
 }
 async function reconcile(intent:Draft,desired:string|null){
  try{
   const fresh=await readFreshStudioCabinet<{items:unknown[]}>();
   if(!alive.current)return;
   const record=Array.isArray(fresh?.items)?fresh.items.find(row=>!!row&&typeof row==='object'&&'id' in row&&row.id===card.id):undefined;
   if(!verifiedStudioCabinet(record,card.id,true)||record.canManageStudioLogo!==true)throw new Error();
   if((record.profile.logoPhotoId??null)===desired){accept(record,intent);return}
   listeners.current.onCommitted(record);
   setDraft({...intent,revision:record.revision!});setUncertain(false);
   setError('На сервере другой логотип. Ваш выбор сохранён здесь. Проверьте его и нажмите «Сохранить логотип», если хотите заменить.');
  }catch{if(alive.current){setUncertain(true);setError('Не удалось проверить сохранение. Проверьте ещё раз, повторно отправлять изменение не нужно.');}}
 }
 async function save(){
  if(!draft||disabled||working.current)return;
  const intent={...draft};working.current=true;setBusy(true);setError('');setMessage('');listeners.current.onBusy(true);
  try{
   if(!intent.remove&&!intent.stagedId&&intent.file){
    const prepared=await preparePhoto(intent.file,768);
    if(!alive.current)return;
    const upload=await uploadStudioLogo(card.id,prepared);if(!alive.current)return;
    if(!isStudioLogoId(upload?.id))throw new Error('Сервер не подтвердил загрузку логотипа.');
    intent.stagedId=upload.id;setDraft({...intent});
   }
   const desired=intent.remove?null:intent.stagedId;
   if(desired===undefined)throw new Error('Сначала выберите изображение.');
   if(uncertain||intent.revision!==card.revision){await reconcile(intent,desired);return}
   let response:unknown;
   try{response=await apiPatch('/studio-applications/me/cabinet/'+encodeURIComponent(card.id)+'/logo',{revision:intent.revision,logoPhotoId:desired});}
   catch(cause){
    if(!alive.current)return;
    const status=(cause as {status?:number})?.status;
    if(status===409||status===undefined||status>=500){await reconcile(intent,desired);return}
    throw cause;
   }
   if(!alive.current)return;
   if(!verifiedStudioLogoReceipt(response,card,desired)){await reconcile(intent,desired);return}
   accept(response,intent);
  }catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:'Логотип не сохранён.')}
  finally{working.current=false;if(alive.current){setBusy(false);listeners.current.onBusy(false)}}
 }
 const local=thumb?.file===file?thumb?.url:undefined;
 const privateId=!draft?.remove&&!file&&existing;
 const fallback=!file&&!privateId&&legacy;
 return <section className="studio-logo-editor" aria-labelledby={heading} aria-busy={busy||undefined}>
  <h4 id={heading}>Логотип студии</h4>
  <div className="studio-logo-controls">
   {(local||privateId||fallback)&&<div className="studio-logo-preview">
    {local?<img src={local} alt="Новый логотип, ещё не сохранён"/>:privateId?<PhotoPreview key={privateId} studioId={card.id} photo={{id:privateId,caption:'Текущий логотип студии'}}/>:
     <img src={fallback||undefined} alt="Логотип из карточки студии"/>}
   </div>}
   <div><input hidden type="file" ref={picker} accept="image/jpeg,image/png,image/webp" aria-label="Файл логотипа" disabled={disabled||busy||uncertain}
    onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value='';selected(f);}}/>
    <button className="u-btn u-quiet" type="button" disabled={disabled||busy||uncertain} onClick={()=>picker.current?.click()}>{existing||legacy||file?'Заменить логотип':'Выбрать логотип'}</button>
    {existing&&!draft&&<button className="u-text-link studio-logo-clear" type="button" disabled={disabled||busy}
     onClick={()=>edit({remove:true,revision:card.revision!})}>Снять логотип</button>}
   </div>
  </div>
  {draft&&<div className="studio-logo-decision">
   <p>{draft.remove?(legacy?'После сохранения будет показан логотип из карточки студии.':'После сохранения студия будет отображаться без логотипа.'):'Предпросмотр. Фото работ останутся без изменений.'}</p>
   <div><button className="u-btn u-primary" type="button" disabled={disabled||busy} onClick={()=>void save()}>
    {busy?'Подождите…':uncertain?'Проверить сохранение':'Сохранить логотип'}</button>
   <button className="u-btn u-quiet" type="button" disabled={disabled||busy||uncertain} onClick={()=>edit(null)}>Отмена</button></div>
  </div>}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>;
}
