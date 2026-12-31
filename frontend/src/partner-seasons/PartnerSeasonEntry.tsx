import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {CalendarRange,ChevronRight} from 'lucide-react';
import {apiGet,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {partnerSeasonUiAvailable} from './partner-season-gate';
import {partnerSeasonPath,partnerSeasonBase,parsePartnerSeasonPortfolio,seasonScopeMatches,type PartnerSeasonPortfolio,type SeasonScope} from './partner-season-model';
export default function PartnerSeasonEntry({user,scope,go}:{user:User;scope:SeasonScope;go:(path:string)=>void}){
 const enabled=partnerSeasonUiAvailable()&&canProbeRegionalCalendar(user);
 const [data,setData]=useState<PartnerSeasonPortfolio|null>(null),serial=useRef(0),invalidated=useRef(false);
 useEffect(()=>{
  let live=true;invalidated.current=false;const clear=()=>{serial.current++;setData(null)};
  async function load(){
   if(!enabled||invalidated.current||document.visibilityState==='hidden')return;
   const n=++serial.current;setData(null);
   try{const next=parsePartnerSeasonPortfolio(await apiGet<unknown>(partnerSeasonBase));if(live&&n===serial.current&&next&&seasonScopeMatches(next,scope))setData(next);}catch{/* No fresh exact grant; no entry. */}
  }
  const expiry=()=>{invalidated.current=true;flushSync(clear)};
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clear);else void load()};
  const pageHide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(clear)};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted)void load()};
  if(enabled)void load();
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{live=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,user.id,scope.countryCode,scope.seriesCode]);
 if(!enabled||!data||!seasonScopeMatches(data,scope))return null;
 return <section className="participant-section regional-calendar-entry" aria-label="Управление сезонами"><div><span className="eyebrow"><CalendarRange size={16} aria-hidden/> АДМИНИСТРИРОВАНИЕ СТРАНЫ</span><h2>Сезоны</h2><p>Планирование сезонов и их состояния в вашей национальной серии.</p></div><InternalLink href={partnerSeasonPath} go={go} className="primary-button">Открыть сезоны <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
