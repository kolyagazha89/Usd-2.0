import {useEffect,useState,type FormEvent} from 'react';
import {apiPatch,getPrivateMediaObjectUrl,releasePrivateMediaUrl,uploadSiteAsset} from '../api';
import {validateImageUpload} from '../admin/upload-validation';
import {marketSwatchHex,marketVariantKey,type MarketColorMedia} from './market-model';

const initialFor=(color:string):MarketColorMedia=>({color,swatchHex:null,photoAssetId:null});

function ColorEditor({id,initial,onChange,cover}:{id:string;initial:MarketColorMedia;onChange:()=>void;cover?:string|null}){
 const [saved,setSaved]=useState(initial),[swatch,setSwatch]=useState(initial.swatchHex??''),[photo,setPhoto]=useState(initial.photoAssetId);
 const [file,setFile]=useState<File|null>(null),[uploaded,setUploaded]=useState<{file:File;assetId:string}|null>(null);
 const [preview,setPreview]=useState(''),[previewError,setPreviewError]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const swatchValue=swatch.trim().toUpperCase();
 const edited=Boolean(file)||photo!==saved.photoAssetId||swatchValue!==(saved.swatchHex??'');
 useEffect(()=>{
  let active=true,release=()=>{};
  setPreview('');setPreviewError(false);
  if(file){
   const url=URL.createObjectURL(file);setPreview(url);release=()=>URL.revokeObjectURL(url);
  }else if(photo){
   getPrivateMediaObjectUrl('SITE_ASSET',photo).then(url=>{
    if(!active){releasePrivateMediaUrl(url);return}
    setPreview(url);release=()=>releasePrivateMediaUrl(url);
   }).catch(()=>{if(active)setPreviewError(true)});
  }
  return()=>{active=false;release()};
 },[file,photo]);
 const resetMessages=()=>{setError('');setNotice('')};
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||!edited)return;
  resetMessages();
  if(swatchValue&&!marketSwatchHex(swatchValue)){setError('Введите цвет в формате #RRGGBB или оставьте поле пустым.');return}
  setBusy(true);
  try{
   let photoAssetId=photo;
   if(file){
    const problem=validateImageUpload(file);if(problem)throw new Error(problem);
    if(uploaded?.file===file)photoAssetId=uploaded.assetId;
    else{
     const assetId='market-product-'+id+'-'+crypto.randomUUID();
     await uploadSiteAsset(assetId,file);setUploaded({file,assetId});photoAssetId=assetId;
    }
   }
   const data={color:initial.color,swatchHex:swatchValue||null,photoAssetId};
   await apiPatch('/market/admin/products/'+encodeURIComponent(id)+'/color-media',data);
   setSaved(data);setSwatch(swatchValue);setPhoto(photoAssetId);setFile(null);setUploaded(null);
   setNotice('Образец и фото цвета сохранены.');onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить цвет товара.')}
  finally{setBusy(false)}
 }
 async function setCover(){
  if(!photo||edited||busy||photo===cover)return;
  setBusy(true);resetMessages();
  try{
   await apiPatch('/market/admin/products/'+encodeURIComponent(id)+'/cover',{assetKey:photo});
   setNotice('Обложка обновлена.');onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить обложку.')}
  finally{setBusy(false)}
 }
 return <form className="usd-market-admin-form usd-market-color-editor" aria-label={'Цвет · '+initial.color} onSubmit={event=>void save(event)}>
  <div className="usd-market-color-controls">
  <label>Образец<input type="color" aria-label="Образец цвета" disabled={busy} value={marketSwatchHex(swatchValue)?swatchValue:'#808080'}
   onChange={event=>{resetMessages();setSwatch(event.target.value.toUpperCase())}}/></label>
  <label>Код цвета <input value={swatch} placeholder="#RRGGBB" maxLength={7} disabled={busy}
   onChange={event=>{resetMessages();setSwatch(event.target.value)}}/></label>
  </div>
  {!swatchValue&&<small>Без образца покупатель увидит название цвета.</small>}
  {preview&&<img className="usd-market-admin-cover" src={preview} alt={'Предпросмотр · '+initial.color}
   onError={()=>setPreviewError(true)}/>}
  {previewError&&<p role="status">Не удалось показать фото. Можно выбрать новое.</p>}
  <label className="usd-market-file-action">
   <span>{file||photo?'Заменить фото':'Добавить фото'}</span>
   <input type="file" aria-label="Фото этого цвета" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{
   const selected=event.target.files?.[0];event.target.value='';
   if(!selected)return;
   resetMessages();
   const problem=validateImageUpload(selected);
   if(problem){setError(problem);return}
   setFile(selected);setUploaded(null);
  }}/></label>
  {file&&<small>{file.name} · ещё не сохранено</small>}
  {!photo&&!file&&<small>Одно фото для всех размеров этого цвета.</small>}
  {photo&&photo===cover&&!file&&notice!=='Обложка обновлена.'&&<small>Это фото на обложке товара.</small>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  <div className="garage-journal-actions">
   {(!photo||edited)&&<button className="primary-button" type="submit" disabled={busy||!edited}>{busy?'Сохраняем…':'Сохранить цвет'}</button>}
   {photo&&!edited&&photo!==cover&&<button className="secondary-button" type="button" disabled={busy} onClick={()=>void setCover()}>Сделать обложкой</button>}
   {file&&<button className="secondary-button" type="button" disabled={busy} onClick={()=>{resetMessages();setFile(null);setUploaded(null)}}>{photo?'Отменить замену фото':'Отменить выбор фото'}</button>}
   {photo&&!file&&<button className="secondary-button" type="button" disabled={busy} onClick={()=>{resetMessages();setPhoto(null)}}>Убрать фото цвета</button>}
   {edited&&!file&&<button className="secondary-button" type="button" disabled={busy}
    onClick={()=>{resetMessages();setSwatch(saved.swatchHex??'');setPhoto(saved.photoAssetId);setFile(null);setUploaded(null)}}>Сбросить изменения</button>}
  </div>
 </form>;
}

