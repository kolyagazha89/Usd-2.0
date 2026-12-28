import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight, Bell, ChevronUp, Download, EllipsisVertical, PlusSquare, Share, X} from 'lucide-react';
import {INSTALL_HINT_KEY,closedInstallHint,installPlatform,installRoute,mediaMatches,readInstallHint,shouldShowInstallHint,standaloneMode,writeInstallHint,subscribeInstallPrompt,installPromptAvailable,installedInDocument,takeInstallPrompt,type InstallHintRecord} from './install-hint-model';
import {isVenueLan} from '../venue-runtime';
import './pwa-install-hint.css';
const mobileQuery='(max-width: 600px) and (pointer: coarse)';
function storage(){try{return window.localStorage;}catch{return null;}}
function viewportState(){const nav=navigator as Navigator&{userAgentData?:{mobile?:boolean}};return {
 platform:installPlatform(nav.userAgent,nav.platform,nav.maxTouchPoints,nav.userAgentData?.mobile),mobile:mediaMatches(window,mobileQuery),
 standalone:standaloneMode(window),secure:window.isSecureContext,online:navigator.onLine!==false,lan:isVenueLan(),
 };}
function subscribeViewport(notify:()=>void){const queries=typeof window.matchMedia==='function'?[mobileQuery,'(display-mode: standalone)','(display-mode: fullscreen)','(display-mode: window-controls-overlay)'].map(q=>window.matchMedia(q)):[];
 queries.forEach(q=>{if(typeof q.addEventListener==='function')q.addEventListener('change',notify);else q.addListener?.(notify)});window.addEventListener('online',notify);window.addEventListener('offline',notify);window.addEventListener('pageshow',notify);
 return()=>{queries.forEach(q=>{if(typeof q.removeEventListener==='function')q.removeEventListener('change',notify);else q.removeListener?.(notify)});window.removeEventListener('online',notify);window.removeEventListener('offline',notify);window.removeEventListener('pageshow',notify);};}
