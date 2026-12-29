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

type AdminOwner={participantId:string|null;name:string|null;hasPhoto:boolean;accountActive:boolean;publicProfile:boolean};
function decodeAdminOwner(data:unknown,studioId:string):{owner:AdminOwner|null}|null{
 if(!data||typeof data!=='object'||(data as {studioId?:unknown}).studioId!==studioId)return null;
 const owner=(data as {owner?:unknown}).owner;
 if(owner===null)return {owner:null};
 if(!owner||typeof owner!=='object')return null;
 const {participantId,name,hasPhoto,accountActive,publicProfile}=owner as Partial<AdminOwner>;
 if(!(participantId===null||typeof participantId==='string'&&participantId.trim()&&participantId.length<=200&&!/[\x00-\x1f\x7f]/.test(participantId))||
    !(name===null||typeof name==='string'&&name.trim())||typeof hasPhoto!=='boolean'||typeof accountActive!=='boolean'||typeof publicProfile!=='boolean'||
    participantId===null&&(hasPhoto||publicProfile)||publicProfile&&!accountActive)return null;
 return {owner:{participantId,name,hasPhoto,accountActive,publicProfile}};
}
/** Admin-only separate read; identity is never part of editable studio fields. */
export function StudioAdminOwner({studioId}:{studioId:string}){
 const [revision,retry]=useState(0);
 const [snapshot,setSnapshot]=useState<{id:string;revision:number;result:{owner:AdminOwner|null}|null}>();
 useEffect(()=>{
  let active=true;
  void apiReadStudioCatalog<unknown>('/studio-applications/admin/owner/'+encodeURIComponent(studioId)).then(raw=>{
   if(active)setSnapshot({id:studioId,revision,result:decodeAdminOwner(raw,studioId)});
  },()=>{if(active)setSnapshot({id:studioId,revision,result:null})});
  return ()=>{active=false};
 },[studioId,revision]);
 const current=snapshot?.id===studioId&&snapshot.revision===revision?snapshot:undefined;
 const owner=current?.result?.owner;
 const name=owner?.name||'Аккаунт USD без имени';
 return <section className="studio-person-row studio-person-admin studio-admin-owner" aria-label="Владелец студии">
  {!current?<div className="studio-person-copy"><small>Владелец студии</small><span role="status">Загружаем данные…</span></div>:
   !current.result?<div className="studio-person-copy"><small>Владелец студии</small><span role="alert">Не удалось загрузить владельца.</span><button type="button" className="secondary-button compact" onClick={()=>retry(value=>value+1)}>Повторить</button></div>:
   !owner?<div className="studio-person-copy"><small>Владелец студии</small><strong>Владелец не привязан</strong><span className="studio-person-note">Нет подтверждённой заявки с привязкой к этой студии.</span></div>:
   <><SubmitterPhoto key={owner.participantId??'unlinked'} id={owner.participantId} hasPhoto={owner.hasPhoto} name={name}/><div className="studio-person-copy"><small>Владелец студии</small>
    <strong>{owner.participantId?<AdminEntityLink kind="participant" id={owner.participantId}>{name}</AdminEntityLink>:name}</strong>
    <span className="studio-person-note">{!owner.accountActive?'Аккаунт отключён':!owner.participantId?'Профиль участника не привязан':owner.publicProfile?'Публичный профиль открыт':'Публичный профиль закрыт'}</span>
    {!owner.accountActive&&owner.participantId&&<span className="studio-person-note">Профиль не доступен для публичной публикации.</span>}
   </div></>}
 </section>;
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
