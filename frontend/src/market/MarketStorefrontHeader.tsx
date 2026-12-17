import {useEffect,useId,useRef,useState,type MouseEvent} from 'react';
import {ArrowUpRight,Menu,Package,ShoppingBag,ShoppingCart,UserRound,X} from 'lucide-react';
import {Link} from '../public/PremiumUI';
import './market-storefront-header.css';

type Section='catalog'|'cart'|'orders'|'desk';
type HeaderProps={
 path:string;
 section:Section;
 enabled?:boolean;
 count:number;
 canIssue:boolean;
 canManage:boolean;
};

const sport={key:'sport',to:'/',label:'Сайт чемпионата',icon:ArrowUpRight} as const;
type NavLink={key:Section|'admin'|'sport';to:string;label:string;icon:typeof Package};
const cart={key:'cart',to:'/market/cart',label:'Корзина',icon:ShoppingCart} as const;
function NavigationLink({item,section,count,onNavigate}:{
 item:NavLink;section:Section;count:number;onNavigate?:()=>void;
}){
 const Icon=item.icon;
 return <Link className={'usd-storefront-nav-link usd-storefront-nav-'+item.key}
  to={item.to} aria-current={section===item.key?'page':undefined}
  aria-label={item.key==='cart'?(count>0?'Корзина, товаров: '+count:'Корзина'):undefined} onNavigate={onNavigate}>
  <Icon size={18} aria-hidden/><span>{item.label}</span>
  {item.key==='cart'&&count>0&&<b aria-hidden>{count}</b>}
 </Link>;
}

function MobileMenu({links,section}:{links:NavLink[];section:Section}){
 const [open,setOpen]=useState(false),id=useId();
 const root=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null);
 function closeAndRestoreFocus(){setOpen(false);toggle.current?.focus({preventScroll:true})}
 useEffect(()=>{
  if(!open)return;
  const closeOutside=(event:PointerEvent)=>{
   if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);
  };
  const keyboard=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){
    event.preventDefault();
    setOpen(false);
    toggle.current?.focus({preventScroll:true});
   }
  };
  const desktop=window.matchMedia('(min-width: 861px)');
  const closeAtDesktop=()=>{if(desktop.matches)setOpen(false)};
  document.addEventListener('pointerdown',closeOutside);
  document.addEventListener('keydown',keyboard);
  desktop.addEventListener('change',closeAtDesktop);
  return ()=>{
   document.removeEventListener('pointerdown',closeOutside);
   document.removeEventListener('keydown',keyboard);
   desktop.removeEventListener('change',closeAtDesktop);
  };
 },[open]);
 return <div className="usd-storefront-mobile-menu" ref={root} onBlur={event=>{
  if(event.relatedTarget instanceof Node&&!event.currentTarget.contains(event.relatedTarget))setOpen(false);
 }}>
  <button type="button" className="usd-storefront-menu-toggle" ref={toggle} aria-controls={id} aria-expanded={open}
   aria-label={open?'Закрыть меню магазина':'Открыть меню магазина'} onClick={()=>setOpen(!open)}>
   {open?<X size={21} aria-hidden/>:<Menu size={21} aria-hidden/>}
  </button>
  <nav id={id} className="usd-storefront-menu" aria-label="Меню USD Market" hidden={!open}>
   {[...links,sport].map(item=><NavigationLink key={item.key} item={item} section={section} count={0} onNavigate={closeAndRestoreFocus}/>)}
  </nav>
 </div>;
}

export default function MarketStorefrontHeader({path,section,enabled,count,canIssue,canManage}:HeaderProps){
 const links:NavLink[]=enabled?[
  {key:'catalog',to:'/market',label:'Каталог',icon:ShoppingBag},
  {key:'orders',to:'/market/orders',label:'Мои заказы',icon:Package},
  ...(canIssue?[{key:'desk',to:'/market/desk',label:'Выдача',icon:Package} as const]:[]),
  ...(canManage?[{key:'admin',to:'/admin/market',label:'Управление',icon:UserRound} as const]:[]),
 ]:[];
 const revealSkip=(event:MouseEvent)=>{
  event.preventDefault();
  const main=document.getElementById('public-content');
  main?.focus({preventScroll:true});
  main?.scrollIntoView();
 };
 return <>
  <a className="u-skip" href="#public-content" onClick={revealSkip}>Перейти к содержимому</a>
  <header className="usd-storefront-header">
   <div className="u-container usd-storefront-bar">
    <Link to="/market" className="usd-storefront-brand" aria-label="USD Market — каталог">
     <img src="/usd/usd-emblem-192.webp" alt="" width={44} height={44}/>
     <span><strong>USD Market</strong><small>Официальный магазин</small></span>
    </Link>
    {enabled&&<nav className="usd-storefront-nav" aria-label="Магазин USD">
     {links.map(item=><NavigationLink key={item.key} item={item} section={section} count={0}/>)}
    </nav>}
    <div className="usd-storefront-actions">
     {enabled&&<NavigationLink item={cart} section={section} count={count}/>}
     <div className="usd-storefront-desktop-sport"><NavigationLink item={sport} section={section} count={0}/></div>
     <MobileMenu key={path} links={links} section={section}/>
    </div>
   </div>
  </header>
 </>;
}
