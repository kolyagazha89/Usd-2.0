import './competition-upgrade.css';
import AdminGlobalSearch from './AdminGlobalSearch';
import {AdminInboxBell} from './AdminInbox';
import {VENUE_ADMIN_HOME,venueAdminMenuAllowed} from './venue-admin-mode';
import {bindAdminDrawerSwipe} from '../navigation/admin-drawer-swipe';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AlertTriangle,BarChart3,Bell,CalendarDays,CarFront,ChevronRight,ClipboardCheck,Database,FileClock,FileInput,Flag, Gauge,History,Layers,LayoutDashboard,LockKeyhole,LogOut,Mail,Menu,Package,Settings2,ShieldAlert,Trophy,UserRound,Users,X,ArrowUpRight,FileText,WifiOff} from 'lucide-react';
import {apiGet,getPublicSiteAsset,type Role,type User} from '../api';

const nav=[
 {section:'Рабочий стол',label:'Уведомления',path:'/admin/inbox',icon:Bell,roles:['ADMIN']},
 {section:'Рабочий стол',label:'Панель управления',path:'/admin',icon:LayoutDashboard,roles:['ADMIN']},

 // Оперативная работа на этапах
 {section:'Соревнования',label:'День соревнований',path:'/admin/event-day',icon:ClipboardCheck,roles:['ADMIN']},
 {section:'Соревнования',label:'Офлайн-сервер',path:'/admin/venue-server',icon:WifiOff,roles:['ADMIN']},
 {section:'Соревнования',label:'Этапы',path:'/admin/stages',icon:Flag,roles:['ADMIN']},
 {section:'Соревнования',label:'Регистрации',path:'/admin/registrations',icon:ClipboardCheck,roles:['ADMIN']},
 {section:'Соревнования',label:'Инспекции',path:'/admin/inspections',icon:ShieldAlert,roles:['ADMIN']},
 {section:'Соревнования',label:'Результаты',path:'/admin/results',icon:Trophy,roles:['ADMIN']},

 // Люди, команды и автомобили
 {section:'Участники и автопарк',label:'Участники',path:'/admin/participants',icon:Users,roles:['ADMIN']},
 {section:'Участники и автопарк',label:'Привязка профилей',path:'/admin/profile-links',icon:UserRound,roles:['ADMIN']},
 {section:'Участники и автопарк',label:'Команды',path:'/admin/teams',icon:Users,roles:['ADMIN']},
 {section:'Участники и автопарк',label:'Автомобили',path:'/admin/cars',icon:CarFront,roles:['ADMIN']},

 // Итоги, рекорды и спортивный контроль
 {section:'Результаты и контроль',label:'Рекорды',path:'/admin/records',icon:Trophy,roles:['ADMIN']},
 {section:'Результаты и контроль',label:'Спортивные достижения',path:'/admin/external-achievements',icon:Trophy,roles:['ADMIN']},
 {section:'Результаты и контроль',label:'Статистика',path:'/admin/statistics',icon:BarChart3,roles:['ADMIN']},
 {section:'Результаты и контроль',label:'Отчёты по этапам',path:'/admin/stage-report',icon:FileText,roles:['ADMIN']},
 {section:'Результаты и контроль',label:'Отчёт по сезону',path:'/admin/season-report',icon:BarChart3,roles:['ADMIN']},
 {section:'Результаты и контроль',label:'Дисквалификации',path:'/admin/disqualifications',icon:AlertTriangle,roles:['ADMIN']},

 // Публичные материалы сайта
 {section:'Контент сайта',label:'Бортжурнал',path:'/admin/garage-journal',icon:FileText,roles:['ADMIN']},
 {section:'Контент сайта',label:'USD Market',path:'/admin/market',icon:Package,roles:['ADMIN']},
 {section:'Контент сайта',label:'Новости',path:'/admin/news',icon:Bell,roles:['ADMIN']},
 {section:'Контент сайта',label:'Партнёры',path:'/admin/partners',icon:Users,roles:['ADMIN']},
 {section:'Контент сайта',label:'Регламент и правила',path:'/admin/rules',icon:FileClock,roles:['ADMIN']},
 {section:'Контент сайта',label:'Юридические документы',path:'/admin/legal-documents',icon:FileClock,roles:['ADMIN']},

 // Справочники, используемые в регистрации и каталоге
 {section:'Справочники',label:'Сезоны',path:'/admin/seasons',icon:CalendarDays,roles:['ADMIN']},
 {section:'Справочники',label:'Классы',path:'/admin/classes',icon:Gauge,roles:['ADMIN']},
 {section:'Справочники',label:'Справочник автомобилей',path:'/admin/vehicle-catalog',icon:CarFront,roles:['ADMIN']},
 {section:'Справочники',label:'Виброизоляция',path:'/admin/vibration',icon:Layers,roles:['ADMIN']},
 {section:'Справочники',label:'Комплектующие и запросы',path:'/admin/components',icon:Package,roles:['ADMIN']},

 // Импорт, история и качество данных
 {section:'Импорт и данные',label:'Импорт',path:'/admin/import',icon:FileInput,roles:['ADMIN']},
 {section:'Импорт и данные',label:'История результатов',path:'/admin/historical-results',icon:History,roles:['ADMIN']},
 {section:'Импорт и данные',label:'Контроль данных',path:'/admin/data-quality',icon:Database,roles:['ADMIN']},

 // Доступы, настройки и системные инструменты
 {section:'Система',label:'Состояние системы',path:'/admin/system-health',icon:Gauge,roles:['ADMIN']},
 {section:'Система',label:'Пользователи и доступы',path:'/admin/users',icon:UserRound,roles:['ADMIN']},
 {section:'Система',label:'Медиатека',path:'/admin/media',icon:Layers,roles:['ADMIN']},
 {section:'Система',label:'Роли и права',path:'/admin/roles',icon:LockKeyhole,roles:['ADMIN']},
 {section:'Система',label:'Аудит действий',path:'/admin/audit',icon:FileClock,roles:['ADMIN']},
 {section:'Система',label:'Шаблоны писем',path:'/admin/email-templates',icon:Mail,roles:['ADMIN']},
 {section:'Система',label:'Тестирование писем',path:'/admin/email-testing',icon:Mail,roles:['ADMIN']},
 {section:'Система',label:'Push-уведомления',path:'/admin/notifications',icon:Bell,roles:['ADMIN']},
 {section:'Система',label:'Настройки сайта',path:'/admin/site-settings',icon:Settings2,roles:['ADMIN']},
 ];
