import type {ReactNode} from 'react';
import './page-skeleton.css';
import {journalWriterRoute} from '../garage-journal/journal-writer-route';

export type SkeletonLayout='cards'|'results'|'table'|'profile'|'document'|'form'|'dashboard'|'member-registrations'|'member-garage'|'member-team'|'member-personal'|'member-consents'|'member-security'|'member-sessions'|'member-notifications'|'member-car'|'configuration-list'|'configuration-history'|'calendar'|'scoreboard'|'records'|'stage-detail'|'athlete-catalog'|'athlete-profile'|'team-catalog'|'team-profile'|'news-detail'|'event-results'|'member-pass'|'registration-detail';
type SkeletonProps={layout?:SkeletonLayout;compact?:boolean;label?:string;className?:string;tone?:'light'|'dark'};

function Line({size='long'}:{size?:'short'|'medium'|'long'}){return <span className={'usd-skeleton-bar usd-skeleton-line is-'+size}/>}
function Lines(){return <div className="usd-skeleton-lines"><Line/><Line size="medium"/></div>}
function Rows({count=5}:{count?:number}){return <div className="usd-skeleton-rows">{Array.from({length:count},(_,i)=><div className="usd-skeleton-row" key={i}><span className="usd-skeleton-bar usd-skeleton-avatar"/><Lines/><span className="usd-skeleton-bar usd-skeleton-cell"/></div>)}</div>}
function Tiles({count=3}:{count?:number}){return <div className="usd-skeleton-tiles">{Array.from({length:count},(_,i)=><div className="usd-skeleton-tile" key={i}><Line size="short"/><Line size="medium"/></div>)}</div>}
function Cards({count=3}:{count?:number}){return <div className="usd-skeleton-cards">{Array.from({length:count},(_,i)=><div className="usd-skeleton-card" key={i}><span className="usd-skeleton-bar usd-skeleton-image"/><Lines/><Line size="short"/></div>)}</div>}