function DormantColor({id,color,onChange}:{id:string;color:string;onChange:()=>void}){
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function clear(){
  if(!confirm||busy)return;
  setBusy(true);setError('');
  try{
   await apiPatch('/market/admin/products/'+encodeURIComponent(id)+'/color-media',{color,swatchHex:null,photoAssetId:null});
   setConfirm(false);onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось убрать настройки цвета.')}
  finally{setBusy(false)}
 }
 return <details>
  <summary>{color} · нет вариантов</summary>
  <p>Настройки этого цвета скрыты от покупателей.</p>
  {!confirm?<button type="button" className="secondary-button" onClick={()=>setConfirm(true)}>Убрать настройки цвета</button>:
   <div className="garage-journal-actions">
    <button type="button" className="primary-button" disabled={busy} onClick={()=>void clear()}>Подтвердить удаление настроек</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Отмена</button>
   </div>}
  {error&&<p role="alert">{error}</p>}
 </details>;
}

export default function MarketProductColorMedia({id,colors,media,onChange,startColor,cover}:{id:string;colors:string[];media:MarketColorMedia[];onChange:()=>void;startColor?:string;cover?:string|null}){
 const start=startColor?marketVariantKey(startColor):'';
 const [opened,setOpened]=useState<string[]>(start?[start]:[]);
 const configured=new Map(media.map(entry=>[marketVariantKey(entry.color),entry]));
 const labels=new Map<string,string>();
 for(const label of colors)if(!labels.has(marketVariantKey(label)))labels.set(marketVariantKey(label),label);
 return <section className="usd-market-product-colors" aria-label="Цвета и фото товара">
  {[...labels].map(([key,color])=><details key={key} open={key===start} onToggle={event=>{
   if(event.currentTarget.open)setOpened(old=>old.includes(key)?old:[...old,key]);
  }}>
   <summary>{color}</summary>
   {opened.includes(key)&&<ColorEditor id={id} cover={cover} initial={{...initialFor(color),...configured.get(key),color}} onChange={onChange}/>}
  </details>)}
  {media.filter(row=>row.dormant&&!labels.has(marketVariantKey(row.color))).map(row=>
   <DormantColor key={marketVariantKey(row.color)} id={id} color={row.color} onChange={onChange}/>)}
 </section>;
}
