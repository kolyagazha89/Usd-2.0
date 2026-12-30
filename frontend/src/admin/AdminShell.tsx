import {measurementReviewUiAllowed} from '../central-measurement-review/review-gate';
import {route as measurementReviewRoute} from '../central-measurement-review/review-model';
import {intakeUiAllowed} from '../national-intake/intake-gate';
import {route as intakeRoute} from '../national-intake/intake-model';
import {reviewUiAllowed} from '../partner-proposal-review/review-gate';
import {route as reviewRoute} from '../partner-proposal-review/review-model';
import {canEditCountryTariffs} from './country-tariff-model';
import {adminVehicleTeamRouteDenial} from '../navigation/accountAccess';
import './competition-upgrade.css';
import AdminGlobalSearch from './AdminGlobalSearch';
import {wikiAdminPath,wikiAdminTab} from './wiki-admin-route';
import {AdminInboxBell,AdminInboxCount,inboxSectionCount,useAdminInboxSummary,type AdminInboxSummary} from './AdminInbox';
import {VENUE_ADMIN_HOME,venueAdminMenuAllowed} from './venue-admin-mode';
import {bindAdminDrawerSwipe} from '../navigation/admin-drawer-swipe';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AlertTriangle,BarChart3,Bell,CalendarDays,CarFront,ChevronRight,ChevronsUpDown,Check,BookOpen,ClipboardCheck,Database,FileClock,FileInput,Flag, Gauge,History,Layers,LayoutDashboard,LockKeyhole,LogOut,Mail,Menu,Package,Settings2,ShieldAlert,Trophy,UserRound,Users,X,ArrowUpRight,FileText,WifiOff} from 'lucide-react';
import {apiGet,type Role,type User} from '../api';
import {accountLogoError, useAccountLogo} from '../account-logo';

const workspaces = [
 {id:'desk',label:'Рабочий стол',icon:LayoutDashboard},
 {id:'events',label:'Соревнования и судейство',icon:Flag},
 {id:'people',label:'Участники и автомобили',icon:Users},
 {id:'content',label:'Контент и студии',icon:BookOpen},
 {id:'knowledge',label:'База знаний',icon:FileText},
 {id:'market',label:'USD Market',icon:Package},
 {id:'analytics',label:'Аналитика и отчёты',icon:BarChart3},
 {id:'system',label:'Система и настройки',icon:Settings2},
] as const;
const venueWorkspace = {id:'venue',label:'Локальный этап',icon:WifiOff} as const;
type Workspace = (typeof workspaces)[number] | typeof venueWorkspace;

