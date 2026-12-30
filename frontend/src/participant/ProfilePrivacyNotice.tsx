import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,EyeOff,X} from 'lucide-react';
import {apiGet} from '../api';
import InternalLink from '../navigation/InternalLink';
import {readPrivacyNoticeVisibility,privacyNoticeRetryDelay} from './profile-privacy-model';
import './profile-privacy-notice.css';

export type PrivacyNoticeSession={participantId:string;shown:boolean;read:Promise<boolean|undefined>|null;unknownReads?:number;retryAt?:number};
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
 const panelRef=useRef<HTMLElement>(null);
 // The toast is a body portal, while the actual header-size token lives on
 // the page shell. Match the rendered header and content inset directly.
 useLayoutEffect(()=>{
  const panel=panelRef.current;
  if(!panel||phase==='waiting'||phase==='done')return;
  let frame=0,header:HTMLElement|null=null;
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>schedule());
  function measure(){
   const next=document.querySelector<HTMLElement>(member?'.usd-member-header':'.p-public-header');
   if(next!==header){if(header)observer?.unobserve(header);header=next;if(header)observer?.observe(header);}
   if(header){
    const rect=header.getBoundingClientRect();
    if(rect.height>0)panel!.style.setProperty('--privacy-header-bottom',Math.max(0,Math.ceil(rect.bottom))+'px');
   }
   const anchor=document.querySelector<HTMLElement>(member?'.participant-portal-main':'.p-public-header .u-header-inner');
   if(anchor){
    const rect=anchor.getBoundingClientRect(),padding=parseFloat(window.getComputedStyle(anchor).paddingRight)||0;
    if(rect.width>0)panel!.style.setProperty('--privacy-edge',Math.max(16,Math.round(window.innerWidth-rect.right+padding))+'px');
   }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure()})}
  measure();
  const changes=new MutationObserver(schedule);changes.observe(document.body,{subtree:true,childList:true});
  window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,{passive:true});window.visualViewport?.addEventListener('resize',schedule);
  return()=>{observer?.disconnect();changes.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',schedule);window.removeEventListener('scroll',schedule);window.visualViewport?.removeEventListener('resize',schedule)};
 },[member,phase]);

 useEffect(()=>{
  if(phase!=='waiting'||session.shown)return;
  let active=true,frame=0,retryTimer=0,pending:Promise<boolean|undefined>|null=null;
  const check=()=>{
   window.clearTimeout(retryTimer);retryTimer=0;
   if(!active||session.shown||obstructed()||pending||navigator.onLine===false||privacyNoticeRetryDelay(session.unknownReads??0)===null)return;
   const wait=Math.max(0,(session.retryAt??0)-Date.now());
   if(wait>0){retryTimer=window.setTimeout(schedule,wait);return;}
   // Never cache a private verdict across an obstructed entry. Unknown is
   // neither public nor hidden, and has a strictly bounded retry budget.
   const request=session.read??=readPrivacyNoticeVisibility(session.participantId,()=>apiGet<unknown>('/participants/me/publication-consent'));
   pending=request;
   void request.then(visibility=>{
    if(!active)return;
    pending=null;if(session.read===request)session.read=null;
    if(session.shown)return;
    if(visibility===undefined){
     session.unknownReads=(session.unknownReads??0)+1;
     const delay=privacyNoticeRetryDelay(session.unknownReads);
     if(delay!==null){session.retryAt=Date.now()+delay;schedule();}
     return;
    }
    session.unknownReads=0;session.retryAt=0;
    if(obstructed())return;
    session.shown=true;setPhase(visibility===false?'visible':'done');
   });
  };
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(check)};
  // Respect login/consent overlays and avoid a notice over an active editor.
  const observer=new MutationObserver(schedule);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal','aria-expanded']});
  window.addEventListener('focusin',schedule);window.addEventListener('focusout',schedule);window.addEventListener('online',schedule);document.addEventListener('visibilitychange',schedule);
  schedule();
  return()=>{active=false;window.clearTimeout(retryTimer);if(pending&&session.read===pending)session.read=null;observer.disconnect();cancelAnimationFrame(frame);window.removeEventListener('focusin',schedule);window.removeEventListener('focusout',schedule);window.removeEventListener('online',schedule);document.removeEventListener('visibilitychange',schedule)};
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
 return createPortal(<aside ref={panelRef} className={'usd-profile-privacy-notice'+(member?' is-member':'')+(phase==='closing'?' is-closing':'')} aria-label="Видимость профиля"
  onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false)}}
  onKeyDown={event=>{if(event.key==='Escape')setPhase('closing')}}>
  <div className="usd-profile-privacy-icon"><EyeOff size={23} aria-hidden="true"/></div>
  <div className="usd-profile-privacy-copy"><div role="status"><strong>Ваш профиль скрыт</strong><p>Другие участники не могут его увидеть.</p></div>
   <InternalLink href={SETTINGS} go={go} onNavigate={()=>setPhase('done')}>Открыть настройки <ArrowRight size={16} aria-hidden="true"/></InternalLink></div>
  <button type="button" className="usd-profile-privacy-close" aria-label="Закрыть уведомление" onClick={()=>setPhase('closing')}><X size={18} aria-hidden="true"/></button>
  <span className="usd-profile-privacy-track" aria-hidden="true"><span style={{animationPlayState:focused?'paused':'running'}}/></span>
 </aside>,document.body);
}
