import {useEffect,useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {apiReadStudioCatalog,getMediaUrl,getPublicEntityPhotoUrl,releasePrivateMediaUrl} from '../api';
import {AdminEntityLink} from '../admin/AdminEntityLink';
import {Link,Photo} from '../public/PremiumUI';
import './studio-people.css';

export type StudioSubmitter={name:string|null;verifiedEmail:string|null;accountVerified:boolean;accountActive:boolean;participantId:string|null;hasPhoto:boolean};
type PublicOwner={participantId:string;name:string;hasPhoto:boolean};

function SubmitterPhoto({id,hasPhoto,name}:{id:string|null;hasPhoto:boolean;name:string}){
 const [image,setImage]=useState<{id:string;src:string}>();
 useEffect(()=>{
  if(!id||!hasPhoto)return;
  let active=true,src:string|undefined;
  void getMediaUrl('PARTICIPANT_PHOTO',id).then(url=>{if(!active){releasePrivateMediaUrl(url);return}src=url;setImage({id,src:url})}).catch(()=>undefined);
  return ()=>{active=false;if(src)releasePrivateMediaUrl(src)};
 },[id,hasPhoto]);
 return <Photo kind="participant" className="studio-person-avatar" src={hasPhoto&&image?.id===id?image.src:undefined} alt={name}/>;
}

/** Only the ADMIN queue includes this DTO; don't use it as public ownership. */
export function StudioApplicationSender({submitter}:{submitter?:StudioSubmitter|null}){
 if(!submitter)return <div className="studio-person-row studio-person-unavailable"><small>Отправитель заявки</small><span>Данные аккаунта недоступны</span></div>;
 const name=submitter.name||submitter.verifiedEmail||'Аккаунт USD без имени';
 const accountState=!submitter.accountActive?'Аккаунт отключён':submitter.accountVerified?'Email подтверждён':'Email не подтверждён';
 return <div className="studio-person-row studio-person-admin">
  <SubmitterPhoto id={submitter.participantId} hasPhoto={submitter.hasPhoto} name={name}/>
  <div className="studio-person-copy"><small>Отправитель заявки</small>
   <strong>{submitter.participantId?<AdminEntityLink kind="participant" id={submitter.participantId}>{name}</AdminEntityLink>:name}</strong>
   <span className="studio-person-note">{accountState}{!submitter.participantId?' · Профиль участника не привязан':''}</span>
  </div>
 </div>;
}

function decodeOwner(value:unknown):PublicOwner|null{
 if(!value||typeof value!=='object')return null;
 const owner=(value as {owner?:unknown}).owner;
 if(!owner||typeof owner!=='object')return null;
 const {participantId,name,hasPhoto}=owner as Partial<PublicOwner>;
 if(typeof participantId!=='string'||!participantId.trim()||participantId.length>200||/[\u0000-\u001f\u007f]/.test(participantId)||
    typeof name!=='string'||!name.trim()||typeof hasPhoto!=='boolean')return null;
 return {participantId,name,hasPhoto};
}

/** Separate no-store detail read also works while the older catalogue shell
 * remains active. Never retain the last person's data on retry or BFCache. */
export function StudioPublicOwner({studioId}:{studioId:string}){
 const [revision,retry]=useState(0);
 const [snapshot,setSnapshot]=useState<{id:string;revision:number;owner:PublicOwner|null}>();
 useEffect(()=>{
  let active=true;
  void apiReadStudioCatalog<unknown>('/studios/public/'+encodeURIComponent(studioId)+'/owner').then(data=>{
   if(active)setSnapshot({id:studioId,revision,owner:decodeOwner(data)});
  },()=>{if(active)setSnapshot({id:studioId,revision,owner:null})});
  return ()=>{active=false};
 },[studioId,revision]);
 useEffect(()=>{
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)retry(value=>value+1)};
  const foreground=()=>{if(document.visibilityState==='visible')retry(value=>value+1)};
  window.addEventListener('pageshow',restore);document.addEventListener('visibilitychange',foreground);window.addEventListener('usd:participant-publication-changed',foreground);
  return ()=>{window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('usd:participant-publication-changed',foreground)};
 },[]);
 const current=snapshot?.id===studioId&&snapshot.revision===revision?snapshot:undefined;
 const owner=current?.owner;
 return <section className="studio-person-row studio-person-public" aria-label="Владелец студии">
  {owner?<><Photo kind="participant" src={owner.hasPhoto?getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',owner.participantId):undefined} className="studio-person-avatar" alt={owner.name}/>
   <div className="studio-person-copy"><small>Владелец студии</small><Link className="studio-person-link" to={'/participants/'+encodeURIComponent(owner.participantId)}>{owner.name}<ArrowUpRight size={15} aria-hidden="true"/></Link></div></>:
   <div className="studio-person-copy"><small>Владелец студии</small><span className="studio-person-note" role="status">{current?'Публичный профиль недоступен':'Загружаем профиль…'}</span></div>}
 </section>;
}
