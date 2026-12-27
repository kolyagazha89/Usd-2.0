import {useState} from 'react';
import {isPrivateMediaUrl} from '../private-media-urls';
import {safePhotoSource} from '../public/photo-source';
import type {PublicPartner} from '../public/partner-model';
import {StudioWorkThumbnail} from './StudioWorkThumbnail';
import {studioWorkPhotoUrl} from './StudioPortfolio';

export function StudioIdentityMedia({row,eager=false}:{row:PublicPartner;eager?:boolean}){
 const work=row.studioProfile?.works?.find(project=>project.photos?.[0]?.id),photo=work?.photos?.[0];
 const url=row.id&&photo?studioWorkPhotoUrl(row.id,photo.id):'';
 if(!url)return null;
 return <StudioWorkThumbnail src={url} className="studio-identity-media" eager={eager} caption={work?.title?.trim()}/>;
}

/** Identity is independent of portfolio photos. Use only visitor-facing URLs
 * here; the cabinet uses its authenticated image reader for hidden workspaces. */
export function StudioLogo({row,profile=false}:{row:PublicPartner;profile?:boolean}){
 const id=row.studioProfile?.logoPhotoId;
 const branded=row.id&&id?studioWorkPhotoUrl(row.id,id):'';
 const legacy=safePhotoSource(row.photoUrl,isPrivateMediaUrl),[failed,setFailed]=useState<string[]>([]);
 const src=[branded,legacy].find(url=>url&&!failed.includes(url));
 return src?<img className="studio-public-logo" width={profile?136:52} height={profile?136:52} src={src} alt="" loading={profile?"eager":"lazy"} decoding="async"
  onError={()=>setFailed(previous=>previous.includes(src)?previous:[...previous,src])}/>:null;
}