function Block({kind=''}:{kind?:string}){return <span className={'usd-skeleton-bar '+kind}/>}
function Field(){return <div className="usd-sk-field"><Line size="short"/><Block kind="usd-skeleton-field"/></div>}
function Actions({count=2}:{count?:number}){return <div className="usd-sk-actions">{Array.from({length:count},(_,i)=><Block key={i} kind="usd-skeleton-field"/>)}</div>}
function Metrics({count=3}:{count?:number}){return <div className="usd-sk-metrics" data-count={count}>{Array.from({length:count},(_,i)=><div key={i}><Block kind="usd-sk-number"/><Line size="medium"/></div>)}</div>}
function RegistrationCards({boot=false}:{boot?:boolean}){
 return <section className={boot?'boot-reg':'participant-section member-registration-section'}>
  <div className={boot?'boot-reg-controls':'usd-discovery-controls member-registration-controls'}>
   <div className={boot?'boot-reg-filters':'usd-discovery-filters member-registration-filters'} data-skeleton-section="filters">{Array.from({length:4},(_,i)=><Block key={i} kind="usd-skeleton-field"/>)}</div>
   <div className={boot?'boot-reg-search':'usd-discovery-search'}><Field/></div><Line size="short"/>
  </div>
  <div className={boot?'boot-reg-list':'participant-registration-list'} data-skeleton-section="cards">{[0,1].map(i=><article key={i}><Line size="medium"/>
   <div className={boot?'usd-sk-stack':'participant-registration-main'}><Block kind="usd-sk-heading"/><Line/>
    <div className={boot?'':'participant-registration-number-groups'}><section className={boot?'usd-sk-panel usd-sk-stack':'participant-registration-number-group'}><Line size="short"/><Lines/></section></div>
    <Actions count={3}/>
   </div>
  </article>)}</div>
 </section>;
}
function Garage(){return <><section className="participant-section"><div className="participant-section-head usd-sk-section-head"><Lines/><Block kind="usd-skeleton-field"/></div><div className="participant-car-grid">{[0,1].map(i=><article key={i} className="participant-car-card"><div className="participant-car-icon"><Block kind="usd-sk-fill"/></div><div className="participant-car-details"><Block kind="usd-sk-heading"/><Lines/></div><div className="participant-car-actions"><Actions count={3}/></div><div className="member-car-sport"><Metrics/><Block kind="usd-skeleton-field"/></div></article>)}</div></section><div className="usd-sk-panel"><Line size="medium"/></div></>}
function Dashboard(){return <div className="member-home"><div className="member-home-lead"><article className="member-race-card usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-heading"/><Lines/><Block kind="usd-sk-para"/><Actions count={1}/></article><article className="member-pass-card usd-sk-stack"><Line size="medium"/><div className="usd-sk-identity"><Block kind="usd-skeleton-avatar"/><Lines/></div><Metrics/><Actions count={2}/></article></div><section className="member-readiness usd-sk-stack"><Block kind="usd-sk-heading"/><Rows count={4}/></section><section className="usd-sk-stack"><Block kind="usd-sk-heading"/><Line/><div className="usd-sk-panel"><Metrics count={4}/></div><div className="usd-sk-panel usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-chart"/></div></section><div className="member-home-secondary"><section className="member-garage-panel usd-sk-stack"><Lines/><Block kind="usd-skeleton-image"/><Metrics/><Actions count={1}/></section><section className="member-results-panel usd-sk-stack"><Lines/><Rows count={3}/></section></div></div>}
function Personal({layout}:{layout:SkeletonLayout}){const fields=layout==='member-personal'?6:layout==='member-security'?4:layout==='member-sessions'?0:2;return <section className="participant-section usd-sk-stack"><Block kind="usd-sk-heading"/>{layout==='member-personal'&&<div className="member-profile-summary"><Lines/><Line size="short"/></div>}{fields>0&&<div className="participant-form-grid">{Array.from({length:fields},(_,i)=><Field key={i}/>)}</div>}{layout==='member-personal'&&<div className="usd-sk-identity"><Block kind="usd-skeleton-profile-photo"/><Lines/></div>}{layout==='member-sessions'?<Rows count={3}/>:<><Line size="medium"/><Actions count={1}/></>}</section>}
function ConfigurationList({inside=false}:{inside?:boolean}){return <div className="configurations-page usd-sk-stack">{!inside&&<><Block kind="usd-sk-heading"/><Line/><div className="usd-sk-panel usd-sk-identity"><Block kind="usd-skeleton-avatar"/><Lines/></div></>}<div className="config-list">{[0,1].map(i=><article className="config-card" key={i}><div className="config-card-main"><Block kind="usd-sk-version"/><Lines/></div><Actions count={3}/></article>)}</div><Block kind="usd-skeleton-field"/></div>}
function ConfigurationHistory(){return <div className="configuration-details-page usd-sk-stack"><header className="configuration-subpage-header usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-heading"/><Line/></header><div className="config-details usd-sk-stack"><div className="usd-sk-panel usd-sk-identity"><Block kind="usd-sk-version"/><Lines/></div><section className="member-config-timeline usd-sk-stack"><Block kind="usd-sk-heading"/><Lines/><Rows count={3}/></section><div className="usd-sk-panel"><Rows count={2}/></div></div></div>}
function Calendar(){return <div className="public-stage-grid">{[0,1,2,3].map(i=><article className="public-stage-card usd-stage-card-approved" key={i}><div className="usd-stage-poster"><Block kind="usd-sk-poster"/></div><div className="usd-stage-card-copy"><div className="public-stage-card-top"><Line size="medium"/><Line size="short"/></div><div className="usd-stage-card-info usd-sk-stack"><Block kind="usd-sk-heading"/><Lines/></div><div className="public-stage-actions"><Actions count={2}/></div></div></article>)}</div>}
function Podium(){return <div className="usd-skeleton-podium">{[2,1,3].map(n=><div key={n} data-place={n}><Block kind="usd-skeleton-avatar"/><Line size="medium"/><Line size="short"/></div>)}</div>}
function Scoreboard(){return <section className="usd-scoreboard"><header className="score-stage-hero"><div className="usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-heading"/><Line/><Actions/></div><div className="usd-sk-panel"><Metrics/></div></header><div className="score-filters usd-sk-stack"><div className="usd-sk-filter-grid"><Block kind="usd-skeleton-field"/><Block kind="usd-skeleton-field"/><Block kind="usd-skeleton-field"/></div><div className="score-filter-row"><Field/><Field/></div><Line size="short"/></div><section className="score-class usd-sk-stack"><Block kind="usd-sk-heading"/><Podium/><Line size="medium"/><Rows count={3}/></section></section>}
function StageDetail(){return <section className="public-stage-detail passport-event"><div className="public-stage-detail-copy passport-shell"><Line size="short"/><article className="passport-hero passport-event-hero usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-heading"/><Lines/><Metrics/><Actions count={2}/></article><div className="passport-panel usd-sk-stack"><Line size="medium"/><Lines/></div></div><aside className="public-stage-detail-poster"><Block kind="usd-sk-poster"/></aside></section>}
function AthleteCatalog(){return <div className="ath-shell"><div className="ath-grid">{[0,1,2].map(i=><article className="ath-card" key={i}><Block kind="usd-skeleton-image"/><div className="ath-card-body"><Block kind="usd-skeleton-avatar"/><Lines/></div><div className="ath-card-foot"><Line/></div></article>)}</div></div>}
function AthleteProfile(){return <div className="ath-shell"><section className="ath-profile"><div className="ath-profile-cover"><Block kind="usd-sk-fill"/></div><div className="ath-profile-info"><Block kind="usd-skeleton-profile-photo"/><Lines/></div><div className="ath-profile-metrics"><Metrics count={4}/></div></section><div className="ath-tabs">{[0,1,2,3].map(i=><Block key={i} kind="usd-skeleton-field"/>)}</div><div className="ath-panel usd-sk-stack"><Line size="medium"/><Metrics/></div></div>}
function Team({catalog=false}:{catalog?:boolean}){return <div className="usd-sk-stack">{catalog&&<Actions/>}<div className="passport-hero passport-team-hero usd-sk-panel usd-sk-identity"><Block kind="usd-sk-version"/><Lines/></div>{catalog?<Cards/>:<Rows count={3}/>}</div>}

