import {useEffect,useState} from 'react';
import {getPrivateMediaObjectUrl,releasePrivateMediaUrl} from '../api';
import {ArticleComposer,type EditorDocument,type PendingPhotoGap} from '../garage-journal/ArticleComposer';
import {JournalPhoto} from '../garage-journal/ArticleBody';
import {isEditorialAsset} from './news-article-model';
import './editorial-article.css';

export function EditorialComposer(props:{
 document:EditorDocument;change:(doc:EditorDocument)=>void;addPhotos:(files:File[],position:number,prepared?:EditorDocument)=>void;
 busy:boolean;incomplete:boolean;pending?:PendingPhotoGap;
}){
 return <div className="settings-field-wide garage-journal-form garage-editor editorial-composer">
  <ArticleComposer {...props} titleLimit={160} renderImage={block=><JournalPhoto block={{...block,caption:''}} privatePreview/>}/>
 </div>;
}

export function EditorialCover({url,localUrl}:{url?:string|null;localUrl?:string}){
 const id=isEditorialAsset(url);
 const [file,setFile]=useState<{id:string;url?:string;failed?:boolean}|null>(null);
 useEffect(()=>{
  if(!id||localUrl)return;
  let active=true,objectUrl:string|undefined;
  getPrivateMediaObjectUrl('SITE_ASSET',id).then(newUrl=>{
   if(!active){releasePrivateMediaUrl(newUrl);return;}
   objectUrl=newUrl;
   setFile({id,url:newUrl});
  }).catch(()=>{if(active)setFile({id,failed:true});});
  return()=>{active=false;if(objectUrl)releasePrivateMediaUrl(objectUrl);};
 },[id,localUrl]);
 const source=localUrl||(id&&file?.id===id?file.url:!id?url:undefined);
 if(source)return <img src={source} alt="Предпросмотр обложки" className="editorial-cover-preview"/>;
 if(id&&file?.id===id&&file.failed)return <p role="status">Не удалось загрузить обложку для предпросмотра.</p>;
 return null;
}
