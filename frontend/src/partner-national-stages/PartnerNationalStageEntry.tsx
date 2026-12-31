import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {CalendarPlus,ChevronRight} from 'lucide-react';
import {apiGet,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {partnerNationalStageUiAvailable} from './partner-national-stage-gate';
import {parsePartnerStagePortfolio,partnerNationalStagesPath,partnerNationalStageBase,portfolioMatchesScope,type PartnerStagePortfolio} from './partner-national-stage-model';

/** The read-only calendar alone never grants country administration. */
export default function PartnerNationalStageEntry({user,scope,go}:{user:User;scope:{countryCode:string;seriesCode:string};go:(path:string)=>void}){
 const enabled=partnerNationalStageUiAvailable()&&canProbeRegionalCalendar(user);
 const [data,setData]=useState<PartnerStagePortfolio|null>(null),serial=useRef(0),invalidated=useRef(false);
 useEffect(()=>{
  let live=true;invalidated.current=false;const clear=()=>{serial.current++;setData(null)};
  async function load(){
   if(!enabled||invalidated.current||document.visibilityState==='hidden')return;
   const n=++serial.current;setData(null);
   try{const next=parsePartnerStagePortfolio(await apiGet<unknown>(partnerNationalStageBase));if(live&&n===serial.current&&next&&portfolioMatchesScope(next,scope))setData(next);}catch{/* No fresh positive grant; hide the entry. */}
  }
  const expiry=()=>{invalidated.current=true;flushSync(clear)};
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clear);else void load()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted)flushSync(clear)};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted)void load()};
  if(enabled)void load();
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{live=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,user.id,scope.countryCode,scope.seriesCode]);
 if(!enabled||!data||!portfolioMatchesScope(data,scope))return null;
 return <section className="participant-section regional-calendar-entry" aria-label="Управление национальными этапами"><div><span className="eyebrow"><CalendarPlus size={16} aria-hidden/> АДМИНИСТРИРОВАНИЕ СТРАНЫ</span><h2>Управление этапами</h2><p>Создавайте и редактируйте этапы своей национальной серии напрямую.</p></div><InternalLink href={partnerNationalStagesPath} go={go} className="primary-button">Открыть управление этапами <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
