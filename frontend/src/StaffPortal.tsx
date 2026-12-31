import {RegionalCalendarEntry} from './regional-calendar/RegionalCalendarWorkspace';
import JudgeAssignmentsEntry from './partner-judges/JudgeAssignmentsEntry';
import {AdminDashboardEntryReady, isAdminDashboardEntry} from './admin/admin-dashboard-entry';
import {isVenueLan} from './venue-runtime';
import './public/discovery.css';
import {garageSections,resolveGarageSection,vehicleWorkspacePath,type GaragePanel} from './participant/garage-workspace-model';
import {usePublicResource} from './public/use-public-resource';
import './participant/garage-workspace.css';
import {garagePath,queryId,resumableCar,stagePath} from './participant/stage-continuation';
import GarageSavedTools from './audio-tools/GarageSavedTools';
import MemberGarageProject from './garage-journal/MemberGarageProject';
import MemberGarageJournal from './garage-journal/MemberGarageJournal';
import {journalWriterPath} from './garage-journal/journal-writer-route';
import {garageFeedPage,type JournalWriterSeed} from './garage-journal/journal-api';
import "./admin/workspace-legacy.css";
import "./admin/legacy-feature-styles.css";
import './participant-ui-polish.css';
import './public/premium-member.css';
import './public/premium-configurator.css';
import './participant/member-experience.css';
import './participant/mobile-polish.css';
import './participant/profile-settings-spacing.css';
import {runBoundedTasks} from './participant/portal-photo-tasks';
import MemberEvents from './participant/MemberEvents';
import {filterMemberRegistrations, registrationGroup, type RegistrationFilter} from './participant/interface-filters';
import MemberRegistrationSummary from './participant/MemberRegistrationSummary';
import './participant/interface-refresh.css';
import {PageSkeleton, RouteBootSkeleton, memberSkeletonLayout, type SkeletonLayout} from './ui/PageSkeleton';
import {useHeaderSize} from './navigation/useHeaderSize';
import {PushPreferences} from './push/PushPreferences';
import ParticipantAccountSecurity from './ParticipantAccountSecurity';
import ParticipantPublicationPreferences from './participant/ParticipantPublicationPreferences';
import ParticipantPhotoCropper from './participant/ParticipantPhotoCropper';
import {planRegistrationProtocolConsent} from './participant/registration-protocol';
import {matchSavedParticipantRegistration,needsWriteReadback,recoveryRows,type OnSiteAttempt} from './admin/competition-write-recovery';
import {lazy, Suspense, useEffect, useRef, useState, type ReactNode} from 'react';
import {AsYouType, getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode} from 'libphonenumber-js';
import {Photo as PublicPhoto} from './public/PremiumUI';
import {useMemberBranding} from './public/usePhotoPlaceholders';
import {cacheBrandLogo, useAccountLogo} from './account-logo';
import {useVehicleDirectory} from './use-vehicle-directory';
import {VehicleCatalogPicker} from './participant/VehicleCatalogPicker';
import ParticipantNavigation, {participantTab, type ParticipantTab} from './participant/ParticipantNavigation';
import ParticipantProfileNavigation, {participantProfileSection} from './participant/ParticipantProfileNavigation';
import {hasAdminPanelAccess} from './navigation/accountAccess';
import MemberDashboard from './participant/MemberDashboard';
import AthleteCountryEditor from './participant/AthleteCountryEditor';
import UsdIdCard from './participant/UsdIdCard';
import ParticipantGarage from './participant/ParticipantGarage';
import ParticipantIntro from './participant/ParticipantIntro';
import FirstLoginOnboarding from './participant/FirstLoginOnboarding';
import PendingEquipment from './participant/PendingEquipment';
import {overdueEquipment} from './participant/pending-equipment-policy';
import MyTeamPage from './participant/MyTeamPage';
import RegistrationFlow from './participant/RegistrationFlow';
import {useEntryFeeQuote} from './participant/use-entry-fee-quote';
import {feeQuoteDigest} from './participant/entry-fee-view';
import {EntryFeeQuoteSummary} from './participant/EntryFeeSummary';
import {blockingDisqualification, disqualificationBlockMessage, disqualificationScopeLabel, type ActiveDisqualification} from './participant/disqualification-policy';
import RegistrationSuccess from './participant/RegistrationSuccess';
import {readRegistrationDraft, saveRegistrationDraft, clearRegistrationDraft, restoreDraftClasses, type RegistrationDraft} from './participant/registration-draft';
import {MAX_REGISTRATION_CLASSES, MAX_PRIMARY_NUMBER_CLASSES, primaryNumberClassCount, nextRegistrationClassIds, isBassRaceStageOption} from './participant/registration-classes';
import {missingConfigurationRequirementForClass} from './participant/member-readiness';
import {ActionConfirmation} from './ActionConfirmation';
import InternalLink from './navigation/InternalLink';
import ConfigurationsPage from './admin/ConfigurationsPage';
import HistoricalFinalConfiguration from './HistoricalFinalConfiguration';
import ResourcePageModule from './admin/ResourcePage';
import {EntityDetailWorkspace, EntityForm as EntityFormModule, SearchableSelect} from './admin/FormComponents';
import {Empty, enumLabel, ErrorPanel, formatCell, formatDate, getPath, humanize, LoadingPage, PageFrame, PanelTitle} from './admin/AdminPrimitives';
import AdminShell from './admin/AdminShell';
import {validateImageUpload} from './admin/upload-validation';
import './catalog.css';
import {formatPlateInput, formatRussianPhoneInput, isValidInternationalPhone, isValidPlate} from './profile-validation';
import {AlertTriangle, CheckCircle2, CalendarDays, CarFront, Check, ChevronRight, ClipboardCheck, Gauge, Loader2, LogOut, RefreshCw, ShieldAlert} from 'lucide-react';
import {apiDelete, apiGet, apiPatch, apiPost, listData, refresh, getMediaUrl, findHistoricalProfileCandidates, linkHistoricalProfile, uploadEntityPhoto, releasePrivateMediaUrl, type Role, type User} from './api';
import {displayCarName, displayPersonName, humanizeAuditKey} from './app-display';
import {PublicResultCards} from './PublicResultCards';
import './admin/staff-components.css';
import './admin/admin-shell-layout.css';

const AdminRoutes=lazy(()=>import('./admin/AdminRoutes'));
const roleName:Record<Role,string>={ADMIN:'Администратор',PARTICIPANT:'Участник'};

const PHONE_COUNTRY_NAMES=new Intl.DisplayNames(['ru'],{type:'region'});
const PHONE_COUNTRIES=getCountries().map(code=>[code,PHONE_COUNTRY_NAMES.of(code)||code,getCountryCallingCode(code),15] as const).sort((a,b)=>a[1].localeCompare(b[1],'ru'));
function countryForPhone(value:string){return parsePhoneNumberFromString(String(value??''))?.country??'RU'}
function formatPhoneForCountry(value:string,country:string,forceCountry=false){const entry=PHONE_COUNTRIES.find(x=>x[0]===country)??PHONE_COUNTRIES.find(x=>x[0]==='RU')!;const raw=String(value??'').trim();if(!raw)return '';const parsed=parsePhoneNumberFromString(raw);if(country==='RU'&&(forceCountry||!parsed?.country||parsed.country==='RU'))return formatRussianPhoneInput(raw);if(parsed?.country&&!forceCountry)return parsed.formatInternational();let digits=parsed?.nationalNumber??raw.replace(/\D/g,'');if(!parsed&&raw.startsWith('+')){const current=[...PHONE_COUNTRIES].sort((a,b)=>b[2].length-a[2].length).find(x=>digits.startsWith(x[2]));if(current)digits=digits.slice(current[2].length)}else if(!parsed&&digits.startsWith(entry[2]))digits=digits.slice(entry[2].length);digits=digits.slice(0,15);const national=new AsYouType(country as CountryCode).input(digits);return '+'+entry[2]+(national?' '+national:'')}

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

const MemberSportAchievements=lazy(()=>import('./participant/MemberSportAchievements'));
const MemberPassportPoster=lazy(()=>import('./participant/MemberPassportPoster'));

function ParticipantPortalHeader({user,portalLogo,setPortalLogo,onGoSite,onGoAdmin,onRefresh,onLogout}:{user:User;portalLogo:string;setPortalLogo:(value:string)=>void;onGoSite:()=>void;onGoAdmin:()=>void;onRefresh?:()=>void;onLogout:()=>Promise<void>}){const headerRef=useHeaderSize('--usd-member-header-size');return <header ref={headerRef} className="participant-portal-header usd-member-header"><button className="public-brand" onClick={onGoSite} title="Перейти на сайт USD"><span className="participant-brand-logo"><img src={portalLogo||"/usd/usd-original.png"} alt="USD" onError={()=>setPortalLogo("")}/></span><span><strong>ЛИЧНЫЙ КАБИНЕТ</strong>{' '}<small>ULTIMATE SOUND DESTRUCTION</small></span></button><div className="participant-header-actions"><span>{user.email}</span>{onRefresh&&<button className="secondary-button compact participant-refresh" aria-label="Обновить данные" onClick={onRefresh}><RefreshCw size={14}/>Обновить</button>}{hasAdminPanelAccess(user)&&<button className="secondary-button compact participant-admin-switch" onClick={onGoAdmin} aria-label="Перейти в админ-панель"><ShieldAlert size={15}/><span>Админ-панель</span></button>}<button className="secondary-button compact participant-site-return" onClick={onGoSite}>На сайт <ChevronRight size={14}/></button><button className="secondary-button compact participant-logout" aria-label="Выйти из аккаунта" onClick={()=>void onLogout()}><LogOut size={14}/>Выйти</button></div></header>}

