import {regionalCalendarPath} from './regional-calendar/regional-calendar-model';
import {partnerEventDraftPath} from './partner-event-drafts/partner-event-draft-model';
import {partnerNationalStagesPath} from './partner-national-stages/partner-national-stage-model';
import {partnerSeasonPath} from './partner-seasons/partner-season-model';
import {partnerTariffPath} from './partner-tariffs/partner-tariff-model';
import {partnerJudgesPath,judgeAssignmentsPath} from './partner-judges/country-judge-ui-routes';
import {canonicalWikiPath} from './wiki/wiki-route-model';
import {publicQueryNavigationEvent} from './public/use-public-query';
import {allowJudgingExit,allowJudgingHistoryChange,routeState} from './navigation/judgingExit';
import {environmentTitle} from './public/metadata-model';
import {RouteBootSkeleton} from './ui/PageSkeleton';
import {allowJournalWriterExit,allowJournalWriterHistoryChange,journalWriterHasUnprotectedText} from './garage-journal/journal-writer-exit';
import type {JournalWriterSeed} from './garage-journal/journal-api';
import {journalWriterReturn,parseJournalWriter} from './garage-journal/journal-writer-route';
import {useRouteScroll} from './navigation/useRouteScroll';
import {lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {accountLanding, adminLandingPath, hasAdminPanelAccess} from './navigation/accountAccess';
import {VENUE_ADMIN_HOME, venueEntryPath} from './admin/venue-admin-mode';
import {clearAuthSession, login, logout, refresh, getPublicSiteAsset, type User} from './api';
import {isVenueLan} from './venue-runtime';
import PublicSite from './PublicSite';
import PwaInstallHint from './pwa/PwaInstallHint';
import {installRoute} from './pwa/install-hint-model';
import type {PrivacyNoticeSession} from './participant/ProfilePrivacyNotice';
const ProfilePrivacyNotice=lazy(()=>import('./participant/ProfilePrivacyNotice'));
import {onMarketHost} from './market/MarketSportLink';
import {isMarketPath,shopHostPath,shopLoginDestination} from './market/market-origin';
const MarketPage=lazy(()=>import('./market/MarketPage'));
const StaffPortal=lazy(()=>import('./StaffPortal').then(m=>({default:m.StaffPortal})));
const StudioPreviewRoute=lazy(()=>import('./studios/StudioPreviewRoute'));
const StudioWriterRoute=lazy(()=>import('./studios/StudioWriterRoute'));
const JournalWriterPage=lazy(()=>import('./garage-journal/JournalWriterPage').then(m=>({default:m.JournalWriterPage})));
const ParticipantPortal=lazy(()=>import('./StaffPortal').then(m=>({default:m.ParticipantPortal})));
const SelfNationalRegistration=lazy(()=>import('./partner-national-intake/SelfNationalRegistration'));
const PartnerNationalStageWorkspace=lazy(()=>import('./partner-national-stages/PartnerNationalStageWorkspace'));
const PartnerSeasonWorkspace=lazy(()=>import('./partner-seasons/PartnerSeasonWorkspace'));
const PartnerTariffWorkspace=lazy(()=>import('./partner-tariffs/PartnerTariffWorkspace'));
const PartnerJudgesWorkspace=lazy(()=>import('./partner-judges/PartnerJudgesWorkspace'));
const JudgeAssignmentsWorkspace=lazy(()=>import('./partner-judges/JudgeAssignmentsWorkspace'));
const RegionalCalendarWorkspace=lazy(()=>import('./regional-calendar/RegionalCalendarWorkspace'));
const LoginScreen=lazy(()=>import('./PublicAccount').then(m=>({default:m.LoginScreen})));
const EmailVerificationPage=lazy(()=>import('./PublicAccount').then(m=>({default:m.EmailVerificationPage})));
const AccountActionPage=lazy(()=>import('./AccountActionPage'));
const OfflineEventPage=lazy(()=>import('./admin/OfflineEventPage'));
const VenueLiveResults=lazy(()=>import('./public/VenueLiveResults'));
function initialInstalledPath():string {
 const current=location.pathname+location.search;
 if(onMarketHost()){
  const entry=shopHostPath(current);
  if(entry!==current)history.replaceState({},'',entry);
  return entry;
 }
 if(isVenueLan()){
  const entry=venueEntryPath(current,true);
  if(entry!==current)history.replaceState({},'',entry);
  return entry;
 }
 const alias=canonicalWikiPath(current);
 if(alias!==current){history.replaceState(history.state,'',alias);return alias;}
 const standalone=window.matchMedia?.('(display-mode: standalone)').matches ||
   (window.navigator as Navigator & {standalone?:boolean}).standalone===true;
 if(!standalone)return current;
 try {
   if(location.pathname==='/participant' && !sessionStorage.getItem('usd-pwa-launched')){
     sessionStorage.setItem('usd-pwa-launched','1');
     history.replaceState({},'', '/');
     return '/';
   }
   sessionStorage.setItem('usd-pwa-launched','1');
 } catch {
   // Storage can be unavailable in private/locked-down Safari. Never block
   // the installed application because its navigation marker is unavailable.
 }
 return current;
}
function withInstallHint(path:string,loggedIn:boolean,content:ReactNode,privacy?:ReactNode){return <>{content}{privacy}<PwaInstallHint path={path} loggedIn={loggedIn}/></>;}
function bootRoute(path:string,content:ReactNode){
 return <Suspense fallback={<RouteBootSkeleton path={path}/>}>{content}</Suspense>;
}

export default function App(){
 // iOS Safari can pin /participant even when the manifest starts at /.
 const[user,setUser]=useState<User|null>(null),[booting,setBooting]=useState(true),[path,setPath]=useState(()=>initialInstalledPath()),[mobileOpen,setMobileOpen]=useState(false);
 const shopHost=onMarketHost();
 // One in-memory entry window per authenticated account/linked profile.
 const privacySession=useMemo<PrivacyNoticeSession|null>(()=>user?.participantId?{participantId:user.participantId,shown:false,read:null}:null,[user?.id,user?.participantId]);
 useEffect(()=>{const changed=()=>{if(privacySession){privacySession.shown=true;privacySession.read=null}};window.addEventListener('usd:participant-publication-changed',changed);return()=>window.removeEventListener('usd:participant-publication-changed',changed)},[privacySession]);
 const writerTarget=parseJournalWriter(path);
 const journalExiting=useRef(false);
 const [retainedWriter,setRetainedWriter]=useState<{path:string;account:User}|null>(null);
 const retainedAccount=retainedWriter?.path===path?retainedWriter.account:null;
 const writerAccount=useRef<User|null>(null);writerAccount.current=writerTarget?(user??retainedAccount):null;
 useEffect(()=>{if(retainedWriter&&retainedWriter.path!==path)setRetainedWriter(null)},[retainedWriter,path]);
 const [writerSeed,setWriterSeed]=useState<{path:string;account:string;input:JournalWriterSeed}|null>(null);
 useEffect(()=>{if(writerSeed&&(writerSeed.path!==path||writerSeed.account!==(user??retainedAccount)?.id))setWriterSeed(null)},[writerSeed,path,user?.id,retainedAccount?.id]);
 const [writerNotice,setWriterNotice]=useState<{path:string;account:string;text:string}|null>(null);
 const loginNext=path.split('?')[0]==='/login'?new URLSearchParams(path.split('?')[1]??'').get('next'):null;
 const shopLogin=path.split('?')[0]==='/login'&&(shopHost||
  (loginNext!==null&&isMarketPath(loginNext)&&shopLoginDestination(loginNext)===loginNext));
 const accountWorkspace=/^\/(?:admin|participant|offline-event|login|reset-password|confirm-email-change|verify-email)(?:[/?]|$)/.test(path);
 useEffect(()=>{
  if(!accountWorkspace)return;
  let active=true;
  void getPublicSiteAsset('branding-faviconUrl').then(({url})=>{
   if(!active||!url)return;
   let icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]');
   if(!icon){icon=document.createElement('link');icon.rel='icon';document.head.appendChild(icon)}
   icon.href=url;
  }).catch(()=>{});
  return()=>{active=false};
 },[accountWorkspace]);
 useEffect(()=>{const route=path.split('?')[0];if(!/^\/(?:admin|participant|offline-event|login|reset-password|confirm-email-change|verify-email)(?:\/|$)/.test(route))return;document.title=environmentTitle(route==='/offline-event'?'День соревнований — USD':route.startsWith('/admin')?'USD — Админ-панель':route==='/reset-password'?'Новый пароль — USD':route==='/confirm-email-change'?'Подтверждение email — USD':route==='/login'?'Вход — USD':route==='/participant/register'?'Регистрация на этап — USD':route==='/participant/journal/write'?'Редактор бортжурнала — USD':'USD — Ultimate Sound Destruction',location.origin)},[path]);
 const {beforeNavigate,onHistoryNavigation}=useRouteScroll(path);
 useEffect(()=>{if(isVenueLan()&&location.pathname==='/venue/live'){setBooting(false)}else{refresh().then(r=>setUser(r?.user??null)).finally(()=>setBooting(false))}const f=()=>{
  journalExiting.current=false;
  if(!allowJudgingHistoryChange()||!allowJournalWriterHistoryChange()){setMobileOpen(false);return}
  onHistoryNavigation();const original=location.pathname+location.search;const next=onMarketHost()?shopHostPath(original):isVenueLan()?venueEntryPath(original,true):canonicalWikiPath(original);if(next!==original)history.replaceState({},'',next);setPath(next)};addEventListener('popstate',f);return()=>removeEventListener('popstate',f)},[]);
 useEffect(()=>{
  const onExpired=()=>{
   const current=location.pathname+location.search,account=writerAccount.current;
   setUser(null); // refresh() already invalidated the access token and all private object URLs.
   if(account&&parseJournalWriter(current)?.valid&&journalWriterHasUnprotectedText()){
    // Hold only this existing authoring surface in memory. It is not an authenticated session.
    setRetainedWriter({path:current,account});return;
   }
   if(/^\/(?:admin|participant)(?:\/|\?|$)/.test(current)){
    const target='/login?next='+encodeURIComponent(current);history.replaceState({},'',target);setPath(target);
   }
  };
  window.addEventListener('usd:session-expired',onExpired);
  return()=>window.removeEventListener('usd:session-expired',onExpired);
 },[]);
 const closeJournalWriter=(message?:string)=>{
  if(journalExiting.current||!writerTarget||location.pathname+location.search!==path)return;
  const {target,useHistory}=journalWriterReturn(path,history.state?.usdJournalSource);
  if(user)setWriterNotice(message?{path:target,account:user.id,text:message}:null);
  if(useHistory){journalExiting.current=true;history.back();return}
  beforeNavigate();history.replaceState(routeState(),'',target);setPath(target);
 };
 const commitRoute=(p:string,journalInput?:JournalWriterSeed)=>{
  const next=shopHost?shopHostPath(p):isVenueLan()?venueEntryPath(p,true):canonicalWikiPath(p);
  beforeNavigate();
  const source=journalWriterReturn(next,location.pathname+location.search);
  setWriterNotice(null);
  setWriterSeed(user&&journalInput&&source.useHistory?{path:next,account:user.id,input:journalInput}:null);
  history.pushState({...routeState(),...(source.useHistory?{usdJournalSource:source.target}:{})},'',next);
  window.dispatchEvent(new window.Event(publicQueryNavigationEvent));
  setPath(next);setMobileOpen(false);
 };
 const go=(p:string,journalInput?:JournalWriterSeed)=>{
  if(!allowJudgingExit()||!allowJournalWriterExit()){setMobileOpen(false);return}
  commitRoute(p,journalInput);
 };
 const privacyNotice=privacySession&&user&&installRoute(path,true)&&!shopHost&&!isVenueLan()
  ?<Suspense fallback={null}><ProfilePrivacyNotice key={user.id+':'+privacySession.participantId} session={privacySession} member={path.split('?')[0]==='/participant'} go={go}/></Suspense>:null;
 useEffect(()=>{if(!booting&&!user&&!retainedAccount&&/^\/participant(?:\/|\?|$)/.test(path)){const next='/login?next='+encodeURIComponent(path);history.replaceState({},'',next);setPath(next)}},[booting,user,path,retainedAccount]);
 useEffect(()=>{if(user&&path.split('?')[0]==='/login'){
  const next=new URLSearchParams(path.split('?')[1]??'').get('next');
  const destination=shopLogin?shopLoginDestination(next):accountLanding(user,next);
  const safeDestination=venueEntryPath(destination,isVenueLan());history.replaceState({},'',safeDestination);setPath(safeDestination);
 }},[user,path]);
 useEffect(()=>{if(user&&path.startsWith('/admin')&&!hasAdminPanelAccess(user)){
  history.replaceState({},'','/participant');setPath('/participant');
 }},[user,path]);
 useEffect(()=>{if(user?.customRoleId&&user.role!=='ADMIN'&&path.split('?')[0].replace(/\/$/,'')==='/admin'&&hasAdminPanelAccess(user)){
   const destination=isVenueLan()?VENUE_ADMIN_HOME:adminLandingPath(user)??'/participant';
   history.replaceState({},'',destination);setPath(destination);
 }},[user,path]);
 if(booting&&/^\/(?:admin|participant|login)(?:\/|\?|$)/.test(path))return <RouteBootSkeleton path={path}/>;
 if(shopLogin){
  if(user)return <RouteBootSkeleton path={path}/>;
  return bootRoute(path,<MarketPage path={path} go={go} account={null}
   login={<LoginScreen market onLogin={async(e,p)=>{const loggedInUser=await login(e,p);setUser(loggedInUser);go(shopLoginDestination(loginNext))}}/>}/>);
 }
 // Keep browsing available during restore; undefined is not a confirmed guest.
 if(isMarketPath(path))return bootRoute(path,<MarketPage path={path} go={go} account={booting?undefined:user}/>);
 const accountAction=path.split('?')[0];
 if(accountAction==='/reset-password'||accountAction==='/confirm-email-change')return bootRoute(path,<AccountActionPage key={path} action={accountAction==='/reset-password'?'reset-password':'confirm-email-change'} path={path} onGoLogin={()=>go('/login')} onSessionReset={()=>{clearAuthSession();setUser(null)}}/>);
 if(path.split('?')[0]==='/verify-email')return bootRoute(path,<EmailVerificationPage key={path+location.hash} onGoLogin={()=>go('/login')}/>);
 // The offline desk is protected by its own passphrase, not by a stale JWT.
 // It must render even when auth/refresh cannot reach the central API.
 if(path.split('?')[0]==='/offline-event')return bootRoute(path,<OfflineEventPage onGoOnline={target=>go(target??'/admin/event-day')}/>);
 // A spectator board is available ONLY on a deliberately bootstrapped venue LAN.
 if(path.split('?')[0]==='/venue/live' && (window as Window & {__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true)
  return bootRoute(path,<VenueLiveResults/>);
 if(user&&accountAction==='/participant/studio/preview')return bootRoute(path,<StudioPreviewRoute key={user.id+path} account={user.id} path={path} go={go}/>);
 if(user&&(accountAction==='/participant/studio/write'||accountAction==='/participant/studio/draft-preview'))return bootRoute(path,<StudioWriterRoute key={user.id} account={user.id} path={path} go={go}/>);
 const writerIdentity=user??retainedAccount;
 if(writerTarget&&writerIdentity)return bootRoute(path,<JournalWriterPage target={writerTarget} user={writerIdentity}
  sessionExpired={!user} close={closeJournalWriter} seed={writerSeed?.path===path&&writerSeed.account===writerIdentity.id?writerSeed.input:undefined}/>);
 if(!user){if(/^\/participant(?:\/|\?|$)/.test(path))return <RouteBootSkeleton path={path}/>;if(path.startsWith('/login')||path.startsWith('/admin'))return bootRoute('/login',<LoginScreen onLogin={async(e,p)=>{const loggedInUser=await login(e,p);setUser(loggedInUser);const next=new URLSearchParams(path.split('?')[1]??'').get('next');go(accountLanding(loggedInUser,next,path.startsWith('/admin')))}}/>);return withInstallHint(path,!!user,<PublicSite path={path} go={go} user={user}/>,privacyNotice);}
 if(accountAction==='/participant/national-register')return bootRoute(path,<SelfNationalRegistration key={user.id+path} user={user} path={path} go={go}/>);
 if(accountAction===partnerEventDraftPath||accountAction===partnerNationalStagesPath)return bootRoute(path,<PartnerNationalStageWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(accountAction===partnerSeasonPath)return bootRoute(path,<PartnerSeasonWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(accountAction===partnerTariffPath)return bootRoute(path,<PartnerTariffWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(accountAction===partnerJudgesPath)return bootRoute(path,<PartnerJudgesWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(accountAction===judgeAssignmentsPath)return bootRoute(path,<JudgeAssignmentsWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(accountAction===regionalCalendarPath)return bootRoute(path,<RegionalCalendarWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
 if(/^\/participant(?:\/|\?|$)/.test(path)||(path.startsWith('/admin')&&!hasAdminPanelAccess(user))){
  const memberPath=path.startsWith('/admin')?'/participant':path;
  return withInstallHint(memberPath,true,bootRoute(memberPath,<ParticipantPortal key={user.id} user={user} path={memberPath} go={go} journalNotice={writerNotice?.path===memberPath&&writerNotice.account===user.id?writerNotice.text:undefined} onUserChange={setUser} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>),privacyNotice);
 }
 // Public routes must remain public even when an ADMIN or custom-role session is active.
 // Otherwise "/" falls through to the admin shell and renders the generic "section is being prepared" page.
 if(!path.startsWith('/admin')){if(path==='/login')return <RouteBootSkeleton path={path}/>;return withInstallHint(path,!!user,<PublicSite path={path} go={go} user={user}/>,privacyNotice);}
 return bootRoute(path,<StaffPortal user={user} path={path} go={go} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} onLogout={async()=>{
  if(!allowJudgingExit()||!allowJournalWriterExit()){setMobileOpen(false);return}
  await logout();setUser(null);commitRoute('/');
 }}/>);
}
