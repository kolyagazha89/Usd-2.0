import {useEffect,useState} from 'react';
import {getPrivateStudioWorkPhoto,releasePrivateMediaUrl} from '../api';

export function PhotoPreview({photo,studioId}:{photo:{id:string;caption:string};studioId:string}){
 const [src,setSrc]=useState(''),[failed,setFailed]=useState(false),[reload,retry]=useState(0);
 useEffect(()=>{
  let active=true;let url='';
  setSrc('');setFailed(false);
  void getPrivateStudioWorkPhoto(studioId,photo.id).then(result=>{
   if(!active){releasePrivateMediaUrl(result);return;}
   url=result;setSrc(url);
  }).catch(()=>{if(active)setFailed(true);});
  return ()=>{active=false;if(url)releasePrivateMediaUrl(url);};
 },[photo.id,studioId,reload]);
 if(failed)return <button type="button" className="u-btn u-quiet" onClick={()=>retry(n=>n+1)}>Повторить просмотр</button>;
 return src?<img src={src} alt={photo.caption||'Предпросмотр работы'}/>:<span role="status">Загружаем фото…</span>;
}
