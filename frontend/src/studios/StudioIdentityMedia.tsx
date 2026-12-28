import {useState} from 'react';
import {isPrivateMediaUrl} from '../private-media-urls';
import {safePhotoSource} from '../public/photo-source';
import type {PublicPartner} from '../public/partner-model';
import {Building2} from 'lucide-react';
import {studioWorkPhotoUrl} from './StudioPortfolio';

/** Identity is independent of portfolio photos. Use only visitor-facing URLs
 * here; the cabinet uses its authenticated image reader for hidden workspaces. */
export function StudioLogo({row,profile=false,fallback=false}:{row:PublicPartner;profile?:boolean;fallback?:boolean}){
 const id=row.studioProfile?.logoPhotoId;
 const branded=row.id&&id?studioWorkPhotoUrl(row.id,id):'';
 const legacy=safePhotoSource(row.photoUrl,isPrivateMediaUrl),[failed,setFailed]=useState<string[]>([]);
 const src=[branded,legacy].find(url=>url&&!failed.includes(url));
 return src?<img className="studio-public-logo" width={profile?136:64} height={profile?136:64} src={src} alt="" loading={profile?"eager":"lazy"} decoding="async"
  onError={()=>setFailed(previous=>previous.includes(src)?previous:[...previous,src])}/>:fallback?<span className="studio-public-logo studio-logo-placeholder" aria-hidden="true"><Building2 size={26} strokeWidth={1.5}/></span>:null;
}
