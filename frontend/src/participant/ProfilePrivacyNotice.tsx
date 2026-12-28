import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,EyeOff,X} from 'lucide-react';
import {apiGet} from '../api';
import InternalLink from '../navigation/InternalLink';
import {isHiddenProfileForParticipant} from './profile-privacy-model';
import './profile-privacy-notice.css';

export type PrivacyNoticeSession={participantId:string;shown:boolean;read:Promise<boolean>|null};
const SETTINGS='/participant?tab=profile&section=consents';
const DURATION=5000,EXIT=220;
function obstructed(){
 const active=document.activeElement;
 return Boolean(document.visibilityState==='hidden'||(active instanceof HTMLElement&&active.matches('input,textarea,select,[contenteditable="true"]'))
  ||document.querySelector('.cookie-notice,.usd-install-hint,.usd-maintenance-recovered,dialog[open],[aria-modal="true"],.grouped-nav-toggle[aria-expanded="true"]'));
}
export default function ProfilePrivacyNotice({session,member,go}:{session:PrivacyNoticeSession;member:boolean;go:(path:string)=>void}){
 const [phase,setPhase]=useState<'waiting'|'visible'|'closing'|'done'>(session.shown?'done':'waiting');
 const [focused,setFocused]=useState(false);
 const remaining=useRef(DURATION);
 useEffect(()=>{
  if(phase!=='waiting'||session.shown)return;
  let active=true,frame=0,pending:Promise<boolean>|null=null;
  const check=()=>{
   if(!active||session.shown||obstructed()||pending)return;
   // Read only just before an unobstructed display. Do not retain a stale
   // private verdict while a cookie/modal/form blocks the entry reminder.
   const request=session.read??=apiGet<unknown>('/participants/me/publication-consent').then(result=>isHiddenProfileForParticipant(session.participantId,result)).catch(()=>false);
   pending=request;
   void request.then(hidden=>{
    if(!active)return;
    pending=null;if(session.read===request)session.read=null;
    if(session.shown||obstructed())return;
    session.shown=true;setPhase(hidden?'visible':'done');
   });
  };
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(check)};
  // Respect login/consent overlays and avoid a notice over an active editor.
  const observer=new MutationObserver(schedule);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal','aria-expanded']});
  window.addEventListener('focusin',schedule);window.addEventListener('focusout',schedule);document.addEventListener('visibilitychange',schedule);
  schedule();
  return()=>{active=false;if(pending&&session.read===pending)session.read=null;observer.disconnect();cancelAnimationFrame(frame);window.removeEventListener('focusin',schedule);window.removeEventListener('focusout',schedule);document.removeEventListener('visibilitychange',schedule)};
 },[phase,session]);
 useEffect(()=>{
  if(phase!=='visible')return;
  const check=()=>{if(obstructed())setPhase('done');};
  const observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal','aria-expanded']});
  window.addEventListener('focusin',check);document.addEventListener('visibilitychange',check);
  return()=>{observer.disconnect();window.removeEventListener('focusin',check);document.removeEventListener('visibilitychange',check)};
 },[phase]);
 useEffect(()=>{
  if(phase!=='visible'||focused)return;
  const now=performance.now();
  const timer=window.setTimeout(()=>setPhase('closing'),remaining.current);
  return()=>{window.clearTimeout(timer);remaining.current=Math.max(0,remaining.current-(performance.now()-now));};
 },[phase,focused]);
 useEffect(()=>{
  if(phase!=='closing')return;
  const timer=window.setTimeout(()=>setPhase('done'),window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:EXIT);
  return()=>window.clearTimeout(timer);
 },[phase]);
 if(phase!=='visible'&&phase!=='closing')return null;
 return createPortal(<aside className={'usd-profile-privacy-notice'+(member?' is-member':'')+(phase==='closing'?' is-closing':'')} aria-label="Видимость профиля"
  onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false)}}
  onKeyDown={event=>{if(event.key==='Escape')setPhase('closing')}}>
  <div className="usd-profile-privacy-icon"><EyeOff size={23} aria-hidden="true"/></div>
  <div className="usd-profile-privacy-copy"><div role="status"><strong>Ваш профиль скрыт</strong><p>Другие участники не могут его увидеть.</p></div>
   <InternalLink href={SETTINGS} go={go} onNavigate={()=>setPhase('done')}>Открыть настройки <ArrowRight size={16} aria-hidden="true"/></InternalLink></div>
  <button type="button" className="usd-profile-privacy-close" aria-label="Закрыть уведомление" onClick={()=>setPhase('closing')}><X size={18} aria-hidden="true"/></button>
  <span className="usd-profile-privacy-track" aria-hidden="true"><span style={{animationPlayState:focused?'paused':'running'}}/></span>
 </aside>,document.body);
}