function ParticipantPortal({user,path,go,onUserChange,onLogout,journalNotice}:{user:User;path:string;go:(path:string,seed?:JournalWriterSeed)=>void;onUserChange:(u:User)=>void;onLogout:()=>Promise<void>;journalNotice?:string}){
 const branding=useMemberBranding();
 const photoPlaceholders=branding?.placeholders??{};
 const [portalLogo,setPortalLogo]=useAccountLogo(branding);
 const[name,setName]=useState(''),[newLastName,setNewLastName]=useState(''),[newFirstName,setNewFirstName]=useState(''),[newMiddleName,setNewMiddleName]=useState(''),[confirmNewProfile,setConfirmNewProfile]=useState(false),[hasSearchedProfiles,setHasSearchedProfiles]=useState(false),[candidates,setCandidates]=useState<any[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[phoneCountry,setPhoneCountry]=useState('RU');
 const[participant,setParticipant]=useState<any>(null),[cars,setCars]=useState<any[]>([]),[registrations,setRegistrations]=useState<any[]>([]),[stages,setStages]=useState<any[]>([]);
 const [portalLoadedFor,setPortalLoadedFor]=useState<string|null>(null);
 const portalInitialLoading=portalLoadedFor!==user.participantId;
 const tab=participantTab(path);const profileSection=participantProfileSection(path);const setTab=(value:ParticipantTab)=>go('/participant?tab='+value);
 const[profile,setProfile]=useState<any>({});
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
 const entryFee=useEntryFeeQuote(path.split('?')[0]==='/participant/register'&&new URLSearchParams(path.split('?')[1]||'').get('stageId')===registerStage?.id,user.id+':'+user.participantId,registerStage?.id,registerCarId,registerClassIds);
 const profileSavePending=useRef(false);
 const profileDirty=useRef(new Set<string>()),profileDraftOwner=useRef('');
 const retainedPanes=useRef({garage:'',achievements:''});
 const viewerKey=user.id+':'+user.participantId;
 type PortalRead='participant'|'cars'|'registrations'|'newsletter'|'legal'|'protocol';
 type ReadState='loading'|'ready'|'error';
 const readState=(state:ReadState):Record<PortalRead,ReadState>=>({participant:state,cars:state,registrations:state,newsletter:state,legal:state,protocol:state});
 const [portalReads,setPortalReads]=useState(()=>readState('loading'));
 const [profileOutageOwner,setProfileOutageOwner]=useState('');
 const portalReadsRef=useRef(portalReads);
 const updatePortalReads=(state:Record<PortalRead,ReadState>)=>{portalReadsRef.current=state;setPortalReads(state)};
 const [pendingProfilePhoto,setPendingProfilePhoto]=useState<File|null>(null);
 const [linkRequests,setLinkRequests]=useState<Array<{id:string;participantId:string;status:string}>>([]);
 const [activeDisqualifications,setActiveDisqualifications]=useState<ActiveDisqualification[]>([]);
 const [disqualificationState,setDisqualificationState]=useState<'loading'|'ready'|'error'>('loading');
 const profileSearchRequest=useRef(0);
 const registrationCarRequest=useRef(0),registrationStageRequest=useRef(0),registrationSubmitPending=useRef(false);
 const pendingParticipantEntry=useRef<(OnSiteAttempt&{feeQuoteDigest?:string})|null>(null);
 const [registrationCheckNeeded,setRegistrationCheckNeeded]=useState(false);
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
 const loadPortal=async()=>{
  const generation=++portalLoadGeneration.current,current=()=>generation===portalLoadGeneration.current;
  const owner=viewerKey;
  for(const url of portalPendingPhotoUrls.current)releasePrivateMediaUrl(url);
  portalPendingPhotoUrls.current.clear();setLoading(true);setProfileOutageOwner('');updatePortalReads(readState('loading'));setStagesState('loading');setDisqualificationState('loading');setError('');
  if(profileDraftOwner.current!==owner){profileDraftOwner.current=owner;retainedPanes.current={garage:'',achievements:''};profileDirty.current.clear();setProfile({});setPendingProfilePhoto(null);setParticipant(null);setCars([]);setRegistrations([]);setActiveDisqualifications([]);setRegistrationToCancel(null);pendingParticipantEntry.current=null;setRegistrationCheckNeeded(false);}
  try{
   const jobs=await Promise.allSettled([apiGet<any>('/participants/me'),apiGet<any>('/participants/me/cars'),apiGet<any>('/registrations/me'),apiGet<any>('/stages/public'),apiGet<any>('/auth/newsletter-consent'),apiGet<any>('/auth/legal-consent'),apiGet<any>('/disqualifications/me'),apiGet<any>('/auth/protocol-consent')]);
   if(!current())return;
   const photoTasks:Array<()=>Promise<void>>=[],p=jobs[0].status==='fulfilled'?jobs[0].value:null;
   const nextParticipant=p?.participant??p?.data?.participant??null;
   const participantReady=Boolean(nextParticipant?.id&&nextParticipant.id===user.participantId);
   const identityMismatch=jobs[0].status==='fulfilled'&&!participantReady;
   // A transport/service outage is not a contrary identity witness. The
   // dedicated USD ID independently reads the current session's own proof.
   // Never offer this fallback for a mismatched or authorization-denied profile.
   if(jobs[0].status==='rejected'&&user.participantId){
    const reason=jobs[0].reason as {status?:number;name?:string};
    if(reason?.status===429||(typeof reason?.status==='number'&&reason.status>=500&&reason.status<=599)||(!reason?.status&&(reason?.name==='TypeError'||reason?.name==='AbortError')))setProfileOutageOwner(owner);
   }
   if(participantReady){
    setParticipant({...nextParticipant,photoUrl:null});
    if(nextParticipant.photoUrl)photoTasks.push(async()=>{const url=await getMediaUrl('PARTICIPANT_PHOTO',nextParticipant.id);if(!current()){releasePrivateMediaUrl(url);return}portalPendingPhotoUrls.current.add(url);setParticipant((old:any)=>old?.id===nextParticipant.id?{...old,photoUrl:url}:old)});
    // A refresh is not a request to discard unsaved personal edits.
    const freshProfile:Record<string,string>={lastName:nextParticipant.lastName??'',firstName:nextParticipant.firstName??'',middleName:nextParticipant.middleName??'',birthDate:nextParticipant.birthDate?String(nextParticipant.birthDate).slice(0,10):'',city:nextParticipant.city??'',phone:nextParticipant.phone??''};
    const edited=new Set(profileDirty.current);
    setProfile((draft:any)=>Object.fromEntries(Object.entries(freshProfile).map(([key,value])=>[key,edited.has(key)?draft[key]??'':value])));
    if(!edited.has('phone'))setPhoneCountry(nextParticipant.phone?countryForPhone(nextParticipant.phone):'RU');
   }else if(identityMismatch){setParticipant(null);retainedPanes.current={garage:'',achievements:''};profileDirty.current.clear();setProfile({});setPendingProfilePhoto(null);setCars([]);setRegistrations([]);setActiveDisqualifications([]);setRegistrationToCancel(null);pendingParticipantEntry.current=null;setRegistrationCheckNeeded(false)}
   if(!identityMismatch&&jobs[1].status==='fulfilled'){
    const rows=listData<any>(jobs[1].value);setCars(rows.map((car:any)=>({...car,photoUrl:null})));
    for(const car of rows)if(car.photoUrl)photoTasks.push(async()=>{const url=await getMediaUrl('CAR_PHOTO',car.id);if(!current()){releasePrivateMediaUrl(url);return}portalPendingPhotoUrls.current.add(url);setCars(previous=>previous.map((item:any)=>item.id===car.id?{...item,photoUrl:url}:item))});
   }
   if(!identityMismatch&&jobs[2].status==='fulfilled')setRegistrations(listData<any>(jobs[2].value));
   if(jobs[3].status==='fulfilled'){setStages(listData<any>(jobs[3].value));setStagesState('ready')}else{setStages([]);setStagesState('error')}
   if(jobs[4].status==='fulfilled')setNewsletterConsent(Boolean(jobs[4].value?.consent));
   if(jobs[5].status==='fulfilled')setLegalConsentState(jobs[5].value);else setLegalConsentState({legalReady:false,version:null,privacyAccepted:false,termsAccepted:false});
   if(jobs[7].status==='fulfilled')setProtocolConsentState(jobs[7].value);else setProtocolConsentState({legalReady:false,version:null,accepted:false});
   if(!identityMismatch&&jobs[6].status==='fulfilled'){setActiveDisqualifications(listData<ActiveDisqualification>(jobs[6].value));setDisqualificationState('ready')}else{setActiveDisqualifications([]);setDisqualificationState('error')}
   const state=(index:number):ReadState=>jobs[index].status==='fulfilled'?'ready':'error';
   updatePortalReads({participant:participantReady?'ready':'error',cars:identityMismatch?'error':state(1),registrations:identityMismatch?'error':state(2),newsletter:state(4),legal:state(5),protocol:state(7)});
   void runBoundedTasks(photoTasks,3,current);
  }catch(e){if(current()){updatePortalReads(readState('error'));setDisqualificationState('error');setStagesState('error');report(e,'Не удалось загрузить личный кабинет')}}
  finally{if(current()){setPortalLoadedFor(user.participantId??null);setLoading(false)}}
 };
 useEffect(()=>{if(user.participantId)void loadPortal()},[user.id,user.participantId]);
 useEffect(()=>{
  if(!user.participantId||portalLoadedFor!==user.participantId||profileDraftOwner.current!==viewerKey||portalReads.participant!=='ready')return;
  if(portalReads.registrations==='ready'){retainedPanes.current.achievements=viewerKey;if(portalReads.cars==='ready')retainedPanes.current.garage=viewerKey}
 },[viewerKey,user.participantId,portalLoadedFor,portalReads]);
 // Keep unsent form state while the same authenticated profile refreshes.
 // Hidden/inert means stale records and controls cannot be seen or operated.
 const retainPane=(kind:'garage'|'achievements',blocked:boolean,content:ReactNode)=>{
  if(blocked&&retainedPanes.current[kind]!==viewerKey)return null;
  return <div key={viewerKey} data-member-retained={kind} hidden={blocked} inert={blocked} aria-hidden={blocked} style={{display:blocked?'none':'contents'}}>{content}</div>;
 };
 const resourceGate=(reads:ReadState[],title:string,layout:SkeletonLayout,extra?:ReactNode)=>{
  if(reads.includes('error')){const retry=<button type="button" className="secondary-button" onClick={()=>void loadPortal()}>Повторить загрузку</button>;return <section className="participant-section participant-empty" role="alert"><AlertTriangle size={25} aria-hidden="true"/><h2>{title}</h2><p>Данные временно недоступны. Проверьте соединение и повторите загрузку.</p>{extra?<div className="entry-navigation">{retry}{extra}</div>:retry}</section>;}
  if(reads.includes('loading'))return <PageSkeleton layout={layout} label="Загружаем данные"/>;
  return null;
 };
 const confirmProtocolConsent=async()=>{
   if(portalReadsRef.current.protocol!=='ready')return;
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
   if(portalReadsRef.current.protocol!=='ready')return;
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
 const create=async()=>{if(!confirmNewProfile){setConfirmNewProfile(true);return}const lastName=newLastName.trim(),firstName=newFirstName.trim(),middleName=newMiddleName.trim();if(!lastName||!firstName){setError('Заполните фамилию и имя отдельно');return}setLoading(true);setError('');try{await apiPost('/participants/me',{lastName,firstName,middleName:middleName||null});const r=await refresh();if(r?.user)onUserChange(r.user)}catch(e){report(e,'Не удалось создать профиль')}finally{setLoading(false)}};
 const uploadProfilePhoto=async(file:File):Promise<boolean>=>{const validationError=validateImageUpload(file);if(validationError){setError(validationError);return false}if(portalReadsRef.current.participant!=='ready'||participant?.id!==user.participantId){setError('Сначала обновите данные профиля');return false}setSaving(true);setError('');try{await uploadEntityPhoto('PARTICIPANT_PHOTO',participant.id,file);await loadPortal();return true}catch(e){report(e,'Не удалось загрузить фото профиля');return false}finally{setSaving(false)}};
 const saveNewsletterPreference=async(next:boolean)=>{if(portalReadsRef.current.newsletter!=='ready')return;setSavingNewsletterConsent(true);setError('');try{const result=await apiPatch<any>('/auth/newsletter-consent',{consent:next});setNewsletterConsent(Boolean(result?.consent));}catch(e){report(e,'Не удалось сохранить настройки рассылки')}finally{setSavingNewsletterConsent(false)}};
 const saveProfile=async()=>{
  if(profileSavePending.current||portalReadsRef.current.participant!=='ready'||participant?.id!==user.participantId)return;
  setFeedback('');
  if(!isValidInternationalPhone(String(profile.phone??''))){setError('Введите корректный международный номер телефона: от 7 до 15 цифр, можно с +, пробелами и скобками.');return}
  profileSavePending.current=true;setSaving(true);setError('');
  // Visibility belongs exclusively to the versioned publication consent.
  // Ordinary personal edits must never write the legacy isPublic flag.
  try{await apiPatch('/participants/me',{firstName:profile.firstName,lastName:profile.lastName,middleName:profile.middleName||null,birthDate:profile.birthDate||null,city:profile.city||null,phone:profile.phone||null});profileDirty.current.clear();await loadPortal();setFeedback('Профиль сохранён.')}
  catch(e){report(e,'Не удалось сохранить профиль')}
  finally{profileSavePending.current=false;setSaving(false)}
 };
 const registrationBlockForStage=(stage:any):string|null=>{
  if(disqualificationState!=='ready')return disqualificationState==='error'?'Не удалось проверить допуск. Регистрация временно недоступна до обновления данных.':'Проверяем допуск к соревнованиям…';
  const ban=blockingDisqualification(activeDisqualifications,stage);
  return ban?disqualificationBlockMessage(ban):null;
 };
 const beginRegistration=async(stage:any,navigate=true,carId?:string)=>{
  // Revalidate on entry: the organizer may have issued a decision since login.
  let currentDisqualifications:ActiveDisqualification[];
  try{const result=await apiGet<any>('/disqualifications/me');currentDisqualifications=listData<ActiveDisqualification>(result);setActiveDisqualifications(currentDisqualifications);setDisqualificationState('ready')}
  catch{setDisqualificationState('error');setRegisterStage(stage);setError('Не удалось проверить действующие дисквалификации. Регистрация заблокирована до повторной проверки.');return}
  const ban=blockingDisqualification(currentDisqualifications,stage);
  if(ban){setRegisterStage(stage);setError(disqualificationBlockMessage(ban));if(navigate)go('/participant/register?stageId='+encodeURIComponent(stage.id));return}

  const missing=overdueEquipment(registrations,stage.id);
  if(missing){setError('Перед следующей регистрацией заполните оборудование прошлого этапа. Откройте незавершённую заявку ниже.');setTab('registrations');return}
  const requestId=++registrationStageRequest.current;registrationCarRequest.current++;setError('');setRegisterStage(stage);setRulesAccepted(false);setStagePrivacyConsent(false);setStageTermsAccepted(false);setStageProtocolConsentChecked(false);setRegisterClassIds([]);setRegisterCarId('');setRegisterConfigId('');setConfigurations([]);setStageClasses([]);setLoading(true);if(navigate)go(stagePath(stage.id,carId));try{const r=await apiGet<any>('/stages/'+encodeURIComponent(stage.id)+'/classes');if(requestId===registrationStageRequest.current)setStageClasses(listData<any>(r))}catch(e){if(requestId===registrationStageRequest.current)report(e,'Не удалось загрузить классы этапа')}finally{if(requestId===registrationStageRequest.current)setLoading(false)}};
 const chooseRegistrationCar=async(id:string,draft?:RegistrationDraft)=>{const requestId=++registrationCarRequest.current;setRegisterCarId(id);setRegisterConfigId('');setRegisterClassIds([]);setConfigurations([]);if(!id){setLoading(false);return}setLoading(true);try{const r=await apiGet<any>('/cars/'+encodeURIComponent(id)+'/configurations');const rows=listData<any>(r);if(requestId!==registrationCarRequest.current)return;const available=rows.flatMap((c:any)=>((c.versions??[]).filter((v:any)=>v.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING').map((v:any)=>({id:v.id,label:(c.name||'Конфигурация')+' · версия '+v.version,version:v.version,configurationName:c.name,headUnits:v.headUnits??[],audioComponents:v.audioComponents??[],amplifiers:v.amplifiers??[],batteries:v.batteries??[],generators:v.generators??[]}))));setConfigurations(available);if(draft){const config=available.find((c:any)=>c.id===draft.configurationId);if(config){setRegisterConfigId(config.id);setRegisterClassIds(restoreDraftClasses(draft.classIds,stageClasses,item=>!getMissingConfigurationRequirement(item,config)))}setRulesAccepted(false);setStagePrivacyConsent(false);setStageTermsAccepted(false);setStageProtocolConsentChecked(false);} }catch(e){if(requestId===registrationCarRequest.current)report(e,'Не удалось загрузить конфигурации автомобиля')}finally{if(requestId===registrationCarRequest.current)setLoading(false)}};
 const readParticipantEntry=async()=>{
  const attempt=pendingParticipantEntry.current;if(!attempt)return;
  try{
   const rows=recoveryRows(await apiGet('/registrations/me'));
   const proven=matchSavedParticipantRegistration(rows,attempt);
   if(proven.state==='unknown')throw new Error('Список заявок недоступен');
   pendingParticipantEntry.current=null;setRegistrationCheckNeeded(false);
   if(rows)setRegistrations(rows);
   if(proven.state==='confirmed'){
    clearRegistrationDraft(user.id,attempt.stageId);setRegisterStage(null);setError('');
    const saved=proven.registration!;
    // A matched registration is already saved even if its fee proof is absent
    // or differs. Never resend; open the existing record without claiming the
    // requested tariff was confirmed.
    const feeProofMissing=!!attempt.feeQuoteDigest&&saved.entryFee?.quoteDigest!==attempt.feeQuoteDigest;
    go((feeProofMissing?'/participant/registration?registrationId=':'/participant/registration-success?registrationId=')+encodeURIComponent(saved.id)+(feeProofMissing?'&feeCheck=unverified':''));
   }else if(proven.state==='different'){
    setError('На этот автомобиль уже есть другая заявка. Откройте «Мои регистрации» и проверьте её. Новая заявка не отправлена.');
   }else setError('В свежем списке заявки пока нет. Проверьте данные и подтвердите отправку вручную.');
  }catch{
   setError('Не удалось проверить сохранение заявки. Проверьте её ещё раз; повторной отправки не будет.');
  }
 };
 const verifyParticipantEntry=async()=>{
  if(registrationSubmitPending.current||!pendingParticipantEntry.current)return;
  registrationSubmitPending.current=true;setSaving(true);
  try{await readParticipantEntry()}finally{registrationSubmitPending.current=false;setSaving(false)}
 };
 const submitRegistration=async()=>{if(registrationSubmitPending.current)return;if(pendingParticipantEntry.current){await verifyParticipantEntry();return}if(portalReadsRef.current.cars!=='ready'||portalReadsRef.current.registrations!=='ready'||portalReadsRef.current.participant!=='ready'){setError('Обновите данные автомобиля и регистраций перед отправкой заявки');return}const block=registrationBlockForStage(registerStage);if(block){setError(block);return}if(!registerStage||!registerCarId||!registerConfigId||!registerClassIds.length){setError('Выберите автомобиль, версию конфигурации и хотя бы один класс');return}const selectedConfig=configurations.find((item:any)=>item.id===registerConfigId);const selectedClasses=registerClassIds.map(id=>stageClasses.find((item:any)=>item.isActive!==false&&(item.classId??item.class?.id)===id)).filter(Boolean);if(!selectedConfig||selectedClasses.length!==registerClassIds.length){setError('Состав заявки устарел. Выберите актуальные оборудование и классы.');return}for(const item of selectedClasses){const missing=getMissingConfigurationRequirement(item,selectedConfig);if(missing){setError(missing);return}}if(primaryNumberClassCount(registerClassIds,stageClasses)>MAX_PRIMARY_NUMBER_CLASSES){setError('На основном номере не более 5 классов. Дополнительные BassRace получат другие номера.');return}if(!legalConsentState.legalReady){setError('Регистрация временно недоступна: юридические документы не утверждены организатором');return}if((!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&(!stagePrivacyConsent||!stageTermsAccepted)){setError('Подтвердите согласие на обработку данных и принятие пользовательского соглашения');return}const protocolPlan=planRegistrationProtocolConsent(protocolConsentState,stageProtocolConsentChecked);if(protocolPlan.error){setError(protocolPlan.error);return}if(!rulesAccepted){setError('Подтвердите ознакомление с общим регламентом соревнований');return}if(registrations.some((r:any)=>r.status!=='CANCELLED'&&(r.stageId===registerStage.id||r.stage?.id===registerStage.id)&&r.carId===registerCarId)){setError('Этот автомобиль уже зарегистрирован на выбранный этап. Выберите другой автомобиль.');return}if(!entryFee.ready||!entryFee.isCurrent()){setError('Дождитесь актуального расчёта стоимости участия');return}const quoteDigest=feeQuoteDigest(entryFee.state);registrationSubmitPending.current=true;setSaving(true);setError('');let registrationSubmitted=false;try{if(!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted){const accepted=await apiPatch<any>('/auth/legal-consent',{privacyConsent:true,termsAccepted:true});setLegalConsentState(accepted)}if(protocolPlan.needsSave){const acceptedProtocol=await apiPatch<any>('/auth/protocol-consent',{consent:true,version:protocolPlan.version});if(acceptedProtocol?.accepted!==true)throw new Error('Согласие на официальный протокол не подтверждено сервером');setProtocolConsentState({...acceptedProtocol,legalReady:true});setStageProtocolConsentChecked(false)}if(!entryFee.isCurrent()){setError('Состав заявки или расчёт изменился. Проверьте стоимость и подтвердите заявку ещё раз.');return}registrationSubmitted=true;const saved:{id:string}=await apiPost('/registrations/me',{stageId:registerStage.id,participantId:user.participantId,carId:registerCarId,configurationVersionId:registerConfigId,classIds:registerClassIds,source:'PRE_REGISTRATION',rulesAccepted,...(quoteDigest?{feeQuoteDigest:quoteDigest}:{})});if(!saved?.id)throw new Error('API не подтвердил номер регистрации. Обновите список регистраций перед повторной отправкой.');clearRegistrationDraft(user.id,registerStage.id);setRegisterStage(null);go('/participant/registration-success?registrationId='+encodeURIComponent(saved.id));await loadPortal()}catch(e){
  const body=(e as {responseBody?:{code?:string}})?.responseBody;
  if(registrationSubmitted&&['FEE_QUOTE_CHANGED','FEE_QUOTE_REQUIRED','FEE_TARIFF_UNAVAILABLE','FEE_VENUE_RECONCILIATION_REQUIRED'].includes(body?.code??'')&&(e as {status?:number}|null)?.status===409){
    entryFee.retry();setError(body?.code==='FEE_VENUE_RECONCILIATION_REQUIRED'?'У этапа есть незавершённый офлайн-журнал. Дождитесь сверки перед новой заявкой.':body?.code==='FEE_TARIFF_UNAVAILABLE'?'Тариф участия временно недоступен. Дождитесь актуального расчёта перед новой отправкой заявки.':'Тариф изменился. Проверьте обновлённую сумму и подтвердите регистрацию ещё раз.');
  }else if(body?.code==='PREVIOUS_CONFIGURATION_REQUIRED'){
    setError('Необходимо заполнить конфигурацию с прошлого этапа. Откройте карточку незавершённой заявки на вкладке «Регистрации».');
    setRegisterStage(null);setTab('registrations');
  }else if(registrationSubmitted&&needsWriteReadback(e)&&(e as {status?:number}|null)?.status!==409){
   pendingParticipantEntry.current={stageId:registerStage.id,participantId:user.participantId??'',carId:registerCarId,
    configurationVersionId:registerConfigId,classIds:[...registerClassIds],feeQuoteDigest:quoteDigest};
   setRegistrationCheckNeeded(true);
   await readParticipantEntry();
  }else {report(e,'Не удалось зарегистрироваться на этап');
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
 const hasStagePass=(r:any)=>r.status==='ACTIVE'&&r.stage?.status!=='CANCELLED'&&!r.stage?.isDeleted;
 useEffect(()=>{if(routePath!=='/participant/register'||stagesState!=='ready')return;const stageId=new URLSearchParams(path.split('?')[1]||'').get('stageId');if(registerStage?.id===stageId)return;const stage=stages.find((x:any)=>x.id===stageId);if(stage)void beginRegistration(stage,false);else{registrationStageRequest.current++;setRegisterStage(null);setLoading(false)}},[routePath,path,stages,stagesState,registerStage]);
 const journeyParams=new URLSearchParams(path.split('?')[1]??'');
 const journeyStage=queryId(journeyParams,'stageId');
 const resumedRoute=useRef('');
 useEffect(()=>{
  if(routePath!=='/participant/register'){resumedRoute.current='';return}
  if(!user.participantId||stagesState!=='ready'||loading||saving||!registerStage?.registrationOpen||registerStage.id!==journeyStage||registrationBlockForStage(registerStage)||resumedRoute.current===path)return;
  const car=resumableCar(journeyParams,registerStage.id,cars,isCarRegisteredOnStage);
  if(!car)return;
  resumedRoute.current=path;
  const draft=readRegistrationDraft(user.id,registerStage.id);
  void chooseRegistrationCar(car,draft?.carId===car?draft:undefined);
 },[path,loading,saving,registerStage,stagesState,cars,user.participantId]);
 if(user.participantId&&portalLoadedFor!==null&&portalLoadedFor!==user.participantId)return <RouteBootSkeleton path={path} navigation={<ParticipantNavigation tab={tab} go={go}/>}/>;
 if(routePath==='/participant/usd-id')return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><div className="participant-section-head"><div><h1>Мой USD ID</h1></div><button type="button" className="secondary-button" onClick={()=>go('/participant')}>В кабинет</button></div><UsdIdCard key={user.id} participantId={user.participantId??undefined} allowPermanentDownload defaultExpanded showWhenUnavailable/></main></div>;
 if(tab==='team')return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantIntro tab="team"/><ParticipantNavigation tab="team" go={go}/><MyTeamPage canJoin={!!user.participantId}/></main></div>;
 if(!user.participantId)return <FirstLoginOnboarding
  regionalCalendarAccess={<><RegionalCalendarEntry key={user.id} user={user} go={go}/><JudgeAssignmentsEntry key={'judge:'+user.id} user={user} go={go}/></>} accountIdentity={<UsdIdCard key={user.id}/>} email={user.email} portalLogo={portalLogo} canAccessAdmin={hasAdminPanelAccess(user)}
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

 // The first private read keeps the same overview, garage, profile or
 // registrations geometry as the auth and module-loading fallback.
 // Dedicated registration forms and passes keep their separate workflows.
 if(portalInitialLoading&&(routePath==='/participant'||routePath==='/participant/'))
  return <RouteBootSkeleton path={path} navigation={<ParticipantNavigation tab={tab} go={go}/>}/>;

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
    {resourceGate([portalReads.participant,portalReads.cars,portalReads.registrations],'Не удалось загрузить данные для регистрации','form')??(stagesState==='error'?<section className="registration-card participant-empty" role="alert"><h2>Не удалось загрузить этапы</h2><p>Проверьте соединение и повторите загрузку.</p><button className="secondary-button" onClick={()=>void loadPortal()}>Повторить загрузку</button></section>:stagesState==='ready'&&!registerStage?<section className="registration-card participant-empty"><h2>Этап не найден</h2><p>Ссылка устарела или этап больше не опубликован. Выберите доступный этап в календаре.</p><button className="primary-button" onClick={()=>go('/stages')}>Выбрать этап</button></section>:stageBlock?<section className="registration-card member-disqualification-alert" role="alert"><ShieldAlert size={27}/><h2>Регистрация запрещена</h2><p>{stageBlock}</p><button type="button" className="secondary-button" onClick={()=>go('/participant?tab=profile')}>Посмотреть решение в профиле</button></section>:!registerStage||(loading&&!stageClasses.length)?<PageSkeleton layout="form" label="Подготавливаем форму регистрации"/>:cars.length>0&&cars.every((c:any)=>isCarRegisteredOnStage(c.id))?<section className="registration-card participant-empty"><CheckCircle2 size={30}/><h2>Все ваши автомобили уже зарегистрированы</h2><p>На этот этап уже поданы заявки на каждый автомобиль в гараже. Откройте их, чтобы проверить классы и состав системы.</p><div className="entry-navigation"><button className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Открыть мои заявки</button><button className="secondary-button" onClick={()=>go(garagePath(registerStage.id))}>Добавить другой автомобиль</button></div></section>:<RegistrationFlow key={registerStage.id} stage={registerStage} date={date(registerStage.date)} feeState={entryFee.state} retryFee={entryFee.retry} busy={saving||loading} carId={registerCarId} configurationId={registerConfigId} repeatVehicle={Boolean(registerCarId&&registrations.some((r:any)=>(r.carId??r.car?.id)===registerCarId))} onEditConfiguration={()=>go(garagePath(registerStage.id,registerCarId))} vehicleReady={Boolean(registerCarId&&registerConfigId&&!registerCarAlreadyRegistered)} classesReady={registerClassIds.length>0&&primaryNumberClassCount(registerClassIds,stageClasses)<=MAX_PRIMARY_NUMBER_CLASSES} carName={displayCarName(cars.find((c:any)=>c.id===registerCarId),'')} configurationName={selectedConfig?.label||''} classNames={registerClassIds.map(id=>{const item=stageClasses.find((x:any)=>(x.classId??x.class?.id)===id);return (item?.class??item)?.name||'Класс'})} vehicle={<section className="registration-card">{savedDraft&&<div className="entry-configuration-review" key={draftRevision}><strong>Незавершённая заявка</strong><p>{canRestoreDraft?'Можно восстановить выбор автомобиля, оборудования и доступных классов. Согласия подтверждаются заново.':'Автомобиль из черновика больше недоступен для этой заявки.'}</p><div className="entry-navigation">{canRestoreDraft&&<button type="button" className="secondary-button" disabled={saving||loading} onClick={()=>void chooseRegistrationCar(savedDraft.carId,savedDraft)}>Восстановить черновик</button>}<button type="button" className="text-button" onClick={()=>{clearRegistrationDraft(user.id,registerStage.id);setDraftRevision(v=>v+1)}}>Удалить черновик</button></div></div>}<label className="registration-field"><span>Ваш автомобиль</span><select aria-label="Ваш автомобиль" value={registerCarId} onChange={e=>{if(!e.target.value)clearRegistrationDraft(user.id,registerStage.id);void chooseRegistrationCar(e.target.value)}} required><option value="">Выберите автомобиль</option>{cars.map((c:any)=><option key={c.id} value={c.id} disabled={isCarRegisteredOnStage(c.id)}>{c.brand} {c.model} · {c.registrationNumber}{isCarRegisteredOnStage(c.id)?' — уже зарегистрирован':''}</option>)}</select>{!cars.length&&<button type="button" className="text-button" onClick={()=>go(garagePath(registerStage.id))}>Добавить автомобиль ↗</button>}{registerCarAlreadyRegistered&&<small className="form-error-inline">Этот автомобиль уже зарегистрирован на выбранный этап. Выберите другой автомобиль.</small>}</label><label className="registration-field"><span>Сохранённое оборудование</span><select aria-label="Сохранённое оборудование" value={registerConfigId} onChange={e=>{setRegisterConfigId(e.target.value);setRegisterClassIds([])}} required disabled={!registerCarId}><option value="">Выберите конфигурацию</option>{configurations.map((c:any)=><option key={c.id} value={c.id}>{c.label}</option>)}</select>{registerCarId&&!configurations.length&&!loading&&<small>Сначала сохраните оборудование этого автомобиля.</small>}{registerCarId&&!configurations.length&&!loading&&<button type="button" className="text-button" onClick={()=>go(garagePath(registerStage.id,registerCarId))}>Настроить оборудование ↗</button>}{registerConfigId&&<small>Перед заявкой проверьте состав системы: сабвуфер нужен для SPL, BassRace и Storm Wall; фронт — для BFSPL; тыл — для BDW SPL. Полнота конфигурации проверяется автоматически.</small>}</label></section>} classes={<section className="registration-card registration-classes-card"><p className="registration-class-count" role="status">Всего классов: {registerClassIds.length}. На основном номере: {primaryNumberClassCount(registerClassIds,stageClasses)} из {MAX_PRIMARY_NUMBER_CLASSES}. Дополнительные BassRace получают отдельные номера.</p>
       {classGroups.length?classGroups.map((group:any,index:number)=><div className="registration-direction" key={group.name}><div className="registration-direction-head"><span className="registration-direction-index">{String(index+1).padStart(2,'0')}</span><div><h3>{group.name}</h3><p>{group.name.toLowerCase().replace(/\s/g,'').replace(/[_-]/g,'').includes('bassrace')?'Можно выбрать несколько классов этого направления':'Выберите один класс в этом направлении'}</p></div></div><div className="registration-class-grid">{group.items.map((x:any)=>{const c=x.class??x,id=x.classId??c.id,checked=registerClassIds.includes(id),bass=isBassRaceClass(x),direction=getDirectionName(x),missing=missingForClass(x),disabled=(!checked&&!bass&&selectedDirections.has(direction))||(!checked&&Boolean(missing))||(!checked&&registerClassIds.length>=MAX_REGISTRATION_CLASSES)||(!checked&&!bass&&primaryNumberClassCount([...registerClassIds,id],stageClasses)>MAX_PRIMARY_NUMBER_CLASSES);return <label key={id} className={'registration-class-option'+(checked?' selected':'')+(disabled?' disabled':'')+(missing?' configuration-required':'')} title={missing||undefined}><input type="checkbox" checked={checked} disabled={disabled} onChange={e=>setRegisterClassIds(ids=>nextRegistrationClassIds(ids,id,e.target.checked,stageClasses))}/><span className="registration-class-check"><Check size={15}/></span><span className="registration-class-text"><strong>{c.name||'Класс'}</strong>{missing&&<small>{missing}</small>}</span><span className="registration-class-arrow"><ChevronRight size={16}/></span></label>})}</div></div>):<div className="participant-empty"><Gauge size={25}/><h3>Классы ещё не опубликованы</h3><p>Администратор пока не назначил классы этому этапу.</p></div>}
      </section>} confirmation={<aside className="registration-summary"><span className="eyebrow">ВАША ЗАЯВКА</span><h2>{registerStage?.name||'Этап USD'}</h2><div className="registration-summary-row"><span>Классы</span><strong>{registerClassIds.length}</strong></div><div className="registration-summary-classes">{registerClassIds.length?registerClassIds.map(id=>{const x=stageClasses.find((z:any)=>(z.classId??z.class?.id)===id);return <span key={id}>{(x?.class??x)?.name||'Класс'}</span>}):<p>Выберите хотя бы один класс</p>}</div><div className="registration-summary-row"><span>Автомобиль</span><strong>{cars.find((c:any)=>c.id===registerCarId)?displayCarName(cars.find((c:any)=>c.id===registerCarId),'Автомобиль'):'Не выбран'}</strong></div><div className="registration-summary-row"><span>Конфигурация</span><strong>{configurations.find((c:any)=>c.id===registerConfigId)?.label||'Не выбрана'}</strong></div><EntryFeeQuoteSummary state={entryFee.state} retry={entryFee.retry}/>{!legalConsentState.legalReady&&<div className="form-error" role="alert"><AlertTriangle size={16}/>Юридические документы ещё не утверждены организатором. Регистрация временно недоступна.</div>}{legalConsentState.legalReady&&(!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&<div className="consent-stack"><strong>Обязательные согласия</strong><label className="consent-option"><input type="checkbox" checked={stagePrivacyConsent} onChange={e=>setStagePrivacyConsent(e.target.checked)} required/><span>Согласен(на) на обработку персональных данных и ознакомился(лась) с <a href="/privacy" target="_blank" rel="noreferrer">политикой</a> и <a href="/consent" target="_blank" rel="noreferrer">текстом согласия</a>.</span></label><label className="consent-option"><input type="checkbox" checked={stageTermsAccepted} onChange={e=>setStageTermsAccepted(e.target.checked)} required/><span>Принимаю <a href="/terms" target="_blank" rel="noreferrer">пользовательское соглашение</a>.</span></label></div>}{legalConsentState.legalReady&&legalConsentState.privacyAccepted&&legalConsentState.termsAccepted&&<p className="muted">Актуальные согласия на обработку данных и пользовательское соглашение подтверждены (версия {legalConsentState.version}).</p>}{!protocolConsentState.accepted&&<div className="notice registration-protocol-block" role="alert"><AlertTriangle size={17}/><div><strong>Прежде чем зарегистрироваться, отдельно подтвердите публикацию ФИО и официального результата.</strong><p>Разрешение действует только для выбранной редакции документа. Фото, реклама и открытый профиль не обязательны.</p><p><a href="/documents/officialProtocolConsent" target="_blank" rel="noopener noreferrer">Прочитать отдельное согласие на официальные протоколы</a></p>{!protocolConsentState.legalReady&&<p role="alert">Документ пока не утверждён организатором. Заявка временно недоступна.</p>}{protocolConsentState.requiresRepresentative&&<p role="alert">Несовершеннолетнему требуется согласие законного представителя. Регистрацию с подписанным согласием оформит организатор на площадке.</p>}<label className="consent-option"><input type="checkbox" checked={stageProtocolConsentChecked} disabled={!protocolConsentState.legalReady||protocolConsentState.requiresRepresentative||saving||loading} onChange={e=>setStageProtocolConsentChecked(e.target.checked)}/><span>Я прочитал(а) отдельное согласие и разрешаю публикацию моих ФИО, класса, места и официального результата в протоколах соревнований USD.</span></label><p><small>Настроить другие добровольные разрешения можно в личном кабинете, во вкладке «Согласия».</small></p></div></div>}<label className="consent-option registration-rules-consent"><input type="checkbox" checked={rulesAccepted} onChange={e=>setRulesAccepted(e.target.checked)} required/><span>Я ознакомился(лась) с <a href="/rules" target="_blank" rel="noreferrer">регламентом USD</a> и правилами выбранных классов.</span></label><p className="muted registration-public-protocol-notice" role="note">После официальной публикации итогов этапа USD в спортивном протоколе размещаются ФИО, класс, место и измеренный результат участника при наличии применимого правового основания. Публичный протокол не означает согласия на открытую личную карточку, фото или рекламу. Подробнее — в <a href="/privacy" target="_blank" rel="noreferrer">политике обработки персональных данных</a> и <a href="/rules" target="_blank" rel="noreferrer">регламенте</a>.</p><button className="primary-button registration-submit" disabled={saving||loading||(!registrationCheckNeeded&&(!entryFee.ready||!registerStage?.registrationOpen||!registerCarId||registerCarAlreadyRegistered||!registerConfigId||!registerClassIds.length||!rulesAccepted||Boolean(planRegistrationProtocolConsent(protocolConsentState,stageProtocolConsentChecked).error)||!legalConsentState.legalReady||((!legalConsentState.privacyAccepted||!legalConsentState.termsAccepted)&&(!stagePrivacyConsent||!stageTermsAccepted))))} onClick={()=>void submitRegistration()}>{saving?<><Loader2 className="spin" size={16}/>{registrationCheckNeeded?'Проверяем заявку…':'Отправляем заявку…'}</>:registrationCheckNeeded?'Проверить сохранение заявки':!registerStage?.registrationOpen?'Регистрация закрыта':<><Check size={16}/>Подтвердить регистрацию</>}</button><button className="registration-cancel" onClick={()=>go('/participant')}>Отменить и вернуться</button></aside>} />)}
   </main>
  </div>;
 }
 if(routePath==='/participant/registration-success'){
  const registrationId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('registrationId')??''}catch{return''}})();
  const registration=registrations.find((item:any)=>item.id===registrationId);
  const registrationShell=(content:ReactNode)=><div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantNavigation tab="registrations" go={go}/>{content}</main></div>;
  if((portalInitialLoading||loading||stagesState==='loading')&&!registration)return registrationShell(<PageSkeleton layout="member-pass" label="Загружаем пропуск"/>);
  const passGate=resourceGate([portalReads.participant,portalReads.registrations],'Не удалось загрузить регистрацию','member-pass');
  if(passGate)return registrationShell(passGate);
  if(!registration)return registrationShell(<div className="participant-empty"><ClipboardCheck size={28}/><h2>Пропуск не найден</h2><p>Обновите страницу или откройте регистрацию в личном кабинете.</p><button type="button" className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Мои регистрации</button></div>);
  if(!hasStagePass(registration))return registrationShell(<div className="participant-empty"><h2>{registration.stage?.status==='CANCELLED'?'Этап отменён':'Пропуск недоступен'}</h2><p>Пропуск для отменённой заявки или этапа недействителен.</p><button type="button" className="primary-button" onClick={()=>go('/participant?tab=registrations')}>Мои регистрации</button></div>);
  return registrationShell(<RegistrationSuccess registration={registration} go={go} participantId={user.participantId}
   offlineRequested={new URLSearchParams(path.split('?')[1]??'').get('pass')==='offline'}/>);
 }
 if(path.startsWith('/participant/registration')){
  const registrationId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('registrationId')??''}catch{return''}})();
  const registration=registrations.find((item:any)=>item.id===registrationId);
  if((portalInitialLoading||loading)&&!registration)return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main participant-registration-detail-page"><ParticipantNavigation tab="registrations" go={go}/><PageSkeleton layout="registration-detail" label="Загружаем заявку"/></main></div>;
  const detailGate=resourceGate([portalReads.participant,portalReads.registrations],'Не удалось загрузить регистрацию','registration-detail');
  if(detailGate)return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantNavigation tab="registrations" go={go}/>{detailGate}</main></div>;
  if(!registration)return <div className="participant-portal usd-member"><header className="participant-portal-header"><button className="secondary-button compact" onClick={()=>go('/participant?tab=registrations')}>← Мои регистрации</button></header><main className="participant-portal-main"><div className="participant-empty"><ClipboardCheck size={28}/><h2>Регистрация не найдена</h2><p>Обновите кабинет или вернитесь к списку регистраций.</p><button className="primary-button" onClick={()=>go('/participant?tab=registrations')}>К списку регистраций</button></div></main></div>;
  const assignedNumbers=(registration.numbers??[]).map((item:any)=>item.number).filter((value:any)=>value!==null&&value!==undefined).sort((a:number,b:number)=>a-b);
  const inspection=registration.stageInspection??registration.inspection;
  return <div className="participant-portal usd-member configurations-page-shell">
   <ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/>
   <main className="participant-portal-main participant-registration-detail-page"><ParticipantNavigation tab="registrations" go={go}/><button type="button" className="registration-back-link" onClick={()=>go('/participant?tab=registrations')}>← Мои регистрации</button>
    <div className="participant-section-head"><div><span className="eyebrow">ИСТОРИЯ USD · КАРТОЧКА ЗАЯВКИ</span><h1>{registration.stage?.name||'Регистрация на этап'}</h1><p className="muted">{date(registration.stage?.date)} · {[registration.stage?.city,registration.stage?.venue].filter(Boolean).join(' · ')||'Место проведения уточняется'}</p></div><span className={'badge '+(registration.status==='CANCELLED'?'bad':inspection?.status==='PASSED'?'good':'')}>{registration.status==='CANCELLED'?'Отменена':inspection?.status==='PASSED'?'Инспекция пройдена':inspection?.status==='FAILED'?'Инспекция не пройдена':'Ожидает инспекции'}</span></div>
    {new URLSearchParams(path.split('?')[1]??'').get('feeCheck')==='unverified'&&<div className="notice" role="status">Заявка уже сохранена. Не удалось подтвердить, что применён именно выбранный тариф. Проверьте сумму в карточке и уточните её у организатора. Повторно отправлять заявку не нужно.</div>}
    <section className="participant-section participant-registration-detail-card">
     <div className="participant-registration-detail-heading"><div><span className="eyebrow">АВТОМОБИЛЬ</span><h2>{[registration.car?.brand,registration.car?.model].filter(Boolean).join(' ')||'Автомобиль не указан'}</h2><p>{[registration.car?.registrationCountry,registration.car?.registrationNumber,registration.car?.color].filter(Boolean).join(' · ')||'Данные автомобиля не указаны'}</p></div><div className="participant-registration-number-badges">{(assignedNumbers.length?assignedNumbers:[registration.participantNumber]).map((number:any)=><span key={number}>№ {String(number??'—').padStart(3,'0')}</span>)}</div></div>
     <dl className="participant-registration-detail-grid"><div><dt>Участник</dt><dd>{[registration.participant?.lastName,registration.participant?.firstName,registration.participant?.middleName].filter(Boolean).join(' ')||'—'}</dd></div><div><dt>Команда</dt><dd>{registration.participant?.team||'—'}</dd></div><div><dt>Дата регистрации</dt><dd>{registration.registeredAt?new Date(registration.registeredAt).toLocaleString('ru-RU'):'—'}</dd></div><div><dt>Конфигурация</dt><dd>{registration.configurationVersion?.configuration?.name||registration.configurationSnapshot?.name||'Сохранённый снимок конфигурации'}</dd></div><div><dt>Допуск</dt><dd>{inspection?.status==='PASSED'?'Пройден':inspection?.status==='FAILED'?'Не пройден':'Ожидает проверки'}</dd></div><div><dt>Комментарий судьи</dt><dd>{inspection?.notes||'Нет комментария'}</dd></div></dl>
     <div className="participant-registration-detail-classes"><h3>Классы, закреплённые за номерами</h3><RegistrationClassesView registration={registration}/></div><MemberRegistrationSummary registration={registration} showUnknownFee/><PendingEquipment registration={registration} onFinished={loadPortal} onGo={go}/>
     <div className="participant-registration-detail-actions">{hasStagePass(registration)&&<>
      <button type="button" className="primary-button" onClick={()=>go('/participant/usd-id')}>Мой USD ID</button>
      <button type="button" className="secondary-button" onClick={()=>go('/participant/registration-success?registrationId='+encodeURIComponent(registration.id)+'&pass=offline')}>Офлайн-пропуск</button>
     </>}{hasStagePass(registration)&&registration.stage?.registrationOpen&&<button type="button" className="danger-button" aria-expanded={registrationToCancel?.id===registration.id} disabled={loading||registrationCancelling} onClick={event=>beginRegistrationCancellation(registration,event.currentTarget)}>Отменить регистрацию</button>}{registrationToCancel?.id===registration.id&&registrationCancellation}</div>
    </section>
   </main>
  </div>;
 }
 if(path.startsWith('/participant/car')){const carId=(()=>{try{return path.split('?')[0].endsWith('/new')?'new':new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();return <ParticipantCarPage key={carId} journeyStage={journeyStage} carId={carId} section={new URLSearchParams(path.split('?')[1]??'').get('section')??''} journalPage={garageFeedPage(new URLSearchParams(path.split('?')[1]??'').get('journalPage'))} journalNotice={journalNotice} go={go} user={user} onLogout={onLogout}/>;}
 if(path.startsWith('/participant/configurations')){const carId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main participant-configurations-main"><ParticipantNavigation tab="cars" go={go}/><ConfigurationsPage onResumeRegistration={journeyStage?()=>go(stagePath(journeyStage,carId)):undefined} carId={carId} go={go} LoadingPage={LoadingPage} displayCarName={displayCarName}/></main></div>;}
 const canOpenOutageId=Boolean(user.participantId&&((portalReads.participant==='ready'&&participant?.id===user.participantId)||(portalReads.participant==='error'&&profileOutageOwner===viewerKey)));
 const paneGate=tab==='overview'?resourceGate([portalReads.participant,portalReads.cars,portalReads.registrations,stagesState],'Не удалось загрузить обзор',memberSkeletonLayout(tab),canOpenOutageId?<InternalLink href="/participant/usd-id" go={go} className="primary-button">Открыть USD ID <ChevronRight size={16} aria-hidden="true"/></InternalLink>:undefined):
  tab==='cars'?resourceGate([portalReads.participant,portalReads.cars,portalReads.registrations],'Не удалось загрузить гараж',memberSkeletonLayout(tab)):
  tab==='registrations'?resourceGate([portalReads.participant,portalReads.registrations],'Не удалось загрузить регистрации',memberSkeletonLayout(tab)):
  tab==='profile'&&profileSection==='personal'?resourceGate([portalReads.participant],'Не удалось загрузить данные профиля','member-personal'):
  tab==='profile'&&profileSection==='achievements'?resourceGate([portalReads.participant,portalReads.registrations],'Не удалось загрузить достижения','cards'):null;
 return <div className="participant-portal usd-member"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onRefresh={()=>void loadPortal()} onLogout={onLogout}/>
 <main className={"participant-portal-main"+(tab==='profile'?' member-profile-settings':'')}><ParticipantIntro tab={tab} name={participant?.firstName}/>
 {tab==='overview'&&<><RegionalCalendarEntry key={user.id} user={user} go={go}/><JudgeAssignmentsEntry key={'judge:'+user.id} user={user} go={go}/></>}
 {activeDisqualifications.length>0&&<section className="member-disqualification-alert" role="alert" aria-label="Действующие дисквалификации"><div className="member-disqualification-heading"><ShieldAlert size={25}/><div><strong>ДИСКВАЛИФИКАЦИЯ</strong><h2>Ограничение участия в USD</h2></div></div><p>Новые регистрации запрещены на этапы, которые попадают под решение организатора.</p><ul>{activeDisqualifications.map(item=><li key={item.id}><strong>{disqualificationScopeLabel(item)}</strong>{item.scope==='SEASON'&&<span> · {stages.find((s:any)=>s.seasonId===item.seasonId)?.season?.year??'указанный сезон'}</span>}{item.scope==='STAGE'&&<span> · {stages.find((s:any)=>s.id===item.stageId)?.name??'указанный этап'}</span>}{item.reason&&<p>Причина: {item.reason}</p>}</li>)}</ul><small>Решение действует до официального отзыва администратором USD.</small></section>}
 {disqualificationState==='error'&&<section className="member-disqualification-alert" role="alert"><div className="member-disqualification-heading"><AlertTriangle size={24}/><strong>Не удалось проверить допуск к соревнованиям</strong></div><p>Новые регистрации временно заблокированы. Обновите данные профиля.</p><button className="secondary-button compact" onClick={()=>void loadPortal()}>Повторить проверку</button></section>}
 {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/>{error}</div>}
 {feedback&&<div className="member-feedback" role="status"><CheckCircle2 size={18}/><span>{feedback}</span></div>}
 {Boolean(user.participantId)&&<HistoricalFinalConfiguration key={user.participantId}/>}
  <ParticipantNavigation tab={tab} go={go}/>
 {tab==='profile'&&<ParticipantProfileNavigation section={profileSection} go={go}/>}
 {paneGate}{loading&&!paneGate&&<p role="status" className="participant-loading">Обновляем данные…</p>}
 {tab==='overview'&&!paneGate&&!loading&&overdueEquipment(registrations)&&<div className="member-equipment-warning" role="status"><AlertTriangle size={20}/><div><strong>Заполните оборудование с прошедшего этапа</strong><p>Результат сохранён. Перед следующими соревнованиями необходимо подтвердить конфигурацию автомобиля.</p><button className="secondary-button compact" onClick={()=>setTab('registrations')}>Перейти к незавершённой заявке</button></div></div>}
 {tab==='overview'&&!paneGate&&<MemberDashboard participantId={user.participantId} participant={participant} cars={cars} registrations={registrations} disqualifications={activeDisqualifications} stages={stages} onGo={go} onAddCar={()=>go('/participant/car/new')} onRegistration={()=>setTab('registrations')} onStageRegistration={(stage,carId)=>void beginRegistration(stage,true,carId)} registrationBlockForStage={registrationBlockForStage} placeholders={photoPlaceholders}/>}
 {tab==='profile'&&profileSection==='consents'&&(user.participantId&&participant?.id===user.participantId?<ParticipantPublicationPreferences key={'publication-consent:'+participant.id} participantId={user.participantId}/>:resourceGate([portalReads.participant],'Не удалось загрузить данные профиля','member-consents'))}
  {tab==='profile'&&profileSection==='consents'&&(resourceGate([portalReads.protocol],'Не удалось загрузить согласие на протокол','member-consents')??<section className="participant-section" aria-label="Отдельное согласие на публикацию официального протокола">
  <div className="participant-section-head"><div><span className="eyebrow">НЕОБХОДИМО ДЛЯ РЕГИСТРАЦИИ НА ЭТАП</span><h2>ФИО и официальный результат</h2></div></div>
  <p>USD публикует утверждённые протоколы соревнований: фамилию, имя, отчество, номер участника, этап, направление, класс, место и измеренный результат (дБ или м/с), а также спортивные рекорды. Это отдельное подтверждение — оно не разрешает размещать фотографии, телефон, адрес, открытый профиль или рекламу.</p>
  <p><strong>Перед подтверждением прочитайте <a href="/documents/officialProtocolConsent" target="_blank" rel="noopener noreferrer">отдельный текст согласия на публикацию протоколов</a></strong> — перечень данных, срок действия, условия, запреты и порядок отзыва. Также доступны <a href="/rules" target="_blank" rel="noreferrer">регламент USD</a> и <a href="/privacy" target="_blank" rel="noreferrer">политика обработки персональных данных</a> с контактами оператора.</p>
  {protocolConsentState.accepted?<><p role="status">Согласие сохранено · юридическая версия {protocolConsentState.version}.</p><button className="secondary-button" type="button" disabled={savingProtocolConsent} onClick={()=>void revokeProtocolConsent()}>Отозвать подтверждение</button><p className="muted">Отзыв блокирует новые регистрации. Если ФИО уже опубликовано в протоколах, направьте требование об ограничении публикации оператору для проверки правового основания.</p></>:<>
    <label className="consent-option"><input type="checkbox" checked={protocolConsentChecked} onChange={e=>setProtocolConsentChecked(e.target.checked)} disabled={!protocolConsentState.legalReady||savingProtocolConsent}/><span>Отдельно разрешаю распространение моих ФИО и официальных спортивных результатов на сайте USD в составе протоколов и рекордов. Данное разрешение не включает фотографии и рекламу.</span></label>
    <button className="primary-button" type="button" disabled={!protocolConsentChecked||!protocolConsentState.legalReady||savingProtocolConsent} onClick={()=>void confirmProtocolConsent()}>{savingProtocolConsent?'Сохраняем…':'Подтвердить публикацию ФИО и результата'}</button>
    {!protocolConsentState.legalReady&&<p role="alert">Отдельное согласие на публикацию протоколов ещё не опубликовано либо юридические документы не утверждены. Подтверждение пока недоступно.</p>}
  </>}
 </section>)}

 {tab==='profile'&&profileSection==='personal'&&pendingProfilePhoto&&<div key={viewerKey} data-member-retained="photo" hidden={Boolean(paneGate)} inert={Boolean(paneGate)} aria-hidden={Boolean(paneGate)} style={{display:paneGate?'none':'contents'}}><ParticipantPhotoCropper
  file={pendingProfilePhoto} busy={saving}
  onCancel={()=>setPendingProfilePhoto(null)}
  onSave={async file=>{if(await uploadProfilePhoto(file)){setPendingProfilePhoto(null);setFeedback('Фотография профиля сохранена.')}else throw new Error('Upload failed')}}/></div>}
 {tab==='profile'&&profileSection==='personal'&&!paneGate&&!pendingProfilePhoto&&<section className="participant-section member-personal-profile" onChangeCapture={()=>setFeedback('')}><div className="participant-section-head"><div><span className="eyebrow">ЛИЧНЫЕ ДАННЫЕ</span><h2>Личные данные</h2></div></div>{participant&&<div className="member-profile-summary"><div><strong>{[participant.firstName,participant.lastName].filter(Boolean).join(' ')||'Участник USD'}</strong><small>{[participant.city,participant.team].filter(Boolean).join(' · ')||'Город и команда не указаны'}</small></div><InternalLink className="text-button" href="/participant?tab=profile&section=consents" go={go}>Настройки видимости</InternalLink></div>}<div className="participant-form-grid">{[['lastName','Фамилия'],['firstName','Имя'],['middleName','Отчество'],['birthDate','Дата рождения'],['city','Город']].map(([key,label])=><label key={key}>{label}<input type={key==='birthDate'?'date':'text'} disabled={saving} value={profile[key]??''} onChange={e=>{profileDirty.current.add(key);setProfile((p:any)=>({...p,[key]:e.target.value}))}}/></label>)}<label>Телефон<div className="participant-phone-field"><select aria-label="Страна телефона" disabled={saving} value={phoneCountry} onChange={e=>{const next=e.target.value;profileDirty.current.add('phone');setPhoneCountry(next);setProfile((p:any)=>({...p,phone:formatPhoneForCountry(p.phone??'',next,true)}))}}>{PHONE_COUNTRIES.map(([code,country,callingCode])=><option key={code} value={code}>{country} (+{callingCode})</option>)}</select><input type="tel" disabled={saving} inputMode="tel" autoComplete="tel" placeholder={phoneCountry==='RU'?"+7 (999) 123-45-67":"Код страны и номер"} value={profile.phone??''} onChange={e=>{profileDirty.current.add('phone');const phone=formatPhoneForCountry(e.target.value,phoneCountry);const parsed=parsePhoneNumberFromString(phone);if(parsed?.country&&PHONE_COUNTRIES.some(([code])=>code===parsed.country))setPhoneCountry(parsed.country);setProfile((p:any)=>({...p,phone}))}} maxLength={24}/></div><small>Выберите страну — код и формат номера подставятся автоматически. По умолчанию Россия (+7).</small></label></div><div className="participant-profile-photo-row"><div className="participant-profile-photo-preview"><PublicPhoto src={participant?.photoUrl} placeholderSrc={photoPlaceholders.participant} alt="Фото профиля" className="member-profile-photo" fallback={<span>{String(participant?.firstName||participant?.lastName||'USD').slice(0,1).toUpperCase()}</span>}/></div><div><strong>Фото профиля</strong><p>JPG, PNG или WebP, до 10 МБ.</p><label className="file-picker"><input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={e=>{const file=e.target.files?.[0];e.currentTarget.value='';if(!file)return;const invalid=validateImageUpload(file);if(invalid){setError(invalid);return}setPendingProfilePhoto(file)}}/><span>{saving?'Загружаем…':'Загрузить фото'}</span></label></div></div><div className="participant-form-actions"><button type="button" className="primary-button" disabled={saving||loading} onClick={()=>void saveProfile()}>{saving?'Сохраняем…':'Сохранить профиль'}</button></div></section>}
 {tab==='profile'&&profileSection==='personal'&&!paneGate&&!pendingProfilePhoto&&user.participantId&&participant?.id===user.participantId&&participant.user?.id===user.id&&Object.hasOwn(participant,'representedCountry')&&
  <AthleteCountryEditor key={user.id+':'+user.participantId} participantId={user.participantId} onSaved={representedCountry=>setParticipant((current:any)=>current?.id===user.participantId&&current.user?.id===user.id?{...current,representedCountry}:current)}/>}
 {tab==='profile'&&profileSection==='personal'&&!paneGate&&!pendingProfilePhoto&&user.participantId&&participant?.id===user.participantId&&participant.user?.id===user.id&&
  <Suspense fallback={<PageSkeleton layout="cards" compact label="Загружаем карточки для публикации"/>}>
   <MemberPassportPoster key={user.id+':'+user.participantId} accountId={user.id} participantId={user.participantId}/>
  </Suspense>}
 {tab==='profile'&&profileSection==='achievements'&&retainPane('achievements',Boolean(paneGate),<Suspense fallback={<PageSkeleton layout="cards" label="Загружаем достижения"/>}><MemberSportAchievements go={go} registrations={registrations} disqualifications={activeDisqualifications}/></Suspense>)}
 {tab==='profile'&&(profileSection==='security'||profileSection==='sessions')&&<ParticipantAccountSecurity key={profileSection} email={user.email} onLogout={onLogout} section={profileSection}/>}
 {tab==='profile'&&profileSection==='consents'&&<>
    {resourceGate([portalReads.legal],'Не удалось загрузить общие юридические документы','member-consents')??<section className="participant-section" aria-label="Общие юридические документы">
      <div className="participant-section-head"><div><span className="eyebrow">ДОКУМЕНТЫ USD</span><h2>Обработка данных и пользовательское соглашение</h2>
        <p>Здесь можно проверить ранее подтверждённые условия. Они не заменяют отдельного разрешения на распространение ФИО и результата.</p></div></div>
      <p><a href="/privacy" target="_blank" rel="noopener noreferrer">Политика обработки персональных данных</a> · <a href="/consent" target="_blank" rel="noopener noreferrer">Согласие на обработку данных</a> · <a href="/terms" target="_blank" rel="noopener noreferrer">Пользовательское соглашение</a></p>
      <p role="status">{legalConsentState.privacyAccepted&&legalConsentState.termsAccepted?'Общие условия подтверждены':'Требуется подтверждение актуальной редакции общих условий'}{legalConsentState.version?' · версия '+legalConsentState.version:''}.</p>
    </section>}
    {resourceGate([portalReads.newsletter],'Не удалось загрузить согласие на рассылку','member-consents')??<section className="participant-section profile-consents-newsletter" aria-label="Согласие на рассылку">
      <div className="participant-section-head"><div><span className="eyebrow">ДОБРОВОЛЬНО</span><h2>Новости и рассылка</h2>
        <p>Рассылка не связана с допуском к соревнованиям.</p></div></div>
      <div className="consent-stack newsletter-settings">
        <label className="consent-option"><input type="checkbox" checked={newsletterConsent} disabled={savingNewsletterConsent} onChange={e=>void saveNewsletterPreference(e.target.checked)}/><span>Получать новости USD и письма об открытии регистрации на этапы.</span></label>
        <small>Согласие можно отозвать в любой момент. Сервисные письма о заявках направляются отдельно.</small>
      </div>
      <p><a href="/documents/newsletterConsent" target="_blank" rel="noopener noreferrer">Текст согласия на рассылку</a></p>
    </section>}
  </>}
  {tab==='profile'&&profileSection==='notifications'&&<>{resourceGate([portalReads.participant,portalReads.registrations],'Не удалось загрузить события по заявкам','member-notifications')??<MemberEvents registrations={registrations} go={go} userId={user.id}/>}<section className="participant-section profile-notifications"><div className="participant-section-head"><div><span className="eyebrow">УВЕДОМЛЕНИЯ USD</span><h2>Уведомления на устройства</h2><p>Управление PUSH-уведомлениями — отдельно от добровольной почтовой рассылки. Настройки писем находятся во вкладке «Согласия».</p></div></div></section><PushPreferences adminProfileLinks={user.role==='ADMIN'}/></>}
  {tab==='cars'&&retainPane('garage',Boolean(paneGate),<ParticipantGarage cars={cars} registrations={registrations} disqualifications={activeDisqualifications} setCars={setCars} go={go} photoPlaceholder={photoPlaceholders.car}/>)}
 {tab==='registrations'&&!paneGate&&<section className="participant-section member-registration-section">{overdueEquipment(registrations)&&<div className="member-equipment-warning" role="status"><AlertTriangle size={20}/><div><strong>Перед следующим этапом заполните конфигурацию</strong><p>У вас осталось незаполненное оборудование после прошедшего этапа. Результат сохранён, но новая заявка будет доступна только после подтверждения оборудования в карточке ниже.</p><button type="button" className="secondary-button compact" onClick={()=>{const pending=overdueEquipment(registrations);if(pending?.id)go('/participant/registration?registrationId='+encodeURIComponent(pending.id))}}>Открыть незавершённую заявку</button></div></div>}{visibleRegistrations.some(hasStagePass)&&
 <div className="participant-section-head"><div><h2>Пропуск на этап</h2><p>Покажите свой USD ID при въезде.</p></div><button type="button" className="secondary-button" onClick={()=>go('/participant/usd-id')}>Мой USD ID</button></div>}{registrations.length>0&&<div className="usd-discovery-controls member-registration-controls"><div className="usd-discovery-filters member-registration-filters" role="group" aria-label="Статус регистрации">{([['all','Все',registrations.length],['active','Активные',registrationCounts.active],['history','История',registrationCounts.history],['cancelled','Отменённые',registrationCounts.cancelled]] as const).map(([id,label,count])=><button type="button" key={id} aria-pressed={registrationFilter===id} onClick={()=>setRegistrationFilter(id)}>{label}<small>{count}</small></button>)}</div><div className="usd-discovery-search"><label>Поиск регистрации<input type="search" value={registrationQuery} placeholder="Этап, город, авто, класс или номер" onChange={event=>setRegistrationQuery(event.target.value)}/></label>{(registrationQuery||registrationFilter!=='all')&&<button type="button" className="secondary-button compact" onClick={()=>{setRegistrationFilter('all');setRegistrationQuery('')}}>Сбросить</button>}</div><span className="usd-discovery-count" aria-live="polite">Найдено: {visibleRegistrations.length}</span></div>}{visibleRegistrations.length?<div className="participant-registration-list">{visibleRegistrations.map((r:any)=><article key={r.id} data-registration-state={registrationGroup(r)}><div className="participant-registration-status" data-state={registrationGroup(r)} data-inspection={(r.stageInspection??r.inspection)?.status}>{r.stage?.status==='CANCELLED'?'ЭТАП ОТМЕНЁН':r.status==='CANCELLED'?'ОТМЕНЕНА':(r.stageInspection??r.inspection)?.status==='FAILED'?'ИНСПЕКЦИЯ НЕ ПРОЙДЕНА':(r.stageInspection??r.inspection)?.status==='PASSED'?'ИНСПЕКЦИЯ ПРОЙДЕНА':registrationGroup(r)==='history'?'ЭТАП ПРОШЁЛ':'ЗАЯВКА ПОДАНА'}</div><div className="participant-registration-main"><strong>{r.stage?.name||'Этап USD'}</strong><span>{date(r.stage?.date)} · {r.car?.brand} {r.car?.model}</span><MemberRegistrationSummary registration={r}/><RegistrationClassesView registration={r} compact/><PendingEquipment registration={r} onFinished={loadPortal} onGo={go}/><button type="button" className="primary-button participant-registration-details-toggle" onClick={()=>go('/participant/registration?registrationId='+encodeURIComponent(r.id))}>Открыть карточку регистрации <ChevronRight size={14}/></button>{hasStagePass(r)&&
 <button type="button" className="secondary-button compact" onClick={()=>go('/participant/registration-success?registrationId='+encodeURIComponent(r.id)+'&pass=offline')}>Офлайн-пропуск</button>}</div>{hasStagePass(r)&&r.stage?.registrationOpen&&<button type="button" className="text-button member-cancel-registration" aria-expanded={registrationToCancel?.id===r.id} disabled={loading||registrationCancelling} onClick={event=>beginRegistrationCancellation(r,event.currentTarget)}>Отменить заявку</button>}{registrationToCancel?.id===r.id&&registrationCancellation}</article>)}</div>:<div className="participant-empty"><ClipboardCheck size={28}/><h3>{registrations.length?'Нет заявок по выбранным фильтрам':'Регистраций пока нет'}</h3><p>{registrations.length?'Измените запрос или статус.':'Выберите этап с открытой регистрацией, чтобы подать заявку.'}</p></div>}{stages.filter((s:any)=>s.registrationOpen&&!hasAllCarsRegistered(s)).length>0&&<div className="participant-stage-list">{stages.filter((s:any)=>s.registrationOpen&&!hasAllCarsRegistered(s)).map((s:any)=><article key={s.id}><div><strong>{s.name}</strong><span>{date(s.date)}</span></div><button className="primary-button compact" disabled={Boolean(overdueEquipment(registrations,s.id)||registrationBlockForStage(s))} title={registrationBlockForStage(s)??(overdueEquipment(registrations,s.id)?'Сначала заполните оборудование с предыдущего этапа':undefined)} onClick={()=>void beginRegistration(s)}>{registrationBlockForStage(s)?'Регистрация запрещена':overdueEquipment(registrations,s.id)?'Заполните конфигурацию':'Подать заявку'}</button></article>)}</div>}</section>}
 </main>



 </div>;
}


function ParticipantCarPage({carId,go,user,onLogout,journeyStage,section,journalPage=0,journalNotice}:{journeyStage:string;carId:string;section:string;go:(path:string,seed?:JournalWriterSeed)=>void;user:User;onLogout:()=>Promise<void>;journalPage?:number;journalNotice?:string}){
 const featureRead=usePublicResource<{settings?:{features?:{communityFollows?:boolean;audioTools?:boolean}}}>(carId==='new'?'':'/site-settings/public?view=site');
 const available=garageSections(featureRead.data?.settings?.features);
 const selected=resolveGarageSection(section,available);
 const [visited,setVisited]=useState<Partial<Record<GaragePanel,boolean>>>({});
 useEffect(()=>{setVisited(previous=>previous[selected]?previous:{...previous,[selected]:true})},[selected]);
 const noSection=Boolean(section&&section!==selected&&!featureRead.loading&&!featureRead.failed);

 const {makes,modelsFor,loaded:directoryLoaded,error:directoryError}=useVehicleDirectory();
 const branding=useMemberBranding();
 const photoPlaceholders=branding?.placeholders??{};
 const [portalLogo,setPortalLogo]=useAccountLogo(branding);
 const originalVehicle=useRef<{brand:string;model:string;registrationNumber?:string}|null>(null);
 const [car,setCar]=useState<any|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[photoNotice,setPhotoNotice]=useState('');
 const [pendingCover,setPendingCover]=useState<{carId:string;file:File}|null>(null);
 const cover=pendingCover?.carId===carId?pendingCover.file:null;
 useEffect(()=>setPendingCover(null),[carId]);
 const activePhotoUrl=useRef<string|null>(null);
 const rememberPhotoUrl=(url:string|null)=>{if(activePhotoUrl.current&&activePhotoUrl.current!==url)releasePrivateMediaUrl(activePhotoUrl.current);activePhotoUrl.current=url?.startsWith('blob:')?url:null};
 useEffect(()=>()=>{if(activePhotoUrl.current)releasePrivateMediaUrl(activePhotoUrl.current)},[]);
 const load=async()=>{setLoading(true);setError('');if(carId==='new'){originalVehicle.current=null;setCar({brand:'',model:'',registrationCountry:'RU',registrationNumber:'',color:'',isPublic:true,configurations:[]});setLoading(false);return}try{const response=await apiGet<any>('/participants/me/cars');const rows=listData<any>(response);const found=rows.find((item:any)=>item.id===carId);if(!found)throw new Error('Автомобиль не найден или у вас нет доступа к нему');let photoUrl=found.photoUrl;if(photoUrl){try{photoUrl=await getMediaUrl('CAR_PHOTO',found.id)}catch{}}rememberPhotoUrl(photoUrl);originalVehicle.current={brand:found.brand,model:found.model,registrationNumber:found.registrationNumber};setCar({...found,photoUrl})}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить автомобиль')}finally{setLoading(false)}};
 useEffect(()=>{void load()},[carId]);
 const save=async()=>{if(!car)return;if(!String(car.brand??'').trim()||!String(car.model??'').trim()){setError('Укажите марку и модель автомобиля');return}
 const match=(a:string,b:string)=>a.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru')===b.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
 const officialBrand=makes.find(make=>match(make,String(car.brand)));
 const officialModel=officialBrand?modelsFor(officialBrand).find(model=>match(model,String(car.model))):undefined;
 const unchangedHistoric=carId!=='new'&&!!originalVehicle.current&&match(originalVehicle.current.brand,String(car.brand))&&match(originalVehicle.current.model,String(car.model));
 if(!directoryLoaded&&!unchangedHistoric){setError(directoryError||'Справочник автомобилей ещё загружается. Попробуйте снова.');return}
 if(!(officialBrand&&officialModel)&&!unchangedHistoric){setError('Выберите марку и модель из предложений справочника USD. Произвольные значения сохранить нельзя.');return}
 if(!isValidPlate(String(car.registrationCountry||'RU'),String(car.registrationNumber??''))){setError('Госномер не соответствует формату выбранной страны');return}setSaving(true);setError('');try{const payload={brand:officialBrand??originalVehicle.current?.brand??String(car.brand).trim(),model:officialModel??originalVehicle.current?.model??String(car.model).trim(),registrationCountry:car.registrationCountry||'RU',registrationNumber:String(car.registrationNumber).trim().toUpperCase(),color:car.color||null,isPublic:car.isPublic!==false};if(carId==='new'){const response:any=await apiPost('/participants/me/cars',payload);const id=response?.id||response?.car?.id||response?.data?.id;if(!id)throw new Error('Автомобиль сохранён, но сервер не вернул его идентификатор. Обновите список автомобилей.');if(journeyStage){window.location.replace(garagePath(journeyStage,id));return}go('/participant/car?carId='+encodeURIComponent(id));return}await apiPatch('/cars/'+encodeURIComponent(car.id),payload);await load()}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить автомобиль')}finally{setSaving(false)}};
 const selectCover=(file:File)=>{
  const invalid=validateImageUpload(file);
  if(invalid){setError(invalid);return}
  setError('');setPhotoNotice('');setPendingCover({carId,file});
 };
 const saveCover=async(file:File)=>{
  if(!car||car.id!==carId||carId==='new')throw new Error('Автомобиль больше не открыт.');
  const invalid=validateImageUpload(file);
  if(invalid)throw new Error(invalid);
  setSaving(true);setError('');setPhotoNotice('');
  try{
   const uploaded=await uploadEntityPhoto('CAR_PHOTO',carId,file);
   if(uploaded.url){
    rememberPhotoUrl(uploaded.url);
    setCar((previous:any)=>previous?.id===carId?{...previous,photoUrl:uploaded.url}:previous);
   }else await load();
   setPendingCover(previous=>previous?.carId===carId?null:previous);
   setPhotoNotice('Обложка автомобиля обновлена.');
  }finally{setSaving(false)}
 };

 if(cover&&car&&selected==='car')return <div className="participant-portal usd-member configurations-page-shell member-car-cover-workspace">
  <ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/>
  <main className="participant-portal-main"><ParticipantPhotoCropper key={carId} variant="car" file={cover} busy={saving}
   onCancel={()=>setPendingCover(null)} onSave={saveCover}/></main>
 </div>;
 return <div className="participant-portal usd-member configurations-page-shell"><ParticipantPortalHeader user={user} portalLogo={portalLogo} setPortalLogo={setPortalLogo} onGoSite={()=>go('/')} onGoAdmin={()=>go('/admin')} onLogout={onLogout}/><main className="participant-portal-main"><ParticipantNavigation tab="cars" go={go}/><div className="participant-section-head"><div><span className="eyebrow">ГАРАЖ / {carId==='new'?'НОВЫЙ АВТОМОБИЛЬ':'КАРТОЧКА АВТОМОБИЛЯ'}</span><h1>{carId==='new'?'Добавить автомобиль':[car?.brand,car?.model].filter(Boolean).join(' ')||'Автомобиль'}</h1><p className="muted">{carId==='new'?'Укажите данные автомобиля. После сохранения можно добавить фотографию и конфигурации.':'Данные автомобиля, фотография и конфигурации для регистрации на этап.'}</p></div></div>{error&&<div className="notice"><AlertTriangle size={16}/><span>{error}</span></div>}{!loading&&car&&carId!=='new'&&<div className="member-vehicle-workspace">
  <nav aria-label="Разделы автомобиля">{available.map(item=><button type="button" key={item.key}
   aria-current={selected===item.key?'page':undefined} onClick={()=>go(vehicleWorkspacePath(car.id,item.key,journeyStage))}>
   <strong>{item.label}</strong><small>{item.hint}</small>
  </button>)}</nav>
  {featureRead.failed&&<p className="member-vehicle-unavailable" role="status">Не удалось проверить доступность разделов. <button className="text-button" type="button" onClick={featureRead.retry}>Повторить</button></p>}
  {noSection&&<p className="member-vehicle-unavailable" role="status">Этот раздел пока недоступен. Открыты данные автомобиля.</p>}
 </div>}{loading?<PageSkeleton layout={carId==='new'?'form':'member-car'} label="Загружаем автомобиль"/>:car&&<div className="member-vehicle-panel" hidden={selected!=='car'}><div className={"participant-car-detail-layout" +(carId==='new'?' is-new-car':'')}>{carId!=='new'&&<section className="participant-section"><div className="participant-car-detail-photo"><PublicPhoto src={car.photoUrl} placeholderSrc={photoPlaceholders.car} alt={car.brand+' '+car.model} className="member-car-detail-photo" fallback={<CarFront size={44}/>}/></div><label>Фотография автомобиля<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={e=>{const file=e.target.files?.[0];if(file)selectCover(file);e.currentTarget.value=''}}/></label><small>JPG, PNG или WebP, до 10 МБ. Кадр 4:3 можно настроить перед сохранением.</small>{photoNotice&&<p className="member-car-photo-feedback" role="status">{photoNotice}</p>}</section>}<section className="participant-section"><div className="form"><VehicleCatalogPicker label="Марка" value={car.brand??''} options={makes} onChange={value=>setCar((v:any)=>({...v,brand:value,model:''}))} disabled={!directoryLoaded} placeholder={directoryLoaded?'Начните вводить марку…':'Загружаем справочник…'}/><VehicleCatalogPicker label="Модель" value={car.model??''} options={modelsFor(car.brand??'')} onChange={value=>setCar((v:any)=>({...v,model:value}))} disabled={!directoryLoaded||!makes.some(make=>make.trim().toLocaleLowerCase('ru')===String(car.brand??'').trim().toLocaleLowerCase('ru'))} placeholder={car.brand?'Начните вводить модель…':'Сначала выберите марку'}/><small className="field-help">Выберите марку и модель из подсказок. Новые значения добавляет администратор справочника.</small>{directoryError&&<small role="alert" className="form-error-inline">{directoryError}</small>}<label>Страна регистрации<select value={car.registrationCountry||'RU'} onChange={e=>setCar((v:any)=>({...v,registrationCountry:e.target.value}))}>{[['RU','Россия'],['BY','Беларусь'],['KZ','Казахстан'],['US','США'],['FI','Финляндия'],['NO','Норвегия'],['EE','Эстония'],['LV','Латвия'],['LT','Литва'],['PL','Польша'],['UA','Украина'],['GE','Грузия'],['AZ','Азербайджан'],['CN','Китай'],['MN','Монголия'],['KP','Другая страна']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Государственный номер<input value={car.registrationNumber??''} onChange={e=>setCar((v:any)=>({...v,registrationNumber:formatPlateInput(String(v.registrationCountry||'RU'),e.target.value)}))} maxLength={car.registrationCountry==='RU'?9:16} autoCapitalize="characters" inputMode="text" required/></label> <label>Цвет<input value={car.color??''} onChange={e=>setCar((v:any)=>({...v,color:e.target.value}))}/></label><label className="participant-public-toggle"><input type="checkbox" checked={car.isPublic!==false} onChange={e=>setCar((v:any)=>({...v,isPublic:e.target.checked}))}/>Показывать автомобиль в публичной части USD</label><div className="participant-form-actions"><button className="primary-button" disabled={saving} onClick={()=>void save()}>{saving?'Сохраняем…':carId==='new'?'Добавить автомобиль':'Сохранить изменения'}</button></div></div></section></div></div>}{!loading&&car&&carId!=='new'&&<>
  {available.some(item=>item.key==='project')&&(selected==='project'||visited.project)&&<div className="member-vehicle-panel" hidden={selected!=='project'}><MemberGarageProject carId={car.id} go={go}/></div>}
  {available.some(item=>item.key==='calculations')&&(selected==='calculations'||visited.calculations)&&<div className="member-vehicle-panel" hidden={selected!=='calculations'}><GarageSavedTools carId={car.id} plate={originalVehicle.current?.registrationNumber} go={go}/></div>}
  {available.some(item=>item.key==='journal')&&(selected==='journal'||visited.journal)&&<div className="member-vehicle-panel" hidden={selected!=='journal'}><MemberGarageJournal carId={car.id} accountId={user.role==='PARTICIPANT'?user.id:undefined} page={journalPage}
   noticeFromWriter={journalNotice} openEditor={(entryId,seed)=>go(journalWriterPath(car.id,entryId,journeyStage),seed)}
   changePage={next=>go(vehicleWorkspacePath(car.id,'journal',journeyStage)+(next?'&journalPage='+next:''))}/></div>}
 </>}</main></div>;
}

function AccessDenied({onLogout}:{onLogout:()=>Promise<void>}){return <div className="center-page"><div className="empty-card"><ShieldAlert size={36}/><h2>Нет доступа к панели</h2><p className="muted">Учётная запись участника не имеет доступа к административной панели.</p><button className="secondary-button" onClick={()=>void onLogout()}>Выйти</button></div></div>}


function PageContent({path,go,user}:{path:string;go:(p:string)=>void;user:User}){return <Suspense fallback={<LoadingPage/>}><AdminRoutes path={path} go={go} user={user} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} PanelTitle={PanelTitle} ResourcePage={ResourcePage} EntityDetailModal={EntityDetailModal} EntityForm={EntityForm} SearchableSelect={SearchableSelect} enumLabel={enumLabel} formatDate={formatDate} displayCarName={displayCarName} displayPersonName={displayPersonName} roleName={roleName} humanize={humanize} humanizeAuditKey={humanizeAuditKey} clean={clean} isValidPlate={isValidPlate} PublicResultCards={PublicResultCards} cacheBrandLogo={cacheBrandLogo}/></Suspense>}
function EntityForm(props:any){return <EntityFormModule {...props} enumLabel={enumLabel}/>}
function EntityDetailModal(props:any){return <EntityDetailWorkspace {...props} enumLabel={enumLabel} formatDate={formatDate}/>}
function clean(v:any){return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==''&&x!==undefined))}
function ResourcePage(props:any){return <ResourcePageModule {...props} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} EntityForm={EntityForm} EntityDetailModal={EntityDetailModal} formatCell={formatCell} getPath={getPath}/>}

export {ParticipantPortal};
export function StaffPortal(props: Omit<React.ComponentProps<typeof AdminShell>, 'PageContent' | 'roleName' | 'bootHidden'>){
 const rootDashboard=isAdminDashboardEntry(props.path,props.user.customRoleId,isVenueLan());
 const [waiting,setWaiting]=useState(rootDashboard);
 const pending=waiting&&rootDashboard;
 useEffect(()=>{if(!rootDashboard)setWaiting(false)},[rootDashboard]);
 return <AdminDashboardEntryReady.Provider value={pending?()=>setWaiting(false):null}>
  {pending&&<RouteBootSkeleton path={props.path}/>}
  <AdminShell {...props} bootHidden={pending} PageContent={PageContent} roleName={roleName}/>
 </AdminDashboardEntryReady.Provider>;
}
