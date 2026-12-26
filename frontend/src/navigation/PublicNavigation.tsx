import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight,Menu,X} from 'lucide-react';
import InternalLink from './InternalLink';
export default function PublicNavigation({items,route,go,accountPath='/login',accountLabel='Войти',adminPath}:{items:string[][];route:string;go:(path:string)=>void;accountPath?:string;accountLabel?:string;adminPath?:string}){
 const[open,setOpen]=useState(false);const id=useId();const nav=useRef<HTMLElement>(null);const toggle=useRef<HTMLButtonElement>(null);
 const links=useRef<HTMLDivElement>(null);
 const menuKey=JSON.stringify(items);
 const[compact,setCompact]=useState(()=>typeof window!=='undefined'&&window.innerWidth<=1100);
 // A CMS menu can include all 17 sections or long custom names. Measure the
 // actual styled row, not a count or a guessed desktop breakpoint. The
 // synchronous probe is clipped, inert and removed before the next paint.
 useLayoutEffect(()=>{
  const host=nav.current,row=links.current;if(!host||!row)return;
  let alive=true,frame=0,viewport=window.innerWidth;
  const measure=()=>{
   frame=0;if(!alive)return;
   // The scroll lock may temporarily widen the content pane. That alone
   // must not dismiss a disclosure; a real viewport resize still can.
   if(open&&viewport===window.innerWidth)return;
   viewport=window.innerWidth;
   if(window.innerWidth<=1100){setCompact(true);return}
   const clip=document.createElement('div');
   clip.className='public-nav-fit-probe';clip.inert=true;clip.setAttribute('aria-hidden','true');
   const copy=row.cloneNode(true) as HTMLDivElement;
   copy.removeAttribute('id');copy.removeAttribute('data-open');
   clip.append(copy);host.append(clip);
   const required=copy.getBoundingClientRect().width;
   clip.remove();
   setCompact(required>host.getBoundingClientRect().width+.5);
  };
  const schedule=()=>{if(!frame)frame=window.requestAnimationFrame(measure)};
  measure();
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(schedule);
  observer?.observe(host);
  window.addEventListener('resize',schedule);
  const fonts=document.fonts;
  void fonts?.ready.then(()=>{if(alive)schedule()});
  fonts?.addEventListener?.('loadingdone',schedule);
  return()=>{alive=false;if(frame)window.cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener('resize',schedule);fonts?.removeEventListener?.('loadingdone',schedule)};
 },[menuKey,accountLabel,adminPath,open]);
 useLayoutEffect(()=>{
  if(!compact&&open){setOpen(false);if(document.activeElement===toggle.current)links.current?.querySelector<HTMLAnchorElement>('a')?.focus()}
 },[compact,open]);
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
   const menuLinks=[...links.current?.querySelectorAll<HTMLAnchorElement>('a')??[]];
   const first=toggle.current,last=menuLinks.at(-1);
   if(!first||!last)return;
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
  };
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',keys);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keys)};
 },[open]);
 return <>{open&&createPortal(<button type="button" className="public-nav-scrim" tabIndex={-1} aria-label="Закрыть открытое меню" onClick={()=>{setOpen(false);toggle.current?.focus()}}/>,nav.current?.closest('.usd-live')??document.body)}<nav ref={nav} className="public-nav" data-compact={compact} aria-label="Основная навигация">
  {compact&&<div className="public-nav-compact-summary" inert={open} aria-hidden={open||undefined}>{items.slice(0,6).map(([href,label])=><InternalLink key={href} href={href} go={go} title={label} aria-current={(route===href||(href!=='/'&&route.startsWith(href+'/')))?'page':undefined}>{label}</InternalLink>)}</div>}
  <button ref={toggle} type="button" className="public-nav-toggle" aria-label={open?'Закрыть меню':'Открыть меню'} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>{open?<X size={21}/>:<Menu size={21}/>}<span className="public-nav-toggle-label">Меню</span></button>
  <div ref={links} id={id} className="public-nav-links" data-open={open}>{items.map(([href,label])=><InternalLink key={href} href={href} go={go} onNavigate={()=>setOpen(false)} aria-current={(route===href||(href!=='/'&&route.startsWith(href+'/')))?'page':undefined}>{label}</InternalLink>)}
   {adminPath&&<InternalLink className="public-nav-admin" href={adminPath} go={go} onNavigate={()=>setOpen(false)}>Админ-панель<ArrowUpRight size={15} aria-hidden="true"/></InternalLink>}
   <InternalLink className="public-nav-login" href={accountPath} go={go} onNavigate={()=>setOpen(false)}>{accountLabel}<ArrowUpRight size={16} aria-hidden="true"/></InternalLink>
  </div>
 </nav></>;
}