/** Decorative placeholders reflect content geometry; real data/error states own their lifetime. */
export function PageSkeleton({layout='table',compact=false,label='Загрузка данных',className='',tone}:SkeletonProps){
 return <div role="status" aria-label={label} data-layout={layout} data-tone={tone} className={['usd-skeleton',compact?'is-compact':'',className].filter(Boolean).join(' ')}>
  <span className="usd-sk-status-text">{label}</span><div className="usd-skeleton-content" aria-hidden="true">
   {layout==='cards'&&<Cards count={compact?2:3}/>}
   {layout==='table'&&<>{!compact&&<div className="usd-skeleton-toolbar"><Line/><Line size="short"/></div>}<Rows count={compact?3:6}/></>}
   {layout==='results'&&<>{!compact&&<div className="usd-skeleton-podium">{[2,1,3].map(n=><div key={n} data-place={n}><span className="usd-skeleton-bar usd-skeleton-avatar"/><Line size="medium"/><Line size="short"/></div>)}</div>}<Rows count={compact?3:5}/></>}
   {layout==='profile'&&<><div className="usd-skeleton-profile"><span className="usd-skeleton-bar usd-skeleton-profile-photo"/><Lines/></div><Tiles/><Rows count={compact?2:3}/></>}
   {layout==='document'&&<div className="usd-skeleton-document"><Line size="medium"/>{Array.from({length:compact?4:10},(_,i)=><Line key={i} size={i%4===3?'medium':'long'}/>)}</div>}
   {layout==='form'&&<div className="usd-skeleton-form"><Line size="medium"/>{Array.from({length:compact?2:4},(_,i)=><div key={i}><Line size="short"/><span className="usd-skeleton-bar usd-skeleton-field"/></div>)}<span className="usd-skeleton-bar usd-skeleton-field usd-skeleton-submit"/></div>}
   {layout==='dashboard'&&<Dashboard/>}
   {layout==='member-registrations'&&<RegistrationCards/>}
   {layout==='member-garage'&&<Garage/>}
   {layout==='member-pass'&&<section className="usd-registration-success"><div className="usd-pass-hero usd-sk-identity"><Block kind="usd-skeleton-avatar"/><Lines/></div><div className="usd-pass-layout"><article className="usd-pass-card usd-sk-stack"><Block kind="usd-sk-heading"/><Lines/><Metrics/><Rows count={2}/></article><aside className="usd-pass-qr-card usd-sk-stack"><Line/><Block kind="usd-sk-qr"/><Actions count={4}/></aside></div></section>}
   {layout==='registration-detail'&&<div className="usd-sk-stack"><Line size="short"/><Block kind="usd-sk-heading"/><Line/><section className="participant-section participant-registration-detail-card usd-sk-stack"><div className="participant-registration-detail-heading usd-sk-identity"><Lines/><Block kind="usd-sk-version"/></div><div className="participant-registration-detail-grid">{[0,1,2,3,4,5].map(i=><Lines key={i}/>)}</div><div className="participant-registration-number-group"><Lines/></div><Actions count={2}/></section></div>}
   {layout==='member-team'&&<div className="usd-sk-stack"><Lines/><Field/><Actions count={1}/></div>}
   {(['member-personal','member-consents','member-security','member-sessions','member-notifications'] as SkeletonLayout[]).includes(layout)&&<Personal layout={layout}/>}
   {layout==='member-car'&&<div className="participant-car-detail-layout"><section className="participant-section usd-sk-stack"><Block kind="usd-skeleton-image"/><Line/><Actions count={1}/></section><Personal layout="member-personal"/></div>}
   {layout==='configuration-list'&&<ConfigurationList inside={compact}/>}
   {layout==='configuration-history'&&<ConfigurationHistory/>}
   {layout==='calendar'&&<Calendar/>}
   {layout==='scoreboard'&&<Scoreboard/>}
   {layout==='records'&&<div className="usd-sk-stack"><div className="p-measurement-filters usd-measurement-filter-bar"><Field/><Actions count={1}/></div><Line size="short"/><div className="public-record-grid">{[0,1,2,3].map(i=><article key={i} className="public-record-card usd-sk-stack"><Line size="medium"/><Block kind="usd-sk-number"/><Line/><div className="public-record-divider"/><div className="public-record-person-row"><Block kind="usd-skeleton-avatar"/><Line/></div><Lines/></article>)}</div></div>}
   {layout==='stage-detail'&&<StageDetail/>}
   {layout==='athlete-catalog'&&<AthleteCatalog/>}
   {layout==='athlete-profile'&&<AthleteProfile/>}
   {layout==='team-catalog'&&<Team catalog/>}
   {layout==='team-profile'&&<Team/>}
   {layout==='news-detail'&&<article className="p-article usd-sk-stack"><Line size="short"/><Block kind="usd-sk-heading"/><Lines/><Block kind="usd-skeleton-image"/><Lines/></article>}
   {layout==='event-results'&&<div className="usd-sk-stack"><Metrics/><div className="passport-panel usd-sk-stack"><Line size="medium"/><Rows count={3}/></div></div>}
  </div>
 </div>;
}

