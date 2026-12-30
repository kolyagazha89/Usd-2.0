import {isSportingRoute,readSportingSelection} from './public/sporting-context';
import {invalidRegionalReaderMarkerRoute} from './public/regional-reader-route-guard';
import {publicCalendarEnabled,readPublicCalendarRoute,publicCalendarHref,type CalendarRoute} from './public/public-calendar-v1-model';
import {isVenueLan} from './venue-runtime';
import {publicPerformanceEnabled,readPublicPerformanceRoute,type PerformanceRoute} from './public/public-performance-v1-model';
import {stageCalendarCaption} from './public/stage-calendar-number';
import CollapsibleFilters from './CollapsibleFilters';
import {legalDocumentParagraphs} from './public/legal-document-text';
import {usePublicProtocol} from './public/use-public-protocol';
import {usePublicFocusVisibility} from './public/use-public-focus-visibility';
import {usePublicQuery} from './public/use-public-query';
import {publishedNews} from "./public/premium-model";
import {ArrowUpRight} from "lucide-react";
import {usePublicFavorites} from './public/use-public-favorites';
import type {CalendarFilter} from './participant/interface-filters';
import {PageSkeleton} from './ui/PageSkeleton';
import {lazy, Suspense, useCallback, useMemo, useEffect, useState} from 'react';
import PremiumHome from './public/PremiumHome';
import {Photo as PublicPhoto, Link as PublicLink, EmptyState, Button, PublicReadError} from './public/PremiumUI';
import {recordConsentedTrafficVisit} from './public/traffic-tracking';
import {useWikiPublicationAuthority} from './wiki/use-wiki-publication-authority';
import {communityRoutes, communityTitle} from './public/community-routes';
import {studioWorkRoute} from './studios/studio-model';
import {studioVisibilityChanged,updateStudioHideFloors,withoutHiddenStudios,type StudioVisibilityChange} from './studios/studio-owner-visibility-model';
import {useStudioPublicReader} from './studios/use-studio-public-reader';
import {studioCatalogMode} from './studios/studio-catalog-model';
import {StudioRouteShell,StudioRouteStyles,studioRouteView} from './studios/StudioRouteShell';
import {publicLegalPageDocumentPath} from './public/public-document-links';
import {PremiumProvider, PremiumHeader, PremiumFooter, PublicMetadata} from './public/PremiumShell';
import {isPublicEquipmentEntry} from './public/equipment-entry';
import {publicHeaderNavigationItems} from './public/navigation-model';
import {discoverPublishedResults} from './public/discover-results';
import {apiGet, listData, type User} from './api';
import {PublicResultCards, PublicRecordCards} from './PublicResultCards';
import {useSportHighlights} from './public/use-sport-highlights';
import {usePublicResource} from './public/use-public-resource';
import {usePublicLive} from './public/use-public-live';
import {useHomeLivePhase,useHomeLiveMetadataRefresh} from './public/use-home-live-phase';

const PublicPerformanceV1=lazy(()=>import('./public/PublicPerformanceV1'));
const PublicCalendarV1=lazy(()=>import('./public/PublicCalendarV1'));
const SportingScopeUnavailableContent=lazy(()=>import('./public/SportingScopeUnavailableContent'));
const HallOfFame=lazy(()=>import('./public/HallOfFame'));
const PublicScoreboard=lazy(()=>import('./public/PublicScoreboard'));
const ResultsStagePicker=lazy(()=>import('./public/PublicScoreboard').then(module=>({default:module.ResultsStagePicker})));
const PublicStageRulesSnapshot=lazy(()=>import('./PublicStageRulesSnapshot'));
const UsdIdLanding=lazy(()=>import('./public/UsdIdLanding'));
const PublicMeasurements=lazy(()=>import('./public/PublicMeasurements'));
const SectionContent=lazy(()=>import('./public/SectionContent'));
const PublicRulesPage=lazy(()=>import('./PublicRulesPage'));
const PublicCommunity=lazy(()=>import('./public/PublicCommunity'));
const PublicEquipmentPage=lazy(()=>import('./public/PublicEquipmentPage'));
const PublicAudioTools=lazy(()=>import('./audio-tools/PublicAudioTools'));
const PublicEventCenter=lazy(()=>import('./public/PublicEventCenter'));
const EMPTY_SETTINGS = {};
const EMPTY_ROWS: any[] = [];

