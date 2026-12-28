import WikiForumAdmin from '../wiki-forum/WikiForumAdmin';
import AdminMarket from '../market/AdminMarket';
import GarageJournalModeration from '../garage-journal/GarageJournalModeration';
import ExternalAchievementsPage from './ExternalAchievementsPage';
import './entity-navigation.css';
import {VENUE_ADMIN_HOME,venueAdminRouteAllowed} from './venue-admin-mode';
import {AdminNavigationContext,AdminReturnLink} from './AdminEntityLink';
import AdminInboxPage from './AdminInbox';
import NotificationsPage from './NotificationsPage';
import {useMemo,useRef} from 'react';
import {Info} from 'lucide-react';
import type {Role,User} from '../api';
import RolesPage from './RolesPage';
import HistoricalPage from './HistoricalPage';
import ImportPage from './ImportPage';
import CarsPage, {CarEditorPage} from './CarsPage';
import CarMergePage from './CarMergePage';
import DisqualificationsPage from './DisqualificationsPage';
import RecordsPage from './RecordsPage';
import UsersPage from './UsersPage';
import StatisticsPage from './StatisticsPage';
import StageReportPage from './StageReportPage';
import SeasonReportPage from './SeasonReportPage';
import QualityPage from './QualityPage';
import TeamsPage from './TeamsPage';
import PartnersPage from './PartnersPage';
import NewsPage from './NewsPage';
import MediaLibraryPage from './MediaLibraryPage';
import SiteSettingsPage from './SiteSettingsPage';
import EmailTestingPage from './EmailTestingPage';
import EmailTemplatesPage from './EmailTemplatesPage';
import {ClassesPage,SeasonsPage,StageDetailPage,StagesPage} from './CompetitionPages';
import RegistrationsPage from './RegistrationsPage';
import EventDayPage from './EventDayPage';
import VenueServerPage from './VenueServerPage';
import InspectionsPage from './InspectionsPage';
import ResultsPage from './ResultsPage';
import AuditPage from './AuditPage';
import CatalogPage from './CatalogPage';
import VehicleCatalogPage from './VehicleCatalogPage';
import ParticipantsPage from './ParticipantsPage';
import ProfileLinksPage from './ProfileLinksPage';
import ConfigurationsPage from './ConfigurationsPage';
import SystemHealthPage from './SystemHealthPage';
import DashboardPage from './DashboardPage';
import RulesAdminPage from '../RulesAdminPage';
import LegalDocumentsPage from './LegalDocumentsPage';