export function memberSkeletonLayout(tab:string,section='personal'):SkeletonLayout{
 if(tab==='profile')return section==='consents'?'member-consents':section==='security'?'member-security':section==='sessions'?'member-sessions':section==='notifications'?'member-notifications':'member-personal';
 return tab==='cars'?'member-garage':tab==='registrations'?'member-registrations':tab==='team'?'member-team':'dashboard';
}

// Use only boot-safe components here: portal CSS loads with the delayed
// bundle and must not repaint the placeholder or change its dimensions.
function MemberBootContent({layout}:{layout:SkeletonLayout}){
 let content;
 if(layout==='dashboard'){
  content=<div className="usd-sk-stack">
   <div className="usd-skeleton-dashboard-lead">{[0,1].map(i=><div className="usd-sk-panel usd-sk-stack" key={i}>
    <Line size="short"/><Block kind="usd-sk-heading"/><Lines/>{i===1?<Metrics/>:<Block kind="usd-sk-para"/>}<Actions count={1}/>
   </div>)}</div>
   <div className="usd-sk-panel usd-sk-stack"><Block kind="usd-sk-heading"/><Rows count={4}/></div>
  </div>;
 }else if(layout==='member-garage'||layout==='member-car'){
  content=<div className="usd-sk-stack"><Actions count={1}/><Cards count={2}/></div>;
 }else if(layout==='member-registrations'){
  content=<RegistrationCards boot/>;
 }else if(layout==='member-pass'||layout==='registration-detail'||layout==='configuration-list'){
  content=<div className="usd-sk-stack"><Actions/><Rows count={4}/></div>;
 }else if(layout==='member-sessions'||layout==='member-team'){
  content=<Rows count={3}/>;
 }else{
  content=<div className="usd-skeleton-form">{[0,1,2].map(i=><Field key={i}/>)}<Actions count={1}/></div>;
 }
 const label='Загружаем личный кабинет';
 return <div className="usd-skeleton" data-tone="dark" data-layout={layout} role="status" aria-label={label}>
  <span className="usd-sk-status-text">{label}</span><div className="usd-skeleton-content" aria-hidden="true">{content}</div>
 </div>;
}