const nav = [
 {workspace:'desk',label:'Панель управления',path:'/admin',icon:LayoutDashboard,roles:['ADMIN']},
 {workspace:'desk',label:'Уведомления',path:'/admin/inbox',icon:Bell,roles:['ADMIN']},
 {workspace:'events',label:'День соревнований',path:'/admin/event-day',icon:ClipboardCheck,roles:['ADMIN']},
 {workspace:'events',label:'Этапы',path:'/admin/stages',icon:Flag,roles:['ADMIN']},
 {workspace:'events',label:'Регистрации',path:'/admin/registrations',icon:ClipboardCheck,roles:['ADMIN']},
 {workspace:'events',label:'Инспекции',path:'/admin/inspections',icon:ShieldAlert,roles:['ADMIN']},
 {workspace:'events',label:'Черновые замеры',path:measurementReviewRoute,icon:Gauge,roles:['ADMIN']},
 {workspace:'events',label:'Результаты',path:'/admin/results',icon:Trophy,roles:['ADMIN']},
 {workspace:'events',label:'Сезоны',path:'/admin/seasons',icon:CalendarDays,roles:['ADMIN']},
 {workspace:'events',label:'Проверка региональной регистрации',path:intakeRoute,icon:ClipboardCheck,roles:['ADMIN']},
 {workspace:'events',label:'Предложения партнёров',path:reviewRoute,icon:ClipboardCheck,roles:['ADMIN']},
 {workspace:'events',label:'Страны и тарифы участия',path:'/admin/country-tariffs',icon:Flag,roles:['ADMIN']},
 {workspace:'events',label:'Классы',path:'/admin/classes',icon:Gauge,roles:['ADMIN']},
 {workspace:'events',label:'Дисквалификации',path:'/admin/disqualifications',icon:AlertTriangle,roles:['ADMIN']},
 {workspace:'events',label:'Офлайн-сервер',path:'/admin/venue-server',icon:WifiOff,roles:['ADMIN']},
 {workspace:'people',label:'Участники',path:'/admin/participants',icon:Users,roles:['ADMIN']},
 {workspace:'people',label:'Команды',path:'/admin/teams',icon:Users,roles:['ADMIN']},
 {workspace:'people',label:'Автомобили',path:'/admin/cars',icon:CarFront,roles:['ADMIN']},
 {workspace:'people',label:'Привязка профилей',path:'/admin/profile-links',icon:UserRound,roles:['ADMIN']},
 {workspace:'people',label:'Спортивные достижения',path:'/admin/external-achievements',icon:Trophy,roles:['ADMIN']},
 {workspace:'people',label:'Объединение автомобилей',path:'/admin/car-merges',icon:CarFront,roles:['ADMIN']},
 {workspace:'people',label:'Справочник автомобилей',path:'/admin/vehicle-catalog',icon:CarFront,roles:['ADMIN']},
 {workspace:'people',label:'Комплектующие и запросы',path:'/admin/components',icon:Package,roles:['ADMIN']},
 {workspace:'people',label:'Виброизоляция',path:'/admin/vibration',icon:Layers,roles:['ADMIN']},
 {workspace:'content',label:'Новости',path:'/admin/news',icon:Bell,roles:['ADMIN']},
 {workspace:'content',label:'Бортжурнал',path:'/admin/garage-journal',icon:FileText,roles:['ADMIN']},
 {workspace:'content',label:'Студии автозвука',path:'/admin/partners?section=usd-pro',icon:Users,roles:['ADMIN']},
 {workspace:'content',label:'Партнёры',path:'/admin/partners',icon:Users,roles:['ADMIN']},
 {workspace:'content',label:'Регламент и правила',path:'/admin/rules',icon:FileClock,roles:['ADMIN']},
 {workspace:'content',label:'Юридические документы',path:'/admin/legal-documents',icon:FileClock,roles:['ADMIN']},
 {workspace:'content',label:'Медиатека',path:'/admin/media',icon:Layers,roles:['ADMIN']},
 {workspace:'knowledge',label:'Статьи редакции',path:wikiAdminPath(),icon:BookOpen,roles:['ADMIN']},
 {workspace:'knowledge',label:'Заявки и редакция',path:wikiAdminPath('moderation'),icon:ClipboardCheck,roles:['ADMIN']},
 {workspace:'knowledge',label:'Форум',path:wikiAdminPath('forum'),icon:FileText,roles:['ADMIN']},
 {workspace:'market',label:'USD Market',path:'/admin/market',icon:Package,roles:['ADMIN']},
 {workspace:'analytics',label:'Статистика',path:'/admin/statistics',icon:BarChart3,roles:['ADMIN']},
 {workspace:'analytics',label:'Отчёты по этапам',path:'/admin/stage-report',icon:FileText,roles:['ADMIN']},
 {workspace:'analytics',label:'Отчёт по сезону',path:'/admin/season-report',icon:BarChart3,roles:['ADMIN']},
 {workspace:'analytics',label:'Рекорды',path:'/admin/records',icon:Trophy,roles:['ADMIN']},
 {workspace:'analytics',label:'История результатов',path:'/admin/historical-results',icon:History,roles:['ADMIN']},
 {workspace:'system',label:'Настройки сайта',path:'/admin/site-settings',icon:Settings2,roles:['ADMIN']},
 {workspace:'system',label:'Состояние системы',path:'/admin/system-health',icon:Gauge,roles:['ADMIN']},
 {workspace:'system',label:'Пользователи и доступы',path:'/admin/users',icon:UserRound,roles:['ADMIN']},
 {workspace:'system',label:'Роли и права',path:'/admin/roles',icon:LockKeyhole,roles:['ADMIN']},
 {workspace:'system',label:'Push-уведомления',path:'/admin/notifications',icon:Bell,roles:['ADMIN']},
 {workspace:'system',label:'Шаблоны писем',path:'/admin/email-templates',icon:Mail,roles:['ADMIN']},
 {workspace:'system',label:'Тестирование писем',path:'/admin/email-testing',icon:Mail,roles:['ADMIN']},
 {workspace:'system',label:'Импорт',path:'/admin/import',icon:FileInput,roles:['ADMIN']},
 {workspace:'system',label:'Контроль данных',path:'/admin/data-quality',icon:Database,roles:['ADMIN']},
 {workspace:'system',label:'Аудит действий',path:'/admin/audit',icon:FileClock,roles:['ADMIN']},
] as const;
type NavItem = (typeof nav)[number];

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
 if(path.startsWith('/admin/statistics')||path.startsWith('/admin/stage-report')||path.startsWith('/admin/season-report'))return 'statistics';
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