function AdminRouteContent({path,go,user,PageFrame,ErrorPanel,LoadingPage,Empty,PanelTitle,ResourcePage,EntityDetailModal,EntityForm,SearchableSelect,enumLabel,formatDate,displayCarName,displayPersonName,roleName,humanize,humanizeAuditKey,clean,isValidPlate,PublicResultCards,cacheBrandLogo}:{path:string;go:(p:string)=>void;user:User;PageFrame:React.ComponentType<any>;ErrorPanel:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;Empty:React.ComponentType<any>;PanelTitle:React.ComponentType<any>;ResourcePage:React.ComponentType<any>;EntityDetailModal:React.ComponentType<any>;EntityForm:React.ComponentType<any>;SearchableSelect:React.ComponentType<any>;enumLabel:(v:any)=>string;formatDate:(v:string)=>string;displayCarName:(car:any,fallback?:string)=>string;displayPersonName:(v:any)=>string;roleName:Record<Role,string>;humanize:(v:string)=>string;humanizeAuditKey:(v:string)=>string;clean:(v:any)=>any;isValidPlate:(country:string,value:string)=>boolean;PublicResultCards:React.ComponentType<any>;cacheBrandLogo:(url:string)=>void}){
  const routeRef=useRef({go,path});routeRef.current={go,path};
  const RoutedResourcePage=useMemo(()=>function RoutedResourcePage(props:any){return <ResourcePage {...props} go={routeRef.current.go} routePath={routeRef.current.path}/>},[ResourcePage]);
  // Keep the judge workspace restricted even for pasted URLs and back/forward.
  if((window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true&&!venueAdminRouteAllowed(path))
   return <PageFrame title="День соревнований" subtitle="USD работает через локальный сервер"><section className="panel" role="alert"><h2>Этот раздел недоступен на площадке</h2><p>В локальном режиме доступны регистрация, участники, автомобили, конфигурации, инспекции и результаты текущего этапа.</p><button className="primary-button" onClick={()=>go(VENUE_ADMIN_HOME)}>Открыть день соревнований</button></section></PageFrame>;
  if(path==='/admin'||path==='/admin/')return <DashboardPage go={go} PageFrame={PageFrame} PanelTitle={PanelTitle} Empty={Empty} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} formatDate={formatDate} enumLabel={enumLabel} displayCarName={displayCarName}/>;
  if(path.split('?')[0]==='/admin/system-health')return user.role==='ADMIN'?<SystemHealthPage PageFrame={PageFrame} go={go}/>:<PageFrame title="Состояние системы"><p role="alert">Доступно только ADMIN</p></PageFrame>;
  if(path.startsWith('/admin/notifications'))return <NotificationsPage user={user} PageFrame={PageFrame}/>;
  if(path.startsWith('/admin/venue-server'))return <VenueServerPage user={user} go={go} path={path} PageFrame={PageFrame}/>;
  if(path.startsWith('/admin/roles'))return <RolesPage PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.startsWith('/admin/participants'))return <ParticipantsPage user={user} ResourcePage={RoutedResourcePage} displayCarName={displayCarName} go={go}/>;
  if(path.startsWith('/admin/teams'))return <TeamsPage routePath={path} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.startsWith('/admin/vehicle-catalog'))return <VehicleCatalogPage PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.split('?')[0]==='/admin/car-merges')return user.role==='ADMIN'?<CarMergePage key={path} path={path} go={go} PageFrame={PageFrame}/>:<PageFrame title="Объединение автомобилей" subtitle="Доступно только ADMIN"/>;
  if(path.startsWith('/admin/cars/new'))return <CarEditorPage path={path} user={user} carId="" go={go} PageFrame={PageFrame} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel} isValidPlate={isValidPlate} clean={clean}/>;
  if(path.startsWith('/admin/cars/edit')){const carId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();if(!carId)return <PageFrame title="Редактировать автомобиль" subtitle="Карточка автомобиля участника"><ErrorPanel message="Не указан идентификатор автомобиля"/></PageFrame>;return <CarEditorPage path={path} user={user} carId={carId} go={go} PageFrame={PageFrame} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel} isValidPlate={isValidPlate} clean={clean}/>;}
  if(path.startsWith('/admin/cars/configurations')){const carId=(()=>{try{return new URLSearchParams(path.split('?')[1]??'').get('carId')??''}catch{return''}})();return <ConfigurationsPage carId={carId} go={go} admin LoadingPage={LoadingPage} displayCarName={displayCarName}/>;}
  if(path.startsWith('/admin/cars'))return <CarsPage user={user} go={go} path={path} PageFrame={PageFrame} Empty={Empty} LoadingPage={LoadingPage} EntityDetailModal={EntityDetailModal} displayCarName={displayCarName}/>;
  if(path.startsWith('/admin/seasons'))return <SeasonsPage ResourcePage={RoutedResourcePage}/>;
  if(path.startsWith('/admin/stages/')&&!path.startsWith('/admin/stages/new')&&!path.startsWith('/admin/stages/edit')&&!path.startsWith('/admin/stages/classes')&&!path.startsWith('/admin/stages/poster'))return <StageDetailPage user={user} stageId={decodeURIComponent(path.split('?')[0].split('/')[3])} go={go} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} PanelTitle={PanelTitle} Empty={Empty} enumLabel={enumLabel} formatDate={formatDate} PublicResultCards={PublicResultCards}/>;
  if(path.startsWith('/admin/stages'))return <StagesPage go={go} user={user} routePath={path} ResourcePage={RoutedResourcePage} LoadingPage={LoadingPage} PanelTitle={PanelTitle} Empty={Empty} PageFrame={PageFrame} ErrorPanel={ErrorPanel} enumLabel={enumLabel} formatDate={formatDate}/>;
  if(path.startsWith('/admin/classes'))return <ClassesPage PageFrame={PageFrame} ResourcePage={RoutedResourcePage} go={go} routePath={path}/>;
  if(path.startsWith('/admin/event-day'))return <EventDayPage path={path} go={go} user={user} PageFrame={PageFrame} Empty={Empty} LoadingPage={LoadingPage}/>;
  if(path.startsWith('/admin/registrations'))return <RegistrationsPage key={new URLSearchParams(path.split('?')[1]??'').get('stageId')??''} go={go} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} EntityDetailModal={EntityDetailModal} displayCarName={displayCarName} formatDate={formatDate} enumLabel={enumLabel}/>;
  if(path.startsWith('/admin/inspections'))return <InspectionsPage key={path} user={user} go={go} PageFrame={PageFrame} Empty={Empty} LoadingPage={LoadingPage} SearchableSelect={SearchableSelect} displayCarName={displayCarName} enumLabel={enumLabel}/>;
  if(path.startsWith('/admin/results'))return <ResultsPage path={path} go={go} user={user} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} EntityDetailModal={EntityDetailModal} enumLabel={enumLabel} displayCarName={displayCarName} displayPersonName={displayPersonName}/>;
  if(path.startsWith('/admin/disqualifications'))return <DisqualificationsPage PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} displayPersonName={displayPersonName} roleName={roleName} enumLabel={enumLabel}/>;
  if(path.startsWith('/admin/historical-results'))return <HistoricalPage PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} PanelTitle={PanelTitle} EntityDetailModal={EntityDetailModal} enumLabel={enumLabel} formatDate={formatDate}/>;
  if(path.startsWith('/admin/import'))return <ImportPage path={path} go={go} PageFrame={PageFrame} PanelTitle={PanelTitle} Empty={Empty} enumLabel={enumLabel}/>;
  if(path.split('?')[0]==='/admin/market'&&new URLSearchParams(path.split('?')[1]??'').get('tab')==='settings'){
   return user.role==='ADMIN'?<SiteSettingsPage standaloneMarket routePath={path} go={go} PageFrame={PageFrame} PanelTitle={PanelTitle}
    LoadingPage={LoadingPage} ErrorPanel={ErrorPanel} cacheBrandLogo={cacheBrandLogo} humanize={humanize}/>:
    <PageFrame title="USD Market" subtitle="Раздел доступен только ADMIN"/>;
  }
  if(path.split('?')[0]==='/admin/market')return user.role==='ADMIN'?<AdminMarket key={user.id} operatorId={user.id} PageFrame={PageFrame} routePath={path} go={go}/>:<PageFrame title="USD Market" subtitle="Раздел доступен только ADMIN"/>;
  if(path.split('?')[0]==='/admin/garage-journal')return user.role==='ADMIN'?<GarageJournalModeration PageFrame={PageFrame}/>:<PageFrame title="Бортжурнал" subtitle="Раздел доступен только ADMIN"/>;
  if(path.startsWith('/admin/external-achievements'))return user.role==='ADMIN'?<ExternalAchievementsPage PageFrame={PageFrame}/>:<PageFrame title="Сторонние достижения" subtitle="Раздел доступен только ADMIN"/>;
  if(path.startsWith('/admin/records'))return <RecordsPage user={user} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} EntityDetailModal={EntityDetailModal} displayCarName={displayCarName} formatDate={formatDate}/>;
  if(path.startsWith('/admin/season-report'))return <SeasonReportPage PageFrame={PageFrame} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel}/>;
  if(path.startsWith('/admin/stage-report'))return <StageReportPage path={path} go={go} PageFrame={PageFrame} LoadingPage={LoadingPage} Empty={Empty} ErrorPanel={ErrorPanel}/>;
  if(path.startsWith('/admin/inbox'))return user.role==='ADMIN'?<AdminInboxPage go={go} PageFrame={PageFrame}/>:<PageFrame title="Уведомления" subtitle="Раздел доступен только ADMIN"/>;
  if(path.startsWith('/admin/profile-links'))return <ProfileLinksPage PageFrame={PageFrame} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel}/>;
  if(path.startsWith('/admin/statistics'))return <StatisticsPage go={go} PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty} ErrorPanel={ErrorPanel}/>;
  if(path.startsWith('/admin/users'))return <UsersPage go={go} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} EntityForm={EntityForm} EntityDetailModal={EntityDetailModal} formatDate={formatDate}/>;
  if(path.startsWith('/admin/media'))return <MediaLibraryPage user={user} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.startsWith('/admin/audit'))return <AuditPage PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty} enumLabel={enumLabel} formatDate={formatDate} roleName={roleName}/>;
  if(path.startsWith('/admin/data-quality'))return <QualityPage PageFrame={PageFrame} Empty={Empty} ErrorPanel={ErrorPanel} enumLabel={enumLabel} humanize={humanize} humanizeAuditKey={humanizeAuditKey}/>;
  if(path.startsWith('/admin/partners'))return <PartnersPage key={path} studioOnly={new URLSearchParams(path.split('?')[1]??'').get('section')==='usd-pro'} PageFrame={PageFrame} ErrorPanel={ErrorPanel} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.split('?')[0]==='/admin/wiki-forum')return user.role==='ADMIN'?<WikiForumAdmin PageFrame={PageFrame}/>:<PageFrame title="Форум USD Wiki"><p role="alert">Доступно только ADMIN</p></PageFrame>;
  if(path.startsWith('/admin/news'))return <NewsPage key={user.id} accountId={user.id} go={go} initialScope={new URLSearchParams(path.split('?')[1]??'').get('section')==='wiki'?'wiki':'all'} PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty} formatDate={formatDate}/>;
  if(path.startsWith('/admin/vibration'))return <CatalogPage mode="vibration" PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.startsWith('/admin/components'))return <CatalogPage mode="components" routePath={path} PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty}/>;
  if(path.startsWith('/admin/email-templates'))return <EmailTemplatesPage PageFrame={PageFrame} PanelTitle={PanelTitle}/>;
  if(path.startsWith('/admin/email-testing'))return <EmailTestingPage PageFrame={PageFrame} PanelTitle={PanelTitle}/>;
  if(path.startsWith('/admin/legal-documents'))return <LegalDocumentsPage PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel}/>;
  if(path.startsWith('/admin/site-settings'))return <SiteSettingsPage routePath={path} go={go} PageFrame={PageFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} ErrorPanel={ErrorPanel} cacheBrandLogo={cacheBrandLogo} humanize={humanize}/>;
  if(path.startsWith('/admin/rules'))return <RulesAdminPage/>;
  return <Coming title="Страница не найдена" icon={Info} user={user} PageFrame={PageFrame}/>;
 }

function Coming({title,icon:Icon,user,PageFrame}:{title:string;icon:any;user:User;PageFrame:React.ComponentType<any>}){return <PageFrame title={title} subtitle={user.customRoleId?'Раздел доступен в соответствии с назначенными правами':'Управление разделом USD'}><div className="panel feature-placeholder"><div className="placeholder-icon"><Icon size={28}/></div><h2>Раздел готовится</h2><p>Каркас подключён. Интерфейс будет расширяться поверх реального API без изменения серверных прав.</p></div></PageFrame>}

export function AdminRoutes(props:Parameters<typeof AdminRouteContent>[0]){return <AdminNavigationContext.Provider value={{go:props.go,path:props.path}}><AdminReturnLink/><AdminRouteContent {...props}/></AdminNavigationContext.Provider>}
export default AdminRoutes;