// The boot-only rules travel with the placeholder, not the public stylesheet.
const memberBootIsland=`@media(max-width:760px){
 .usd-route-boot-dock{position:fixed;z-index:1001;bottom:var(--usd-member-dock-inset);inset-inline:max(var(--usd-member-dock-gutter),env(safe-area-inset-left,0px)) max(var(--usd-member-dock-gutter),env(safe-area-inset-right,0px));height:var(--usd-member-dock-size);border-radius:22px;background:none;pointer-events:none}
}
@media(max-width:760px) and (display-mode:standalone){
 .usd-route-boot-nav:has(>.usd-route-boot-dock){position:fixed;inset:0 0 auto;height:100vh;pointer-events:none}
 .usd-route-boot-dock{position:absolute}
}`;

function BootHeader(){return <div className="usd-route-boot-header" aria-hidden="true"><span className="usd-skeleton-bar usd-skeleton-avatar"/><Line size="medium"/><Line size="short"/></div>}

/** The fallback follows the committed destination, not the public page that opened it. */
export function RouteBootSkeleton({path,navigation}:{path:string;navigation?:ReactNode}){
 const route=path.split('?')[0],query=new URLSearchParams(path.split('?')[1]??'');
 if(route===journalWriterRoute)return <div className="usd-route-boot is-member" data-boot-layout="document" data-tone="dark">
  <BootHeader/><div className="usd-route-boot-body"><main className="usd-route-boot-main">
   <PageSkeleton layout="document" label="Открываем редактор" tone="dark"/>
  </main></div>
 </div>;
 if(/^\/admin(?:\/|$)/.test(route))return <div className="usd-route-boot is-admin" data-tone="light">
  <aside className="usd-route-boot-sidebar" aria-hidden="true"><BootHeader/><Rows count={8}/></aside>
  <div className="usd-route-boot-admin-workspace"><BootHeader/><main className="usd-route-boot-main">
   <PageSkeleton className="loading-page" layout="table" tone="light"/>
  </main></div>
 </div>;
 const login=route==='/login';
 const workspace=login?'is-login':/^\/participant(?:\/|$)/.test(route)?'is-member':'is-public';
 const layout:SkeletonLayout=login?'form':route==='/participant/configurations'?'configuration-list':route==='/participant/car'?'member-car':(route==='/participant'||route==='/participant/')?memberSkeletonLayout(query.get('tab')??'overview',query.get('section')??'personal'):route==='/participant/registration-success'?'member-pass':route==='/participant/registration'?'registration-detail':'form';
 return <div className={'usd-route-boot '+workspace} data-tone="dark" data-boot-layout={layout}>
  <BootHeader/>
  {workspace==='is-member'&&<div className="usd-route-boot-nav">{navigation??<><style>{memberBootIsland}</style><span aria-hidden="true" className="usd-route-boot-dock" data-usd-island=""/></>}</div>}
  <div className="usd-route-boot-body"><main className="usd-route-boot-main">{workspace==='is-member'&&<div className="usd-sk-boot-intro" aria-hidden="true"><Line size="short"/><Block kind="usd-sk-heading"/><Lines/></div>}
   {workspace==='is-member'?<MemberBootContent layout={layout}/>:<PageSkeleton layout={layout} tone="dark" label="Загрузка страницы"/>}
  </main></div>
 </div>;
}
