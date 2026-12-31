import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {ArrowLeft,CalendarDays,ChevronRight,LogOut,MapPin,RefreshCw,ShieldCheck} from 'lucide-react';
import {apiGet,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar,parseRegionalCalendar,regionalCalendarPath,regionalCalendarReadPath,regionalCountryName,regionalRoleName,type RegionalCalendar} from './regional-calendar-model';
import {regionalCalendarUiAvailable} from './regional-calendar-gate';
import PartnerNationalStageEntry from '../partner-national-stages/PartnerNationalStageEntry';
import PartnerSeasonEntry from '../partner-seasons/PartnerSeasonEntry';
import PartnerTariffEntry from '../partner-tariffs/PartnerTariffEntry';
import PartnerJudgesEntry from '../partner-judges/PartnerJudgesEntry';
import {judgeInspectionGrantUiAvailable} from '../regional-inspection/inspection-authority-gate';
import RegionalJudgeInspectionWorkspace from '../regional-inspection/RegionalJudgeInspectionWorkspace';
import {measurementGrantUiAvailable} from '../regional-measurement/measurement-gate';
import RegionalJudgeMeasurementWorkspace from '../regional-measurement/RegionalJudgeMeasurementWorkspace';
import './regional-calendar.css';

function useRegionalCalendar(enabled:boolean,accountId:string){
 const [state,setState]=useState<{accountId:string;data:RegionalCalendar|null;status:'loading'|'ready'|'denied'|'error'}|null>(null);
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false);
 async function load(){
  if(!enabled||!mounted.current||invalidated.current)return;const n=++serial.current;
  setState({accountId,data:null,status:'loading'});
  try{
   const data=parseRegionalCalendar(await apiGet<unknown>(regionalCalendarReadPath));
   if(!data)throw Error('Invalid regional calendar');
   if(mounted.current&&serial.current===n)setState({accountId,data,status:'ready'});
  }catch(e){if(mounted.current&&serial.current===n){const status=(e as {status?:number}|null)?.status;setState({accountId,data:null,status:status===401||status===403||status===503?'denied':'error'})}}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;
  const clear=()=>{serial.current++;setState(invalidated.current?{accountId,data:null,status:'denied'}:null)};
  let restoring=false;
  const visibility=()=>{if(document.visibilityState==='hidden')clear();else if(enabled&&!invalidated.current&&!restoring)void load()};
  // A BFCache snapshot can restore DOM and JS without a new mount or a
  // visibility event. Clear synchronously before freezing and re-authorize
  // against the server on persisted restore, never replay the old scope.
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clear)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clear);if(enabled&&!invalidated.current&&document.visibilityState==='visible')void load()}};
  // Existing authenticated UI can outlive a session logout. Never restore a
  // delayed private response after session expiry or account/route change.
  const expired=()=>{invalidated.current=true;serial.current++;setState({accountId,data:null,status:'denied'})};
  if(enabled)void load();else clear();
  document.addEventListener('visibilitychange',visibility);window.addEventListener('usd:session-expired',expired);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);
  return()=>{mounted.current=false;serial.current++;document.removeEventListener('visibilitychange',visibility);window.removeEventListener('usd:session-expired',expired);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow)}
 },[enabled,accountId]);
 const result=enabled&&state?.accountId===accountId?state:{accountId,data:null,status:enabled?'loading':'denied'} as const;
 return {...result,refresh:load};
}
export function RegionalCalendarEntry({user,go}:{user:User;go:(path:string)=>void}){
 const enabled=regionalCalendarUiAvailable()&&canProbeRegionalCalendar(user);
 const result=useRegionalCalendar(enabled,user.id);
 // A scoped account alone is not a calendar grant. Show no entry until
 // the actual authenticated server route verifies the current authority.
 if(result.status!=='ready'||!result.data)return null;
 const data=result.data;
 return <section className="participant-section regional-calendar-entry" aria-label="Доступный региональный календарь">
  <div><span className="eyebrow"><CalendarDays size={16} aria-hidden="true"/> РЕГИОНАЛЬНЫЙ ДОСТУП</span><h2>{regionalCountryName(data.countryCode)}</h2><p>{regionalRoleName(data.role)} · {data.stageId?'Один назначенный этап':'Национальный календарь'} · только просмотр</p></div>
  <InternalLink href={regionalCalendarPath} go={go} className="primary-button">Открыть региональный календарь <ChevronRight size={16} aria-hidden="true"/></InternalLink>
 </section>;
}
export default function RegionalCalendarWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const headerRef=useHeaderSize('--usd-member-header-size');
 // Scope is derived on the server from the exact session/receipt. An arbitrary
 // query or a pasted different scope is not a valid route.
 const enabled=path===regionalCalendarPath&&regionalCalendarUiAvailable()&&canProbeRegionalCalendar(user);
 const result=useRegionalCalendar(enabled,user.id),data=result.data;
 const seasons=data?[...new Map(data.stages.map(stage=>[stage.seasonId,{id:stage.seasonId,name:stage.seasonName,year:stage.year}])).values()]:[];
 const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
 return <div className="participant-portal usd-member regional-calendar-workspace">
  <header ref={headerRef} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go('/participant')}><ArrowLeft size={16} aria-hidden="true"/> Личный кабинет</button><strong>USD · РЕГИОНАЛЬНЫЙ КАЛЕНДАРЬ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden="true"/> Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content">
   <section className="participant-section regional-calendar-intro" aria-label="Региональный календарь (только просмотр)"><div className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={17} aria-hidden="true"/> ТОЛЬКО ЧТЕНИЕ</span><h1>{data?regionalCountryName(data.countryCode):'Региональный календарь'}</h1><p>{data?regionalRoleName(data.role)+' · '+(data.stageId?'Один назначенный этап':'Национальный календарь'):'Доступ подтверждается сервером для текущего аккаунта.'}</p></div>{enabled&&<button type="button" className="secondary-button compact" disabled={result.status==='loading'} onClick={()=>void result.refresh()}><RefreshCw size={15} aria-hidden="true"/> Обновить</button>}</div>
    <p>Календарь доступен только для просмотра. Дополнительные права подтверждаются сервером независимо.</p>
   </section>
   {!enabled?<section className="participant-section" role="status"><h2>Календарь недоступен</h2><p>{path!==regionalCalendarPath?'Ссылка на этот раздел не должна содержать дополнительные параметры.':'Региональный календарь недоступен для текущего аккаунта или сборки.'}</p><InternalLink href="/participant" go={go} className="secondary-button">Вернуться в личный кабинет</InternalLink></section>:result.status==='loading'?<section className="participant-section" role="status">Проверяем полномочие и загружаем календарь…</section>:result.status==='denied'?<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Назначение могло измениться или быть отозвано. В этом разделе другие данные не подставляются.</p></section>:result.status==='error'?<section className="participant-section" role="alert"><h2>Не удалось загрузить календарь</h2><p>Обновите данные сервера. Предыдущая выдача не сохраняется.</p></section>:data&&<>
    {data.role==='PARTNER'&&<PartnerSeasonEntry key={user.id+':'+data.seriesCode} user={user} scope={data} go={go}/>}
    {data.role==='PARTNER'&&<PartnerNationalStageEntry key={user.id+':'+data.seriesCode} user={user} scope={data} go={go}/>}
    {data.role==='PARTNER'&&<PartnerTariffEntry key={user.id+':'+data.seriesCode} user={user} scope={data} go={go}/>}
    {data.role==='PARTNER'&&<PartnerJudgesEntry key={'judges:'+user.id+':'+data.seriesCode} user={user} scope={data} go={go}/>}
    {!data.stages.length?<section className="participant-section" role="status"><h2>Этапов пока нет</h2><p>В назначенной серии пока нет доступных опубликованных этапов.</p></section>:seasons.map(season=><section className="participant-section regional-calendar-season" key={season.id} aria-label={'Сезон '+season.year}><div className="participant-section-head"><h2>{season.year} · {season.name}</h2></div><div className="regional-calendar-stage-list">{data.stages.filter(stage=>stage.seasonId===season.id).map(stage=><article key={stage.id} className="regional-calendar-stage"><div className="regional-calendar-stage-number">{String(stage.stageNumber).padStart(2,'0')}</div><div><h3>{stage.name}</h3><span><CalendarDays size={15} aria-hidden="true"/><time dateTime={stage.date.slice(0,10)}>{dateFormat.format(new Date(stage.date))}</time></span><span><MapPin size={15} aria-hidden="true"/>{stage.city?.trim()||'Город не указан'}</span></div><span className="regional-calendar-status">{stage.status==='PUBLISHED'?'Опубликован':'Завершён'}</span></article>)}</div></section>)}
    <p className="regional-calendar-scope">Время начала пока не отображается.</p>
    {judgeInspectionGrantUiAvailable()&&data.role==='JUDGE'&&data.stageId&&data.stages.length===1&&<RegionalJudgeInspectionWorkspace key={user.id+':'+data.stageId} accountId={user.id} scope={{countryCode:data.countryCode,seriesCode:data.seriesCode,stageId:data.stageId}} stageName={data.stages[0].name}/>}
    {measurementGrantUiAvailable()&&data.role==='JUDGE'&&data.stageId&&data.stages.length===1&&<RegionalJudgeMeasurementWorkspace key={user.id+':'+data.stageId} accountId={user.id} scope={{countryCode:data.countryCode,seriesCode:data.seriesCode,stageId:data.stageId}} stageName={data.stages[0].name}/>}
   </>}
  </main>
 </div>;
}
