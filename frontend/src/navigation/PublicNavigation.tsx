import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight,ChevronDown,ChevronRight,Download,Menu,X} from 'lucide-react';
import InternalLink from './InternalLink';
import {publicNavigationActive,publicNavigationGroups} from '../public/navigation-model';
import {requestManualInstall,useManualInstallAvailable} from '../pwa/use-install-availability';
import './grouped-public-navigation.css';
export default function PublicNavigation({items,route,go,accountPath='/login',accountLabel='Войти',adminPath,resolveHref=(href:string)=>href}:{items:string[][];route:string;go:(path:string)=>void;accountPath?:string;accountLabel?:string;adminPath?:string;resolveHref?:(href:string)=>string}){
 const[open,setOpen]=useState(false);const id=useId();const nav=useRef<HTMLElement>(null);const toggle=useRef<HTMLButtonElement>(null);
 const close=()=>{setOpen(false);toggle.current?.focus()};
 const manualInstall=useManualInstallAvailable(route);
 const openInstall=()=>{close();requestAnimationFrame(()=>requestManualInstall(toggle.current));};
 const groups=publicNavigationGroups(items);
 const home=items.find(([href])=>href==='/');
 useEffect(()=>setOpen(false),[route]);
 useEffect(()=>{
  if(!open)return;
  // Freeze only the background; the header remains a single keyboard region.
  const previous=document.body.style.overflow;
  const previousPadding=document.body.style.paddingInlineEnd;
  // Classic desktop scrollbars reserve width; overlay/mobile scrollbars do
  // not. Compensate only for an actual gutter, without creating an empty
  // rail or changing the normal public-page alignment.
  const scrollbarWidth=window.innerWidth-document.documentElement.clientWidth;
  if(window.matchMedia('(min-width:741px)').matches&&scrollbarWidth>0){
   const padding=getComputedStyle(document.body).paddingInlineEnd;
   document.body.style.paddingInlineEnd=`calc(${padding} + ${scrollbarWidth}px)`;
  }
  document.body.style.overflow='hidden';
  const background=[...document.querySelectorAll<HTMLElement>('#public-content,.u-footer,.u-mobile-dock,.u-skip,.u-brand,.usd-sport-context,.usd-header-admin-shortcut,.cookie-notice')].map(element=>({element,inert:element.inert}));
  for(const {element} of background)element.inert = true;
  const outside=(event:PointerEvent)=>{if((event.target as Element)?.closest?.('.grouped-public-scrim'))return;if(!nav.current?.contains(event.target as Node))close()};
  const keys=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();close();return}
   if(event.key!=='Tab')return;
   const focusable=[...nav.current?.querySelectorAll<HTMLElement>('a,button')??[]].filter(el=>el.getClientRects().length>0);
   const first=focusable[0],last=focusable.at(-1);
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
  };
  const responsive=()=>close();
  const breakpoint=window.matchMedia('(max-width:740px)');
  breakpoint.addEventListener('change',responsive);
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',keys);
  return()=>{document.body.style.overflow=previous;document.body.style.paddingInlineEnd=previousPadding;for(const entry of background)entry.element.inert=entry.inert;
   breakpoint.removeEventListener('change',responsive);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keys)};
 },[open]);
 const selected=(href:string)=>publicNavigationActive(route,href)?'page':undefined;
 const account=(extra:string)=><InternalLink className={'public-nav-login '+extra} href={accountPath} go={go} onNavigate={()=>setOpen(false)}>{accountLabel}<ArrowUpRight size={16} aria-hidden="true"/></InternalLink>;
 return <>{createPortal(<button type="button" className="public-nav-scrim grouped-public-scrim" data-open={open} aria-hidden={!open} disabled={!open} tabIndex={-1} aria-label="Закрыть открытое меню" onClick={close}/>,nav.current?.closest('.usd-live')??document.body)}<nav ref={nav} className="public-nav grouped-public-nav" aria-label="Основная навигация">
  {home&&<InternalLink className="grouped-nav-desktop-home" href={resolveHref("/")} go={go} onNavigate={()=>setOpen(false)} aria-current={selected('/')}>{home[1]}</InternalLink>}
  <button ref={toggle} type="button" className="public-nav-toggle grouped-nav-toggle" aria-label={open?'Закрыть меню':'Открыть меню'} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>
   <span className="grouped-nav-desktop-label">Разделы сайта</span><span className="grouped-nav-mobile-label">Меню</span>
   {open?<X size={17} aria-hidden="true"/>:<><ChevronDown className="grouped-nav-desktop-icon" size={16} aria-hidden="true"/><Menu className="grouped-nav-mobile-icon" size={18} aria-hidden="true"/></>}
  </button>
  <div id={id} className="public-nav-links grouped-nav-panel" data-open={open} hidden={!open} inert={!open}>
   {home&&<InternalLink className="grouped-nav-mobile-home" href={resolveHref("/")} go={go} onNavigate={()=>setOpen(false)} aria-current={selected('/')}>{home[1]}</InternalLink>}
   {manualInstall&&<button type="button" className="grouped-nav-install" onClick={openInstall}>Установить приложение<Download size={17} aria-hidden="true"/></button>}
   <div className="grouped-nav-sections">
    {groups.map(group=><section className="grouped-nav-section" key={group.id} aria-label={group.label}>
     <h2>{group.label}</h2><ul>{group.items.map(([href,label])=><li key={href}><InternalLink href={resolveHref(href)} go={go} onNavigate={()=>setOpen(false)} aria-current={selected(href)}>{label}<ChevronRight size={14} aria-hidden="true"/></InternalLink></li>)}</ul>
    </section>)}
   </div>
   {adminPath&&<InternalLink className="public-nav-admin grouped-nav-admin" href={adminPath} go={go} onNavigate={()=>setOpen(false)}>Админ-панель<ArrowUpRight size={15} aria-hidden="true"/></InternalLink>}
   {account('grouped-nav-mobile-account')}
  </div>
  {account('grouped-nav-desktop-account')}
 </nav></>;
}
