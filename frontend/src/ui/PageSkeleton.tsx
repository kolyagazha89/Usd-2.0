import './page-skeleton.css';

export type SkeletonLayout='cards'|'results'|'table'|'profile'|'document'|'form'|'dashboard';
type SkeletonProps={layout?:SkeletonLayout;compact?:boolean;label?:string;className?:string;tone?:'light'|'dark'};

function Line({size='long'}:{size?:'short'|'medium'|'long'}){return <span className={'usd-skeleton-bar usd-skeleton-line is-'+size}/>}
function Lines(){return <div className="usd-skeleton-lines"><Line/><Line size="medium"/></div>}
function Rows({count=5}:{count?:number}){return <div className="usd-skeleton-rows">{Array.from({length:count},(_,i)=><div className="usd-skeleton-row" key={i}><span className="usd-skeleton-bar usd-skeleton-avatar"/><Lines/><span className="usd-skeleton-bar usd-skeleton-cell"/></div>)}</div>}
function Tiles({count=3}:{count?:number}){return <div className="usd-skeleton-tiles">{Array.from({length:count},(_,i)=><div className="usd-skeleton-tile" key={i}><Line size="short"/><Line size="medium"/></div>)}</div>}
function Cards({count=3}:{count?:number}){return <div className="usd-skeleton-cards">{Array.from({length:count},(_,i)=><div className="usd-skeleton-card" key={i}><span className="usd-skeleton-bar usd-skeleton-image"/><Lines/><Line size="short"/></div>)}</div>}

/** Decorative placeholders reflect content geometry; real data/error states own their lifetime. */
export function PageSkeleton({layout='table',compact=false,label='Загрузка данных',className='',tone}:SkeletonProps){
 return <div role="status" aria-label={label} data-layout={layout} data-tone={tone} className={['usd-skeleton',compact?'is-compact':'',className].filter(Boolean).join(' ')}>
  <div className="usd-skeleton-content" aria-hidden="true">
   {layout==='cards'&&<Cards count={compact?2:3}/>}
   {layout==='table'&&<>{!compact&&<div className="usd-skeleton-toolbar"><Line/><Line size="short"/></div>}<Rows count={compact?3:6}/></>}
   {layout==='results'&&<>{!compact&&<div className="usd-skeleton-podium">{[2,1,3].map(n=><div key={n} data-place={n}><span className="usd-skeleton-bar usd-skeleton-avatar"/><Line size="medium"/><Line size="short"/></div>)}</div>}<Rows count={compact?3:5}/></>}
   {layout==='profile'&&<><div className="usd-skeleton-profile"><span className="usd-skeleton-bar usd-skeleton-profile-photo"/><Lines/></div><Tiles/><Rows count={compact?2:3}/></>}
   {layout==='document'&&<div className="usd-skeleton-document"><Line size="medium"/>{Array.from({length:compact?4:10},(_,i)=><Line key={i} size={i%4===3?'medium':'long'}/>)}</div>}
   {layout==='form'&&<div className="usd-skeleton-form"><Line size="medium"/>{Array.from({length:compact?2:4},(_,i)=><div key={i}><Line size="short"/><span className="usd-skeleton-bar usd-skeleton-field"/></div>)}<span className="usd-skeleton-bar usd-skeleton-field usd-skeleton-submit"/></div>}
   {layout==='dashboard'&&<><div className="usd-skeleton-dashboard-lead"><div className="usd-skeleton-card"><Lines/><span className="usd-skeleton-bar usd-skeleton-field"/></div><div className="usd-skeleton-card"><div className="usd-skeleton-profile"><span className="usd-skeleton-bar usd-skeleton-avatar"/><Lines/></div><Line size="medium"/></div></div><Tiles/><Rows count={3}/></>}
  </div>
 </div>;
}

export function memberSkeletonLayout(tab:string):SkeletonLayout{
 return tab==='cars'?'cards':tab==='registrations'?'table':tab==='profile'?'form':tab==='team'?'profile':'dashboard';
}

/** Session restoration must not flash the homepage splash or reveal fake interactive controls. */
export function RouteBootSkeleton({path}:{path:string}){
 const route=path.split('?')[0],query=new URLSearchParams(path.split('?')[1]??'');
 const admin=route.startsWith('/admin'),login=route==='/login';
 const layout:SkeletonLayout=login?'form':admin?(route==='/admin'||route==='/admin/'?'dashboard':/(?:\/new|\/edit|\/configurations)(?:\/|$)/.test(route)?'form':'table'):route==='/participant'?memberSkeletonLayout(query.get('tab')??'overview'):/\/registration(?:-success)?$/.test(route)?'profile':'form';
 return <div className={'usd-route-boot'+(admin?' is-admin':login?' is-login':' is-member')} data-tone={admin?'light':'dark'}>
  <div className="usd-route-boot-header" aria-hidden="true"><span className="usd-skeleton-bar usd-skeleton-avatar"/><Line size="medium"/><Line size="short"/></div>
  <div className="usd-route-boot-body">{admin&&<aside aria-hidden="true" className="usd-route-boot-sidebar"><Rows count={8}/></aside>}<main className="usd-route-boot-main"><PageSkeleton layout={layout} tone={admin?'light':'dark'} label="Загрузка страницы"/></main></div>
 </div>;
}