type PublicSiteProps={path:string;go:(p:string)=>void;user?:User|null};
// The full sporting reader remains OFF. A separately built calendar-only
// route may mount only before the legacy RU reader, never as its fallback.
const regionalCalendarUiEnabled=()=>publicCalendarEnabled(import.meta.env?.VITE_USD_PUBLIC_CALENDAR_RELEASE,isVenueLan());
export default function PublicSite(props:PublicSiteProps){
 if(invalidRegionalReaderMarkerRoute(props.path))return <UnavailableRegionalPerformance invalid/>;
 const performance=readPublicPerformanceRoute(props.path,regionalCalendarUiEnabled()&&publicPerformanceEnabled(import.meta.env?.VITE_USD_PUBLIC_PERFORMANCE_RELEASE,isVenueLan()));
 if(performance?.state==='invalid'||performance?.state==='unsupported')return <UnavailableRegionalPerformance invalid={performance.state==='invalid'}/>;
 if(performance?.state==='ready')return <RegionalPerformanceRoute {...props} route={performance}/>;
 const calendar=readPublicCalendarRoute(props.path,regionalCalendarUiEnabled());
 if(calendar?.state==='invalid'||calendar?.state==='unsupported')return <UnavailableSportingScope {...props} invalid={calendar.state==='invalid'}/>;
 if(calendar?.state==='ready')return <RegionalCalendarRoute {...props} route={calendar}/>;
 const selection=isSportingRoute(props.path)?readSportingSelection(props.path,null):null;
 if(selection?.state==='unsupported'||selection?.state==='invalid')return <UnavailableSportingScope {...props} invalid={selection.state==='invalid'}/>;
 return <PublicSiteContent {...props}/>;
}
function useIsolatedSportMetadata(title:string,description:string){
 useEffect(()=>{
  // PublicMetadata does not own cleanup on unmount. An SPA transition from a
  // published stage must not leave the previous series' share card or JSON-LD.
  document.title=title;
  const set=(name:string,content:string,attribute:'name'|'property'='name')=>{let node=document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`);if(!node){node=document.createElement('meta');node.setAttribute(attribute,name);document.head.append(node)}node.content=content};
  set('robots','noindex,nofollow');set('description',description);set('keywords','');
  set('og:title',title,'property');set('og:description',description,'property');set('og:type','website','property');
  set('twitter:title',title);set('twitter:description',description);set('twitter:card','summary');
  for(const name of ['og:url','og:image','og:image:type','og:image:width','og:image:height','og:image:alt'])document.querySelector(`meta[property="${name}"]`)?.remove();
  document.querySelector('meta[name="twitter:image"]')?.remove();
  document.querySelector('link[rel="canonical"]')?.remove();
  document.getElementById('usd-public-structured-data')?.remove();
  // Do not restore stale metadata on cleanup: the next mounted normal
  // PublicMetadata rebuilds canonical, OG, Twitter and JSON-LD for its route.
 },[title,description]);
}
function UnavailableRegionalPerformance({invalid}:{invalid:boolean}){
 useIsolatedSportMetadata(invalid?'USD · Неверная спортивная серия':'USD · Спортивная серия недоступна','Отдельный региональный календарь или витрина спортивных результатов недоступны. Данные другой страны не подставляются.');
 return <div className="usd usd-live"><main id="public-content" className="u-container" tabIndex={-1}><section className="p-empty" role="status"><h1>{invalid?'Неверная спортивная серия':'Спортивная серия пока недоступна'}</h1><p>{invalid?'Проверьте ссылку на региональный календарь или витрину результатов. Данные другой страны не подставляются.':'Региональный раздел пока не включён. Данные другой страны не подставляются.'}</p><a className="u-btn u-quiet" href="/stages">К календарю России</a></section></main></div>;
}
function RegionalPerformanceRoute(props:PublicSiteProps&{route:Extract<PerformanceRoute,{state:'ready'}>}){
 useIsolatedSportMetadata('USD · Частичная витрина спортивных результатов','Отдельная витрина опубликованных результатов и рекордов по спортивным сериям, не официальный протокол.');
 return <Suspense fallback={<div className="usd usd-live"><main id="public-content" className="u-container" aria-busy="true"><PageSkeleton layout="table" label="Загружаем витрину"/></main></div>}><PublicPerformanceV1 {...props}/></Suspense>;
}
function RegionalCalendarRoute(props:PublicSiteProps&{route:CalendarRoute}){
 useIsolatedSportMetadata('USD · Календарь по сериям','Изолированный календарь опубликованных этапов отдельных спортивных серий.');
 return <Suspense fallback={<div className="usd usd-live"><main id="public-content" className="u-container" aria-busy="true"><PageSkeleton layout="calendar" label="Загружаем календарь"/></main></div>}><PublicCalendarV1 {...props}/></Suspense>;
}
function UnavailableSportingScope({path,go,user,invalid}:PublicSiteProps&{invalid:boolean}){
 useIsolatedSportMetadata(invalid?'USD · Неверная спортивная серия':'USD · Спортивная серия недоступна','Календарь, результаты и рекорды выбранной спортивной серии пока недоступны.');
 // The guard owns metadata immediately, even while the optional layout and
 // styles load. Suspense never mounts the normal RU sports reader.
 return <Suspense fallback={<div className="usd usd-live"><main id="public-content" className="u-container" aria-busy="true"><section className="p-empty" role="status">Загрузка…</section></main></div>}><SportingScopeUnavailableContent path={path} go={go} user={user} invalid={invalid}/></Suspense>;
}
function PublicSiteContent({path,go,user}:PublicSiteProps){
 useEffect(()=>{
  const record=()=>{void recordConsentedTrafficVisit(path)};
  record();
  window.addEventListener('usd:analytics-consent-changed',record);
  return()=>window.removeEventListener('usd:analytics-consent-changed',record);
 },[path]);
 usePublicFocusVisibility();
 const savedStages=usePublicFavorites('stages');
 const [savedStagesValue,setSavedStagesValue]=usePublicQuery('saved','',path);
 const savedStagesOnly=savedStagesValue==='1';
 const [calendarStatus,setCalendarFilter]=usePublicQuery('status','all',path);
 const [calendarQuery,setCalendarQuery]=usePublicQuery('stageQuery','',path);
 const calendarFilter:CalendarFilter=calendarStatus==='open'||calendarStatus==='completed'?calendarStatus:'all';
 const [stageSeason,setStageSeason]=usePublicQuery('season','LATEST',path);
 const [debouncedCalendarQuery,setDebouncedCalendarQuery]=useState(calendarQuery);
 useEffect(()=>{const timer=window.setTimeout(()=>setDebouncedCalendarQuery(calendarQuery),250);return()=>window.clearTimeout(timer)},[calendarQuery]);
 const [calendarPage,setCalendarPage]=useState<{key:string;cursor:string;rows:any[]}|null>(null);
 const [stageSeasons,setStageSeasons]=useState<number[]>([]);
 const [stageDetailLoading,setStageDetailLoading]=useState(false),[stageDetailSettledId,setStageDetailSettledId]=useState<string|null>(null),[stageDetailError,setStageDetailError]=useState(''),[stageDetailRetry,setStageDetailRetry]=useState(0),[stageDetailData,setStageDetailData]=useState<any>(null);
 const route=path.split('?')[0],stageDetailMatch=route.match(/^\/stages\/([^/]+)$/),stageDetailId=(()=>{try{return stageDetailMatch?decodeURIComponent(stageDetailMatch[1]):''}catch{return ''}})(),page=/^\/tools\/?$/.test(route)?'tools':isPublicEquipmentEntry(route)?'equipment':/^\/usd-id\/[a-f0-9]{48}$/.test(route)?'usd-id':stageDetailId?'stage-detail':route==='/stages'?'stages':route==='/results'?'results':route==='/records'?'records':route==='/hall-of-fame'?'hall-of-fame':route==='/rules'?'rules':route==='/privacy'?'privacy':route==='/terms'?'terms':route==='/consent'?'consent':communityRoutes.includes(route.split('/')[1])&&route.split('/').length<=3&&(route.split('/').length===2||['participants','cars','teams','news','wiki','documents'].includes(route.split('/')[1]))||studioWorkRoute(route)?'community':route==='/'?'home':'not-found';
 const settingsRead=usePublicResource<any>('/site-settings/public?view=compact');
 const wikiScope=route==='/wiki'||route.startsWith('/wiki/')||route.startsWith('/news/')?route+'?'+(new URLSearchParams(path.split('?')[1]??'').get('view')??''):'outside';
 const wikiAuthority=useWikiPublicationAuthority(wikiScope,user?.id,(settingsRead.data?.settings??settingsRead.data)?.features?.wiki===true);
 const [studioChanges,setStudioChanges]=useState<{epoch:number;hideFloors:ReadonlyMap<string,number>}>({epoch:0,hideFloors:new Map()});
 const studioQuery=new URLSearchParams(path.split('?')[1]??'');
 const studioArea=route==='/partners'||route==='/usd-pro'||Boolean(studioWorkRoute(route));
 const studioView=studioWorkRoute(path)?'reader':studioRouteView(route,studioQuery);
 const studioMode=studioCatalogMode(settingsRead.data,settingsRead.loading);
 const studioReader=useStudioPublicReader(studioArea&&(route!=='/partners'||studioQuery.get('view')==='studios')&&(studioQuery.has('work')||studioQuery.get('cabinet')!=='1'&&studioQuery.get('apply')!=='1')?path:'',studioChanges.epoch,studioMode,studioChanges.hideFloors);
 useEffect(()=>{
  const record=(event:Event)=>{
   const change=(event as CustomEvent<StudioVisibilityChange>).detail;
   if(!change||typeof change.id!=='string'||!change.id||change.id.length>160||typeof change.visible!=='boolean'||typeof change.ownerHidden!=='boolean')return;
   setStudioChanges(state=>({epoch:state.epoch+1,hideFloors:updateStudioHideFloors(state.hideFloors,change)}));
  };
  window.addEventListener(studioVisibilityChanged,record);
  return()=>window.removeEventListener(studioVisibilityChanged,record);
 },[]);
 useEffect(()=>{
  if(studioReader.needed&&!studioReader.pending&&!studioReader.failed)document.querySelector<HTMLElement>('[data-studio-heading]')?.focus({preventScroll:true});
 },[path,studioReader.needed,studioReader.pending,studioReader.failed]);
 const requiresDocuments=['rules','stage-detail','privacy','terms','consent'].includes(page)||route==='/documents';
 const documentRead=usePublicResource<any>(requiresDocuments?'/site-settings/public?view=compact-documents':'');
 const baseSettings=settingsRead.data?.settings??settingsRead.data??EMPTY_SETTINGS;
 const fullSettings=documentRead.data?.settings??documentRead.data;
 const settings=useMemo(()=>{
  const original=fullSettings?{...baseSettings,...fullSettings}:baseSettings;
  const wikiKnown=wikiAuthority.status==='idle'?original.features?.wiki===true:wikiAuthority.status==='ready';
  const shared={...original,features:{...original.features,wiki:wikiKnown},news:[...(Array.isArray(original.news)?original.news.filter((item:any)=>!item?.wiki):[]),...(wikiAuthority.status==='ready'?wikiAuthority.news.filter((item:any)=>item?.wiki):[])]};
  const publication=studioReader.data;
  const reader=studioReader.needed?{...shared,partners:publication?.partners??EMPTY_ROWS,
   features:typeof publication?.enabled==='boolean'?{...shared.features,usdPro:publication.enabled}:shared.features}:shared;
  return withoutHiddenStudios(reader,studioChanges.hideFloors,Boolean(publication));
 },[fullSettings,baseSettings,studioChanges.hideFloors,studioReader.needed,studioReader.data,wikiAuthority.status,wikiAuthority.news]);
 const stagesRead=usePublicResource<any>(['home','results'].includes(page)?'/stages/public':'');
 const now=new Date(),day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 const calendarFilterCount=[stageSeason!=='LATEST',calendarFilter!=='all',savedStagesOnly].filter(Boolean).length;
 const calendarParams=new URLSearchParams({view:'calendar',season:stageSeason,status:calendarFilter,q:debouncedCalendarQuery,day});
 if(savedStagesOnly)calendarParams.set('ids',savedStages.ids.join(','));
 const calendarKey=calendarParams.toString();
 useEffect(()=>{setCalendarPage(previous=>previous?.key===calendarKey&&page==='stages'?previous:null)},[calendarKey,page]);
 const currentCalendarPage=calendarPage?.key===calendarKey?calendarPage:null;
 const calendarRead=usePublicResource<{data:any[];nextCursor:string|null;seasons:number[]}>(page==='stages'?'/stages/public?'+calendarKey+'&cursor='+encodeURIComponent(currentCalendarPage?.cursor??''):'');
 const calendarResponse=calendarRead.data&&Array.isArray(calendarRead.data.data)&&Array.isArray(calendarRead.data.seasons)&&(calendarRead.data.nextCursor===null||typeof calendarRead.data.nextCursor==='string')?calendarRead.data:undefined;
 const calendarFailed=calendarRead.failed||(calendarRead.data!==undefined&&!calendarResponse);
 const visibleCalendarStages=useMemo(()=>[...new Map([...(currentCalendarPage?.rows??[]),...(calendarResponse?.data??[])].map(stage=>[stage.id,stage])).values()],[currentCalendarPage,calendarResponse]);
 useEffect(()=>{if(calendarResponse)setStageSeasons(calendarResponse.seasons)},[calendarResponse]);
 const recordsRead=usePublicResource<any>(['home','records'].includes(page)?'/records/current':'');
 const teamsRead=usePublicResource<any>(page==='home'&&settings.homepage?.blocks?.find((block:any)=>block.id==='teams')?.enabled!==false&&settingsRead.data?'/teams/public':'');
 const peopleRead=usePublicResource<any>(page==='home'&&settings.homepage?.showParticipants!==false&&settings.homepage?.blocks?.find((block:any)=>block.id==='participants')?.enabled===true?'/participants/directory':'');
 // When a visitor comes Back, hooks retain the previous public response
 // while fetching again. Keep ready homepage panels mounted during that
 // background request so scroll restoration has the real page geometry.
 const homeStagesPending=stagesRead.loading&&stagesRead.data===undefined;
 const homeRecordsPending=recordsRead.loading&&recordsRead.data===undefined;
 const homeTeamsPending=teamsRead.loading&&teamsRead.data===undefined;
 const stages=useMemo(()=>listData<any>(stagesRead.data),[stagesRead.data]);
 const records=useMemo(()=>listData<any>(recordsRead.data),[recordsRead.data]);
 const loading=page==='stages'?calendarRead.loading||calendarQuery!==debouncedCalendarQuery:page==='results'?stagesRead.loading:page==='records'?recordsRead.loading:requiresDocuments?documentRead.loading:settingsRead.loading;
 useEffect(()=>{if(page!=='stage-detail'||!stageDetailId){setStageDetailData(null);setStageDetailLoading(false);setStageDetailSettledId(null);setStageDetailError('');return}let alive=true;setStageDetailData(null);setStageDetailError('');setStageDetailSettledId(null);setStageDetailLoading(true);apiGet<any>('/stages/public/'+encodeURIComponent(stageDetailId)).then(r=>{if(alive)setStageDetailData(r?.data??r?.stage??r)}).catch(e=>{if(alive&&(e as {status?:number})?.status!==404)setStageDetailError('Не удалось загрузить карточку этапа. Проверьте соединение и попробуйте ещё раз.')}).finally(()=>{if(alive){setStageDetailSettledId(stageDetailId);setStageDetailLoading(false)}});return()=>{alive=false}},[page,stageDetailId,stageDetailRetry]);
 const onHome=page==='home'&&Boolean(settingsRead.data)&&Boolean(stagesRead.data);
 const resultsCandidates=useMemo(()=>stages.filter(stage=>
  !stage.isDeleted&&['PUBLISHED','COMPLETED'].includes(stage.status)&&stage.resultsPublishedAt
 ).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)),[stages]);
 const latestAllowed=Boolean(settingsRead.data)&&settings.homepage?.showLatestResults!==false&&settings.homepage?.blocks?.find((block:any)=>block.id==='latest-results')?.enabled!==false;
 const latestEnabled=onHome&&latestAllowed;
 const readLatest=useCallback(async()=>{
  const rowsByStage=new Map<string,any[]>();
  const read=await discoverPublishedResults(resultsCandidates,async id=>{
   const response=await apiGet<any>('/results/stage/'+encodeURIComponent(id));
   const rows=listData<any>(response);
   rowsByStage.set(id,rows);
   return rows;
  });
  if(read.failedIds.length)throw new Error('Results unavailable');
  return {stageId:read.stageId,rows:rowsByStage.get(read.stageId??'')??EMPTY_ROWS};
 },[resultsCandidates]);
 // The ordinary official archive stays visible on Back during revalidation;
 // leaving home pauses work, while switching the block off invalidates data.
 const latest=usePublicLive(latestAllowed?'latest':'',0,readLatest,false,latestEnabled);
 const liveSettings=settings.liveResults;
 const liveEnabled=onHome&&liveSettings?.enabled!==false&&settings.homepage?.showLiveResults!==false&&settings.homepage?.blocks?.find((block:any)=>block.id==='live-results')?.enabled!==false;
 const liveStage=liveSettings?.stageId?stages.find(stage=>stage.id===liveSettings.stageId):resultsCandidates[0];
 const liveStageId=liveStage?.id??'';
 const livePublished=Boolean(liveStage?.resultsPublishedAt)&&liveStage?.isDeleted!==true&&['PUBLISHED','COMPLETED'].includes(liveStage?.status);
 const liveWindow=useHomeLivePhase(liveStage,liveSettings,liveEnabled);
 useHomeLiveMetadataRefresh(page==='home',liveWindow,settingsRead,stagesRead);
 const liveActive=liveWindow&&!settingsRead.authorityFailed&&!stagesRead.authorityFailed;
 const readLive=useCallback(async()=>{
  if(!livePublished)return EMPTY_ROWS;
  try { return listData<any>(await apiGet('/results/stage/'+encodeURIComponent(liveStageId))); }
  catch(cause){ if((cause as {status?:number})?.status===404)return EMPTY_ROWS; throw cause; }
 },[liveStageId,livePublished]);
 const live=usePublicLive<any[]>(liveEnabled&&livePublished&&liveStageId?liveStageId:'',liveActive&&livePublished?Math.min(60,Math.max(5,Number(liveSettings?.refreshSeconds)||5))*1000:0,readLive,!liveActive);
 const liveDetail=usePublicResource<any>(liveEnabled&&liveStageId?'/stages/public/'+encodeURIComponent(liveStageId):'');
 const liveStageClasses=(liveDetail.data?.data??liveDetail.data?.stage??liveDetail.data)?.stageClasses;
 const protocol=usePublicProtocol(path,stages,page==='results'&&!loading&&!stagesRead.failed,go);
 const {stageId:selectedStageId,rows:results}=protocol;
 const resultsState=loading||protocol.loading?'loading':protocol.failed||stagesRead.failed?'error':results.length?'ready':'empty';
 const resultBadges=useSportHighlights(page==='results'&&selectedStageId&&results.length?
  new URLSearchParams({stageId:selectedStageId}).toString():'');
 const recordBadges=useSportHighlights(page==='records'&&records.length?'records=current':'');
 const publicStages=stages.filter((s:any)=>s.status==='PUBLISHED'||s.status==='COMPLETED');
 const navItems=publicHeaderNavigationItems(settings.navigation,settings);
 const formatStageDate=(value:any)=>{const d=new Date(value);return Number.isNaN(d.getTime())?'Дата уточняется':new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(d)};
 const pageTitle=page==='tools'?'Калькуляторы USD':page==='equipment'?'Оборудование USD':page==='usd-id'?'Постоянный USD ID':page==='community'?communityTitle(route.split('/')[1],new URLSearchParams(path.split('?')[1]).get('view'),route==='/news'||!route.startsWith('/news/')?new URLSearchParams(path.split('?')[1]).get('feed'):null):page==='not-found'?'Страница не найдена':page==='stages'?'Этапы чемпионата':page==='stage-detail'?(stageDetailData?.id===stageDetailId?stageDetailData.name:'Карточка этапа'):page==='results'?'Результаты соревнований':page==='records'?'Рекорды USD':page==='hall-of-fame'?'Зал славы':page==='rules'?'Правила и документы':page==='privacy'?'Политика обработки персональных данных':page==='terms'?'Пользовательское соглашение':page==='consent'?'Согласие на обработку персональных данных':'Звук. Мощность. Характер.';
 const editorialWikiAlias=route.startsWith('/news/')&&settings.features?.wiki===true&&publishedNews(settings.news).some(post=>post.wiki&&'/news/'+encodeURIComponent(String(post.id))===route);
 useEffect(()=>{
  if(!editorialWikiAlias||location.pathname+location.search!==path)return;
  history.replaceState(history.state,'','/wiki'+path.slice('/news'.length));
  window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));
 },[path,editorialWikiAlias]);
 const preliminaryNews=publishedNews(settings.news).find(post=>/предварительн.*календар/iu.test(post.title));
 const settingsError=!studioReader.needed&&settingsRead.failed&&<PublicReadError retry={settingsRead.retry} stale={Boolean(settingsRead.data)}>Не удалось загрузить настройки сайта.</PublicReadError>;
 const community=page==='community'?<PublicCommunity key={route==='/partners'||studioWorkRoute(route)?'/usd-pro':route} accountId={user?.id} path={path} go={go} settings={settings}
  studioCompact={studioReader.data?.compact===true||studioMode==='v1'} studioCatalogue={studioReader.data?.catalogue} studioPortfolio={studioReader.data?.portfolio} retryStudioCatalogue={studioReader.retry}
  wikiStatus={wikiAuthority.status} wikiRetry={wikiAuthority.retry} legacyWikiCandidate={route.startsWith('/news/')&&publishedNews(baseSettings.news).some(post=>post.wiki&&'/news/'+encodeURIComponent(String(post.id))===route)} studioReaderPending={studioReader.pending||studioReader.failed} loadingSettings={!studioReader.needed&&loading} settingsFailed={!studioReader.needed&&((settingsRead.failed&&!settingsRead.data)||(documentRead.failed&&!documentRead.data))}/>:null;
 const stagesError=stagesRead.failed&&<PublicReadError retry={stagesRead.retry} stale={Boolean(stagesRead.data)}>Не удалось загрузить этапы.</PublicReadError>;
 const recordsError=recordsRead.failed&&<PublicReadError retry={recordsRead.retry} stale={Boolean(recordsRead.data)}>Не удалось загрузить рекорды.</PublicReadError>;
 return <PremiumProvider go={go} placeholders={settings.branding?.placeholders}><div className="usd usd-live" data-home={page==='home'?'':undefined} data-studio-view={studioView}>{studioView&&<StudioRouteStyles/>}<PublicMetadata path={path} settings={settings} stage={stageDetailData?.id===stageDetailId?stageDetailData:null}/><PremiumHeader route={path} go={go} user={user} items={navItems} settings={settings}/>
  {page==='home'?<main id="public-content" tabIndex={-1} className="p-home-main"><PremiumHome settings={settings} stages={stages} results={latest.data?.rows??EMPTY_ROWS} latestProtocolStageId={latest.data?.stageId??''} records={records} teams={listData(teamsRead.data?.teams??teamsRead.data)} participants={listData(peopleRead.data)} liveResults={livePublished?live.data??EMPTY_ROWS:EMPTY_ROWS} liveResultsStageId={liveStageId} liveActive={liveActive} liveArchived={livePublished&&!liveWindow} liveStageClasses={liveStageClasses} loading={settingsRead.loading&&settingsRead.data===undefined} blocks={{settingsError, stagesError, recordsError, loadingStages:homeStagesPending, loadingRecords:homeRecordsPending, loadingLatest:latest.loading||homeStagesPending, latestError:(latest.failed&&<PublicReadError retry={latest.retry}>Не удалось загрузить последние результаты.</PublicReadError>), teamsError:teamsRead.failed&&<PublicReadError retry={teamsRead.retry}>Не удалось загрузить команды.</PublicReadError>, live, loadingTeams:homeTeamsPending}}/></main>:<main id="public-content" tabIndex={-1} className={"u-container public-page p-inner-page public-page-"+page} data-studio-view={studioView} data-studio-state={studioView?(studioReader.pending?'pending':studioReader.failed?'error':'ready'):undefined}>
   {!studioWorkRoute(path)&&!(/^\/(participants|news|wiki|cars|teams|documents)\/[^/]+$/.test(route)||(page==='equipment'&&Boolean(route.split('/')[2])&&settings?.features?.publicEquipment===true))&&<div className="public-page-heading"><h1>{pageTitle}</h1>{page==='records'&&<Button to="/hall-of-fame" quiet>Зал славы</Button>}</div>}
   {settingsError}{stagesError}{page==='stages'&&calendarFailed&&<PublicReadError retry={calendarRead.retry} stale={visibleCalendarStages.length>0}>Не удалось загрузить этапы.</PublicReadError>}{recordsError}{documentRead.failed&&<PublicReadError retry={documentRead.retry} stale={Boolean(documentRead.data)}>Не удалось загрузить документы.</PublicReadError>}
   <Suspense fallback={studioView?<StudioRouteShell view={studioView}/>:<PageSkeleton layout="cards" label="Загружаем раздел"/>}>
   <SectionContent>
   {page==='hall-of-fame'&&<HallOfFame sportShowcase={settings?.features?.sportShowcase===true}/>}
   {page==='usd-id'&&<UsdIdLanding token={route.split('/')[2]} user={user} go={go}/>}
   {page==='tools'&&(settingsRead.loading?<PageSkeleton layout="form" label="Загружаем калькуляторы"/>:<PublicAudioTools path={path} enabled={settings?.features?.audioTools===true} wikiEnabled={settings?.features?.wiki===true} accountId={user?.id}/>)}
   {page==='equipment'&&(settingsRead.loading?<PageSkeleton layout="cards" label="Загружаем справочник"/>:
    !settingsRead.failed&&<PublicEquipmentPage path={path} go={go} accountId={user?.id} enabled={settings?.features?.publicEquipment===true} toolsEnabled={settings?.features?.audioTools===true}/>)}
   {page==='community'&&(studioArea?<>{studioReader.pending&&studioView&&<StudioRouteShell view={studioView}/>}
    {studioReader.failed&&studioView&&<StudioRouteShell view={studioView} retry={studioReader.retry}/>}
    {community}</>:community)}
   {page==='not-found'&&<div className="p-empty"><p>Проверьте адрес страницы или вернитесь к календарю соревнований.</p><button className="u-btn" onClick={()=>go('/stages')}>Календарь этапов</button><Button to="/results" quiet>Результаты</Button></div>}
   {(page==='privacy'||page==='terms'||page==='consent')&&(!documentRead.failed||documentRead.data)&&(loading?<PageSkeleton layout="document" label="Загружаем документ"/>:(()=>{const key=page==='privacy'?'privacyText':page==='terms'?'termsText':'consentText';const text=String(settings.legal?.[key]??'').trim();return <article className="public-legal-document">{text?<div className="public-legal-text">{legalDocumentParagraphs(text).map((paragraph,index)=>paragraph.heading?<h2 key={index} id={'section-'+(index+1)}>{paragraph.text}</h2>:<p key={index}>{paragraph.text}</p>)}</div>:<div className="public-empty-state">{settings.legal?.legalApproved===true?'Документ пока не опубликован. Администратор USD должен добавить утверждённый текст в разделе «Настройки сайта → Юридическое».':'Документ находится на согласовании организатора и пока не является утверждённым. Регистрация аккаунтов временно недоступна.'}</div>}<nav className="public-legal-document-links" aria-label="Юридические документы">{publicLegalPageDocumentPath(page,settings.legal)&&<a className="u-btn u-quiet" href={publicLegalPageDocumentPath(page,settings.legal)!}>Открыть документ</a>}<a className="u-btn u-quiet" href="/documents">Все документы USD</a></nav>{settings.legal?.ipName&&<p className="public-legal-operator">Оператор: {settings.legal.ipName}{settings.legal.inn?' · ИНН '+settings.legal.inn:''}{settings.legal.ogrnip?' · ОГРНИП '+settings.legal.ogrnip:''}{settings.legal?.operatorAddress?' · Адрес: '+settings.legal.operatorAddress:''}{settings.legal?.personalDataEmail?' · По персональным данным: '+settings.legal.personalDataEmail:''}</p>}</article>})())}
   {page==='stages'&&regionalCalendarUiEnabled()&&<div className="p-show-more"><PublicLink to={publicCalendarHref(null)} className="u-btn u-quiet">Календарь по странам и сериям <ArrowUpRight size={16} aria-hidden/></PublicLink></div>}
   {page==='stages'&&preliminaryNews&&<p className="public-calendar-announcement"><PublicLink to={'/news/'+encodeURIComponent(preliminaryNews.id)}>{preliminaryNews.title} <ArrowUpRight size={16} aria-hidden/></PublicLink></p>}
   {page==='stages'&&<section className="usd-filter-layout usd-calendar-filters" aria-label="Поиск и фильтры этапов">
    <label className="usd-filter-field">Поиск этапа<input type="search" value={calendarQuery} placeholder="Название, город, площадка" onChange={event=>setCalendarQuery(event.target.value)}/></label>
    <CollapsibleFilters theme="public" activeCount={calendarFilterCount} compactGrid>
     <label>Сезон<select id="stage-season-public" value={stageSeason} onChange={e=>setStageSeason(e.target.value)}><option value="LATEST">Последний сезон{stageSeasons.length?' · '+stageSeasons[0]:''}</option><option value="ALL">Все сезоны</option>{stageSeasons.map(year=><option key={year} value={year}>{year} год</option>)}</select></label>
     <label>Статус этапа<select value={calendarFilter} onChange={e=>setCalendarFilter(e.target.value)}><option value="all">Все этапы</option><option value="open">Открыта регистрация</option><option value="completed">Завершённые</option></select></label>
     <div className="usd-filter-options"><button type="button" className="u-btn u-quiet" aria-pressed={savedStagesOnly} onClick={()=>{setSavedStagesValue(savedStagesOnly?'':'1');if(!savedStagesOnly)setStageSeason('ALL')}}>Сохранённые этапы ({savedStages.ids.length})</button></div>
    </CollapsibleFilters>
    <div className="usd-filter-status"><span aria-live="polite">{loading?'Загрузка…':'Показано: '+visibleCalendarStages.length}</span>{(calendarQuery||calendarFilterCount>0)&&<button type="button" className="u-btn u-quiet usd-filter-clear" onClick={()=>{setCalendarQuery('');setCalendarFilter('all');setStageSeason('LATEST');setSavedStagesValue('')}}>Сбросить фильтры</button>}</div>
   </section>}
   {page==='stages'&&<>{visibleCalendarStages.length?<div className="public-stage-grid">{visibleCalendarStages.map((s:any)=><article key={s.id} className="public-stage-card usd-stage-card-approved"><div className="usd-stage-poster">{settings.homepage?.stagePosters?.[s.id]||settings.branding?.placeholders?.stage?<PublicPhoto className="public-stage-list-poster" kind="stage" src={settings.homepage?.stagePosters?.[s.id]} alt={'Афиша '+s.name}/>:<div className="public-stage-list-poster public-stage-list-poster-placeholder"><span>USD</span><strong>{s.name}</strong><small>{formatStageDate(s.date)}</small></div>}</div><div className="usd-stage-card-copy"><div className="public-stage-card-top"><span>{stageCalendarCaption(s)} <i>·</i> {s.season?.year||new Date(s.date).getFullYear()}</span><span className={s.status!=='COMPLETED'&&s.registrationOpen?'public-stage-status is-open':'public-stage-status'}>{s.status==='COMPLETED'?'ЭТАП ЗАВЕРШЁН':s.registrationOpen?'РЕГИСТРАЦИЯ ОТКРЫТА':'ОПУБЛИКОВАН'}</span></div><div className="usd-stage-card-info"><h2>{s.name}</h2><div className="public-stage-date">{formatStageDate(s.date)}</div><p className="public-stage-location">{[s.city,s.venue].filter(Boolean).join(' · ')||'Место проведения уточняется'}</p>{s.description&&<p className="public-stage-description">{s.description}</p>}{s.address&&<p className="public-stage-address">{s.address}</p>}</div><div className="public-stage-actions">{s.status!=='COMPLETED'&&s.registrationOpen&&<button className="public-stage-primary" onClick={e=>{e.stopPropagation();go('/login?next='+encodeURIComponent('/participant/register?stageId='+s.id))}}>Зарегистрироваться на этап <ArrowUpRight size={16} aria-hidden/></button>}{s.resultsPublishedAt&&<button className={s.status==='COMPLETED'?'public-stage-primary usd-stage-results':'public-stage-secondary usd-stage-results'} onClick={e=>{e.stopPropagation();go('/results?stageId='+encodeURIComponent(s.id))}}>Результаты этапа <ArrowUpRight size={16} aria-hidden/></button>}<PublicLink className="public-stage-secondary usd-stage-more" to={'/stages/'+encodeURIComponent(s.id)}>Об этапе <ArrowUpRight size={16} aria-hidden/></PublicLink></div></div></article>)}</div>:null}{loading&&<PageSkeleton layout="calendar" label="Загружаем этапы"/>}{!loading&&!calendarFailed&&!visibleCalendarStages.length&&<div className="public-empty-state">{calendarQuery||calendarFilterCount>0?'Нет этапов по выбранным фильтрам.':'Опубликованных этапов пока нет.'}</div>}{!loading&&!calendarFailed&&calendarResponse?.nextCursor&&<div className="p-show-more"><button className="u-btn u-quiet" type="button" onClick={()=>setCalendarPage({key:calendarKey,cursor:calendarResponse!.nextCursor!,rows:visibleCalendarStages})}>Показать ещё этапы</button></div>}</>}
   {page==='stage-detail'&&(()=>{const stage=(stageDetailData?.id===stageDetailId?stageDetailData:null)||publicStages.find((item:any)=>item.id===stageDetailId);return stageDetailSettledId===stageDetailId&&stageDetailError?<PublicReadError retry={()=>setStageDetailRetry(n=>n+1)} retryLabel="Попробовать ещё раз">{stageDetailError}</PublicReadError>:(stageDetailLoading||stageDetailSettledId!==stageDetailId)&&!stage?<PageSkeleton layout="stage-detail" label="Загружаем карточку этапа"/>:stage?<PublicEventCenter key={stage.id} stage={stage} settings={settings} go={go} rules={<PublicStageRulesSnapshot snapshot={stage.rulesSnapshot} currentPublished={settings.registration?.rulesDocument?.published} preferHistorical={stage.status==='COMPLETED'} stageName={stage.name}/>}/>:<EmptyState title="Этап недоступен" action={<Button to="/stages">Все этапы</Button>}>Этап не найден или больше не опубликован.</EmptyState>})()}{page==='results'&&<div className="public-results-workspace" data-results-state={resultsState} aria-busy={resultsState==='loading'}>
    <ResultsStagePicker scope={protocol.scope} value={selectedStageId} onChange={protocol.select} formatDate={formatStageDate}/>
    {resultsState==='loading'?<PageSkeleton layout="scoreboard" label={!selectedStageId?'Ищем последние опубликованные результаты':'Загружаем результаты'}/>
    :stagesRead.failed?null
    :protocol.failed?<PublicReadError retryLabel="Повторить загрузку результатов" retry={protocol.retry}>Не удалось загрузить результаты. Проверьте соединение.</PublicReadError>
    :!selectedStageId?<p className="public-muted-empty" role="status">{protocol.scope.cleared&&protocol.scope.options.length?'Выберите этап, чтобы посмотреть результаты.':protocol.scope.unavailable?'Результаты этого этапа недоступны. Выберите другой этап.':protocol.scope.season?'В выбранном сезоне пока нет опубликованных результатов.':'Пока нет опубликованных результатов.'}</p>
    :results.length?<PublicScoreboard key={selectedStageId} rows={results} stage={publicStages.find(s=>s.id===selectedStageId)}>{(rows,gapFor)=><PublicResultCards rows={rows} variant="stage" go={go} gapFor={gapFor} badges={resultBadges}/>}</PublicScoreboard>
    :<p className="public-muted-empty">Опубликованных результатов по выбранному этапу пока нет.</p>}
   </div>}{page==='records'&&(!recordsRead.failed||recordsRead.data)&&(loading?<PageSkeleton layout="records" label="Загружаем рекорды"/>:records.length?<PublicMeasurements rows={records}>{rows=><PublicRecordCards rows={rows} go={go} badges={recordBadges}/>}</PublicMeasurements>:<p className="public-muted-empty">Рекорды пока не опубликованы.</p>)}{page==='rules'&&(!documentRead.failed||documentRead.data)&&(loading?<PageSkeleton layout="document" label="Загружаем регламент"/>:<PublicRulesPage settings={settings} go={go} rulesText={settings.registration?.rulesText||''}/>)}
   </SectionContent>
   </Suspense>
  </main>}
  <PremiumFooter settings={settings} user={user} route={route}/>
 </div></PremiumProvider>;
}
