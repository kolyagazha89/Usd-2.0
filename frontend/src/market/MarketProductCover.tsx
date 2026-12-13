import {useEffect,useState,type FormEvent} from 'react';
import {apiPatch,getPrivateMediaObjectUrl,releasePrivateMediaUrl,uploadSiteAsset} from '../api';
import {validateImageUpload} from '../admin/upload-validation';

export default function MarketProductCover({id,title,initialAsset,onChange}:{id:string;title:string;initialAsset:string|null;onChange:()=>void}){
 const [asset,setAsset]=useState(initialAsset),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const endpoint='/market/admin/products/'+encodeURIComponent(id)+'/cover';
 useEffect(()=>{
  let active=true,release=()=>{};
  setPreview('');
  if(file){
   const url=URL.createObjectURL(file);setPreview(url);release=()=>URL.revokeObjectURL(url);
  }else if(asset){
   getPrivateMediaObjectUrl('SITE_ASSET',asset).then(url=>{
    if(!active){releasePrivateMediaUrl(url);return}
    setPreview(url);release=()=>releasePrivateMediaUrl(url);
   }).catch(()=>{if(active)setError('Не удалось загрузить превью обложки.')});
  }
  return()=>{active=false;release()};
 },[asset,file]);
 async function upload(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!file||busy)return;
  const check=validateImageUpload(file);if(check){setError(check);return}
  setBusy(true);setError('');setNotice('');
  try{
   const assetKey='market-product-'+id+'-'+crypto.randomUUID();
   await uploadSiteAsset(assetKey,file);
   await apiPatch(endpoint,{assetKey});setAsset(assetKey);setFile(null);setNotice('Фото товара сохранено.');onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить фото.')}
  finally{setBusy(false)}
 }
 async function clear(){
  if(!asset||busy)return;
  setBusy(true);setError('');setNotice('');
  try{await apiPatch(endpoint,{assetKey:null});setAsset(null);setFile(null);setNotice('Фото убрано из карточки.');onChange()}
  catch(e){setError(e instanceof Error?e.message:'Не удалось убрать фото.')}
  finally{setBusy(false)}
 }
 return <form className="usd-market-admin-form" aria-label="Обложка товара" onSubmit={event=>void upload(event)}>
  <h4>Фото · {title}</h4>
  {preview&&<img className="usd-market-admin-cover" src={preview} alt="Предпросмотр фото товара"/>}
  <label>Выбрать фото товара<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{
   const selected=event.target.files?.[0]??null;
   event.target.value='';
   const problem=selected?validateImageUpload(selected):null;
   setError(problem??'');setNotice('');setFile(problem?null:selected);
  }}/></label>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  <div className="garage-journal-actions"><button className="primary-button" type="submit" disabled={!file||busy}>Сохранить фото</button>
   {file&&<button className="secondary-button" type="button" onClick={()=>setFile(null)} disabled={busy}>Отменить замену</button>}
   {asset&&!file&&<button className="secondary-button" type="button" onClick={()=>void clear()} disabled={busy}>Убрать фото</button>}</div>
 </form>;
}