function navPermissionModule(path:string):string {
 if(path==='/admin')return 'statistics';
 if(path.startsWith('/admin/stages'))return 'stages';
 if(path.startsWith('/admin/event-day'))return 'registrations';
 if(path.startsWith('/admin/registrations'))return 'registrations';
 if(path.startsWith('/admin/inspections'))return 'inspections';
 if(path.startsWith('/admin/results'))return 'results';
 if(path.startsWith('/admin/records'))return 'records';
 if(path.startsWith('/admin/participants'))return 'participants';
 if(path.startsWith('/admin/teams'))return 'teams';
 if(path.startsWith('/admin/cars'))return 'cars';
 if(path.startsWith('/admin/seasons'))return 'seasons';
 if(path.startsWith('/admin/classes'))return 'classes';
 if(path.startsWith('/admin/disqualifications'))return 'disqualifications';
 if(path.startsWith('/admin/statistics')||path.startsWith('/admin/stage-report'))return 'statistics';
 if(path.startsWith('/admin/import'))return 'imports';
 if(path.startsWith('/admin/historical-results'))return 'historicalResults';
 if(path.startsWith('/admin/data-quality'))return 'imports';
 if(path.startsWith('/admin/audit'))return 'statistics';
 if(path.startsWith('/admin/media'))return 'media';
 if(path.startsWith('/admin/google'))return 'integrations';
 if(path.startsWith('/admin/notifications'))return 'notifications';
 if(path.startsWith('/admin/email-testing')||path.startsWith('/admin/email-templates'))return 'siteSettings';
 if(path.startsWith('/admin/vehicle-catalog'))return 'siteSettings';
 if(path.startsWith('/admin/legal-documents')||path.startsWith('/admin/site-settings')||path.startsWith('/admin/partners')||path.startsWith('/admin/news')||path.startsWith('/admin/rules')||path.startsWith('/admin/vibration')||path.startsWith('/admin/components'))return 'siteSettings';
 return '';
}

const BRAND_LOGO_CACHE='usd_brand_logo';
function readBrandLogo(){try{return localStorage.getItem(BRAND_LOGO_CACHE)??''}catch{return''}}