function currentNavItem(items:readonly NavItem[],path:string):NavItem|undefined{
 const knowledge=wikiAdminTab(path);if(knowledge)return items.find(item=>item.path===wikiAdminPath(knowledge));
 const [rawPath,search='']=path.split('#',1)[0].split('?');
 const pathname=rawPath.replace(/\/$/,'')||'/';
 const query=new URLSearchParams(search);
 // Match the dedicated studio entry before the generic partner route.
 return items.find(item=>{
  const [base,params]=item.path.split('?');
  return params&&pathname===base&&[...new URLSearchParams(params)].every(([k,v])=>query.get(k)===v);
 })??items.find(item=>pathname===item.path||
  (item.path!=='/admin'&&pathname.startsWith(item.path+'/')));
}

type NavView=Workspace['id']|'index'|'route';

function WorkspaceNav({items,spaces,current,activeItem,path,drawerOpen,onNavigate,summary}:{
 items:readonly NavItem[];spaces:readonly Workspace[];current:Workspace|undefined;
 activeItem:NavItem|undefined;path:string;drawerOpen:boolean;onNavigate:(path:string)=>void;summary?:AdminInboxSummary;
}){
 // Discard a transient menu choice on Back, a deep link or a newly opened drawer.
 // Do not key by URL: replacing all buttons loses keyboard focus on navigation.
 const scope=JSON.stringify([path,drawerOpen]);
 const initial:NavView=drawerOpen&&(!current||activeItem?.path==='/admin')?'index':'route';
 const [choice,setChoice]=useState<{scope:string;view:NavView}>({scope,view:initial});
 if(choice.scope!==scope)setChoice({scope,view:initial});
 const view=choice.scope===scope?choice.view:initial;
 const index=spaces.length>1&&view==='index';
 const selectedWorkspace=spaces.find(item=>item.id===view)??current??spaces[0];
 const navRef=useRef<HTMLElement>(null);
 const interacted=useRef(false);
 const [focusAfterGo,setFocusAfterGo]=useState<string|null>(null);
 useLayoutEffect(()=>{
  // The ordinary router is synchronous. Consume the single-hop intent in the
  // same commit, even if its unsaved-change guard declined to leave the page.
  const transfer=focusAfterGo!==null&&focusAfterGo===path&&!drawerOpen;
  if(focusAfterGo!==null)setFocusAfterGo(null);
  const pane=navRef.current;if(!pane)return;
  const target=index?pane.querySelector<HTMLButtonElement>('[data-current-workspace="true"]')??pane.querySelector<HTMLButtonElement>('.workspace-option'):
   pane.querySelector<HTMLButtonElement>('.nav-item[aria-current="page"]')??pane.querySelector<HTMLButtonElement>('.nav-item');
  if(!target)return;
  if(interacted.current||transfer){interacted.current=false;target.focus({preventScroll:true});}
  // Keep the focused/current row visible on a short laptop or phone without
  // scrollIntoView moving the document and its unfinished form.
  const row=target.getBoundingClientRect(),box=pane.getBoundingClientRect();
  if(row.bottom>box.bottom)pane.scrollTop+=row.bottom-box.bottom+4;
  else if(row.top<box.top)pane.scrollTop-=box.top-row.top+4;
 },[view,index,scope,activeItem,focusAfterGo,path,drawerOpen]);
 if(!selectedWorkspace)return <nav aria-label="Основное меню"/>;
 const select=(view:NavView)=>{interacted.current=true;setChoice({scope,view});};
 const browse=()=>select('index');
 const openWorkspace=(space:Workspace)=>{
  // A one-destination workspace, notably Market with its own tabs, has no
  // second choice to make. Go via the same router/leave guards as any link.
  const entries=space.id==='venue'?items:items.filter(i=>i.workspace===space.id);
  if(entries.length===1){
   if(entries[0]!==activeItem){
    if(!drawerOpen&&navRef.current?.contains(document.activeElement))setFocusAfterGo(entries[0].path);
    onNavigate(entries[0].path);return;
   }
   if(drawerOpen){onNavigate(path);return;} // keep the current Market tab
  }
  select(space.id);
 };
 const selectedItems=selectedWorkspace.id==='venue'?items:items.filter(i=>i.workspace===selectedWorkspace.id);
 const workspaceCount=(id:Workspace['id'])=>id==='desk'?summary?.unread??0:items.filter(item=>item.workspace===id).reduce((sum,item)=>sum+inboxSectionCount(summary,item.path),0);
 const unreadDescription=(count:number)=>count?count+' непросмотренных уведомлений':undefined;
 const selectedCount=workspaceCount(selectedWorkspace.id);
 return <nav ref={navRef} aria-label="Основное меню" onKeyDown={event=>{
  if(!drawerOpen&&index&&event.key==='Escape'){event.preventDefault();event.stopPropagation();select(current?.id??selectedWorkspace.id);}
 }}>
  {index?<div className="sidebar-section workspace-index">
   <h2 className="workspace-caption">Направления USD</h2>
   {spaces.map(space=>{
    const Icon=space.icon,count=workspaceCount(space.id);
    return <button type="button" className="workspace-option" key={space.id} aria-label={space.label} aria-description={[space.id===current?.id?'Текущее направление':null,unreadDescription(count)].filter(Boolean).join('. ')||undefined} data-current-workspace={space.id===current?.id} onClick={()=>openWorkspace(space)}>
     <Icon size={17} aria-hidden="true"/><span className="workspace-option-label"><span>{space.label}</span><AdminInboxCount value={count}/></span>{space.id===current?.id?<Check size={15} aria-hidden="true"/>:<ChevronRight size={14} aria-hidden="true"/>}
    </button>;
   })}
  </div>:<div className="sidebar-section workspace-detail">
   {spaces.length>1?<button type="button" className="workspace-switch" aria-label={'Сменить направление: '+selectedWorkspace.label} aria-description={unreadDescription(selectedCount)} onClick={browse}>
    <span><small>Направление</small><strong className="workspace-option-label"><span>{selectedWorkspace.label}</span><AdminInboxCount value={selectedCount}/></strong></span><ChevronsUpDown size={16} aria-hidden="true"/>
   </button>:<h2 className="workspace-title">{selectedWorkspace.label}</h2>}
   <div className="workspace-links">{selectedItems.map(item=>{
    const Icon=item.icon,active=item===activeItem,count=inboxSectionCount(summary,item.path);
    return <button type="button" key={item.path} className={`nav-item ${active?'active':''}`} aria-current={active?'page':undefined} aria-description={unreadDescription(count)} onClick={()=>onNavigate(active&&item.path==='/admin/market'?path:item.path)}>
     <Icon size={17} aria-hidden="true"/><span>{item.label}</span><AdminInboxCount value={count}/>
    </button>;
   })}</div>
  </div>}
 </nav>;
}

