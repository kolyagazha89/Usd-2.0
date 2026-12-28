import {useEffect,useState} from 'react';
import {getPrivateWikiContributionPhoto,getPublicWikiContributionPhoto,releasePrivateMediaUrl} from '../api';
import type {ArticlePhoto} from '../garage-journal/journal-api';
export function WikiPhoto({id,photo,scope}:{id:string;photo:ArticlePhoto;scope?:'me'|'admin'|'admin-published'}){
 const [src,S]=useState(''),[failed,F]=useState(false),[revision,R]=useState(0);
 useEffect(()=>{
  S('');F(false);if(!scope)return;
  let active=true,url='';
  void getPrivateWikiContributionPhoto(scope,id,photo.assetId).then(value=>{if(!active){releasePrivateMediaUrl(value);return}url=value;S(value)},()=>{if(active)F(true)});
  return()=>{active=false;if(url)releasePrivateMediaUrl(url)};
 },[id,photo.assetId,scope,revision]);
 const actual=scope?src:getPublicWikiContributionPhoto(id,photo.assetId);
 return <figure className="garage-article-photo">
  {actual&&!failed?<img src={actual} alt={photo.alt} loading="lazy" decoding="async" onError={()=>F(true)}/>:<span className="garage-photo-error">{failed?'Фото недоступно':'Загружаем фото…'}{failed&&scope&&<button type="button" className="u-btn u-quiet" onClick={()=>R(n=>n+1)}>Повторить</button>}</span>}
  {photo.caption&&<figcaption>{photo.caption}</figcaption>}
 </figure>;
}
