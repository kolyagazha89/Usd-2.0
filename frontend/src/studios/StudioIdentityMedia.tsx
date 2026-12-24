import {useState} from 'react';
import {isPrivateMediaUrl} from '../private-media-urls';
import {safePhotoSource} from '../public/photo-source';
import type {PublicPartner} from '../public/partner-model';
import {studioWorkPhotoUrl} from './StudioPortfolio';

/** A workshop is represented by its own published work. The separate partner
 * image can be a logo, so never crop it like a photograph or invent a cover. */
export function StudioIdentityMedia({row,eager=false}:{row:PublicPartner;eager?:boolean}){
 const work=row.studioProfile?.works?.find(project=>project.photos?.[0]?.id);
 const photoId=work?.photos?.[0]?.id;
 const photo=row.id&&photoId?studioWorkPhotoUrl(row.id,photoId):'';
 const mark=safePhotoSource(row.photoUrl,isPrivateMediaUrl);
 const [failed,setFailed]=useState<string[]>([]);
 const src=[photo,mark].find(url=>url&&!failed.includes(url));
 if(!src)return null;
 return <div className={'studio-identity-media'+(src===mark&&src!==photo?' studio-identity-mark':'')}>
  <img src={src} alt="" width={640} height={480} loading={eager?'eager':'lazy'} decoding="async"
   onError={()=>setFailed(previous=>previous.includes(src)?previous:[...previous,src])}/>
 </div>;
}
