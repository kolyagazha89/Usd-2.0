import {runBoundedTasks} from './participant/portal-photo-tasks';
import {usePublicFavorites} from './public/use-public-favorites';
import MemberEvents from './participant/MemberEvents';
import {filterMemberRegistrations,registrationGroup,filterCalendarStages,type RegistrationFilter,type CalendarFilter} from './participant/interface-filters';
import MemberRegistrationSummary from './participant/MemberRegistrationSummary';
import './participant/interface-refresh.css';
import {PageSkeleton,RouteBootSkeleton,memberSkeletonLayout} from './ui/PageSkeleton';
import {AdminEntityLink} from './admin/AdminEntityLink';
import {useRouteScroll} from './navigation/useRouteScroll';
import {useHeaderSize} from './navigation/useHeaderSize';
import VerificationResend from './VerificationResend';
import {PushPreferences} from './push/PushPreferences';
import ParticipantAccountSecurity from './ParticipantAccountSecurity';
import ParticipantPublicationPreferences from './participant/ParticipantPublicationPreferences';
import ParticipantPhotoCropper from './participant/ParticipantPhotoCropper';
import {planRegistrationProtocolConsent} from './participant/registration-protocol';
import {lazy,Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import { AsYouType, getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { QRCodeSVG } from 'qrcode.react';
import PublicRulesPage from './PublicRulesPage';
import PremiumHome from './public/PremiumHome';
import PublicMeasurements from './public/PublicMeasurements';
import PublicScoreboard,{ResultsStagePicker} from './public/PublicScoreboard';
import {officialPlace,scoreUnit} from './public/scoreboard-model';
import {Link as PublicLink,Photo as PublicPhoto} from './public/PremiumUI';
import {usePhotoPlaceholders} from './public/usePhotoPlaceholders';
import {useVehicleDirectory} from './use-vehicle-directory';
import {VehicleCatalogPicker} from './participant/VehicleCatalogPicker';
import {recordConsentedTrafficVisit} from './public/traffic-tracking';
import PublicCommunity,{communityRoutes,communityTitle} from './public/PublicCommunity';
import {publicLegalPageDocumentPath} from './public/public-document-links';
import UsdIdLanding from './public/UsdIdLanding';
import VenueLiveResults from './public/VenueLiveResults';
import {PremiumProvider,PremiumHeader,PremiumFooter,PublicMetadata} from './public/PremiumShell';
import {visiblePublicNavigationItems} from './public/navigation-model';
import PublicNavigation from './navigation/PublicNavigation';
import ParticipantNavigation,{participantTab,type ParticipantTab} from './participant/ParticipantNavigation';
import ParticipantProfileNavigation,{participantProfileSection} from './participant/ParticipantProfileNavigation';
import {accountLanding,hasAdminPanelAccess} from './navigation/accountAccess';
import MemberDashboard from './participant/MemberDashboard';
import ParticipantGarage from './participant/ParticipantGarage';
import ParticipantIntro from './participant/ParticipantIntro';
import FirstLoginOnboarding from './participant/FirstLoginOnboarding';
import PendingEquipment from './participant/PendingEquipment';
import {overdueEquipment} from './participant/pending-equipment-policy';
import MyTeamPage from './participant/MyTeamPage';
import RegistrationFlow from './participant/RegistrationFlow';
import {blockingDisqualification,disqualificationBlockMessage,disqualificationScopeLabel,type ActiveDisqualification} from './participant/disqualification-policy';
import RegistrationSuccess from './participant/RegistrationSuccess';
import {readRegistrationDraft,saveRegistrationDraft,clearRegistrationDraft,restoreDraftClasses,type RegistrationDraft} from './participant/registration-draft';
import {MAX_REGISTRATION_CLASSES,MAX_PRIMARY_NUMBER_CLASSES,primaryNumberClassCount,nextRegistrationClassIds,isBassRaceStageOption} from './participant/registration-classes';
import {missingConfigurationRequirementForClass} from './participant/member-readiness';
import AccountActionPage from './AccountActionPage';
import {ActionConfirmation} from './ActionConfirmation';
import PublicStageRulesSnapshot from './PublicStageRulesSnapshot';
import PublicEventCenter from './public/PublicEventCenter';
import StageGeography from './public/StageGeography';
import ConfigurationsPage from './admin/ConfigurationsPage';
import HistoricalFinalConfiguration from './HistoricalFinalConfiguration';
import ResourcePageModule from './admin/ResourcePage';
import {EntityDetailWorkspace,EntityForm as EntityFormModule,SearchableSelect} from './admin/FormComponents';
import {Empty,enumLabel,ErrorPanel,formatCell,formatDate,getPath,humanize,LoadingPage,PageFrame,PanelTitle} from './admin/AdminPrimitives';
import AdminShell from './admin/AdminShell';
import {VENUE_ADMIN_HOME,venueEntryPath} from './admin/venue-admin-mode';
import OfflineEventPage from './admin/OfflineEventPage';
import {validateImageUpload} from './admin/upload-validation';
import {publicResultUnit,publicResultValue,selectHomepageRecords,selectHomepageResults} from './public-result-utils';
import {discoverPublishedResults} from './public/discover-results';
import './catalog.css';
import { formatPlateInput, formatRussianPhoneInput, isValidInternationalPhone, isValidPlate } from './profile-validation';
import {Activity,AlertTriangle,Code2,CheckCircle2,LockKeyhole,Sparkles,BarChart3,Bell,CalendarDays,CarFront,Check,ChevronLeft,ChevronRight,ClipboardCheck,Database,FileClock,FileInput,Flag,Gauge,History,LayoutDashboard,Loader2,LogOut,Menu,Plus,RefreshCw,Search,ScanQrCode,Settings2,ShieldAlert,Trophy,UserRound,Users,X,Pencil,Trash2,Info,Layers,Package} from 'lucide-react';
import {clearAuthSession,apiDelete,apiGet,apiPatch,apiPost,apiPut,getAudit,getDashboard,getStageStatistics,getDataQuality,connectGoogle,getGoogleSheetValues,getGoogleSpreadsheet,getGoogleSpreadsheets,getGoogleStatus,listData,login,logout,refresh,getSiteSettings,getPublicSiteSettings,updateSiteSettings,uploadSiteAsset,getMediaUrl,getPublicSiteAsset,prepareHistoricalImport,findHistoricalProfileCandidates,linkHistoricalProfile,uploadEntityPhoto,releasePrivateMediaUrl,getPublicEntityPhotoUrl,type Dashboard,type Role,type User} from './api';

// Do not send all administration screens to every anonymous homepage visitor.
const AdminRoutes=lazy(()=>import('./admin/AdminRoutes'));

const roleName:Record<Role,string>={ADMIN:'Администратор',PARTICIPANT:'Участник'};

const PHONE_COUNTRY_NAMES=new Intl.DisplayNames(['ru'],{type:'region'});
const PHONE_COUNTRIES=getCountries().map(code=>[code,PHONE_COUNTRY_NAMES.of(code)||code,getCountryCallingCode(code),15] as const).sort((a,b)=>a[1].localeCompare(b[1],'ru'));
function countryForPhone(value:string){return parsePhoneNumberFromString(String(value??''))?.country??'RU'}
function formatPhoneForCountry(value:string,country:string,forceCountry=false){const entry=PHONE_COUNTRIES.find(x=>x[0]===country)??PHONE_COUNTRIES.find(x=>x[0]==='RU')!;const raw=String(value??'').trim();if(!raw)return '';const parsed=parsePhoneNumberFromString(raw);if(country==='RU'&&(forceCountry||!parsed?.country||parsed.country==='RU'))return formatRussianPhoneInput(raw);if(parsed?.country&&!forceCountry)return parsed.formatInternational();let digits=parsed?.nationalNumber??raw.replace(/\D/g,'');if(!parsed&&raw.startsWith('+')){const current=[...PHONE_COUNTRIES].sort((a,b)=>b[2].length-a[2].length).find(x=>digits.startsWith(x[2]));if(current)digits=digits.slice(current[2].length)}else if(!parsed&&digits.startsWith(entry[2]))digits=digits.slice(entry[2].length);digits=digits.slice(0,15);const national=new AsYouType(country as CountryCode).input(digits);return '+'+entry[2]+(national?' '+national:'')}

function displayCarName(car:any,fallback='Не указано'){if(!car)return fallback;const unknown=(value:any)=>!String(value??'').trim()||/^(импорт|неизвестно|не указано|автомобиль не указан|unknown|n\/a|—|-)$/i.test(String(value).trim());const model=String(car.model??'').trim();const brand=String(car.brand??'').trim();if(unknown(model))return unknown(brand)?fallback:brand;return [unknown(brand)?'':brand,model].filter(Boolean).join(' ')||fallback}
function humanizeAuditKey(x:string){const m:Record<string,string>={stageId:'Этап',rowsCount:'Количество строк',historicalResults:'Исторический импорт',type:'Тип',title:'Название',functionCode:'Функция',scope:'Область',reason:'Причина',confirmation:'Подтверждение',status:'Статус',risk:'Риск',entity:'Раздел',before:'До изменения',after:'После изменения',sections:'Изменённые разделы',model:'Модель ассистента'};return m[x]??humanize(x)}
/**
 * Stored participant names are canonical data from the API.
 * Never re-transliterate them in the browser: the old character-by-character
 * implementation corrupted Latin y into "ы" and changed real names.
 * Archived aliases must also remain exactly as recorded.
 */
function displayPersonName(value:any){
 return value==null?'':String(value).normalize('NFKC').trim().replace(/\s+/g,' ');
}
const BRAND_LOGO_CACHE='usd_brand_logo';
function readBrandLogo(){try{return localStorage.getItem(BRAND_LOGO_CACHE)??''}catch{return''}}
function cacheBrandLogo(url:string){try{localStorage.setItem(BRAND_LOGO_CACHE,url)}catch{}}
function loadBrandLogo(url:string,onReady:(url:string)=>void){if(!url)return;const img=new Image();img.decoding='async';img.onload=()=>onReady(url);img.onerror=()=>{};img.src=url}
function isVenueLan():boolean{return (window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true}
function initialInstalledPath():string {
 const current=location.pathname+location.search;
 if(isVenueLan()){
  const entry=venueEntryPath(current,true);
  if(entry!==current)history.replaceState({},'',entry);
  return entry;
 }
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
function App(){
 // iOS Safari can pin /participant even when the manifest starts at /.
 const[user,setUser]=useState<User|null>(null),[booting,setBooting]=useState(true),[path,setPath]=useState(()=>initialInstalledPath()),[mobileOpen,setMobileOpen]=useState(false); useEffect(()=>{if(isVenueLan()&&location.pathname==='/venue/live')return;void getPublicSiteAsset('branding-faviconUrl').then(r=>{if(r?.url){let link=document.querySelector<HTMLLinkElement>('link[rel="icon"]');if(!link){link=document.createElement('link');link.rel='icon';document.head.appendChild(link)}link.href=r.url}}).catch(()=>{});},[]);
 useEffect(()=>{const route=path.split('?')[0];if(!/^\/(?:admin|participant|offline-event|login|reset-password|confirm-email-change|verify-email)(?:\/|$)/.test(route))return;document.title=route==='/offline-event'?'День соревнований — USD':route.startsWith('/admin')?'USD — Админ-панель':route==='/reset-password'?'Новый пароль — USD':route==='/confirm-email-change'?'Подтверждение email — USD':route==='/login'?'Вход — USD':route==='/participant/register'?'Регистрация на этап — USD':'USD — Ultimate Sound Destruction'},[path]);
 const {beforeNavigate,onHistoryNavigation}=useRouteScroll(path);
 useEffect(()=>{if(isVenueLan()&&location.pathname==='/venue/live'){setBooting(false)}else{refresh().then(r=>setUser(r?.user??null)).finally(()=>setBooting(false))}const f=()=>{onHistoryNavigation();const original=location.pathname+location.search;const next=venueEntryPath(original,isVenueLan());if(next!==original)history.replaceState({},'',next);setPath(next)};addEventListener('popstate',f);return()=>removeEventListener('popstate',f)},[]);
 useEffect(()=>{const onExpired=()=>{setUser(null);const current=location.pathname+location.search;if(/^\/(?:admin|participant)(?:\/|\?|$)/.test(current)){const target='/login?next='+encodeURIComponent(current);history.replaceState({},'',target);setPath(target)}};window.addEventListener('usd:session-expired',onExpired);return()=>window.removeEventListener('usd:session-expired',onExpired)},[]);
 const go=(p:string)=>{const next=venueEntryPath(p,isVenueLan());beforeNavigate();history.pushState({usdScrollY:0},'',next);setPath(next);setMobileOpen(false)};
 useEffect(()=>{if(!booting&&!user&&/^\/participant(?:\/|\?|$)/.test(path)){const next='/login?next='+encodeURIComponent(path);history.replaceState({},'',next);setPath(next)}},[booting,user,path]);
 useEffect(()=>{if(user&&path.split('?')[0]==='/login'){
  const next=new URLSearchParams(path.split('?')[1]??'').get('next');
  const destination=accountLanding(user,next);
  const safeDestination=venueEntryPath(destination,isVenueLan());history.replaceState({},'',safeDestination);setPath(safeDestination);
 }},[user,path]);
 useEffect(()=>{if(user&&path.startsWith('/admin')&&!hasAdminPanelAccess(user)){
  history.replaceState({},'','/participant');setPath('/participant');
 }},[user,path]);
 useEffect(()=>{if(user?.customRoleId&&path.split('?')[0]==='/admin'&&hasAdminPanelAccess(user)){
   const permissions=user.customRole?.permissions??{};
   const destinations:Array<[string,string]>=[['stages','/admin/stages'],['registrations','/admin/registrations'],['inspections','/admin/inspections'],['results','/admin/results'],['participants','/admin/participants'],['cars','/admin/cars'],['configurations','/admin/cars'],['statistics','/admin/statistics'],['records','/admin/records'],['disqualifications','/admin/disqualifications'],['imports','/admin/import'],['historicalResults','/admin/historical-results'],['siteSettings','/admin/site-settings'],['classes','/admin/classes'],['seasons','/admin/seasons'],['media','/admin/media'],['notifications','/admin/notifications']];
   const destination=isVenueLan()?VENUE_ADMIN_HOME:destinations.find(([module])=>permissions[module]?.includes('view')||permissions[module]?.includes('*'))?.[1]??'/participant';
   history.replaceState({},'',destination);setPath(destination);
 }},[user,path]);
 if(booting&&/^\/(?:admin|participant|login)(?:\/|\?|$)/.test(path))return <RouteBootSkeleton path={path}/>;
 const accountAction=path.split('?')[0];
 if(accountAction==='/reset-password'||accountAction==='/confirm-email-change')return <AccountActionPage key={path} action={accountAction==='/reset-password'?'reset-password':'confirm-email-change'} path={path} onGoLogin={()=>go('/login')} onSessionReset={()=>{clearAuthSession();setUser(null)}}/>;
 if(path.split('?')[0]==='/verify-email')return <EmailVerificationPage key={path+location.hash} onGoLogin={()=>go('/login')}/>;
 // The offline desk is protected by its own passphrase, not by a stale JWT.
 // It must render even when auth/refresh cannot reach the central API.
 if(path.split('?')[0]==='/offline-event')return <OfflineEventPage onGoOnline={target=>go(target??'/admin/event-day')}/>;
 // A spectator board is available ONLY on a deliberately bootstrapped venue LAN.
 if(path.split('?')[0]==='/venue/live' && (window as Window & {__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true)
  return <VenueLiveResults/>;
 if(!user){if(/^\/participant(?:\/|\?|$)/.test(path))return <RouteBootSkeleton path={path}/>;if(path.startsWith('/login')||path.startsWith('/admin'))return <LoginScreen onLogin={async(e,p)=>{const loggedInUser=await login(e,p);setUser(loggedInUser);const next=new URLSearchParams(path.split('?')[1]??'').get('next');go(accountLanding(loggedInUser,next,path.startsWith('/admin')))}}/>;return <PublicSite path={path} go={go} user={user}/>;}
 if(/^\/participant(?:\/|\?|$)/.test(path)||(path.startsWith('/admin')&&!hasAdminPanelAccess(user)))return <ParticipantPortal key={user.id} user={user} path={path} go={go} onUserChange={setUser} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>;
 // Public routes must remain public even when an ADMIN or custom-role session is active.
 // Otherwise "/" falls through to the admin shell and renders the generic "section is being prepared" page.
 if(!path.startsWith('/admin')){if(path==='/login')return <RouteBootSkeleton path={path}/>;return <PublicSite path={path} go={go} user={user}/>;}
 return <AdminShell user={user} path={path} go={go} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} onLogout={async()=>{await logout();setUser(null);go('/')}} PageContent={PageContent} roleName={roleName} cacheBrandLogo={cacheBrandLogo}/>;
}
function Splash({fixedLogo=false}:{fixedLogo?:boolean}={}){const[logo,setLogo]=useState('');useEffect(()=>{if(fixedLogo)return;let active=true;const load=async()=>{const splash=await getPublicSiteAsset('branding-splashLogoUrl').catch(()=>null);const main=splash?.url?null:await getPublicSiteAsset('branding-logoUrl').catch(()=>null);const url=splash?.url||main?.url;if(url)loadBrandLogo(url,u=>{if(active)setLogo(u)})};void load();return()=>{active=false}},[fixedLogo]);return <div className="splash"><div className="splash-brand">{(logo||fixedLogo)?<img src={logo||'/usd/usd-original.png'} alt="USD" decoding="async"/>:<div className="brand-mark">USD</div>}</div><div className="loader"/></div>}function LoginScreen({onLogin}:{onLogin:(e:string,p:string)=>Promise<void>}){
 const venueLogin=isVenueLan();
 const[logo,setLogo]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[mode,setMode]=useState<'login'|'register'>('login'),[forgotMode,setForgotMode]=useState(false);const[privacyConsent,setPrivacyConsent]=useState(false),[termsAccepted,setTermsAccepted]=useState(false),[newsletterOptIn,setNewsletterOptIn]=useState(false);const[legalReady,setLegalReady]=useState(false),[legalLoading,setLegalLoading]=useState(true);const[verificationEmail,setVerificationEmail]=useState<string|null>(null),[showVerification,setShowVerification]=useState(false);
 useEffect(()=>{getPublicSiteAsset('branding-logoUrl').then(r=>setLogo(r.url)).catch(()=>{});apiGet<any>('/site-settings/public').then(r=>{const legal=r?.settings?.legal??{};setLegalReady(legal.legalApproved===true&&Boolean(String(legal.ipName??'').trim())&&Boolean(String(legal.privacyText??'').trim())&&Boolean(String(legal.consentText??'').trim())&&Boolean(String(legal.termsText??'').trim()))}).catch(()=>setLegalReady(false)).finally(()=>setLegalLoading(false))},[]);
 const [continuationStage,setContinuationStage]=useState<any>(null);
 const nextRegistration=new URLSearchParams(location.search).get('next')??'';
 const continuationStageId=/^\/participant\/register(?:\?|$)/.test(nextRegistration)?new URLSearchParams(nextRegistration.split('?')[1]??'').get('stageId'):null;
 useEffect(()=>{let active=true;setContinuationStage(null);if(continuationStageId)apiGet<any>('/stages/public/'+encodeURIComponent(continuationStageId)).then(r=>{if(active)setContinuationStage(r?.data??r?.stage??r)}).catch(()=>{});return()=>{active=false}},[continuationStageId]);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setError('');setNotice('');if(forgotMode){setLoading(true);try{const r=await apiPost<any>('/auth/forgot-password',{email});setNotice(r?.message||'Если адрес привязан к подтверждённому аккаунту USD, мы попробуем отправить ссылку восстановления. Проверьте «Входящие» и «Спам».')}catch(x){setError(x instanceof Error?x.message:'Не удалось запросить сброс пароля')}finally{setLoading(false)}return}if(mode==='register'&&password!==confirmPassword){setError('Пароли не совпадают');return}if(mode==='register'&&!legalReady){setError('Регистрация временно недоступна: организатор USD ещё не утвердил юридические документы');return}if(mode==='register'&&!privacyConsent){setError('Подтвердите согласие на обработку персональных данных');return}if(mode==='register'&&!termsAccepted){setError('Примите пользовательское соглашение');return}if(mode==='register'&&([...password].length<8||new TextEncoder().encode(password).length>72)){setError('Новый пароль: минимум 8 символов и не более 72 байт UTF-8');return}setLoading(true);try{if(mode==='register'){const r=await apiPost<any>('/auth/register',{email,password,privacyConsent,termsAccepted,newsletterOptIn});setPassword('');setConfirmPassword('');setMode('login');setVerificationEmail(email.trim().toLowerCase());setShowVerification(true);if(r?.emailSent===false){setError(r?.message||'Аккаунт создан, но письмо подтверждения не отправилось.');return}setNotice(r?.message||'Аккаунт создан! Проверьте почту и папку «Спам», чтобы подтвердить email.')}else await onLogin(email,password)}catch(x){setError(x instanceof Error?x.message:'Не удалось выполнить запрос')}finally{setLoading(false)}};
 return <div className="login-page usd-auth"><div className="login-grid"/><aside className="usd-auth-story"><a href="/" className="usd-auth-story-brand" aria-label="Главная USD"><img src="/usd/usd-original.png" alt="USD" width="84" height="76"/><span>ULTIMATE SOUND DESTRUCTION</span></a><div className="usd-auth-story-copy"><span className="usd-auth-eyebrow">CAR AUDIO · COMMUNITY · COMPETITION</span><h2>Звук, который<br/><em>объединяет.</em></h2><p>Ваш автомобиль. Ваша конфигурация. Ваши результаты и история выступлений — всё в одном пространстве USD.</p><div className="usd-auth-story-lines" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div></div><span className="usd-auth-story-foot">USD / PERSONAL SPACE <strong>2026</strong></span></aside><div className="login-card"><div className="brand-lockup">{logo?<img className="brand-logo-login" src={logo} alt="USD"/>:<div className="brand-mark">USD</div>}</div><h1>{venueLogin?'Вход на площадке USD':forgotMode?'Восстановление пароля':mode==='login'?'С возвращением':'Создать аккаунт'}</h1><p className="muted">{venueLogin?'Локальный сервер: вход для судей и администраторов этапа. Интернет для работы не требуется.':forgotMode?'Укажите email подтверждённого аккаунта USD. Если адрес найден, мы попробуем отправить ссылку для восстановления доступа.':mode==='login'?'Войдите, чтобы управлять автомобилями, заявками и результатами.':'Создайте аккаунт участника. Для входа подтвердите email по ссылке из письма.'}</p>{continuationStageId&&<div className="usd-auth-context" role="status"><small>РЕГИСТРАЦИЯ НА ЭТАП</small><strong>{continuationStage?.name||'Выбранный этап USD'}</strong><p>После входа вы вернётесь к заявке. Выберите автомобиль, классы и подтвердите участие.</p></div>}<form className="form" onSubmit={submit}><label>Email<input value={email} onChange={e=>setEmail(e.target.value)} type="email" autoComplete="email" required/></label>{!forgotMode&&<label>Пароль<input value={password} onChange={e=>setPassword(e.target.value)} type="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='register'?8:undefined} maxLength={mode==='register'?72:128} aria-describedby={mode==='register'?'signup-password-hint':undefined} required/>{mode==='register'&&<small id="signup-password-hint">Не менее 8 символов (до 72 байт UTF-8). Используйте уникальную парольную фразу.</small>}</label>}{!forgotMode&&mode==='register'&&<label>Повторите пароль<input value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} type="password" autoComplete="new-password" minLength={8} maxLength={72} required/></label>}{!forgotMode&&mode==='register'&&!legalLoading&&!legalReady&&<div className="form-error" role="alert"><AlertTriangle size={16}/>Регистрация временно недоступна: юридические документы находятся на согласовании. Черновики нельзя считать утверждёнными.</div>}{!forgotMode&&mode==='register'&&<div className="consent-stack">
 <label className="consent-option"><input type="checkbox" checked={privacyConsent} onChange={e=>setPrivacyConsent(e.target.checked)} required/><span>Я даю согласие на обработку персональных данных и ознакомился(лась) с <a href="/privacy" target="_blank" rel="noreferrer">политикой обработки данных</a> и <a href="/consent" target="_blank" rel="noreferrer">текстом согласия</a>.</span></label>
 <label className="consent-option"><input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)} required/><span>Я принимаю <a href="/terms" target="_blank" rel="noreferrer">пользовательское соглашение</a>.</span></label>
 <label className="consent-option"><input type="checkbox" checked={newsletterOptIn} onChange={e=>setNewsletterOptIn(e.target.checked)}/><span>Хочу получать новости USD и уведомления об открытии регистрации на этапы. Согласие добровольное, его можно отозвать.</span></label>
 </div>}{error&&<div className="form-error"><AlertTriangle size={16}/>{error}</div>}{notice&&<div className={forgotMode?"notice auth-recovery-notice":"notice"}>{forgotMode?<Info size={16}/>:<CheckCircle2 size={16}/>}<span>{notice}</span></div>}<button className="primary-button" disabled={loading||(!forgotMode&&mode==='register'&&(legalLoading||!legalReady))}>{loading?(forgotMode?'Отправляем…':mode==='login'?'Входим…':'Создаём аккаунт…'):(forgotMode?'Запросить ссылку':mode==='login'?'Войти':'Зарегистрироваться')}<ChevronRight size={18}/></button></form>{!venueLogin&&showVerification&&!forgotMode&&mode==='login'&&<VerificationResend key={verificationEmail??'recovery'} registeredEmail={verificationEmail??undefined}/>} {!venueLogin&&(forgotMode?<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setForgotMode(false);setError('');setNotice('')}}>← Вернуться ко входу</button>:<>{mode==='login'&&<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setForgotMode(true);setShowVerification(false);setError('');setNotice('')}}>Забыли пароль?</button>}{mode==='login'&&!showVerification&&<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setVerificationEmail(null);setShowVerification(true)}}>Не пришло письмо подтверждения?</button>}<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setMode(mode==='login'?'register':'login');setShowVerification(false);setError('');setNotice('')}}>{mode==='login'?'Нет аккаунта? Зарегистрироваться':'Уже есть аккаунт? Войти'}</button></>)}<div className="login-footer"><span>{logo?<img className="brand-logo-footer" src={logo} alt="USD"/>:<strong>USD</strong>}</span><span>Защищённый вход</span></div></div></div>;
}
function EmailVerificationPage({onGoLogin}:{onGoLogin:()=>void}){
 // Mail scanners and link-preview bots can load GET pages: never verify on
 // mount. The signed secret is only submitted after a deliberate user click.
 const [link]=useState(()=>{
  const query=new URLSearchParams(location.search);
  const fragment=new URLSearchParams(location.hash.replace(/^#/,''));
  return {token:fragment.get('token')??query.get('token')??'',status:query.get('status')};
 });
 const [status,setStatus]=useState<'ready'|'confirming'|'success'|'error'>(()=>{
  if(link.status==='success')return 'success';
  if(link.status==='error'||link.status==='expired')return 'error';
  return /^[a-f0-9]{64}$/i.test(link.token)?'ready':'error';
 });
 const [message,setMessage]=useState(()=>{
  if(link.status==='success')return 'Почта успешно подтверждена. Теперь вы можете войти в личный кабинет USD.';
  if(link.status==='expired')return 'Срок действия ссылки истёк. Вернитесь ко входу и запросите новое письмо подтверждения.';
  if(link.status==='error'||!/^[a-f0-9]{64}$/i.test(link.token))return 'Ссылка недействительна. Запросите новое письмо подтверждения.';
  return 'Проверьте адрес сайта и нажмите кнопку ниже, чтобы подтвердить владение email. Простое открытие ссылки ничего не меняет.';
 });
 const inFlight=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const confirm=async()=>{
  if(status!=='ready'||inFlight.current)return;
  inFlight.current=true;setStatus('confirming');
  try{
   const result=await apiPost<{message?:string}>('/auth/verify-email',{token:link.token});
   if(mounted.current){setStatus('success');setMessage(result?.message||'Почта успешно подтверждена. Теперь вы можете войти в личный кабинет USD.')}
  }catch(error){
   if(mounted.current){setStatus('error');setMessage(error instanceof Error?error.message:'Не удалось подтвердить почту. Запросите новое письмо и повторите попытку.')}
  }finally{inFlight.current=false}
 };
 return <div className="login-page usd-auth usd-auth-simple"><div className="login-grid"/><div className="login-card">
  <div className="brand-lockup"><img className="brand-logo-login" src="/usd/usd-original.png" alt="USD"/></div>
  <div className="eyebrow">ПОДТВЕРЖДЕНИЕ EMAIL</div>
  <h1>{status==='ready'?'Подтвердите email':status==='confirming'?'Подтверждаем email…':status==='success'?'Почта успешно подтверждена':'Не удалось подтвердить почту'}</h1>
  <p className="muted">{message}</p>
  {status==='ready'&&<button type="button" className="primary-button" onClick={()=>void confirm()}>Подтвердить email<ChevronRight size={18}/></button>}
  {status==='confirming'&&<div className="participant-loading" role="status"><Loader2 className="spin" size={18}/>Пожалуйста, подождите…</div>}
  {status==='success'&&<button type="button" className="primary-button" onClick={onGoLogin}>Войти<ChevronRight size={18}/></button>}
  {status==='error'&&<button type="button" className="primary-button" onClick={onGoLogin}>Вернуться ко входу<ChevronRight size={18}/></button>}
 </div></div>;
}
function PublicSite({path,go,user}:{path:string;go:(p:string)=>void;user?:User|null}){
 useEffect(()=>{
  const record=()=>{void recordConsentedTrafficVisit(path)};
  record();
  window.addEventListener('usd:analytics-consent-changed',record);
  return()=>window.removeEventListener('usd:analytics-consent-changed',record);
 },[path]);
 const [homeMinDelayPassed,setHomeMinDelayPassed]=useState(false);
 const [resultsDiscoveryError,setResultsDiscoveryError]=useState(false),[resultsFetchError,setResultsFetchError]=useState(false),[resultsRetryVersion,setResultsRetryVersion]=useState(0),[resultsSettledStage,setResultsSettledStage]=useState<string|null>(null);
 const [winnersReady,setWinnersReady]=useState<{stages:any[];settings:any}|null>(null);
 const [liveReady,setLiveReady]=useState<{stages:any[];settings:any}|null>(null);
 const [peopleReady,setPeopleReady]=useState<any>(null);
 const [brandReady,setBrandReady]=useState(false);
 const [homeVisualReady,setHomeVisualReady]=useState(false);
 useEffect(()=>{const timer=window.setTimeout(()=>setHomeMinDelayPassed(true),650);return()=>window.clearTimeout(timer)},[]);
 const savedStages=usePublicFavorites('stages'),[savedStagesOnly,setSavedStagesOnly]=useState(false);
 const [calendarFilter,setCalendarFilter]=useState<CalendarFilter>('all'),[calendarQuery,setCalendarQuery]=useState('');
 const [stageSeason,setStageSeason]=useState(()=>{try{return new URLSearchParams(location.search).get('season')??'LATEST'}catch{return'LATEST'}}); const [stages,setStages]=useState<any[]>([]),[records,setRecords]=useState<any[]>([]),[results,setResults]=useState<any[]>([]),[latestResults,setLatestResults]=useState<any[]>([]),[liveSnapshot,setLiveSnapshot]=useState<{stageId:string;rows:any[];stageClasses:any[]}>({stageId:'',rows:[],stageClasses:[]}),[participants,setParticipants]=useState<any[]>([]),[settings,setSettings]=useState<any>({}),[loading,setLoading]=useState(true),[resultsLoading,setResultsLoading]=useState(false),[error,setError]=useState(''),[selectedStageId,setSelectedStageId]=useState(()=>{try{return new URLSearchParams(location.search).get('stageId')??''}catch{return ''}}),[autoDiscoverResults,setAutoDiscoverResults]=useState(()=>{try{return !new URLSearchParams(location.search).has('stageId')}catch{return true}}),[stageDetailLoading,setStageDetailLoading]=useState(false),[stageDetailSettledId,setStageDetailSettledId]=useState<string|null>(null),[stageDetailError,setStageDetailError]=useState(''),[stageDetailRetry,setStageDetailRetry]=useState(0),[stageDetailData,setStageDetailData]=useState<any>(null);const [publicLogoUrl,setPublicLogoUrl]=useState(''),[logoOverride,setLogoOverride]=useState(''),[logoFailed,setLogoFailed]=useState(false),[failedLogoUrls,setFailedLogoUrls]=useState<string[]>([]);
 // Avoid font and hero-poster layout shifts after the initial USD splash.
 // A finite fallback prevents slow external media from blocking the site.
 useEffect(()=>{
  if(path.split('?')[0]!=='/'||loading)return;
  let active=true;
  const done=()=>{if(active)setHomeVisualReady(true)};
  const assets:Promise<unknown>[]=[];
  if(document.fonts?.ready)assets.push(document.fonts.ready);
  const hero=settings.homepage?.heroImageUrl;
  if(typeof hero==='string'&&(/^(https?:\/\/|\/)/i).test(hero)){
   assets.push(new Promise(resolve=>{const image=new Image();image.onload=resolve;image.onerror=resolve;image.src=hero}));
  }
  const timeout=window.setTimeout(done,2600);
  void Promise.allSettled(assets).then(()=>{window.clearTimeout(timeout);done()});
  return()=>{active=false;window.clearTimeout(timeout)};
 },[path,loading,settings.homepage?.heroImageUrl]);
 useEffect(()=>{if(path.split('?')[0]==='/stages'){const query=new URLSearchParams(path.split('?')[1]??'');setStageSeason(query.get('season')??'LATEST')}},[path]);
 useEffect(()=>{if(path.split('?')[0]!=='/results')return;const query=new URLSearchParams(path.split('?')[1]??'');setSelectedStageId(query.get('stageId')??'');setAutoDiscoverResults(!query.has('stageId'))},[path]);
 const route=path.split('?')[0],stageDetailMatch=route.match(/^\/stages\/([^/]+)$/),stageDetailId=(()=>{try{return stageDetailMatch?decodeURIComponent(stageDetailMatch[1]):''}catch{return ''}})(),page=/^\/usd-id\/[a-f0-9]{48}$/.test(route)?'usd-id':stageDetailId?'stage-detail':route==='/stages'?'stages':route==='/results'?'results':route==='/records'?'records':route==='/rules'?'rules':route==='/privacy'?'privacy':route==='/terms'?'terms':route==='/consent'?'consent':communityRoutes.includes(route.split('/')[1])?'community':route==='/'?'home':'not-found';
 useEffect(()=>{let active=true;getPublicSiteAsset('branding-logoUrl').then(r=>{if(active)setPublicLogoUrl(r.url)}).catch(()=>{}).finally(()=>{if(active)setBrandReady(true)});return()=>{active=false}},[]);
 useEffect(()=>{if(publicLogoUrl){setLogoFailed(false);setLogoOverride('');setFailedLogoUrls([])}},[publicLogoUrl]);
 useEffect(()=>{let alive=true;setLoading(true);setError('');Promise.allSettled([apiGet<any>('/stages/public'),apiGet<any>('/records/current'),apiGet<any>('/site-settings/public')]).then(([stageResult,recordResult,settingsResult])=>{if(!alive)return;const failures:string[]=[];const available=stageResult.status==='fulfilled'?listData<any>(stageResult.value):[];if(stageResult.status==='fulfilled')setStages(available);else failures.push('этапы');if(recordResult.status==='fulfilled')setRecords(listData<any>(recordResult.value));else failures.push('рекорды');if(settingsResult.status==='fulfilled')setSettings(settingsResult.value?.settings??settingsResult.value??{});else failures.push('настройки сайта');setSelectedStageId(current=>available.some((x:any)=>x.id===current)?current:'');if(failures.length)setError('Не удалось загрузить: '+failures.join(', ')+'. Проверьте соединение и обновите страницу.')}).finally(()=>{if(alive)setLoading(false)});return()=>{alive=false}},[page]);
 useEffect(()=>{if(page!=='stage-detail'||!stageDetailId){setStageDetailData(null);setStageDetailLoading(false);setStageDetailSettledId(null);setStageDetailError('');return}let alive=true;setStageDetailData(null);setStageDetailError('');setStageDetailSettledId(null);setStageDetailLoading(true);apiGet<any>('/stages/public/'+encodeURIComponent(stageDetailId)).then(r=>{if(alive)setStageDetailData(r?.data??r?.stage??r)}).catch(e=>{if(alive&&(e as {status?:number})?.status!==404)setStageDetailError('Не удалось загрузить карточку этапа. Проверьте соединение и попробуйте ещё раз.')}).finally(()=>{if(alive){setStageDetailSettledId(stageDetailId);setStageDetailLoading(false)}});return()=>{alive=false}},[page,stageDetailId,stageDetailRetry]);
 useEffect(()=>{if(page!=='home')return;const completed=()=>setWinnersReady({stages,settings});const block=(settings.homepage?.blocks??[]).find((b:any)=>b.id==='latest-results');if(block?.enabled===false){setLatestResults([]);completed();return}const candidates=stages.filter((s:any)=>(s.status==='PUBLISHED'||s.status==='COMPLETED')&&s.resultsPublishedAt&&!s.isDeleted).sort((a:any,b:any)=>new Date(b.date).getTime()-new Date(a.date).getTime());let alive=true;setLatestResults([]);const loadWinners=async()=>{for(const stage of candidates){try{const response=await apiGet<any>('/results/stage/'+encodeURIComponent(stage.id));if(!alive)return;const winners=selectHomepageResults(listData<any>(response)).slice(0,6);if(winners.length){setLatestResults(winners);completed();return}}catch{/* An empty or inaccessible newer stage must not hide older published results. */}}if(alive){setLatestResults([]);completed()}};void loadWinners();return()=>{alive=false}},[page,stages,settings]);
 useEffect(()=>{
  if(page!=='home')return;
  const completed=()=>setLiveReady({stages,settings});
  const clear=()=>{setLiveSnapshot({stageId:'',rows:[],stageClasses:[]});completed()};
  const block=(settings.homepage?.blocks??[]).find((b:any)=>b.id==='live-results');
  if(settings.liveResults?.enabled===false||block?.enabled===false||settings.homepage?.showLiveResults===false){clear();return}
  const explicitStageId=settings.liveResults?.stageId;
  const candidates=stages.filter((s:any)=>(!explicitStageId||s.id===explicitStageId)&&(s.status==='PUBLISHED'||s.status==='COMPLETED')&&!s.isDeleted&&(s.resultsPublishedAt||Boolean(explicitStageId))).sort((a:any,b:any)=>new Date(b.date).getTime()-new Date(a.date).getTime());
  if(!candidates.length){clear();return}
  let alive=true,running=false;
  const load=async()=>{
   if(running)return;running=true;
   try{
    let selected=candidates[0],selectedRows:any[]=[];
    for(const stage of candidates){
     try{
      const rows=stage.resultsPublishedAt?listData<any>(await apiGet<any>('/results/stage/'+encodeURIComponent(stage.id))):[];
      if(!alive)return;
      if(rows.length||explicitStageId){selected=stage;selectedRows=rows;break}
     }catch{/* Keep searching older published stages when automatic selection is enabled. */}
     if(explicitStageId)break;
    }
    let stageClasses:any[]=[];
    try{
     const response=await apiGet<any>('/stages/public/'+encodeURIComponent(selected.id));
     const detail=response?.data??response?.stage??response;
     if(detail?.id===selected.id&&Array.isArray(detail.stageClasses))stageClasses=detail.stageClasses;
    }catch{/* The published rows still identify their own directions. */}
    if(alive){setLiveSnapshot({stageId:selected.id,rows:selectedRows,stageClasses});completed()}
   }finally{running=false}
  };
  void load();
  const interval=Math.min(60,Math.max(5,Number(settings.liveResults?.refreshSeconds)||5))*1000;
  const timer=window.setInterval(()=>void load(),interval);
  return()=>{alive=false;window.clearInterval(timer)};
 },[page,stages,settings]);
 useEffect(()=>{if(page!=='home')return;const completed=()=>setPeopleReady(settings);let alive=true;apiGet<any>('/participants').then(r=>{if(alive){setParticipants(listData<any>(r));completed()}}).catch(()=>{if(alive){setParticipants([]);completed()}});return()=>{alive=false}},[page,settings]);
 useEffect(()=>{
  if(page!=='results'||!autoDiscoverResults||selectedStageId||loading)return;
  let alive=true;
  setResultsDiscoveryError(false);
  void discoverPublishedResults(stages,async id=>listData<any>(await apiGet<any>('/results/stage/'+encodeURIComponent(id)))).then(outcome=>{
    if(!alive)return;
    setSelectedStageId(outcome.stageId??'');
    setResultsDiscoveryError(!outcome.stageId&&outcome.failedIds.length>0);
    setAutoDiscoverResults(false);
  }).catch(()=>{if(alive){setResultsDiscoveryError(true);setAutoDiscoverResults(false)}});
  return()=>{alive=false};
 },[page,autoDiscoverResults,selectedStageId,loading,stages,resultsRetryVersion]);
 useEffect(()=>{
  if(page!=='results')return;
  if(!selectedStageId){setResults([]);setResultsLoading(false);setResultsFetchError(false);setResultsSettledStage(null);return}
  let alive=true;setResults([]);setResultsLoading(true);setResultsFetchError(false);setResultsSettledStage(null);
  apiGet<any>('/results/stage/'+encodeURIComponent(selectedStageId))
   .then(r=>{if(alive)setResults(listData<any>(r))})
   .catch(()=>{if(alive)setResultsFetchError(true)})
   .finally(()=>{if(alive){setResultsSettledStage(selectedStageId);setResultsLoading(false)}});
  return()=>{alive=false};
 },[page,selectedStageId,resultsRetryVersion]);
 const publicStages=stages.filter((s:any)=>s.status==='PUBLISHED'||s.status==='COMPLETED'),stageSeasons=[...new Set(publicStages.map((s:any)=>Number(s.season?.year||new Date(s.date).getFullYear())).filter(Number.isFinite))].sort((a,b)=>b-a),chosenStageSeason=stageSeason==='LATEST'?String(stageSeasons[0]??''):stageSeason,seasonStages=publicStages.filter((s:any)=>stageSeason==='ALL'||String(s.season?.year||new Date(s.date).getFullYear())===chosenStageSeason).sort((a:any,b:any)=>new Date(b.date).getTime()-new Date(a.date).getTime()),publishedStages=publicStages.filter((s:any)=>s.status==='PUBLISHED'),upcoming=publishedStages.filter((s:any)=>new Date(s.date).getTime()>=Date.now()).sort((a:any,b:any)=>new Date(a.date).getTime()-new Date(b.date).getTime()).slice(0,3);
 const visibleCalendarStages=filterCalendarStages(seasonStages,calendarFilter,calendarQuery).filter(s=>!savedStagesOnly||savedStages.ids.includes(s.id));
 const navItems=visiblePublicNavigationItems(settings.navigation);const blockEnabled=(id:string,fallback=true)=>{const item=(settings.homepage?.blocks??[]).find((b:any)=>b.id===id);return item?item.enabled!==false:fallback};const blockTitle=(id:string,fallback:string)=>((settings.homepage?.blocks??[]).find((b:any)=>b.id===id)?.title||fallback);const blockOrder=(id:string,fallback:number)=>{const i=(settings.homepage?.blocks??[]).findIndex((b:any)=>b.id===id);return i<0?fallback:i};
 const siteValue=(...keys:string[])=>{for(const key of keys){const v=settings?.[key]?.value??settings?.[key];if(typeof v==='string'&&v.trim())return v}return ''};
 const formatStageDate=(value:any)=>{const d=new Date(value);return Number.isNaN(d.getTime())?'Дата уточняется':new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(d)};
 const pageTitle=page==='usd-id'?'Постоянный USD ID':page==='community'?communityTitle(route.split('/')[1]):page==='not-found'?'Страница не найдена':page==='stages'?'Этапы чемпионата':page==='stage-detail'?'Карточка этапа':page==='results'?'Результаты соревнований':page==='records'?'Рекорды USD':page==='rules'?'Правила и документы':page==='privacy'?'Политика обработки персональных данных':page==='terms'?'Пользовательское соглашение':page==='consent'?'Согласие на обработку персональных данных':'Звук. Мощность. Характер.';
 const publicLogo=logoOverride||settings.branding?.logoUrl||publicLogoUrl;
 const streamUrl=String(settings.stream?.embedUrl||'').trim();let safeStreamUrl='';try{const parsed=new URL(streamUrl);if(parsed.protocol==='https:'&&parsed.hostname&&!parsed.hostname.endsWith('.workers.dev')&&!parsed.hostname.endsWith('.up.railway.app'))safeStreamUrl=parsed.href}catch{}
 const showHomeSplash=page==='home'&&(!homeMinDelayPassed||!brandReady||!homeVisualReady||loading||winnersReady?.stages!==stages||winnersReady?.settings!==settings||liveReady?.stages!==stages||liveReady?.settings!==settings||peopleReady!==settings);
 return <PremiumProvider go={go} placeholders={settings.branding?.placeholders}><div className="usd usd-live">{showHomeSplash&&<div className="usd-home-boot-overlay" role="status" aria-label="Загружается USD"><Splash fixedLogo/></div>}<PublicMetadata path={path} settings={settings} stage={page==='stage-detail'?((stageDetailData?.id===stageDetailId?stageDetailData:null)||publicStages.find((item:any)=>item.id===stageDetailId)||null):null}/><PremiumHeader route={route} go={go} user={user} items={navItems} settings={settings}/>
  {page==='home'?<main id="public-content" tabIndex={-1} className={"p-home-main"+(showHomeSplash?" is-booting":" is-ready")} aria-busy={showHomeSplash} inert={showHomeSplash} style={showHomeSplash?{visibility:"hidden"}:undefined}>{error&&<div className="u-container p-error" role="alert">{error}</div>}<PremiumHome settings={settings} stages={stages} results={latestResults} records={records} participants={participants} liveResults={liveSnapshot.rows} liveResultsStageId={liveSnapshot.stageId} liveStageClasses={liveSnapshot.stageClasses} loading={loading} heroActive={!showHomeSplash}/></main>:<main id="public-content" tabIndex={-1} className={"u-container public-page p-inner-page public-page-"+page}>
   <div className="public-page-heading"><span className="public-page-kicker">USD · ОФИЦИАЛЬНЫЙ САЙТ</span><h1>{pageTitle}</h1></div>
   {error&&<div role="alert" className="public-page-error">{error}</div>}
   {page==='usd-id'&&<UsdIdLanding token={route.split('/')[2]} user={user} go={go}/>}
   {page==='community'&&<PublicCommunity key={path.split('?')[0]} path={path} settings={settings} loadingSettings={loading}/>}
   {page==='not-found'&&<div className="p-empty"><p>Проверьте адрес страницы или вернитесь к календарю соревнований.</p><button className="u-btn" onClick={()=>go('/stages')}>Все этапы ↗</button></div>}
   {(page==='privacy'||page==='terms'||page==='consent')&&(loading?<PageSkeleton layout="document" label="Загружаем документ"/>:(()=>{const key=page==='privacy'?'privacyText':page==='terms'?'termsText':'consentText';const text=String(settings.legal?.[key]??'').trim();return <article className="public-legal-document">{text?<div className="public-legal-text">{text.split(/\n{2,}/).map((paragraph:string,index:number)=><p key={index}>{paragraph}</p>)}</div>:<div className="public-empty-state">{settings.legal?.legalApproved===true?'Документ пока не опубликован. Администратор USD должен добавить утверждённый текст в разделе «Настройки сайта → Юридическое».':'Документ находится на согласовании организатора и пока не является утверждённым. Регистрация аккаунтов временно недоступна.'}</div>}<nav className="public-legal-document-links" aria-label="Юридические документы">{publicLegalPageDocumentPath(page,settings.legal)&&<a className="u-btn u-quiet" href={publicLegalPageDocumentPath(page,settings.legal)!}>Открыть документ ↗</a>}<a className="u-btn u-quiet" href="/documents">Все документы USD ↗</a></nav>{settings.legal?.ipName&&<p className="public-legal-operator">Оператор: {settings.legal.ipName}{settings.legal.inn?' · ИНН '+settings.legal.inn:''}{settings.legal.ogrnip?' · ОГРНИП '+settings.legal.ogrnip:''}{settings.legal?.operatorAddress?' · Адрес: '+settings.legal.operatorAddress:''}{settings.legal?.personalDataEmail?' · По персональным данным: '+settings.legal.personalDataEmail:''}</p>}</article>})())}
   {page==='stages'&&<div className="public-stage-season-filter"><label htmlFor="stage-season-public">Сезон</label><select id="stage-season-public" value={stageSeason} onChange={e=>{const value=e.target.value;setStageSeason(value);go('/stages?season='+encodeURIComponent(value))}}><option value="LATEST">Последний сезон{stageSeasons.length?' · '+stageSeasons[0]:''}</option><option value="ALL">Все сезоны</option>{stageSeasons.map(year=><option key={year} value={year}>{year} год</option>)}</select><span>{loading?'Загрузка…':visibleCalendarStages.length+' этапов'}</span></div>}
   {page==='stages'&&<div className="usd-discovery-controls"><button type="button" className="u-btn u-quiet" aria-pressed={savedStagesOnly} onClick={()=>{setSavedStagesOnly(v=>!v);if(!savedStagesOnly){setStageSeason('ALL');go('/stages?season=ALL')}}}>{savedStagesOnly?'Все этапы':'Сохранённые этапы'} ({savedStages.ids.filter(id=>stages.some(s=>s.id===id)).length})</button><div className="usd-discovery-filters" role="group" aria-label="Статус этапа">{([['all','Все этапы'],['open','Открыта регистрация'],['completed','Завершённые']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={calendarFilter===id} onClick={()=>setCalendarFilter(id)}>{label}</button>)}</div><div className="usd-discovery-search"><label>Поиск этапа<input type="search" value={calendarQuery} placeholder="Название, город, площадка" onChange={event=>setCalendarQuery(event.target.value)}/></label>{(calendarQuery||calendarFilter!=='all')&&<button type="button" className="u-btn u-quiet" onClick={()=>{setCalendarQuery('');setCalendarFilter('all')}}>Сбросить фильтры</button>}</div></div>}
   {page==='stages'&&!loading&&<StageGeography stages={visibleCalendarStages}/>}
   {page==='stages'&&(loading?<PageSkeleton layout="calendar" label="Загружаем этапы"/>:visibleCalendarStages.length?<div className="public-stage-grid">{visibleCalendarStages.map((s:any)=><article key={s.id} className="public-stage-card usd-stage-card-approved" role="link" tabIndex={0} aria-label={'Подробнее об этапе '+s.name} onClick={()=>go('/stages/'+encodeURIComponent(s.id))} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();go('/stages/'+encodeURIComponent(s.id))}}} style={{cursor:'pointer'}}><div className="usd-stage-poster">{settings.homepage?.stagePosters?.[s.id]||settings.branding?.placeholders?.stage?<PublicPhoto className="public-stage-list-poster" kind="stage" src={settings.homepage?.stagePosters?.[s.id]} alt={'Афиша '+s.name}/>:<div className="public-stage-list-poster public-stage-list-poster-placeholder"><span>USD</span><strong>{s.name}</strong><small>{formatStageDate(s.date)}</small></div>}</div><div className="usd-stage-card-copy"><div className="public-stage-card-top"><span>ЭТАП {s.stageNumber} <i>·</i> {s.season?.year||new Date(s.date).getFullYear()}</span><span className={s.status!=='COMPLETED'&&s.registrationOpen?'public-stage-status is-open':'public-stage-status'}>{s.status==='COMPLETED'?'ЭТАП ЗАВЕРШЁН':s.registrationOpen?'РЕГИСТРАЦИЯ ОТКРЫТА':'ОПУБЛИКОВАН'}</span></div><div className="usd-stage-card-info"><h2>{s.name}</h2><div className="public-stage-date">{formatStageDate(s.date)}</div><p className="public-stage-location">{[s.city,s.venue].filter(Boolean).join(' · ')||'Место проведения уточняется'}</p>{s.description&&<p className="public-stage-description">{s.description}</p>}{s.address&&<p className="public-stage-address">{s.address}</p>}</div><div className="public-stage-actions"><button className="public-stage-secondary usd-stage-more" onClick={e=>{e.stopPropagation();go('/stages/'+encodeURIComponent(s.id))}}>Подробнее об этапе <span>↗</span></button>{s.status!=='COMPLETED'&&s.registrationOpen&&<button className="public-stage-primary" onClick={e=>{e.stopPropagation();go('/login?next='+encodeURIComponent('/participant/register?stageId='+s.id))}}>Зарегистрироваться на этап <span>↗</span></button>}{s.resultsPublishedAt&&<button className={s.status==='COMPLETED'?'public-stage-primary usd-stage-results':'public-stage-secondary usd-stage-results'} onClick={e=>{e.stopPropagation();setSelectedStageId(s.id);setAutoDiscoverResults(false);go('/results?stageId='+encodeURIComponent(s.id))}}>Результаты этапа <span>↗</span></button>}</div></div></article>)}</div>:<div className="public-empty-state">{seasonStages.length?'Нет этапов по выбранным фильтрам.':'Опубликованных этапов пока нет.'}</div>)}
   {page==='stage-detail'&&(()=>{const stage=(stageDetailData?.id===stageDetailId?stageDetailData:null)||publicStages.find((item:any)=>item.id===stageDetailId);return stageDetailSettledId===stageDetailId&&stageDetailError?<div className="p-error" role="alert"><p>{stageDetailError}</p><button className="u-btn u-quiet" onClick={()=>setStageDetailRetry(n=>n+1)}>Попробовать ещё раз</button></div>:(stageDetailLoading||stageDetailSettledId!==stageDetailId)&&!stage?<PageSkeleton layout="stage-detail" label="Загружаем карточку этапа"/>:stage?<PublicEventCenter key={stage.id} stage={stage} settings={settings} go={go} rules={<PublicStageRulesSnapshot snapshot={stage.rulesSnapshot} currentPublished={settings.registration?.rulesDocument?.published} preferHistorical={stage.status==='COMPLETED'} stageName={stage.name}/>}/>:<div className="public-empty-state">Этап не найден или больше не опубликован.</div>})()}{page==='results'&&<div className="public-results-workspace" data-results-state={loading||autoDiscoverResults&&!selectedStageId||resultsLoading||Boolean(selectedStageId&&resultsSettledStage!==selectedStageId)?'loading':resultsDiscoveryError||resultsFetchError||error&&!selectedStageId?'error':selectedStageId&&results.length?'ready':'empty'} aria-busy={loading||autoDiscoverResults&&!selectedStageId||resultsLoading||Boolean(selectedStageId&&resultsSettledStage!==selectedStageId)}>
    <ResultsStagePicker stages={publicStages} value={selectedStageId} onChange={id=>go('/results?stageId='+encodeURIComponent(id))} formatDate={formatStageDate}/>
    {loading||autoDiscoverResults&&!selectedStageId||resultsLoading||Boolean(selectedStageId&&resultsSettledStage!==selectedStageId)?<PageSkeleton layout="scoreboard" label={autoDiscoverResults&&!selectedStageId?'Ищем последние опубликованные результаты':'Загружаем результаты'}/>
    :resultsDiscoveryError||resultsFetchError?<div className="public-page-error" role="alert"><p>Не удалось загрузить результаты из-за соединения с сервером. Данные не потеряны.</p><button className="u-btn u-quiet" type="button" onClick={()=>{setResultsDiscoveryError(false);setResultsFetchError(false);if(selectedStageId)setResultsRetryVersion(v=>v+1);else{setAutoDiscoverResults(true);setResultsRetryVersion(v=>v+1)}}}>Повторить загрузку результатов</button></div>
    :!selectedStageId?<p className="public-muted-empty">Пока нет опубликованных результатов. Выберите этап из списка.</p>
    :results.length?<PublicScoreboard key={selectedStageId} rows={results} stage={publicStages.find(s=>s.id===selectedStageId)}>{(rows,gapFor)=><PublicResultCards rows={rows} variant="stage" go={go} gapFor={gapFor}/>}</PublicScoreboard>
    :<p className="public-muted-empty">Опубликованных результатов по выбранному этапу пока нет.</p>}
   </div>}{page==='records'&&(loading?<PageSkeleton layout="records" label="Загружаем рекорды"/>:records.length?<PublicMeasurements rows={records}>{rows=><PublicRecordCards rows={rows} go={go}/>}</PublicMeasurements>:<p className="public-muted-empty">Рекорды пока не опубликованы.</p>)}{page==='rules'&&(loading?<PageSkeleton layout="document" label="Загружаем регламент"/>:<PublicRulesPage settings={settings} go={go} rulesText={settings.registration?.rulesText||siteValue('public-rules','rules-text','rules')}/>)}
  </main>}
  <PremiumFooter settings={settings} user={user} route={route}/>
 </div></PremiumProvider>;
}