export function AdminShell({user,path,go,mobileOpen,setMobileOpen,onLogout,PageContent,roleName,cacheBrandLogo,bootHidden}:{user:User;bootHidden?:boolean;path:string;go:(p:string)=>void;mobileOpen:boolean;setMobileOpen:(v:boolean)=>void;onLogout:()=>Promise<void>;PageContent:React.ComponentType<any>;roleName:Record<Role,string>;cacheBrandLogo:(url:string)=>void}){
 const routePath=path.split('?')[0];
 const venueMode=(window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true;
 const shellRef=useRef<HTMLDivElement>(null),drawerState=useRef({mobileOpen,setMobileOpen});
 drawerState.current={mobileOpen,setMobileOpen};
 useEffect(()=>{
  if(!shellRef.current)return;
  document.documentElement.classList.add('usd-admin-swipe');
  const stop=bindAdminDrawerSwipe(shellRef.current,{isOpen:()=>drawerState.current.mobileOpen,enabled:()=>window.innerWidth<=800,onChange:open=>drawerState.current.setMobileOpen(open)});
  return()=>{stop();document.documentElement.classList.remove('usd-admin-swipe')};
 },[]);
 const [narrow,setNarrow]=useState(()=>window.innerWidth<=800);
 const sidebar=useRef<HTMLElement>(null),opener=useRef<HTMLButtonElement>(null),closeButton=useRef<HTMLButtonElement>(null);
 const wasOpen=useRef(false);
 const expanded=narrow&&mobileOpen;
 useLayoutEffect(()=>{
  const resize=()=>{
   const desktop=window.innerWidth>800;
   if(desktop)drawerState.current.setMobileOpen(false);
   setNarrow(!desktop);
  };
  window.addEventListener('resize',resize);
  return()=>window.removeEventListener('resize',resize);
 },[]);
 useEffect(()=>{if(drawerState.current.mobileOpen)drawerState.current.setMobileOpen(false)},[path]);
 useLayoutEffect(()=>{
  const drawer=sidebar.current;
  if(expanded)closeButton.current?.focus({preventScroll:true});
  else if(narrow&&(wasOpen.current||drawer?.contains(document.activeElement)))opener.current?.focus({preventScroll:true});
  else if(!narrow&&wasOpen.current){
   const active=drawer?.querySelector<HTMLElement>('[aria-current="page"]')??drawer?.querySelector<HTMLElement>('.brand-button');
   active?.focus({preventScroll:true});
  }
  wasOpen.current=expanded;
 },[expanded,narrow]);
 useEffect(()=>{
  if(!expanded)return;
  const previous=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const handleKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();setMobileOpen(false);return}
   if(event.key!=='Tab'||!sidebar.current)return;
   const buttons=sidebar.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
   const first=buttons[0],last=buttons[buttons.length-1];
   if(!first||!last)return;
   if(!sidebar.current.contains(document.activeElement)||document.activeElement===(event.shiftKey?first:last)){
    event.preventDefault();(event.shiftKey?last:first).focus();
   }
  };
  document.addEventListener('keydown',handleKey);
  return()=>{document.body.style.overflow=previous;document.removeEventListener('keydown',handleKey)};
 },[expanded,setMobileOpen]);

 const[logo,setLogo]=useState(readBrandLogo());
 useEffect(()=>{let active=true;getPublicSiteAsset('branding-logoUrl').then(r=>{if(!active||!r?.url)return;cacheBrandLogo(r.url);setLogo(r.url);}).catch(()=>{});return()=>{active=false}},[]);
 const [marketPilot,setMarketPilot]=useState(false);
 useEffect(()=>{
  if(venueMode||user.role!=='ADMIN')return;
  let live=true;
  apiGet<{enabled:boolean}>('/market/status').then(info=>{if(live)setMarketPilot(info.enabled===true)}).catch(()=>{});
  return()=>{live=false};
 },[venueMode,user.role]);
 const visibleNav=nav.filter(x=>{if(x.path==='/admin/market'&&(user.role!=='ADMIN'||(!marketPilot&&routePath!=='/admin/market')))return false;
  if(!venueAdminMenuAllowed(x.path,venueMode)||(x.path==='/admin/system-health'&&user.role!=='ADMIN'))return false;if(user.role==='ADMIN')return true;if(user.customRoleId){const module=navPermissionModule(x.path);return Boolean(module&&user.customRole?.permissions?.[module]?.includes('view'))}return x.roles.includes(user.role)});
 const sections=[...new Set(visibleNav.map(x=>x.section))];
 const activeItem=visibleNav.find(x=>x.path===routePath)||visibleNav.find(x=>x.path!=='/admin'&&routePath.startsWith(x.path+'/'));
 const activeSection=activeItem?.section;
 const navRef=useRef<HTMLElement>(null);
 const [openSections,setOpenSections]=useState<Record<string,boolean>>(()=>{try{return JSON.parse(localStorage.getItem('usd_sidebar_sections')||'{}')}catch{return{}}});
 useEffect(()=>{if(activeSection&&openSections[activeSection]===false)setOpenSections(s=>({...s,[activeSection]:true}))},[routePath,activeSection]);
 const activeExpanded=activeSection ? openSections[activeSection]!==false : false;
 useEffect(()=>{const item=navRef.current?.querySelector('[aria-current="page"]');if(item&&typeof item.scrollIntoView==='function')item.scrollIntoView({block:'nearest',behavior:'auto'})},[routePath,activeExpanded]);
 const toggleSection=(section:string)=>setOpenSections(s=>{const next={...s,[section]:!(s[section]??(section===activeSection))};try{localStorage.setItem('usd_sidebar_sections',JSON.stringify(next))}catch{}return next});
 return <div ref={shellRef} className="app-shell" hidden={bootHidden}>
  <aside id="usd-admin-sidebar" ref={sidebar} inert={narrow&&!expanded} className={`sidebar ${expanded?'open':''}`}>
   <div className="sidebar-top">
    <button className="brand-button" onClick={()=>go(venueMode?VENUE_ADMIN_HOME:'/admin')} aria-label="USD">
     <span className="brand-mark small">{logo?<img className="brand-logo-shell" src={logo} alt="USD"/>:<span>USD</span>}</span>
     <span className="brand-title">USD</span>
    </button>
    <button ref={closeButton} className="icon-button mobile-close" onClick={()=>setMobileOpen(false)} aria-label="Закрыть меню"><X size={18}/></button>
   </div>
   <nav ref={navRef} aria-label="Основное меню">{sections.map(section=>{const isOpen=openSections[section]??(section===activeSection);return <div key={section} className="sidebar-section"><button className="sidebar-label sidebar-section-toggle" onClick={()=>toggleSection(section)} aria-expanded={isOpen}><span>{section}</span><ChevronRight size={14} className={isOpen?'section-chevron open':''}/></button>{isOpen&&visibleNav.filter(x=>x.section===section).map(item=>{const Icon=item.icon;const active=routePath===item.path||(item.path!=='/admin'&&routePath.startsWith(item.path+'/'));return <button key={item.path} className={`nav-item ${active?'active':''}`} aria-current={active?'page':undefined} onClick={()=>go(item.path)}><Icon size={17}/><span>{item.label}</span></button>})}</div>})}</nav>
   <div className="sidebar-bottom">
    <div className="user-mini"><span className="avatar">{(user.email||'U').slice(0,1).toUpperCase()}</span><div><strong>{user.customRole?.name??roleName[user.role]}</strong><small>{user.email}</small></div></div>
    <button className="logout-button" onClick={()=>void onLogout()}><LogOut size={15}/>Выйти</button>
   </div>
  </aside>
  {expanded&&<button className="mobile-backdrop" tabIndex={-1} aria-hidden="true" onClick={()=>setMobileOpen(false)}/>}
  <div className="main" inert={expanded}>
   <header className="topbar">
    <button ref={opener} className="icon-button menu-button" onClick={()=>setMobileOpen(true)} aria-label="Меню" aria-expanded={expanded} aria-controls="usd-admin-sidebar"><Menu size={19}/></button>
    <div className="breadcrumb"><strong>USD</strong><span>/</span><span>{visibleNav.find(x=>x.path===routePath)?.label??'Панель управления'}</span></div>
    <div className="topbar-actions">{!venueMode&&user.role==='ADMIN'&&<AdminGlobalSearch key={'search-'+user.id} go={go} path={path}/>} {!venueMode&&user.role==='ADMIN'&&<AdminInboxBell key={user.id} go={go}/>} {!venueMode&&<><button type="button" className="admin-site-switch" onClick={()=>go('/')} title="Вернуться на сайт"><ArrowUpRight size={16}/><span>Вернуться на сайт</span></button><button type="button" className="admin-member-switch" onClick={()=>go('/participant')} title="Личный кабинет участника"><UserRound size={16}/><span>Мой кабинет</span></button></>}<span className="role-pill">{user.customRole?.name??roleName[user.role]}</span><button className="icon-button" onClick={()=>void onLogout()} title="Выйти"><LogOut size={17}/></button></div>
   </header>
   {venueMode&&<div className="venue-admin-banner" role="status"><WifiOff size={18} aria-hidden="true"/><span><strong>USD · ЛОКАЛЬНЫЙ ЭТАП</strong> — регистрация, инспекция и результаты работают через сервер в Wi-Fi. Возврат на Ubuntu — кнопкой «USD — Онлайн» на ноутбуке.</span></div>}
   <main className="content"><PageContent path={path} go={go} user={user}/></main>
  </div>
 </div>;
}

export default AdminShell;
