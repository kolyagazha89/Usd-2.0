import {useState} from 'react';

/** A studio's actual photograph, not its identity mark. Preserve portrait and
 * panoramic compositions; a failed image must not leave a blank photo slab. */
export function StudioWorkThumbnail({src,className,eager=false,caption}:{src:string;className:string;eager?:boolean;caption?:string}){
 const [failed,setFailed]=useState(''),[contain,setContain]=useState('');
 if(!src||src===failed)return null;
 const photo=<div className={className} data-contain={contain===src||undefined}>
  <img src={src} width={640} height={480} alt="" decoding="async" loading={eager?'eager':'lazy'}
   onError={()=>setFailed(src)} onLoad={event=>{const img=event.currentTarget,ratio=img.naturalWidth/img.naturalHeight;
    setContain(ratio<1||ratio>2?src:'');
   }}/>
 </div>;
 return caption?<figure className="studio-feature-work">{photo}
  <figcaption><span>Из портфолио</span><strong>{caption}</strong></figcaption>
 </figure>:photo;
}