function PublicResultCards({rows,variant,go,gapFor}:{rows:any[];variant:'live'|'latest'|'stage';go?:(path:string)=>void;gapFor?:(row:any)=>number|null}){
 return <div className={`public-result-grid public-result-grid-${variant}`}>{rows.map((r:any,i:number)=>{
  const participant=r.participant||r.registration?.participant;
  const name=[participant?.lastName,participant?.firstName,participant?.middleName].filter(Boolean).join(' ')||'Участник USD';
  const resultCar=r.registration?.car??r.car;
  const car=[resultCar?.brand,resultCar?.model].filter(Boolean).join(' ')||'Автомобиль не указан';
  const classItem=r.registrationClass?.class||r.class;
  const className=classItem?.name||'Класс не указан';
  const value=publicResultValue(r.value??r.score??r.result?.value??(typeof r.result==='string'||typeof r.result==='number'?r.result:null));
  const place=gapFor?officialPlace(r):r.place??r.position??null;
  const placeLabel=place!==null&&place!==undefined&&Number.isFinite(Number(place))?String(place).padStart(2,'0'):'—';
  const stageName=r.registration?.stage?.name||r.stage?.name||'';
  const stageDate=r.registration?.stage?.date||r.stage?.date;
  const stageId=r.registration?.stage?.id||r.stage?.id||r.stageId||r.registration?.stageId;
  const context=[stageName,stageDate?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric'}).format(new Date(stageDate)):null].filter(Boolean).join(' · ');
  const target=stageId?'/results?stageId='+encodeURIComponent(String(stageId)):'/results';
  const interactive=Boolean(go&&variant!=='stage');
  const gap=gapFor?.(r)??null;
  const unit=gapFor?scoreUnit(r):publicResultUnit(r.unit||classItem?.unit,classItem);
  return <article className={"public-result-card"+(interactive?' is-interactive':'')} key={r.id||i} role={interactive?'link':undefined} tabIndex={interactive?0:undefined} aria-label={interactive?`Результат: ${className}, место ${placeLabel}. Открыть результаты этапа.`:undefined} onClick={interactive?()=>go?.(target):undefined} onKeyDown={interactive?(e)=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();go?.(target)}}:undefined}>
   <div className="public-result-card-top"><span className="public-result-place">{placeLabel}<small>МЕСТО</small></span><span className="public-result-class">{className}</span></div>
   <div className="public-result-measure"><strong>{value}</strong><span>{unit}</span>{gap!==null&&<small className="public-result-gap">{place===1&&gap===0?'Лидер':(gap===0?'':'−')+publicResultValue(gap)+' '+unit}</small>}</div>
   <div className="public-result-card-bottom"><div className="public-result-person">{variant==='stage'&&location.pathname.startsWith('/admin')?<AdminEntityLink kind="participant" id={participant?.id}><strong>{name}</strong></AdminEntityLink>:participant?.id&&participant.isPublic!==false?<PublicLink to={'/participants/'+encodeURIComponent(participant.id)} onClick={(e:React.MouseEvent<HTMLAnchorElement>)=>e.stopPropagation()} className="public-result-profile-link"><strong>{name}</strong></PublicLink>:<strong>{name}</strong>}<span>{variant==='stage'&&location.pathname.startsWith('/admin')?<AdminEntityLink kind="car" id={resultCar?.id??r.registration?.carId}>{car}</AdminEntityLink>:gapFor&&participant?.isPublic===true&&resultCar?.isPublic===true&&resultCar?.isActive!==false&&resultCar?.id?<PublicLink className="score-car-link" to={'/cars/'+encodeURIComponent(resultCar.id)}>{car}</PublicLink>:car}</span>{context&&<span className="public-result-context">{context}</span>}</div>{interactive&&<span className="public-result-arrow" aria-hidden>↗</span>}</div>
  </article>
 })}</div>;
}
function PublicRecordCards({rows,go}:{rows:any[];go:(path:string)=>void}){
 return <div className="public-record-grid">{rows.map((r:any,i:number)=>{
  const value=publicResultValue(r.value??r.result?.value);
  const participant=r.participant||r.result?.registration?.participant;
  const name=[participant?.lastName,participant?.firstName,participant?.middleName].filter(Boolean).join(' ')||'Участник USD';
  const car=[r.car?.brand,r.car?.model].filter(Boolean).join(' ')||[r.result?.registration?.car?.brand,r.result?.registration?.car?.model].filter(Boolean).join(' ')||'Автомобиль не указан';
  const photoUrl=participant?.id&&participant?.isPublic!==false&&participant?.photoUrl?getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',participant.id):'';
  return <article className="public-record-card" key={r.id||i}>
   <div className="public-record-overline"><span>USD / Рекорд</span><span className="public-record-index">{String(i+1).padStart(2,'0')}</span></div>
   <div className="public-record-value">{value}<small>{publicResultUnit(r.unit||r.result?.unit||r.class?.unit,r.class||r.result?.registrationClass?.class)}</small></div>
   <div className="public-record-class">{r.class?.name||r.className||'Спортивный класс'}</div>
   <div className="public-record-divider"/>
   <div className="public-record-person-row">{photoUrl?<img className="public-record-avatar" src={photoUrl} alt={name} loading="lazy"/>:<span className="public-record-avatar public-record-avatar-placeholder">{String(name||'USD').slice(0,1).toUpperCase()}</span>}{participant?.id&&participant.isPublic!==false?<PublicLink to={'/participants/'+encodeURIComponent(participant.id)} className="public-record-person public-record-profile-link"><strong>{name}</strong></PublicLink>:<strong className="public-record-person">{name}</strong>}</div><span className="public-record-car">{car}</span>
   <span className="public-record-stage">{r.stage?.name||r.result?.registration?.stage?.name||'История USD'}</span>
  </article>
 })}</div>;
}