const viewportSnapshot=()=>JSON.stringify(viewportState());
function obstructed(){const active=document.activeElement;return !!(active instanceof HTMLElement&&active.matches('input, textarea, select, [contenteditable="true"]')||document.querySelector('.cookie-notice,.usd-profile-privacy-notice,dialog[open],[aria-modal="true"],.grouped-nav-toggle[aria-expanded="true"]'));}
let documentDismissed=false;
export default function PwaInstallHint({path,loggedIn=false}:{path:string;loggedIn?:boolean}){
 const viewport=JSON.parse(useSyncExternalStore(subscribeViewport,viewportSnapshot,()=>'{"platform":null,"mobile":false}')) as ReturnType<typeof viewportState>;
 const hasPrompt=useSyncExternalStore(subscribeInstallPrompt,installPromptAvailable,()=>false);
 const installed=useSyncExternalStore(subscribeInstallPrompt,installedInDocument,()=>false);
 const [record,setRecord]=useState<InstallHintRecord|null>(()=>readInstallHint(storage()));
 const [ready,setReady]=useState(false),[blocked,setBlocked]=useState(false),[expanded,setExpanded]=useState(false),[prompting,setPrompting]=useState(false),[fallback,setFallback]=useState(false);
 const panel=useRef<HTMLElement>(null),toggle=useRef<HTMLButtonElement>(null),guide=useRef<HTMLHeadingElement>(null),alive=useRef(true);
 const eligible=shouldShowInstallHint({...viewport,standalone:viewport.standalone||installed,route:installRoute(path,loggedIn),suppressed:documentDismissed||!!record});
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{if(!eligible||blocked){setReady(false);return;}const id=window.setTimeout(()=>setReady(true),1600);return()=>window.clearTimeout(id);},[eligible,blocked]);
 useEffect(()=>{
  if(!eligible)return;const check=()=>setBlocked(obstructed());let frame=0;const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(check)};check();
  // Observe only accessibility/display-state changes, never input values.
  const observer=new MutationObserver(schedule);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal','aria-expanded']});
  window.addEventListener('focusin',schedule);window.addEventListener('focusout',schedule);return()=>{observer.disconnect();cancelAnimationFrame(frame);window.removeEventListener('focusin',schedule);window.removeEventListener('focusout',schedule)};
 },[eligible,path]);
 useEffect(()=>{setExpanded(false);setFallback(false);},[path]);
 useEffect(()=>{const refresh=(event:StorageEvent)=>{if(event.key===INSTALL_HINT_KEY||event.key===null)setRecord(readInstallHint(storage()));};window.addEventListener('storage',refresh);return()=>window.removeEventListener('storage',refresh);},[]);
 const visible=eligible&&ready&&!blocked;
 useLayoutEffect(()=>{
  if(!visible||!panel.current)return;const node=panel.current;
  const layout=()=>{const dock=document.querySelector<HTMLElement>('body > .u-mobile-dock,body > .participant-tabs');const r=dock?.getBoundingClientRect();const bottom=r&&r.width>0&&r.top>0?Math.max(0,window.innerHeight-r.top):0;
   node.style.setProperty('--usd-install-dock',`${Math.round(bottom)}px`);document.documentElement.style.setProperty('--usd-install-clearance',`${Math.ceil(node.getBoundingClientRect().height+12)}px`);};
  let frame=0;const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(layout)};layout();const ro=typeof ResizeObserver==='undefined'?null:new ResizeObserver(schedule);ro?.observe(node);
  window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);return()=>{ro?.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',schedule);window.visualViewport?.removeEventListener('resize',schedule);document.documentElement.style.removeProperty('--usd-install-clearance')};
 },[visible,expanded,path]);
 useEffect(()=>{if(expanded&&visible)guide.current?.focus({preventScroll:true});},[expanded,visible]);
 if(!visible)return null;
 const close=(installedApp=false)=>{documentDismissed=true;const next=closedInstallHint(Date.now(),installedApp||installedInDocument());writeInstallHint(storage(),next);setRecord(next);};
 const nativeInstall=async()=>{if(prompting)return;const prompt=takeInstallPrompt();if(!prompt){setFallback(true);return;}setPrompting(true);
  try{await prompt.prompt();await prompt.userChoice;if(alive.current)close();}
  catch{if(alive.current)setFallback(true);}finally{if(alive.current)setPrompting(false);}
 };
 return createPortal(<aside ref={panel} className="usd-install-hint" aria-label="Веб-приложение USD" onKeyDown={e=>{if(e.key==='Escape'&&expanded){setExpanded(false);toggle.current?.focus({preventScroll:true});}}}>
  <div className="usd-install-summary"><img src="/usd/pwa-192.png" width="48" height="48" alt="" className="usd-install-appicon"/>
   <div className="usd-install-text"><div className="usd-install-kicker"><span>USD</span> · НА ТЕЛЕФОНЕ</div><strong>Установите USD на телефон</strong><p><Bell size={13} aria-hidden="true"/> Быстрый доступ и уведомления</p></div>
   <button type="button" className="usd-install-close" aria-label="Закрыть подсказку об установке на 14 дней" onClick={()=>close()}><X size={20} aria-hidden="true"/></button>
   <button ref={toggle} type="button" className="usd-install-cta" aria-expanded={expanded} aria-controls={expanded?"usd-install-guide":undefined} onClick={()=>setExpanded(v=>!v)}>{expanded?'Свернуть':'Как установить'}{expanded?<ChevronUp size={17} aria-hidden/>:<ArrowRight size={17} aria-hidden/>}</button>
  </div>
  {expanded&&<div className="usd-install-guide" id="usd-install-guide"><h2 ref={guide} tabIndex={-1}>За пару шагов</h2>
   {viewport.platform==='ios'?<><p>Откройте сайт в Safari:</p><ol><li><Share size={18} aria-hidden/>Нажмите <b>«Поделиться»</b></li><li><PlusSquare size={18} aria-hidden/>Выберите <b>«На экран „Домой“»</b></li><li><Download size={18} aria-hidden/>Нажмите <b>«Добавить»</b></li></ol><small>Push-уведомления доступны в установленном веб-приложении на iOS 16.4 и новее.</small></>:<>
    {hasPrompt&&!fallback?<button className="usd-install-native" type="button" disabled={prompting} onClick={()=>void nativeInstall()}><Download size={19} aria-hidden/>{prompting?'Открываем установку…':'Установить USD'}</button>:<><p>В браузере Chrome или другом мобильном браузере:</p><ol><li><EllipsisVertical size={18} aria-hidden/>Откройте меню браузера</li><li><PlusSquare size={18} aria-hidden/>Выберите <b>«Установить приложение»</b> или «Добавить на главный экран»</li></ol></>}
   </>}
   <small className="usd-install-note"><Bell size={15} aria-hidden/>Откройте приложение, войдите в профиль и включите уведомления в разделе «Уведомления».</small></div>}
 </aside>,document.body);
}