export function AdminShell({user,path,go,mobileOpen,setMobileOpen,onLogout,PageContent,roleName,bootHidden}:{user:User;bootHidden?:boolean;path:string;go:(p:string)=>void;mobileOpen:boolean;setMobileOpen:(v:boolean)=>void;onLogout:()=>Promise<void>;PageContent:React.ComponentType<any>;roleName:Record<Role,string>}){
 const routePath=path.split('?')[0];
 const venueMode=(window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true;
 const inbox=useAdminInboxSummary(!venueMode&&user.role==='ADMIN'&&!bootHidden?user.id:null);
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

 const [logo]=useAccountLogo();
 const [marketPilot,setMarketPilot]=useState(false);
 useEffect(()=>{
  if(venueMode||user.role!=='ADMIN')return;
  let live=true;
  apiGet<{enabled:boolean;stockOperations?:boolean}>('/market/status').then(info=>{if(live)setMarketPilot(info.enabled===true||info.stockOperations===true)}).catch(()=>{});
  return()=>{live=false};
 },[venueMode,user.role]);
 const visibleNav=nav.filter(item=>{
  if(!venueAdminMenuAllowed(item.path,venueMode))return false;
  if(item.workspace==='knowledge'&&user.role!=='ADMIN')return false;
  if(item.path===measurementReviewRoute&&!measurementReviewUiAllowed(user,venueMode))return false;
  if(item.path===intakeRoute&&!intakeUiAllowed(user,venueMode))return false;
  if(item.path===reviewRoute&&!reviewUiAllowed(user,venueMode))return false;
  if(item.path==='/admin/country-tariffs'&&!canEditCountryTariffs(user,venueMode))return false;
  if(item.path==='/admin/market'&&(user.role!=='ADMIN'||(!marketPilot&&routePath!=='/admin/market')))return false;
  if(user.role==='ADMIN')return true;
  if(user.customRoleId){
   if(adminVehicleTeamRouteDenial(user,item.path))return false;
   const module=navPermissionModule(item.path);
   const actions=module?user.customRole?.permissions?.[module]:undefined;
   return Array.isArray(actions)&&(actions.includes('view')||actions.includes('*'));
  }
  return item.roles.some(role=>role===user.role);
 });
 const activeItem=currentNavItem(visibleNav,path);
 const spaces=venueMode?(visibleNav.length?[venueWorkspace]:[]):workspaces.filter(space=>visibleNav.some(i=>i.workspace===space.id));
 const current=venueMode?spaces[0]:spaces.find(space=>space.id===activeItem?.workspace);
 const crumb=activeItem?.label??(venueMode&&routePath.startsWith('/admin/stages/')?'Этап':'Администрирование');
 const navigate=(target:string)=>{
  // Let the ordinary router handle navigation, including its leave guards.
  if(path===target){if(expanded)setMobileOpen(false);return;}
  go(target);
 };
 return <div ref={shellRef} className="app-shell" hidden={bootHidden}>
  <aside id="usd-admin-sidebar" ref={sidebar} inert={narrow&&!expanded} className={`sidebar ${expanded?'open':''}`}>
   <div className="sidebar-top">
    <button className="brand-button" onClick={()=>go(venueMode?VENUE_ADMIN_HOME:'/admin')} aria-label="USD">
     <span className="brand-mark small"><img key={logo} className="brand-logo-shell" src={logo} alt="USD" referrerPolicy="no-referrer" onError={accountLogoError}/></span>
     <span className="brand-title">USD</span>
    </button>
    <button ref={closeButton} className="icon-button mobile-close" onClick={()=>setMobileOpen(false)} aria-label="Закрыть меню"><X size={18}/></button>
   </div>
   <WorkspaceNav key={JSON.stringify([user.id,user.customRoleId,venueMode])} items={visibleNav} spaces={spaces} current={current}
    path={path} activeItem={activeItem} drawerOpen={expanded} onNavigate={navigate} summary={inbox.summary}/>
   <div className="sidebar-bottom">
    <div className="user-mini"><span className="avatar">{(user.email||'U').slice(0,1).toUpperCase()}</span><div><strong>{user.customRole?.name??roleName[user.role]}</strong><small>{user.email}</small></div></div>
    <button className="logout-button" onClick={()=>void onLogout()}><LogOut size={15}/>Выйти</button>
   </div>
  </aside>
  {expanded&&<button className="mobile-backdrop" tabIndex={-1} aria-hidden="true" onClick={()=>setMobileOpen(false)}/>}
  <div className="main" inert={expanded}>
   <header className="topbar">
    <button ref={opener} className="icon-button menu-button" onClick={()=>setMobileOpen(true)} aria-label="Меню" aria-expanded={expanded} aria-controls="usd-admin-sidebar"><Menu size={19}/></button>
    <div className="breadcrumb workspace-crumb" aria-label="Текущий раздел">
     {current&&current.label!==crumb&&<><span>{current.label}</span><ChevronRight size={12} aria-hidden="true"/></>}<strong>{crumb}</strong>
    </div>
    <div className="topbar-actions">{!venueMode&&user.role==='ADMIN'&&<AdminGlobalSearch key={'search-'+user.id} go={go} path={path}/>} {!venueMode&&user.role==='ADMIN'&&<AdminInboxBell go={go} summary={inbox.summary} failed={inbox.failed}/>} {!venueMode&&<><button type="button" className="admin-site-switch" onClick={()=>go('/')} title="Вернуться на сайт" aria-label="Вернуться на сайт"><ArrowUpRight size={16}/><span>Вернуться на сайт</span></button><button type="button" className="admin-member-switch" onClick={()=>go('/participant')} title="Личный кабинет участника" aria-label="Мой кабинет"><UserRound size={16}/><span>Мой кабинет</span></button></>}<span className="role-pill" title={user.customRole?.name??roleName[user.role]}>{user.customRole?.name??roleName[user.role]}</span><button className="icon-button" onClick={()=>void onLogout()} title="Выйти"><LogOut size={17}/></button></div>
   </header>
   {venueMode&&<div className="venue-admin-banner" role="status"><WifiOff size={18} aria-hidden="true"/><span><strong>USD · ЛОКАЛЬНЫЙ ЭТАП</strong> — регистрация, инспекция и результаты работают через сервер в Wi-Fi. Возврат на Ubuntu — кнопкой «USD — Онлайн» на ноутбуке.</span></div>}
   <main className="content"><PageContent path={path} go={go} user={user}/></main>
  </div>
 </div>;
}

export default AdminShell;