function registrationClassViewGroups(registration:any){
 const entries=(registration?.classes??[]).filter((entry:any)=>entry.class?.name||entry.name).slice().sort((a:any,b:any)=>{
  const numberA=Number(a.number?.number??registration.participantNumber??registration.number??0);
  const numberB=Number(b.number?.number??registration.participantNumber??registration.number??0);
  if(numberA!==numberB)return numberA-numberB;
  const directionA=a.class?.direction??{},directionB=b.class?.direction??{};
  const directionOrder=Number(directionA.sortOrder??0)-Number(directionB.sortOrder??0);
  if(directionOrder)return directionOrder;
  const nameA=String(a.class?.name??a.name??''),nameB=String(b.class?.name??b.name??'');
  const bassA=/bass\s*[-_]?\s*race/i.test(String(directionA.name??'')+' '+nameA);
  const bassB=/bass\s*[-_]?\s*race/i.test(String(directionB.name??'')+' '+nameB);
  if(bassA&&bassB){
   const num=(value:string)=>Number(value.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.'))||Number.MAX_SAFE_INTEGER;
   return num(nameA)-num(nameB)||nameA.localeCompare(nameB,'ru',{numeric:true});
  }
  const classOrder=Number(a.class?.sortOrder??0)-Number(b.class?.sortOrder??0);
  return classOrder||nameA.localeCompare(nameB,'ru',{numeric:true});
 });
 const byNumber=new Map<number,Map<string,any[]>>();
 for(const entry of entries){
  const number=Number(entry.number?.number??registration.participantNumber??registration.number??0);
  const direction=String(entry.class?.direction?.name??'Без направления');
  if(!byNumber.has(number))byNumber.set(number,new Map());
  const byDirection=byNumber.get(number)!;
  if(!byDirection.has(direction))byDirection.set(direction,[]);
  byDirection.get(direction)!.push(entry);
 }
 return [...byNumber.entries()].sort((a,b)=>a[0]-b[0]).map(([number,byDirection])=>({
  number,
  directions:[...byDirection.entries()].map(([name,items])=>({name,items})).sort((a,b)=>{
   const aOrder=Number(a.items[0]?.class?.direction?.sortOrder??0),bOrder=Number(b.items[0]?.class?.direction?.sortOrder??0);
   return aOrder-bOrder||a.name.localeCompare(b.name,'ru');
  })
 }));
}
function RegistrationClassesView({registration,compact=false}:{registration:any;compact?:boolean}){
 const groups=registrationClassViewGroups(registration);
 if(!groups.length)return <span className="registration-classes-empty">Классы не указаны</span>;
 return <div className={'participant-registration-number-groups'+(compact?' is-compact':'')}>
  {groups.map(group=><section className="participant-registration-number-group" key={group.number}>
   <div className="participant-registration-number-title">НОМЕР {String(group.number||registration.participantNumber||0).padStart(3,'0')}</div>
   {group.directions.map(direction=><div className="participant-registration-direction-group" key={direction.name}>
    <span>{direction.name}</span><strong>{direction.items.map((item:any)=>item.class?.name||item.name).join(', ')}</strong>
   </div>)}
  </section>)}
 </div>;
}

const getMissingConfigurationRequirement=missingConfigurationRequirementForClass;

function ParticipantPortalHeader({user,portalLogo,setPortalLogo,onGoSite,onGoAdmin,onRefresh,onLogout}:{user:User;portalLogo:string;setPortalLogo:(value:string)=>void;onGoSite:()=>void;onGoAdmin:()=>void;onRefresh?:()=>void;onLogout:()=>Promise<void>}){const headerRef=useHeaderSize('--usd-member-header-size');return <header ref={headerRef} className="participant-portal-header usd-member-header"><button className="public-brand" onClick={onGoSite} aria-label="Перейти на публичный сайт"><span className="participant-brand-logo"><img src={portalLogo||"/usd/usd-original.png"} alt="USD" onError={()=>setPortalLogo("")}/></span><span><strong>ЛИЧНЫЙ КАБИНЕТ</strong><small>ULTIMATE SOUND DESTRUCTION</small></span></button><div className="participant-header-actions"><span>{user.email}</span>{onRefresh&&<button className="secondary-button compact participant-refresh" aria-label="Обновить данные" onClick={onRefresh}><RefreshCw size={14}/>Обновить</button>}{hasAdminPanelAccess(user)&&<button className="secondary-button compact participant-admin-switch" onClick={onGoAdmin} aria-label="Перейти в админ-панель"><ShieldAlert size={15}/><span>Админ-панель</span></button>}<button className="secondary-button compact participant-site-return" onClick={onGoSite}>На сайт <ChevronRight size={14}/></button><button className="secondary-button compact participant-logout" aria-label="Выйти из аккаунта" onClick={()=>void onLogout()}><LogOut size={14}/>Выйти</button></div></header>}

function ParticipantPortal({user,path,go,onUserChange,onLogout}:{user:User;path:string;go:(path:string)=>void;onUserChange:(u:User)=>void;onLogout:()=>Promise<void>}){
 const photoPlaceholders=usePhotoPlaceholders();
 const[name,setName]=useState(''),[newLastName,setNewLastName]=useState(''),[newFirstName,setNewFirstName]=useState(''),[newMiddleName,setNewMiddleName]=useState(''),[confirmNewProfile,setConfirmNewProfile]=useState(false),[hasSearchedProfiles,setHasSearchedProfiles]=useState(false),[candidates,setCandidates]=useState<any[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[portalLogo,setPortalLogo]=useState(()=>readBrandLogo()),[phoneCountry,setPhoneCountry]=useState('RU');
 const[participant,setParticipant]=useState<any>(null),[cars,setCars]=useState<any[]>([]),[registrations,setRegistrations]=useState<any[]>([]),[stages,setStages]=useState<any[]>([]);
 const [portalLoadedFor,setPortalLoadedFor]=useState<string|null>(null);
 const portalInitialLoading=portalLoadedFor!==user.participantId;
 const tab=participantTab(path);const profileSection=participantProfileSection(path);const setTab=(value:ParticipantTab)=>go('/participant?tab='+value);
 const[profile,setProfile]=useState<any>({}),[qrRegistrationId,setQrRegistrationId]=useState('');
 const [registrationFilter,setRegistrationFilter]=useState<RegistrationFilter>('all'),[registrationQuery,setRegistrationQuery]=useState('');
 const visibleRegistrations=filterMemberRegistrations(registrations,registrationFilter,registrationQuery);
 const registrationCounts=registrations.reduce((counts,r)=>{counts[registrationGroup(r)]++;return counts},{active:0,history:0,cancelled:0});
 const [registrationToCancel,setRegistrationToCancel]=useState<{id:string;stageName?:string;trigger:HTMLButtonElement}|null>(null);
 const [registrationCancelError,setRegistrationCancelError]=useState('');
 const [registrationCancelling,setRegistrationCancelling]=useState(false);
 const registrationCancelPending=useRef(false);
 useEffect(()=>{setRegistrationToCancel(null);setRegistrationCancelError('')},[path]);
 const[registerStage,setRegisterStage]=useState<any|null>(null),[stageClasses,setStageClasses]=useState<any[]>([]),[registerCarId,setRegisterCarId]=useState(''),[configurations,setConfigurations]=useState<any[]>([]),[registerConfigId,setRegisterConfigId]=useState(''),[registerClassIds,setRegisterClassIds]=useState<string[]>([]);const[rulesAccepted,setRulesAccepted]=useState(false);const[newsletterConsent,setNewsletterConsent]=useState(false),[savingNewsletterConsent,setSavingNewsletterConsent]=useState(false);const[legalConsentState,setLegalConsentState]=useState<any>({legalReady:false,version:null,privacyAccepted:false,termsAccepted:false}),[stagePrivacyConsent,setStagePrivacyConsent]=useState(false),[stageTermsAccepted,setStageTermsAccepted]=useState(false);
 const[protocolConsentState,setProtocolConsentState]=useState<any>({legalReady:false,version:null,accepted:false}),[protocolConsentChecked,setProtocolConsentChecked]=useState(false),[stageProtocolConsentChecked,setStageProtocolConsentChecked]=useState(false),[savingProtocolConsent,setSavingProtocolConsent]=useState(false);
 const [saving,setSaving]=useState(false);
 const [pendingProfilePhoto,setPendingProfilePhoto]=useState<File|null>(null);
 const [linkRequests,setLinkRequests]=useState<Array<{id:string;participantId:string;status:string}>>([]);
 const [activeDisqualifications,setActiveDisqualifications]=useState<ActiveDisqualification[]>([]);
 const [disqualificationState,setDisqualificationState]=useState<'loading'|'ready'|'error'>('loading');
 const profileSearchRequest=useRef(0);
 const registrationCarRequest=useRef(0),registrationStageRequest=useRef(0),registrationSubmitPending=useRef(false);
 const [draftRevision,setDraftRevision]=useState(0);
 const draftStageId=registerStage?.id;
 useEffect(()=>{if(path.split('?')[0]==='/participant/register'&&draftStageId&&new URLSearchParams(path.split('?')[1]||'').get('stageId')===draftStageId&&registerCarId&&!loading&&!saving){saveRegistrationDraft(user.id,draftStageId,{carId:registerCarId,configurationId:registerConfigId,classIds:registerClassIds})}},[path,user.id,draftStageId,registerCarId,registerConfigId,registerClassIds,loading,saving]);
 const [stagesState,setStagesState]=useState<'loading'|'ready'|'error'>('loading');
 const [feedback,setFeedback]=useState('');
 useEffect(()=>{setFeedback('');setPendingProfilePhoto(null)},[path]);
 const portalPhotoUrls=useRef<Set<string>>(new Set());
 const portalPendingPhotoUrls=useRef<Set<string>>(new Set()),portalLoadGeneration=useRef(0);
 // Authenticated image object URLs are never stored in profile JSON. After a
 // refresh, revoke only the URLs no longer used by the rendered dashboard.
 // Revoke all remaining previews on navigation or logout.
 useEffect(()=>{
  const active=new Set<string>(
   [participant?.photoUrl,...cars.map((car:any)=>car.photoUrl)]
    .filter((url):url is string=>typeof url==='string'&&url.startsWith('blob:')),
  );
  for(const url of portalPhotoUrls.current)if(!active.has(url))releasePrivateMediaUrl(url);
  portalPhotoUrls.current=active;
  for(const url of active)portalPendingPhotoUrls.current.delete(url);
 },[participant?.photoUrl,cars]);
 useEffect(()=>()=>{portalLoadGeneration.current++;for(const url of portalPhotoUrls.current)releasePrivateMediaUrl(url);portalPhotoUrls.current.clear();for(const url of portalPendingPhotoUrls.current)releasePrivateMediaUrl(url);portalPendingPhotoUrls.current.clear()},[]);
 const report=(e:any,fallback:string)=>setError(e instanceof Error?e.message:fallback);
 const loadPortal=async()=>{const generation=++portalLoadGeneration.current;const current=()=>generation===portalLoadGeneration.current;for(const url of portalPendingPhotoUrls.current)releasePrivateMediaUrl(url);portalPendingPhotoUrls.current.clear();setLoading(true);setStagesState('loading');setDisqualificationState('loading');setError('');try{const jobs=await Promise.allSettled([apiGet<any>('/participants/me'),apiGet<any>('/participants/me/cars'),apiGet<any>('/registrations/me'),apiGet<any>('/stages/public'),apiGet<any>('/auth/newsletter-consent'),apiGet<any>('/auth/legal-consent'),apiGet<any>('/disqualifications/me'),apiGet<any>('/auth/protocol-consent')]);if(!current())return;const photoTasks:Array<()=>Promise<void>>=[];const p=jobs[0].status==='fulfilled'?jobs[0].value:null;const nextParticipant=p?.participant??p?.data?.participant??null;setParticipant(nextParticipant?{...nextParticipant,photoUrl:null}:null);if(nextParticipant?.photoUrl){photoTasks.push(async()=>{const url=await getMediaUrl('PARTICIPANT_PHOTO',nextParticipant.id);if(!current()){releasePrivateMediaUrl(url);return}portalPendingPhotoUrls.current.add(url);setParticipant((old:any)=>old?.id===nextParticipant.id?{...old,photoUrl:url}:old)})}setProfile(nextParticipant?{lastName:nextParticipant.lastName??'',firstName:nextParticipant.firstName??'',middleName:nextParticipant.middleName??'',birthDate:nextParticipant.birthDate?String(nextParticipant.birthDate).slice(0,10):'',city:nextParticipant.city??'',phone:nextParticipant.phone??'',isPublic:nextParticipant.isPublic!==false}:{});if(nextParticipant?.phone)setPhoneCountry(countryForPhone(nextParticipant.phone));else setPhoneCountry('RU');if(jobs[1].status==='fulfilled'){const rows=listData<any>(jobs[1].value);setCars(rows.map((car:any)=>({...car,photoUrl:null})));for(const car of rows){if(car.photoUrl)photoTasks.push(async()=>{const url=await getMediaUrl('CAR_PHOTO',car.id);if(!current()){releasePrivateMediaUrl(url);return}portalPendingPhotoUrls.current.add(url);setCars(previous=>previous.map((item:any)=>item.id===car.id?{...item,photoUrl:url}:item))})}}if(jobs[2].status==='fulfilled')setRegistrations(listData<any>(jobs[2].value));if(jobs[3].status==='fulfilled'){setStages(listData<any>(jobs[3].value));setStagesState('ready')}else{setStages([]);setStagesState('error')}if(jobs[4].status==='fulfilled')setNewsletterConsent(Boolean(jobs[4].value?.consent));if(jobs[5].status==='fulfilled')setLegalConsentState(jobs[5].value);else setLegalConsentState({legalReady:false,version:null,privacyAccepted:false,termsAccepted:false});if(jobs[7].status==='fulfilled')setProtocolConsentState(jobs[7].value);else setProtocolConsentState({legalReady:false,version:null,accepted:false});if(jobs[6].status==='fulfilled'){setActiveDisqualifications(listData<ActiveDisqualification>(jobs[6].value));setDisqualificationState('ready')}else{setActiveDisqualifications([]);setDisqualificationState('error')}const failed=jobs.slice(0,3).some(x=>x.status==='rejected');if(failed)setError('Часть данных не загрузилась. Нажмите «Обновить», чтобы повторить запрос.');void runBoundedTasks(photoTasks,3,current)}catch(e){if(current()){setDisqualificationState('error');report(e,'Не удалось загрузить личный кабинет')}}finally{if(current()){setPortalLoadedFor(user.participantId??null);setLoading(false)}}};
 useEffect(()=>{let active=true;getPublicSiteAsset('branding-logoUrl').then(r=>{if(!active||!r?.url)return;cacheBrandLogo(r.url);setPortalLogo(r.url)}).catch(()=>{});return()=>{active=false}},[]);
 useEffect(()=>{if(user.participantId)void loadPortal()},[user.participantId]);
 const confirmProtocolConsent=async()=>{
   if(!protocolConsentChecked){setError('Сначала отдельно подтвердите согласие на публикацию официального протокола');return}
   setSavingProtocolConsent(true);setError('');
   try{
     const saved=await apiPatch<any>('/auth/protocol-consent',{consent:true,version:protocolConsentState.version});
     setProtocolConsentState({...saved,legalReady:true});
     setProtocolConsentChecked(false);
     setFeedback('Отдельное согласие на ФИО и официальный результат подтверждено.');
   }catch(e){report(e,'Не удалось подтвердить согласие на официальный протокол')}
   finally{setSavingProtocolConsent(false)}
 };
 const revokeProtocolConsent=async()=>{
   setSavingProtocolConsent(true);setError('');
   try{
     const result=await apiPatch<any>('/auth/protocol-consent',{consent:false});
     setProtocolConsentState((old:any)=>({...old,...result,accepted:false}));
     setFeedback('Отзыв зафиксирован. Новые заявки будут заблокированы. По опубликованным протоколам обратитесь к оператору.');
   }catch(e){report(e,'Не удалось зафиксировать отзыв')}
   finally{setSavingProtocolConsent(false)}
 };
 const search=async()=>{const requestId=++profileSearchRequest.current;const query=name.trim();setConfirmNewProfile(false);setHasSearchedProfiles(false);setCandidates([]);setError('');setLoading(true);try{const r=await findHistoricalProfileCandidates(query);if(requestId===profileSearchRequest.current){setCandidates(r.candidates??[]);setHasSearchedProfiles(true)}}catch(e){if(requestId===profileSearchRequest.current)report(e,'Не удалось выполнить поиск')}finally{if(requestId===profileSearchRequest.current)setLoading(false)}};
 const requestLink=async(id:string,note:string)=>{await apiPost('/profile-links',{participantId:id,note});const rows=await apiGet<any>('/profile-links/mine');setLinkRequests(listData(rows));};
 useEffect(()=>{if(user.participantId)return;let active=true;apiGet<any>('/profile-links/mine').then(rows=>{if(active)setLinkRequests(listData(rows))}).catch(()=>{});return()=>{active=false}},[user.participantId]);
 const link=async(id:string)=>{setError('');setLoading(true);try{await linkHistoricalProfile(id);const r=await refresh();if(r?.user)onUserChange(r.user)}catch(e){report(e,'Не удалось привязать профиль')}finally{setLoading(false)}};
 const create=async()=>{if(!confirmNewProfile){setConfirmNewProfile(true);return}const lastName=newLastName.trim(),firstName=newFirstName.trim(),middleName=newMiddleName.trim();if(!lastName||!firstName){setError('Заполните фамилию и имя отдельно');return}setLoading(true);setError('');try{await apiPost('/participants/me',{lastName,firstName,middleName:middleName||null,isPublic:true});const r=await refresh();if(r?.user)onUserChange(r.user)}catch(e){report(e,'Не удалось создать профиль')}finally{setLoading(false)}};
 const uploadProfilePhoto=async(file:File):Promise<boolean>=>{const validationError=validateImageUpload(file);if(validationError){setError(validationError);return false}if(!participant?.id){setError('Сначала создайте профиль участника');return false}setSaving(true);setError('');try{await uploadEntityPhoto('PARTICIPANT_PHOTO',participant.id,file);await loadPortal();return true}catch(e){report(e,'Не удалось загрузить фото профиля');return false}finally{setSaving(false)}};
 const saveNewsletterPreference=async(next:boolean)=>{setSavingNewsletterConsent(true);setError('');try{const result=await apiPatch<any>('/auth/newsletter-consent',{consent:next});setNewsletterConsent(Boolean(result?.consent));}catch(e){report(e,'Не удалось сохранить настройки рассылки')}finally{setSavingNewsletterConsent(false)}};
 const saveProfile=async()=>{setFeedback('');if(!isValidInternationalPhone(String(profile.phone??''))){setError('Введите корректный международный номер телефона: от 7 до 15 цифр, можно с +, пробелами и скобками.');return}setSaving(true);setError('');try{await apiPatch('/participants/me',{firstName:profile.firstName,lastName:profile.lastName,middleName:profile.middleName||null,birthDate:profile.birthDate||null,city:profile.city||null,phone:profile.phone||null,isPublic:profile.isPublic});await loadPortal();setFeedback('Профиль сохранён.')}catch(e){report(e,'Не удалось сохранить профиль')}finally{setSaving(false)}};
 const registrationBlockForStage=(stage:any):string|null=>{
  if(disqualificationState!=='ready')return disqualificationState==='error'?'Не удалось проверить допуск. Регистрация временно недоступна до обновления данных.':'Проверяем допуск к соревнованиям…';
  const ban=blockingDisqualification(activeDisqualifications,stage);
  return ban?disqualificationBlockMessage(ban):null;
 };
 const beginRegistration=async(stage:any,navigate=true)=>{
  // Revalidate on entry: the organizer may have issued a decision since login.
  let currentDisqualifications:ActiveDisqualification[];
  try{const result=await apiGet<any>('/disqualifications/me');currentDisqualifications=listData<ActiveDisqualification>(result);setActiveDisqualifications(currentDisqualifications);setDisqualificationState('ready')}
  catch{setDisqualificationState('error');setRegisterStage(stage);setError('Не удалось проверить действующие дисквалификации. Регистрация заблокирована до повторной проверки.');return}
  const ban=blockingDisqualification(currentDisqualifications,stage);
  if(ban){setRegisterStage(stage);setError(disqualificationBlockMessage(ban));if(navigate)go('/participant/register?stageId='+encodeURIComponent(stage.id));return}

  const missing=overdueEquipment(registrations,stage.id);
  if(missing){setError('Перед следующей регистрацией заполните оборудование прошлого этапа. Откройте незавершённую заявку ниже.');setTab('registrations');return}
  const requestId=++registrationStageRequest.current;registrationCarRequest.current++;setError('');setRegisterStage(stage);setRulesAccepted(false);setStagePrivacyConsent(false);setStageTermsAccepted(false);setStageProtocolConsentChecked(false);setRegisterClassIds([]);setRegisterCarId('');setRegisterConfigId('');setConfigurations([]);setStageClasses([]);setLoading(true);if(navigate)go('/participant/register?stageId='+encodeURIComponent(stage.id));try{const r=await apiGet<any>('/stages/'+encodeURIComponent(stage.id)+'/classes');if(requestId===registrationStageRequest.current)setStageClasses(listData<any>(r))}catch(e){if(requestId===registrationStageRequest.current)report(e,'Не удалось загрузить классы этапа')}finally{if(requestId===registrationStageRequest.current)setLoading(false)}};
 const chooseRegistrationCar=async(id:string,draft?:RegistrationDraft)=>{const requestId=++registrationCarRequest.current;setRegisterCarId(id);setRegisterConfigId('');setRegisterClassIds([]);setConfigurations([]);if(!id){setLoading(false);return}setLoading(true);try{const r=await apiGet<any>('/cars/'+encodeURIComponent(id)+'/configurations');const rows=listData<any>(r);if(requestId!==registrationCarRequest.current)return;const available=rows.flatMap((c:any)=>((c.versions??[]).filter((v:any)=>v.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING').map((v:any)=>({id:v.id,label:(c.name||'Конфигурация')+' · версия '+v.version,version:v.version,configurationName:c.name,headUnits:v.headUnits??[],audioComponents:v.audioComponents??[],amplifiers:v.amplifiers??[],batteries:v.batteries??[],generators:v.generators??[]}))));setConfigurations(available);if(draft){const config=available.find((c:any)=>c.id===draft.configurationId);if(config){setRegisterConfigId(config.id);setRegisterClassIds(restoreDraftClasses(draft.classIds,stageClasses,item=>!getMissingConfigurationRequirement(item,config)))}setRulesAccepted(false);setStagePrivacyConsent(false);setStageTermsAccepted(false);setStageProtocolConsentChecked(false);} }catch(e){if(requestId===registrationCarRequest.current)report(e,'Не удалось загрузить конфигурации автомобиля')}finally{if(requestId===registrationCarRequest.current)setLoading(false)}};
 const submitRegistration=async()=>{if(registrationSubmitPending.current)return;const block=registrationBlockForStage(registerStage);if(block){setError(block);return}if(!registerStage||!registerCarId||!registerConfigId||!registerClassIds.length){setError('Выберите автомобиль, версию конфигурации и хотя бы один класс');return}const selectedConfig=configurations.find((item:any)=>item.id===registerConfigId);const selectedClasses=registerClassIds.map(id=>stageClasses.find((item:any)=>item.isActive!==false&&(item.classId??item.class?.id)===id)).filter(Boolean);if(!selectedConfig||selectedClasses.length!==registerClassIds.length){setError('Состав заявки устарел. Выберите актуальные оборудование и классы.');return}for(const item of selectedClasses){const missing=getMissingConfigurationRequirement(item,selectedConfig);if(missing){setError(missing);return}}if(primaryNumberClassCount(registerClassIds,stageClasses)>MAX_PRIMARY_NUMBER_CLASSES){setError('На основном номере не более 5 классов. Дополнительные BassRace получат другие номера.');return}if(!legalConsentState.legalReady){setError('Регистрация временно недоступна: юридические документы не утверждены организатором');return}if((!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&(!stagePrivacyConsent||!stageTermsAccepted)){setError('Подтвердите согласие на обработку данных и принятие пользовательского соглашения');return}const protocolPlan=planRegistrationProtocolConsent(protocolConsentState,stageProtocolConsentChecked);if(protocolPlan.error){setError(protocolPlan.error);return}if(!rulesAccepted){setError('Подтвердите ознакомление с общим регламентом соревнований');return}if(registrations.some((r:any)=>r.status!=='CANCELLED'&&(r.stageId===registerStage.id||r.stage?.id===registerStage.id)&&r.carId===registerCarId)){setError('Этот автомобиль уже зарегистрирован на выбранный этап. Выберите другой автомобиль.');return}registrationSubmitPending.current=true;setSaving(true);setError('');let registrationSubmitted=false;try{if(!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted){const accepted=await apiPatch<any>('/auth/legal-consent',{privacyConsent:true,termsAccepted:true});setLegalConsentState(accepted)}if(protocolPlan.needsSave){const acceptedProtocol=await apiPatch<any>('/auth/protocol-consent',{consent:true,version:protocolPlan.version});if(acceptedProtocol?.accepted!==true)throw new Error('Согласие на официальный протокол не подтверждено сервером');setProtocolConsentState({...acceptedProtocol,legalReady:true});setStageProtocolConsentChecked(false)}registrationSubmitted=true;const saved:{id:string}=await apiPost('/registrations/me',{stageId:registerStage.id,participantId:user.participantId,carId:registerCarId,configurationVersionId:registerConfigId,classIds:registerClassIds,source:'PRE_REGISTRATION',rulesAccepted});if(!saved?.id)throw new Error('API не подтвердил номер регистрации. Обновите список регистраций перед повторной отправкой.');clearRegistrationDraft(user.id,registerStage.id);setRegisterStage(null);go('/participant/registration-success?registrationId='+encodeURIComponent(saved.id));await loadPortal()}catch(e){
  const body=(e as {responseBody?:{code?:string}})?.responseBody;
  if(body?.code==='PREVIOUS_CONFIGURATION_REQUIRED'){
    setError('Необходимо заполнить конфигурацию с прошлого этапа. Откройте карточку незавершённой заявки на вкладке «Регистрации».');
    setRegisterStage(null);setTab('registrations');
  }else {
   // A committed registration can outlive its lost HTTP response. Read back the
   // exact active stage/car before showing success; never repeat the POST.
   let restored=false;
   try{
    const status=(e as {status?:number})?.status;
    if(!registrationSubmitted||(typeof status==='number'&&status<500))throw e;
    const rows=listData<any>(await apiGet<any>('/registrations/me'));
    const existing=rows.find((item:any)=>{
     if(item.status!=='ACTIVE'||item.stageId!==registerStage.id||item.carId!==registerCarId||item.configurationVersionId!==registerConfigId)return false;
     const classIds=new Set<string>((item.classes??[]).map((entry:any)=>entry.classId??entry.class?.id));
     return classIds.size===registerClassIds.length&&registerClassIds.every(id=>classIds.has(id));
    });
    if(existing?.id){clearRegistrationDraft(user.id,registerStage.id);setRegistrations(rows);setRegisterStage(null);go('/participant/registration-success?registrationId='+encodeURIComponent(existing.id));restored=true}
   }catch{/* The original failure stays visible when verification is unavailable. */}
   if(!restored)report(e,'Не удалось зарегистрироваться на этап');
  }}finally{registrationSubmitPending.current=false;setSaving(false)}};
 const isCarRegisteredOnStage=(carId:string,stage:any=registerStage)=>Boolean(stage&&registrations.some((r:any)=>r.status!=='CANCELLED'&&(r.stageId===stage.id||r.stage?.id===stage.id)&&r.carId===carId)); const registerCarAlreadyRegistered=isCarRegisteredOnStage(registerCarId); const hasActiveRegistration=(stage:any)=>registrations.some((r:any)=>r.status!=='CANCELLED'&&(r.stageId===stage.id||r.stage?.id===stage.id)); const hasAllCarsRegistered=(stage:any)=>{const activeCars=cars.filter((c:any)=>c.isActive!==false);return activeCars.length>0&&activeCars.every((c:any)=>registrations.some((r:any)=>r.status!=='CANCELLED'&&(r.stageId===stage.id||r.stage?.id===stage.id)&&r.carId===c.id))};
 const beginRegistrationCancellation=(r:any,trigger:HTMLButtonElement)=>{
  setRegistrationCancelError('');setRegistrationToCancel({id:r.id,stageName:r.stage?.name,trigger});
 };
 const cancelRegistration=async()=>{
  if(!registrationToCancel||registrationCancelPending.current)return;
  registrationCancelPending.current=true;setRegistrationCancelling(true);setRegistrationCancelError('');
  try{
   await apiDelete('/registrations/me/'+encodeURIComponent(registrationToCancel.id));
   setRegistrations(previous=>previous.map((registration:any)=>registration.id===registrationToCancel.id?{...registration,status:'CANCELLED'}:registration));
   setRegistrationToCancel(null);
   await loadPortal();
  }catch(e){setRegistrationCancelError(e instanceof Error?e.message:'Не удалось отменить регистрацию')}
  finally{registrationCancelPending.current=false;setRegistrationCancelling(false)}
 };
 const registrationCancellation=registrationToCancel&&<ActionConfirmation dark trigger={registrationToCancel.trigger}
  title="Отменить регистрацию?" description={registrationToCancel.stageName
   ?`Заявка на этап «${registrationToCancel.stageName}» будет отменена. Пропуск перестанет действовать.`
   :'Заявка будет отменена. Пропуск перестанет действовать.'}
  busy={registrationCancelling} error={registrationCancelError} confirmLabel={registrationCancelling?'Отменяем…':'Да, отменить'}
  onCancel={()=>setRegistrationToCancel(null)} onConfirm={()=>void cancelRegistration()}/>;

 const date=(value:any)=>value?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(new Date(value)):'Дата уточняется';
 const routePath=path.split('?')[0];
 useEffect(()=>{if(routePath!=='/participant/register'||stagesState!=='ready')return;const stageId=new URLSearchParams(path.split('?')[1]||'').get('stageId');if(registerStage?.id===stageId)return;const stage=stages.find((x:any)=>x.id===stageId);if(stage)void beginRegistration(stage,false);else{registrationStageRequest.current++;setRegisterStage(null);setLoading(false)}},[routePath,path,stages,stagesState,registerStage]);
 if(tab==='team')return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantIntro tab="team"/><ParticipantNavigation tab="team" go={go}/><MyTeamPage canJoin={!!user.participantId}/></main></div>;
 if(!user.participantId)return <FirstLoginOnboarding
  email={user.email} portalLogo={portalLogo} canAccessAdmin={hasAdminPanelAccess(user)}
  searchName={name} candidates={candidates} loading={loading}
  hasSearchedProfiles={hasSearchedProfiles} confirmNewProfile={confirmNewProfile}
  newLastName={newLastName} newFirstName={newFirstName} newMiddleName={newMiddleName} error={error}
  onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}
  onSearchNameChange={value=>{profileSearchRequest.current++;setLoading(false);setName(value);setHasSearchedProfiles(false);setConfirmNewProfile(false);setNewLastName('');setNewFirstName('');setNewMiddleName('');setCandidates([]);if(error)setError('')}}
  onSearch={()=>void search()} onLink={id=>void link(id)}
  onRequestLink={requestLink} linkRequests={linkRequests}
  onCreate={()=>void create()} onCancelCreate={()=>setConfirmNewProfile(false)}
  onNewLastNameChange={setNewLastName} onNewFirstNameChange={setNewFirstName}
  onNewMiddleNameChange={setNewMiddleName}
 />;

 if(routePath==='/participant/register'){
  const isBassRaceClass=isBassRaceStageOption;
  const getDirectionName=(item:any)=>{const c=item.class??item;return c.direction?.name||c.directionName||'Без направления'};
  const classGroups=Object.values(stageClasses.filter((x:any)=>x.isActive!==false).reduce((acc:Record<string,{name:string;items:any[]}>,item:any)=>{const name=getDirectionName(item);if(!acc[name])acc[name]={name,items:[]};acc[name].items.push(item);return acc},{}));
  const selectedDirections=new Set(registerClassIds.map(id=>stageClasses.find((x:any)=>(x.classId??x.class?.id)===id)).filter((x:any)=>x&&!isBassRaceClass(x)).map((x:any)=>getDirectionName(x)));
  const selectedConfig= configurations.find((item:any)=>item.id===registerConfigId);
  const stageBlock=registerStage?registrationBlockForStage(registerStage):null;
  const savedDraft=registerStage&&!registerCarId&&!loading&&!stageBlock?readRegistrationDraft(user.id,registerStage.id):null;
  const canRestoreDraft=Boolean(savedDraft&&cars.some((car:any)=>car.id===savedDraft.carId&&car.isActive!==false)&&!isCarRegisteredOnStage(savedDraft.carId));
  const missingForClass=(item:any)=>{if(!registerCarId)return 'Сначала выберите автомобиль';if(!registerConfigId||!selectedConfig)return 'Сначала выберите конфигурацию автомобиля';return getMissingConfigurationRequirement(item,selectedConfig)};
  return <div className="participant-portal usd-member registration-page">
   <ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/>
   <main className="participant-portal-main registration-page-main"><ParticipantNavigation tab="registrations" go={go}/>
    <button className="registration-back-link" onClick={()=>go('/participant')}><ChevronRight size={15}/> Личный кабинет / Регистрация</button>
    <section className="registration-hero"><div className="registration-hero-copy"><span className="eyebrow">USD · ОФИЦИАЛЬНАЯ ЗАЯВКА</span><h1>Регистрация на этап</h1><p>Три шага до старта. Автомобиль, классы и подтверждение заявки.</p><div className="registration-hero-meta"><span><ClipboardCheck size={15}/>{registerStage?.name||'Подготовка заявки'}</span><span><CalendarDays size={15}/>{date(registerStage?.date)}</span></div></div><div className="registration-hero-mark"><span>USD</span><small>COMPETITION</small></div></section>
    {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/>{error}</div>}
    {stagesState==='error'?<section className="registration-card participant-empty" role="alert"><h2>Не удалось загрузить этапы</h2><p>Проверьте соединение и повторите загрузку.</p><button className="secondary-button" onClick={()=>void loadPortal()}>Повторить загрузку</button></section>:stagesState==='ready'&&!registerStage?<section className="registration-card participant-empty"><h2>Этап не найден</h2><p>Ссылка устарела или этап больше не опубликован. Выберите доступный этап в календаре.</p><button className="primary-button" onClick={()=>go('/stages')}>Выбрать этап</button></section>:stageBlock?<section className="registration-card member-disqualification-alert" role="alert"><ShieldAlert size={27}/><h2>Регистрация запрещена</h2><p>{stageBlock}</p><button type="button" className="secondary-button" onClick={()=>go('/participant?tab=profile')}>Посмотреть решение в профиле</button></section>:!registerStage||(loading&&!stageClasses.length)?<PageSkeleton layout="form" label="Подготавливаем форму регистрации"/>:cars.length>0&&cars.every((c:any)=>isCarRegisteredOnStage(c.id))?<section className="registration-card participant-empty"><CheckCircle2 size={30}/><h2>Все ваши автомобили уже зарегистрированы</h2><p>На этот этап уже поданы заявки на каждый автомобиль в гараже. Откройте их, чтобы проверить классы и состав системы.</p><div className="entry-navigation"><button className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Открыть мои заявки</button><button className="secondary-button" onClick={()=>go('/participant/car/new')}>Добавить другой автомобиль</button></div></section>:<RegistrationFlow key={registerStage.id} stage={registerStage} date={date(registerStage.date)} busy={saving||loading} carId={registerCarId} configurationId={registerConfigId} repeatVehicle={Boolean(registerCarId&&registrations.some((r:any)=>(r.carId??r.car?.id)===registerCarId))} onEditConfiguration={()=>go('/participant/configurations?carId='+encodeURIComponent(registerCarId))} vehicleReady={Boolean(registerCarId&&registerConfigId&&!registerCarAlreadyRegistered)} classesReady={registerClassIds.length>0&&primaryNumberClassCount(registerClassIds,stageClasses)<=MAX_PRIMARY_NUMBER_CLASSES} carName={displayCarName(cars.find((c:any)=>c.id===registerCarId),'')} configurationName={selectedConfig?.label||''} classNames={registerClassIds.map(id=>{const item=stageClasses.find((x:any)=>(x.classId??x.class?.id)===id);return (item?.class??item)?.name||'Класс'})} vehicle={<section className="registration-card">{savedDraft&&<div className="entry-configuration-review" key={draftRevision}><strong>Незавершённая заявка</strong><p>{canRestoreDraft?'Можно восстановить выбор автомобиля, оборудования и доступных классов. Согласия подтверждаются заново.':'Автомобиль из черновика больше недоступен для этой заявки.'}</p><div className="entry-navigation">{canRestoreDraft&&<button type="button" className="secondary-button" disabled={saving||loading} onClick={()=>void chooseRegistrationCar(savedDraft.carId,savedDraft)}>Восстановить черновик</button>}<button type="button" className="text-button" onClick={()=>{clearRegistrationDraft(user.id,registerStage.id);setDraftRevision(v=>v+1)}}>Удалить черновик</button></div></div>}<label className="registration-field"><span>Ваш автомобиль</span><select aria-label="Ваш автомобиль" value={registerCarId} onChange={e=>{if(!e.target.value)clearRegistrationDraft(user.id,registerStage.id);void chooseRegistrationCar(e.target.value)}} required><option value="">Выберите автомобиль</option>{cars.map((c:any)=><option key={c.id} value={c.id} disabled={isCarRegisteredOnStage(c.id)}>{c.brand} {c.model} · {c.registrationNumber}{isCarRegisteredOnStage(c.id)?' — уже зарегистрирован':''}</option>)}</select>{!cars.length&&<button type="button" className="text-button" onClick={()=>go('/participant/car/new')}>Добавить автомобиль ↗</button>}{registerCarAlreadyRegistered&&<small className="form-error-inline">Этот автомобиль уже зарегистрирован на выбранный этап. Выберите другой автомобиль.</small>}</label><label className="registration-field"><span>Сохранённое оборудование</span><select aria-label="Сохранённое оборудование" value={registerConfigId} onChange={e=>{setRegisterConfigId(e.target.value);setRegisterClassIds([])}} required disabled={!registerCarId}><option value="">Выберите конфигурацию</option>{configurations.map((c:any)=><option key={c.id} value={c.id}>{c.label}</option>)}</select>{registerCarId&&!configurations.length&&!loading&&<small>Сначала сохраните оборудование этого автомобиля.</small>}{registerCarId&&!configurations.length&&!loading&&<button type="button" className="text-button" onClick={()=>go('/participant/configurations?carId='+encodeURIComponent(registerCarId))}>Настроить оборудование ↗</button>}{registerConfigId&&<small>Перед заявкой проверьте состав системы: сабвуфер нужен для SPL, BassRace и Storm Wall; фронт — для BFSPL; тыл — для BDW SPL. Полнота конфигурации проверяется автоматически.</small>}</label></section>} classes={<section className="registration-card registration-classes-card"><p className="registration-class-count" role="status">Всего классов: {registerClassIds.length}. На основном номере: {primaryNumberClassCount(registerClassIds,stageClasses)} из {MAX_PRIMARY_NUMBER_CLASSES}. Дополнительные BassRace получают отдельные номера.</p>
       {classGroups.length?classGroups.map((group:any,index:number)=><div className="registration-direction" key={group.name}><div className="registration-direction-head"><span className="registration-direction-index">{String(index+1).padStart(2,'0')}</span><div><h3>{group.name}</h3><p>{group.name.toLowerCase().replace(/\s/g,'').replace(/[_-]/g,'').includes('bassrace')?'Можно выбрать несколько классов этого направления':'Выберите один класс в этом направлении'}</p></div></div><div className="registration-class-grid">{group.items.map((x:any)=>{const c=x.class??x,id=x.classId??c.id,checked=registerClassIds.includes(id),bass=isBassRaceClass(x),direction=getDirectionName(x),missing=missingForClass(x),disabled=(!checked&&!bass&&selectedDirections.has(direction))||(!checked&&Boolean(missing))||(!checked&&registerClassIds.length>=MAX_REGISTRATION_CLASSES)||(!checked&&!bass&&primaryNumberClassCount([...registerClassIds,id],stageClasses)>MAX_PRIMARY_NUMBER_CLASSES);return <label key={id} className={'registration-class-option'+(checked?' selected':'')+(disabled?' disabled':'')+(missing?' configuration-required':'')} title={missing||undefined}><input type="checkbox" checked={checked} disabled={disabled} onChange={e=>setRegisterClassIds(ids=>nextRegistrationClassIds(ids,id,e.target.checked,stageClasses))}/><span className="registration-class-check"><Check size={15}/></span><span className="registration-class-text"><strong>{c.name||'Класс'}</strong>{missing&&<small>{missing}</small>}</span><span className="registration-class-arrow"><ChevronRight size={16}/></span></label>})}</div></div>):<div className="participant-empty"><Gauge size={25}/><h3>Классы ещё не опубликованы</h3><p>Администратор пока не назначил классы этому этапу.</p></div>}
      </section>} confirmation={<aside className="registration-summary"><span className="eyebrow">ВАША ЗАЯВКА</span><h2>{registerStage?.name||'Этап USD'}</h2><div className="registration-summary-row"><span>Классы</span><strong>{registerClassIds.length}</strong></div><div className="registration-summary-classes">{registerClassIds.length?registerClassIds.map(id=>{const x=stageClasses.find((z:any)=>(z.classId??z.class?.id)===id);return <span key={id}>{(x?.class??x)?.name||'Класс'}</span>}):<p>Выберите хотя бы один класс</p>}</div><div className="registration-summary-row"><span>Автомобиль</span><strong>{cars.find((c:any)=>c.id===registerCarId)?displayCarName(cars.find((c:any)=>c.id===registerCarId),'Автомобиль'):'Не выбран'}</strong></div><div className="registration-summary-row"><span>Конфигурация</span><strong>{configurations.find((c:any)=>c.id===registerConfigId)?.label||'Не выбрана'}</strong></div><div className="registration-payment"><CheckCircle2 size={17}/><span><strong>Бесплатная онлайн-заявка</strong><small>Оплата участия — на месте проведения соревнования.</small></span></div>{!legalConsentState.legalReady&&<div className="form-error" role="alert"><AlertTriangle size={16}/>Юридические документы ещё не утверждены организатором. Регистрация временно недоступна.</div>}{legalConsentState.legalReady&&(!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&<div className="consent-stack"><strong>Обязательные согласия</strong><label className="consent-option"><input type="checkbox" checked={stagePrivacyConsent} onChange={e=>setStagePrivacyConsent(e.target.checked)} required/><span>Согласен(на) на обработку персональных данных и ознакомился(лась) с <a href="/privacy" target="_blank" rel="noreferrer">политикой</a> и <a href="/consent" target="_blank" rel="noreferrer">текстом согласия</a>.</span></label><label className="consent-option"><input type="checkbox" checked={stageTermsAccepted} onChange={e=>setStageTermsAccepted(e.target.checked)} required/><span>Принимаю <a href="/terms" target="_blank" rel="noreferrer">пользовательское соглашение</a>.</span></label></div>}{legalConsentState.legalReady&&legalConsentState.privacyAccepted&&legalConsentState.termsAccepted&&<p className="muted">Актуальные согласия на обработку данных и пользовательское соглашение подтверждены (версия {legalConsentState.version}).</p>}{!protocolConsentState.accepted&&<div className="notice registration-protocol-block" role="alert"><AlertTriangle size={17}/><div><strong>Прежде чем зарегистрироваться, отдельно подтвердите публикацию ФИО и официального результата.</strong><p>Разрешение действует только для выбранной редакции документа. Фото, реклама и открытый профиль не обязательны.</p><p><a href="/documents/officialProtocolConsent" target="_blank" rel="noopener noreferrer">Прочитать отдельное согласие на официальные протоколы</a></p>{!protocolConsentState.legalReady&&<p role="alert">Документ пока не утверждён организатором. Заявка временно недоступна.</p>}{protocolConsentState.requiresRepresentative&&<p role="alert">Несовершеннолетнему требуется согласие законного представителя. Регистрацию с подписанным согласием оформит организатор на площадке.</p>}<label className="consent-option"><input type="checkbox" checked={stageProtocolConsentChecked} disabled={!protocolConsentState.legalReady||protocolConsentState.requiresRepresentative||saving||loading} onChange={e=>setStageProtocolConsentChecked(e.target.checked)}/><span>Я прочитал(а) отдельное согласие и разрешаю публикацию моих ФИО, класса, места и официального результата в протоколах соревнований USD.</span></label><p><small>Настроить другие добровольные разрешения можно в личном кабинете, во вкладке «Согласия».</small></p></div></div>}<label className="consent-option registration-rules-consent"><input type="checkbox" checked={rulesAccepted} onChange={e=>setRulesAccepted(e.target.checked)} required/><span>Я ознакомился(лась) с <a href="/rules" target="_blank" rel="noreferrer">регламентом USD</a> и правилами выбранных классов.</span></label><p className="muted registration-public-protocol-notice" role="note">После официальной публикации итогов этапа USD в спортивном протоколе размещаются ФИО, класс, место и измеренный результат участника при наличии применимого правового основания. Публичный протокол не означает согласия на открытую личную карточку, фото или рекламу. Подробнее — в <a href="/privacy" target="_blank" rel="noreferrer">политике обработки персональных данных</a> и <a href="/rules" target="_blank" rel="noreferrer">регламенте</a>.</p><button className="primary-button registration-submit" disabled={saving||loading||!registerStage?.registrationOpen||!registerCarId||registerCarAlreadyRegistered||!registerConfigId||!registerClassIds.length||!rulesAccepted||Boolean(planRegistrationProtocolConsent(protocolConsentState,stageProtocolConsentChecked).error)||!legalConsentState.legalReady||((!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&(!stagePrivacyConsent||!stageTermsAccepted))} onClick={()=>void submitRegistration()}>{saving?<><Loader2 className="spin" size={16}/>Отправляем заявку…</>:!registerStage?.registrationOpen?'Регистрация закрыта':<><Check size={16}/>Подтвердить регистрацию</>}</button><button className="registration-cancel" onClick={()=>go('/participant')}>Отменить и вернуться</button></aside>} />}
   </main>
  </div>;
 }
 if(routePath==='/participant/registration-success'){
  const registrationId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('registrationId')??''}catch{return''}})();
  const registration=registrations.find((item:any)=>item.id===registrationId);
  const registrationShell=(content:ReactNode)=><div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantNavigation tab="registrations" go={go}/>{content}</main></div>;
  if((portalInitialLoading||loading||stagesState==='loading')&&!registration)return registrationShell(<PageSkeleton layout="member-pass" label="Загружаем пропуск"/>);
  if(!registration)return registrationShell(<div className="participant-empty"><ClipboardCheck size={28}/><h2>Пропуск не найден</h2><p>Обновите страницу или откройте регистрацию в личном кабинете.</p><button type="button" className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Мои регистрации</button></div>);
  if(registration.status==='CANCELLED')return registrationShell(<div className="participant-empty"><h2>Регистрация отменена</h2><p>Пропуск для отменённой заявки недействителен.</p><button type="button" className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Мои регистрации</button></div>);
  return registrationShell(<RegistrationSuccess registration={registration} go={go}/>);
 }
 if(path.startsWith('/participant/registration')){
  const registrationId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('registrationId')??''}catch{return''}})();
  const registration=registrations.find((item:any)=>item.id===registrationId);
  if((portalInitialLoading||loading)&&!registration)return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main participant-registration-detail-page"><ParticipantNavigation tab="registrations" go={go}/><PageSkeleton layout="registration-detail" label="Загружаем заявку"/></main></div>;
  if(!registration)return <div className="participant-portal usd-member"><header className="participant-portal-header"><button className="secondary-button compact" onClick={()=>go('/participant?tab=registrations')}>← Мои регистрации</button></header><main className="participant-portal-main"><div className="participant-empty"><ClipboardCheck size={28}/><h2>Регистрация не найдена</h2><p>Обновите кабинет или вернитесь к списку регистраций.</p><button className="primary-button" onClick={()=>go('/participant?tab=registrations')}>К списку регистраций</button></div></main></div>;
  const assignedNumbers=(registration.numbers??[]).map((item:any)=>item.number).filter((value:any)=>value!==null&&value!==undefined).sort((a:number,b:number)=>a-b);
  const inspection=registration.stageInspection??registration.inspection;
  return <div className="participant-portal usd-member configurations-page-shell">
   <ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/>
   <main className="participant-portal-main participant-registration-detail-page"><ParticipantNavigation tab="registrations" go={go}/><button type="button" className="registration-back-link" onClick={()=>go('/participant?tab=registrations')}>← Мои регистрации</button>
    <div className="participant-section-head"><div><span className="eyebrow">ИСТОРИЯ USD · КАРТОЧКА ЗАЯВКИ</span><h1>{registration.stage?.name||'Регистрация на этап'}</h1><p className="muted">{date(registration.stage?.date)} · {[registration.stage?.city,registration.stage?.venue].filter(Boolean).join(' · ')||'Место проведения уточняется'}</p></div><span className={'badge '+(registration.status==='CANCELLED'?'bad':inspection?.status==='PASSED'?'good':'')}>{registration.status==='CANCELLED'?'Отменена':inspection?.status==='PASSED'?'Инспекция пройдена':inspection?.status==='FAILED'?'Инспекция не пройдена':'Ожидает инспекции'}</span></div>
    <section className="participant-section participant-registration-detail-card">
     <div className="participant-registration-detail-heading"><div><span className="eyebrow">АВТОМОБИЛЬ</span><h2>{[registration.car?.brand,registration.car?.model].filter(Boolean).join(' ')||'Автомобиль не указан'}</h2><p>{[registration.car?.registrationCountry,registration.car?.registrationNumber,registration.car?.color].filter(Boolean).join(' · ')||'Данные автомобиля не указаны'}</p></div><div className="participant-registration-number-badges">{(assignedNumbers.length?assignedNumbers:[registration.participantNumber]).map((number:any)=><span key={number}>№ {String(number??'—').padStart(3,'0')}</span>)}</div></div>
     <dl className="participant-registration-detail-grid"><div><dt>Участник</dt><dd>{[registration.participant?.lastName,registration.participant?.firstName,registration.participant?.middleName].filter(Boolean).join(' ')||'—'}</dd></div><div><dt>Команда</dt><dd>{registration.participant?.team||'—'}</dd></div><div><dt>Дата регистрации</dt><dd>{registration.registeredAt?new Date(registration.registeredAt).toLocaleString('ru-RU'):'—'}</dd></div><div><dt>Конфигурация</dt><dd>{registration.configurationVersion?.configuration?.name||registration.configurationSnapshot?.name||'Сохранённый снимок конфигурации'}</dd></div><div><dt>Допуск</dt><dd>{inspection?.status==='PASSED'?'Пройден':inspection?.status==='FAILED'?'Не пройден':'Ожидает проверки'}</dd></div><div><dt>Комментарий судьи</dt><dd>{inspection?.notes||'Нет комментария'}</dd></div></dl>
     <div className="participant-registration-detail-classes"><h3>Классы, закреплённые за номерами</h3><RegistrationClassesView registration={registration}/></div><MemberRegistrationSummary registration={registration}/><PendingEquipment registration={registration} onFinished={loadPortal} onGo={go}/>
     <div className="participant-registration-detail-actions">{registration.status!=='CANCELLED'&&<button type="button" className="primary-button" onClick={()=>go('/participant/registration-success?registrationId='+encodeURIComponent(registration.id))}>Открыть пропуск USD</button>}{registration.status!=='CANCELLED'&&<button type="button" className="secondary-button" onClick={()=>setQrRegistrationId(current=>current===registration.id?'':registration.id)}>{qrRegistrationId===registration.id?'Скрыть QR-код':'QR-код для инспекции'}</button>}{registration.status!=='CANCELLED'&&registration.stage?.registrationOpen&&<button type="button" className="danger-button" aria-expanded={registrationToCancel?.id===registration.id} disabled={loading||registrationCancelling} onClick={event=>beginRegistrationCancellation(registration,event.currentTarget)}>Отменить регистрацию</button>}{registrationToCancel?.id===registration.id&&registrationCancellation}</div>
     {qrRegistrationId===registration.id&&registration.status!=='CANCELLED'&&<div className="participant-registration-qr"><QRCodeSVG value={window.location.origin+'/admin/inspections?stageId='+encodeURIComponent(registration.stageId??registration.stage?.id??'')+'&registrationId='+encodeURIComponent(registration.id)} size={180} level="M"/><small>Покажите QR-код судье при прохождении инспекции</small></div>}
    </section>
   </main>
  </div>;
 }
 if(path.startsWith('/participant/car')){const carId=(()=>{try{return path.split('?')[0].endsWith('/new')?'new':new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();return <ParticipantCarPage carId={carId} go={go} user={user} onLogout={onLogout}/>;}
 if(path.startsWith('/participant/configurations')){const carId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main participant-configurations-main"><ParticipantNavigation tab="cars" go={go}/><ConfigurationsPage carId={carId} go={go} LoadingPage={LoadingPage} displayCarName={displayCarName}/></main></div>;}
 return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onRefresh={()=>void loadPortal()} onLogout={onLogout}/>
 <main className="participant-portal-main"><ParticipantIntro tab={tab} name={participant?.firstName}/>
 {activeDisqualifications.length>0&&<section className="member-disqualification-alert" role="alert" aria-label="Действующие дисквалификации"><div className="member-disqualification-heading"><ShieldAlert size={25}/><div><strong>ДИСКВАЛИФИКАЦИЯ</strong><h2>Ограничение участия в USD</h2></div></div><p>Новые регистрации запрещены на этапы, которые попадают под решение организатора.</p><ul>{activeDisqualifications.map(item=><li key={item.id}><strong>{disqualificationScopeLabel(item)}</strong>{item.scope==='SEASON'&&<span> · {stages.find((s:any)=>s.seasonId===item.seasonId)?.season?.year??'указанный сезон'}</span>}{item.scope==='STAGE'&&<span> · {stages.find((s:any)=>s.id===item.stageId)?.name??'указанный этап'}</span>}{item.reason&&<p>Причина: {item.reason}</p>}</li>)}</ul><small>Решение действует до официального отзыва администратором USD.</small></section>}
 {disqualificationState==='error'&&<section className="member-disqualification-alert" role="alert"><div className="member-disqualification-heading"><AlertTriangle size={24}/><strong>Не удалось проверить допуск к соревнованиям</strong></div><p>Новые регистрации временно заблокированы. Обновите данные профиля.</p><button className="secondary-button compact" onClick={()=>void loadPortal()}>Повторить проверку</button></section>}
 {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/>{error}</div>}
 {feedback&&<div className="member-feedback" role="status"><CheckCircle2 size={18}/><span>{feedback}</span></div>}
 {Boolean(user.participantId)&&<HistoricalFinalConfiguration key={user.participantId}/>}
  <ParticipantNavigation tab={tab} go={go}/>
 {tab==='profile'&&<ParticipantProfileNavigation section={profileSection} go={go}/>}
 {portalInitialLoading?<PageSkeleton layout={memberSkeletonLayout(tab,profileSection)} label="Загружаем личный кабинет"/>:<>
 {loading&&<p role="status" className="participant-loading">Обновляем данные…</p>}
 {tab==='overview'&&!loading&&overdueEquipment(registrations)&&<div className="member-equipment-warning" role="status"><AlertTriangle size={20}/><div><strong>Заполните оборудование с прошедшего этапа</strong><p>Результат сохранён. Перед следующими соревнованиями необходимо подтвердить конфигурацию автомобиля.</p><button className="secondary-button compact" onClick={()=>setTab('registrations')}>Перейти к незавершённой заявке</button></div></div>}
 {tab==='overview'&&<MemberDashboard participant={participant} cars={cars} registrations={registrations} stages={stages} onGo={go} onAddCar={()=>go('/participant/car/new')} onRegistration={()=>setTab('registrations')} onStageRegistration={stage=>void beginRegistration(stage)} registrationBlockForStage={registrationBlockForStage} placeholders={photoPlaceholders}/>}
  {tab==='profile'&&profileSection==='consents'&&<section className="participant-section" aria-label="Отдельное согласие на публикацию официального протокола">
  <div className="participant-section-head"><div><span className="eyebrow">НЕОБХОДИМО ДЛЯ РЕГИСТРАЦИИ НА ЭТАП</span><h2>ФИО и официальный результат</h2></div></div>
  <p>USD публикует утверждённые протоколы соревнований: фамилию, имя, отчество, номер участника, этап, направление, класс, место и измеренный результат (дБ или м/с), а также спортивные рекорды. Это отдельное подтверждение — оно не разрешает размещать фотографии, телефон, адрес, открытый профиль или рекламу.</p>
  <p><strong>Перед подтверждением прочитайте <a href="/documents/officialProtocolConsent" target="_blank" rel="noopener noreferrer">отдельный текст согласия на публикацию протоколов</a></strong> — перечень данных, срок действия, условия, запреты и порядок отзыва. Также доступны <a href="/rules" target="_blank" rel="noreferrer">регламент USD</a> и <a href="/privacy" target="_blank" rel="noreferrer">политика обработки персональных данных</a> с контактами оператора.</p>
  {protocolConsentState.accepted?<><p role="status">Согласие сохранено · юридическая версия {protocolConsentState.version}.</p><button className="secondary-button" type="button" disabled={savingProtocolConsent} onClick={()=>void revokeProtocolConsent()}>Отозвать подтверждение</button><p className="muted">Отзыв блокирует новые регистрации. Если ФИО уже опубликовано в протоколах, направьте требование об ограничении публикации оператору для проверки правового основания.</p></>:<>
    <label className="consent-option"><input type="checkbox" checked={protocolConsentChecked} onChange={e=>setProtocolConsentChecked(e.target.checked)} disabled={!protocolConsentState.legalReady||savingProtocolConsent}/><span>Отдельно разрешаю распространение моих ФИО и официальных спортивных результатов на сайте USD в составе протоколов и рекордов. Данное разрешение не включает фотографии и рекламу.</span></label>
    <button className="primary-button" type="button" disabled={!protocolConsentChecked||!protocolConsentState.legalReady||savingProtocolConsent} onClick={()=>void confirmProtocolConsent()}>{savingProtocolConsent?'Сохраняем…':'Подтвердить публикацию ФИО и результата'}</button>
    {!protocolConsentState.legalReady&&<p role="alert">Отдельное согласие на публикацию протоколов ещё не опубликовано либо юридические документы не утверждены. Подтверждение пока недоступно.</p>}
  </>}
 </section>}

 {tab==='profile'&&profileSection==='consents'&&participant&&<ParticipantPublicationPreferences key={participant.id}/>}
 {tab==='profile'&&profileSection==='personal'&&pendingProfilePhoto&&<ParticipantPhotoCropper
  file={pendingProfilePhoto} busy={saving}
  onCancel={()=>setPendingProfilePhoto(null)}
  onSave={async file=>{if(await uploadProfilePhoto(file)){setPendingProfilePhoto(null);setFeedback('Фотография профиля сохранена.')}else throw new Error('Upload failed')}}/>}
 {tab==='profile'&&profileSection==='personal'&&!pendingProfilePhoto&&<section className="participant-section" onChangeCapture={()=>setFeedback('')}><div className="participant-section-head"><div><span className="eyebrow">ЛИЧНЫЕ ДАННЫЕ</span><h2>Личные данные</h2></div></div>{participant&&<div className="member-profile-summary"><div><strong>{[participant.firstName,participant.lastName].filter(Boolean).join(' ')||'Участник USD'}</strong><small>{[participant.city,participant.team].filter(Boolean).join(' · ')||'Город и команда не указаны'}</small></div><span>{participant.isPublic===false?'Закрытый профиль':'Публичный профиль'}</span></div>}<div className="participant-form-grid">{[['lastName','Фамилия'],['firstName','Имя'],['middleName','Отчество'],['birthDate','Дата рождения'],['city','Город']].map(([key,label])=><label key={key}>{label}<input type={key==='birthDate'?'date':'text'} value={profile[key]??''} onChange={e=>setProfile((p:any)=>({...p,[key]:e.target.value}))}/></label>)}<label>Телефон<div className="participant-phone-field"><select aria-label="Страна телефона" value={phoneCountry} onChange={e=>{const next=e.target.value;setPhoneCountry(next);setProfile((p:any)=>({...p,phone:formatPhoneForCountry(p.phone??'',next,true)}))}}>{PHONE_COUNTRIES.map(([code,country,callingCode])=><option key={code} value={code}>{country} (+{callingCode})</option>)}</select><input type="tel" inputMode="tel" autoComplete="tel" placeholder={phoneCountry==='RU'?"+7 (999) 123-45-67":"Код страны и номер"} value={profile.phone??''} onChange={e=>{const phone=formatPhoneForCountry(e.target.value,phoneCountry);const parsed=parsePhoneNumberFromString(phone);if(parsed?.country&&PHONE_COUNTRIES.some(([code])=>code===parsed.country))setPhoneCountry(parsed.country);setProfile((p:any)=>({...p,phone}))}} maxLength={24}/></div><small>Выберите страну — код и формат номера подставятся автоматически. По умолчанию Россия (+7).</small></label></div><div className="participant-profile-photo-row"><div className="participant-profile-photo-preview"><PublicPhoto src={participant?.photoUrl} placeholderSrc={photoPlaceholders.participant} alt="Фото профиля" className="member-profile-photo" fallback={<span>{String(participant?.firstName||participant?.lastName||'USD').slice(0,1).toUpperCase()}</span>}/></div><div><strong>Фото профиля</strong><p>JPG, PNG или WebP, до 10 МБ.</p><label className="file-picker"><input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={e=>{const file=e.target.files?.[0];e.currentTarget.value='';if(!file)return;const invalid=validateImageUpload(file);if(invalid){setError(invalid);return}setPendingProfilePhoto(file)}}/><span>{saving?'Загружаем…':'Загрузить фото'}</span></label></div></div><label className="participant-public-toggle"><input type="checkbox" checked={!!profile.isPublic} onChange={e=>setProfile((p:any)=>({...p,isPublic:e.target.checked}))}/>Показывать профиль в публичной части USD</label><div className="participant-form-actions"><button className="primary-button" disabled={saving} onClick={()=>void saveProfile()}>{saving?'Сохраняем…':'Сохранить профиль'}</button></div></section>}
 {tab==='profile'&&(profileSection==='security'||profileSection==='sessions')&&<ParticipantAccountSecurity key={profileSection} email={user.email} onLogout={onLogout} section={profileSection}/>}
 {tab==='profile'&&profileSection==='consents'&&<>
    <section className="participant-section" aria-label="Общие юридические документы">
      <div className="participant-section-head"><div><span className="eyebrow">ДОКУМЕНТЫ USD</span><h2>Обработка данных и пользовательское соглашение</h2>
        <p>Здесь можно проверить ранее подтверждённые условия. Они не заменяют отдельного разрешения на распространение ФИО и результата.</p></div></div>
      <p><a href="/privacy" target="_blank" rel="noopener noreferrer">Политика обработки персональных данных</a> · <a href="/consent" target="_blank" rel="noopener noreferrer">Согласие на обработку данных</a> · <a href="/terms" target="_blank" rel="noopener noreferrer">Пользовательское соглашение</a></p>
      <p role="status">{legalConsentState.privacyAccepted&&legalConsentState.termsAccepted?'Общие условия подтверждены':'Требуется подтверждение актуальной редакции общих условий'}{legalConsentState.version?' · версия '+legalConsentState.version:''}.</p>
    </section>
    <section className="participant-section profile-consents-newsletter" aria-label="Согласие на рассылку">
      <div className="participant-section-head"><div><span className="eyebrow">ДОБРОВОЛЬНО</span><h2>Новости и рассылка</h2>
        <p>Рассылка не связана с допуском к соревнованиям.</p></div></div>
      <div className="consent-stack newsletter-settings">
        <label className="consent-option"><input type="checkbox" checked={newsletterConsent} disabled={savingNewsletterConsent} onChange={e=>void saveNewsletterPreference(e.target.checked)}/><span>Получать новости USD и письма об открытии регистрации на этапы.</span></label>
        <small>Согласие можно отозвать в любой момент. Сервисные письма о заявках направляются отдельно.</small>
      </div>
      <p><a href="/documents/newsletterConsent" target="_blank" rel="noopener noreferrer">Текст согласия на рассылку</a></p>
    </section>
  </>}
  {tab==='profile'&&profileSection==='notifications'&&<><MemberEvents registrations={registrations} go={go} userId={user.id}/><section className="participant-section profile-notifications"><div className="participant-section-head"><div><span className="eyebrow">УВЕДОМЛЕНИЯ USD</span><h2>Уведомления на устройства</h2><p>Управление PUSH-уведомлениями — отдельно от добровольной почтовой рассылки. Настройки писем находятся во вкладке «Согласия».</p></div></div></section><PushPreferences adminProfileLinks={user.role==='ADMIN'}/></>}
  {tab==='cars'&&<ParticipantGarage cars={cars} registrations={registrations} setCars={setCars} go={go} photoPlaceholder={photoPlaceholders.car}/>}
 {tab==='registrations'&&<section className="participant-section member-registration-section">{overdueEquipment(registrations)&&<div className="member-equipment-warning" role="status"><AlertTriangle size={20}/><div><strong>Перед следующим этапом заполните конфигурацию</strong><p>У вас осталось незаполненное оборудование после прошедшего этапа. Результат сохранён, но новая заявка будет доступна только после подтверждения оборудования в карточке ниже.</p><button type="button" className="secondary-button compact" onClick={()=>{const pending=overdueEquipment(registrations);if(pending?.id)go('/participant/registration?registrationId='+encodeURIComponent(pending.id))}}>Открыть незавершённую заявку</button></div></div>}{registrations.length>0&&<div className="usd-discovery-controls member-registration-controls"><div className="usd-discovery-filters member-registration-filters" role="group" aria-label="Статус регистрации">{([['all','Все',registrations.length],['active','Активные',registrationCounts.active],['history','История',registrationCounts.history],['cancelled','Отменённые',registrationCounts.cancelled]] as const).map(([id,label,count])=><button type="button" key={id} aria-pressed={registrationFilter===id} onClick={()=>setRegistrationFilter(id)}>{label}<small>{count}</small></button>)}</div><div className="usd-discovery-search"><label>Поиск регистрации<input type="search" value={registrationQuery} placeholder="Этап, город, авто, класс или номер" onChange={event=>setRegistrationQuery(event.target.value)}/></label>{(registrationQuery||registrationFilter!=='all')&&<button type="button" className="secondary-button compact" onClick={()=>{setRegistrationFilter('all');setRegistrationQuery('')}}>Сбросить</button>}</div><span className="usd-discovery-count" aria-live="polite">Найдено: {visibleRegistrations.length}</span></div>}{visibleRegistrations.length?<div className="participant-registration-list">{visibleRegistrations.map((r:any)=><article key={r.id} data-registration-state={registrationGroup(r)}><div className="participant-registration-status" data-state={registrationGroup(r)} data-inspection={(r.stageInspection??r.inspection)?.status}>{r.status==='CANCELLED'?'ОТМЕНЕНА':(r.stageInspection??r.inspection)?.status==='FAILED'?'ИНСПЕКЦИЯ НЕ ПРОЙДЕНА':(r.stageInspection??r.inspection)?.status==='PASSED'?'ИНСПЕКЦИЯ ПРОЙДЕНА':registrationGroup(r)==='history'?'ЭТАП ПРОШЁЛ':'ЗАЯВКА ПОДАНА'}</div><div className="participant-registration-main"><strong>{r.stage?.name||'Этап USD'}</strong><span>{date(r.stage?.date)} · {r.car?.brand} {r.car?.model}</span><MemberRegistrationSummary registration={r}/><RegistrationClassesView registration={r} compact/><PendingEquipment registration={r} onFinished={loadPortal} onGo={go}/><button type="button" className="primary-button participant-registration-details-toggle" onClick={()=>go('/participant/registration?registrationId='+encodeURIComponent(r.id))}>Открыть карточку регистрации <ChevronRight size={14}/></button>{r.status!=='CANCELLED'&&<button type="button" className="secondary-button compact" onClick={()=>go('/participant/registration-success?registrationId='+encodeURIComponent(r.id))}>Мой QR-пропуск USD</button>}{r.status!=='CANCELLED'&&<div className="participant-registration-qr-actions"><button type="button" className="secondary-button compact" onClick={()=>setQrRegistrationId(current=>current===r.id?'':r.id)}>{qrRegistrationId===r.id?'Скрыть QR':'QR-код для инспекции'}</button>{qrRegistrationId===r.id&&r.status!=='CANCELLED'&&<div className="participant-registration-qr"><QRCodeSVG value={window.location.origin+'/admin/inspections?stageId='+encodeURIComponent(r.stageId??r.stage?.id??'')+'&registrationId='+encodeURIComponent(r.id)} size={156} level="M"/><small>Покажите код судье при прохождении инспекции</small></div>}</div>}</div>{r.status!=='CANCELLED'&&r.stage?.registrationOpen&&<button type="button" className="text-button member-cancel-registration" aria-expanded={registrationToCancel?.id===r.id} disabled={loading||registrationCancelling} onClick={event=>beginRegistrationCancellation(r,event.currentTarget)}>Отменить заявку</button>}{registrationToCancel?.id===r.id&&registrationCancellation}</article>)}</div>:<div className="participant-empty"><ClipboardCheck size={28}/><h3>{registrations.length?'Нет заявок по выбранным фильтрам':'Регистраций пока нет'}</h3><p>{registrations.length?'Измените запрос или статус.':'Выберите этап с открытой регистрацией, чтобы подать заявку.'}</p></div>}{stages.filter((s:any)=>s.registrationOpen&&!hasAllCarsRegistered(s)).length>0&&<div className="participant-stage-list">{stages.filter((s:any)=>s.registrationOpen&&!hasAllCarsRegistered(s)).map((s:any)=><article key={s.id}><div><strong>{s.name}</strong><span>{date(s.date)}</span></div><button className="primary-button compact" disabled={Boolean(overdueEquipment(registrations,s.id)||registrationBlockForStage(s))} title={registrationBlockForStage(s)??(overdueEquipment(registrations,s.id)?'Сначала заполните оборудование с предыдущего этапа':undefined)} onClick={()=>void beginRegistration(s)}>{registrationBlockForStage(s)?'Регистрация запрещена':overdueEquipment(registrations,s.id)?'Заполните конфигурацию':'Подать заявку'}</button></article>)}</div>}</section>}
 </>}
 </main>

 

 </div>;
}


function ParticipantCarPage({carId,go,user,onLogout}:{carId:string;go:(path:string)=>void;user:User;onLogout:()=>Promise<void>}){
 const {makes,modelsFor,loaded:directoryLoaded,error:directoryError}=useVehicleDirectory();
 const photoPlaceholders=usePhotoPlaceholders();
 const originalVehicle=useRef<{brand:string;model:string}|null>(null);
 const [car,setCar]=useState<any|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[photoNotice,setPhotoNotice]=useState('');
 const activePhotoUrl=useRef<string|null>(null);
 const rememberPhotoUrl=(url:string|null)=>{if(activePhotoUrl.current&&activePhotoUrl.current!==url)releasePrivateMediaUrl(activePhotoUrl.current);activePhotoUrl.current=url?.startsWith('blob:')?url:null};
 useEffect(()=>()=>{if(activePhotoUrl.current)releasePrivateMediaUrl(activePhotoUrl.current)},[]);
 const [portalLogo,setPortalLogo]=useState(()=>readBrandLogo());
 useEffect(()=>{let active=true;getPublicSiteAsset('branding-logoUrl').then(r=>{if(!active||!r?.url)return;cacheBrandLogo(r.url);setPortalLogo(r.url)}).catch(()=>{});return()=>{active=false}},[]);
 const load=async()=>{setLoading(true);setError('');if(carId==='new'){originalVehicle.current=null;setCar({brand:'',model:'',registrationCountry:'RU',registrationNumber:'',color:'',isPublic:true,configurations:[]});setLoading(false);return}try{const response=await apiGet<any>('/participants/me/cars');const rows=listData<any>(response);const found=rows.find((item:any)=>item.id===carId);if(!found)throw new Error('Автомобиль не найден или у вас нет доступа к нему');let photoUrl=found.photoUrl;if(photoUrl){try{photoUrl=await getMediaUrl('CAR_PHOTO',found.id)}catch{}}rememberPhotoUrl(photoUrl);originalVehicle.current={brand:found.brand,model:found.model};setCar({...found,photoUrl})}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить автомобиль')}finally{setLoading(false)}};
 useEffect(()=>{void load()},[carId]);
 const save=async()=>{if(!car)return;if(!String(car.brand??'').trim()||!String(car.model??'').trim()){setError('Укажите марку и модель автомобиля');return}
 const match=(a:string,b:string)=>a.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru')===b.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
 const officialBrand=makes.find(make=>match(make,String(car.brand)));
 const officialModel=officialBrand?modelsFor(officialBrand).find(model=>match(model,String(car.model))):undefined;
 const unchangedHistoric=carId!=='new'&&!!originalVehicle.current&&match(originalVehicle.current.brand,String(car.brand))&&match(originalVehicle.current.model,String(car.model));
 if(!directoryLoaded&&!unchangedHistoric){setError(directoryError||'Справочник автомобилей ещё загружается. Попробуйте снова.');return}
 if(!(officialBrand&&officialModel)&&!unchangedHistoric){setError('Выберите марку и модель из предложений справочника USD. Произвольные значения сохранить нельзя.');return}
 if(!isValidPlate(String(car.registrationCountry||'RU'),String(car.registrationNumber??''))){setError('Госномер не соответствует формату выбранной страны');return}setSaving(true);setError('');try{const payload={brand:officialBrand??originalVehicle.current?.brand??String(car.brand).trim(),model:officialModel??originalVehicle.current?.model??String(car.model).trim(),registrationCountry:car.registrationCountry||'RU',registrationNumber:String(car.registrationNumber).trim().toUpperCase(),color:car.color||null,isPublic:car.isPublic!==false};if(carId==='new'){const response:any=await apiPost('/participants/me/cars',payload);const id=response?.id||response?.car?.id||response?.data?.id;if(!id)throw new Error('Автомобиль сохранён, но сервер не вернул его идентификатор. Обновите список автомобилей.');go('/participant/car?carId='+encodeURIComponent(id));return}await apiPatch('/cars/'+encodeURIComponent(car.id),payload);await load()}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить автомобиль')}finally{setSaving(false)}};
 const upload=async(file:File)=>{if(!car||carId==='new')return;const validationError=validateImageUpload(file);if(validationError){setError(validationError);return}setSaving(true);setError('');setPhotoNotice('');try{const uploaded=await uploadEntityPhoto('CAR_PHOTO',car.id,file);if(uploaded.url){rememberPhotoUrl(uploaded.url);setCar((previous:any)=>previous?.id===car.id?{...previous,photoUrl:uploaded.url}:previous)}else{await load()}setPhotoNotice('Фотография автомобиля обновлена.')}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить фотографию')}finally{setSaving(false)}};
 return <div className="participant-portal usd-member configurations-page-shell"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantNavigation tab="cars" go={go}/><div className="participant-section-head"><div><span className="eyebrow">ГАРАЖ / {carId==='new'?'НОВЫЙ АВТОМОБИЛЬ':'КАРТОЧКА АВТОМОБИЛЯ'}</span><h1>{carId==='new'?'Добавить автомобиль':[car?.brand,car?.model].filter(Boolean).join(' ')||'Автомобиль'}</h1><p className="muted">{carId==='new'?'Укажите данные автомобиля. После сохранения можно добавить фотографию и конфигурации.':'Данные автомобиля, фотография и конфигурации для регистрации на этап.'}</p></div></div>{error&&<div className="notice"><AlertTriangle size={16}/><span>{error}</span></div>}{loading?<PageSkeleton layout={carId==='new'?'form':'member-car'} label="Загружаем автомобиль"/>:car&&<div className={"participant-car-detail-layout"+(carId==='new'?' is-new-car':'')}>{carId!=='new'&&<section className="participant-section"><div className="participant-car-detail-photo"><PublicPhoto src={car.photoUrl} placeholderSrc={photoPlaceholders.car} alt={car.brand+' '+car.model} className="member-car-detail-photo" fallback={<CarFront size={44}/>}/></div><label>Фотография автомобиля<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);e.currentTarget.value=''}}/></label><small>JPG, PNG или WebP, до 10 МБ.</small>{photoNotice&&<p className="member-car-photo-feedback" role="status">{photoNotice}</p>}</section>}<section className="participant-section"><div className="form"><VehicleCatalogPicker label="Марка" value={car.brand??''} options={makes} onChange={value=>setCar((v:any)=>({...v,brand:value,model:''}))} disabled={!directoryLoaded} placeholder={directoryLoaded?'Начните вводить марку…':'Загружаем справочник…'}/><VehicleCatalogPicker label="Модель" value={car.model??''} options={modelsFor(car.brand??'')} onChange={value=>setCar((v:any)=>({...v,model:value}))} disabled={!directoryLoaded||!makes.some(make=>make.trim().toLocaleLowerCase('ru')===String(car.brand??'').trim().toLocaleLowerCase('ru'))} placeholder={car.brand?'Начните вводить модель…':'Сначала выберите марку'}/><small className="field-help">Выберите марку и модель из подсказок. Новые значения добавляет администратор справочника.</small>{directoryError&&<small role="alert" className="form-error-inline">{directoryError}</small>}<label>Страна регистрации<select value={car.registrationCountry||'RU'} onChange={e=>setCar((v:any)=>({...v,registrationCountry:e.target.value}))}>{[['RU','Россия'],['BY','Беларусь'],['KZ','Казахстан'],['US','США'],['FI','Финляндия'],['NO','Норвегия'],['EE','Эстония'],['LV','Латвия'],['LT','Литва'],['PL','Польша'],['UA','Украина'],['GE','Грузия'],['AZ','Азербайджан'],['CN','Китай'],['MN','Монголия'],['KP','Другая страна']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Государственный номер<input value={car.registrationNumber??''} onChange={e=>setCar((v:any)=>({...v,registrationNumber:formatPlateInput(String(v.registrationCountry||'RU'),e.target.value)}))} maxLength={car.registrationCountry==='RU'?9:16} autoCapitalize="characters" inputMode="text" required/></label> <label>Цвет<input value={car.color??''} onChange={e=>setCar((v:any)=>({...v,color:e.target.value}))}/></label><label className="participant-public-toggle"><input type="checkbox" checked={car.isPublic!==false} onChange={e=>setCar((v:any)=>({...v,isPublic:e.target.checked}))}/>Показывать автомобиль в публичной части USD</label><div className="participant-form-actions"><button className="primary-button" disabled={saving} onClick={()=>void save()}>{saving?'Сохраняем…':carId==='new'?'Добавить автомобиль':'Сохранить изменения'}</button>{carId!=='new'&&<button className="secondary-button" onClick={()=>go('/participant/configurations?carId='+encodeURIComponent(car.id))}>Оборудование ({car.configurations?.length??0}) <ChevronRight size={15}/></button>}</div></div></section></div>}</main></div>;
}

function AccessDenied({onLogout}:{onLogout:()=>Promise<void>}){return <div className="center-page"><div className="empty-card"><ShieldAlert size={36}/><h2>Нет доступа к панели</h2><p className="muted">Учётная запись участника не имеет доступа к административной панели.</p><button className="secondary-button" onClick={()=>void onLogout()}>Выйти</button></div></div>}


function PageContent({path,go,user}:{path:string;go:(p:string)=>void;user:User}){return <Suspense fallback={<PageSkeleton layout="table" className="loading-page" label="Загружаем раздел"/>}><AdminRoutes path={path} go={go} user={user} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} PanelTitle={PanelTitle} ResourcePage={ResourcePage} EntityDetailModal={EntityDetailModal} EntityForm={EntityForm} SearchableSelect={SearchableSelect} enumLabel={enumLabel} formatDate={formatDate} displayCarName={displayCarName} displayPersonName={displayPersonName} roleName={roleName} humanize={humanize} humanizeAuditKey={humanizeAuditKey} clean={clean} isValidPlate={isValidPlate} PublicResultCards={PublicResultCards} cacheBrandLogo={cacheBrandLogo}/></Suspense>}
function EntityForm(props:any){return <EntityFormModule {...props} enumLabel={enumLabel}/>}
function EntityDetailModal(props:any){return <EntityDetailWorkspace {...props} enumLabel={enumLabel} formatDate={formatDate}/>}
function clean(v:any){return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==''&&x!==undefined))}
function ResourcePage(props:any){return <ResourcePageModule {...props} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} EntityForm={EntityForm} EntityDetailModal={EntityDetailModal} formatCell={formatCell} getPath={getPath}/>}

export default App;
