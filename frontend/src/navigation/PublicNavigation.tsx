import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight,Menu,X} from 'lucide-react';
import InternalLink from './InternalLink';
export default function PublicNavigation({items,route,go,accountPath='/login',accountLabel='Войти',adminPath}:{items:string[][];route:string;go:(path:string)=>void;accountPath?:string;accountLabel?:string;adminPath?:string}){
 const[open,setOpen]=useState(false);const id=useId();const nav=useRef<HTMLElement>(null);const toggle=useRef<HTMLButtonElement>(null);
 useEffect(()=>setOpen(false),[route]);
 useEffect(()=>{
  if(!open)return;
  // Public pages and the bottom iOS dock must not remain interactive while
  // the floating mobile navigation is open.
  const previous=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const background = [...document.querySelectorAll<HTMLElement>(
    '#public-content, .u-footer, .u-mobile-dock, .u-skip, .u-brand, .usd-header-admin-shortcut, .cookie-notice',
  )].map(element => ({element, inert: element.inert}));
  for (const {element} of background) element.inert = true;
  return () => {
    document.body.style.overflow = previous;
    for (const entry of background) entry.element.inert = entry.inert;
  };
 },[open]);

 useEffect(()=>{
  if(!open)return;
  const outside=(event:PointerEvent)=>{if((event.target as Element)?.closest?.('.public-nav-scrim'))return;if(!nav.current?.contains(event.target as Node))setOpen(false)};
  const keys=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){setOpen(false);toggle.current?.focus();return}
   if(event.key!=='Tab')return;
   const links=[...nav.current?.querySelectorAll<HTMLAnchorElement>('.public-nav-links a')??[]];
   const first=toggle.current,last=links.at(-1);
   if(!first||!last)return;
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
  };
  const responsive=()=>{if(window.innerWidth>1100)setOpen(false)};
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',keys);
  window.addEventListener('resize',responsive);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keys);window.removeEventListener('resize',responsive)};
 },[open]);
 return <>{open&&createPortal(<button type="button" className="public-nav-scrim" tabIndex={-1} aria-label="Закрыть открытое меню" onClick={()=>{setOpen(false);toggle.current?.focus()}}/>,nav.current?.closest('.usd-live')??document.body)}<nav ref={nav} className="public-nav" aria-label="Основная навигация">
  <button ref={toggle} type="button" className="public-nav-toggle" aria-label={open?'Закрыть меню':'Открыть меню'} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>{open?<X size={21}/>:<Menu size={21}/>}</button>
  <div id={id} className="public-nav-links" data-open={open}>{items.map(([href,label])=><InternalLink key={href} href={href} go={go} onNavigate={()=>setOpen(false)} aria-current={(route===href||(href!=='/'&&route.startsWith(href+'/')))?'page':undefined}>{label}</InternalLink>)}
   {adminPath&&<InternalLink className="public-nav-admin" href={adminPath} go={go} onNavigate={()=>setOpen(false)}>Админ-панель<ArrowUpRight size={15} aria-hidden="true"/></InternalLink>}
   <InternalLink className="public-nav-login" href={accountPath} go={go} onNavigate={()=>setOpen(false)}>{accountLabel}<ArrowUpRight size={16} aria-hidden="true"/></InternalLink>
  </div>
 </nav></>;
}
