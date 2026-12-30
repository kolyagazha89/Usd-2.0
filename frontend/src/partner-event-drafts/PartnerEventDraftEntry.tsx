import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {CalendarPlus,ChevronRight} from 'lucide-react';
import {apiGet,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {partnerEventDraftUiAvailable} from './partner-event-draft-gate';
import {parsePartnerPortfolio,partnerEventDraftPath,partnerProposalBase,portfolioScopeMatches,type PartnerPortfolio} from './partner-event-draft-model';
/** The calendar receipt is prerequisite context, never a proposal grant.
 * Mount the entry only after the actual separately guarded read succeeds. */
export default function PartnerEventDraftEntry({user,scope,go}:{user:User;scope:{countryCode:string;seriesCode:string};go:(path:string)=>void}){
 const enabled=partnerEventDraftUiAvailable()&&canProbeRegionalCalendar(user);
 const [data,setData]=useState<PartnerPortfolio|null>(null),serial=useRef(0),invalidated=useRef(false);
 useEffect(()=>{
  let live=true;invalidated.current=false;
  const clear=()=>{serial.current++;setData(null)};
  async function load(){if(!enabled||invalidated.current)return;const n=++serial.current;setData(null);try{
   const next=parsePartnerPortfolio(await apiGet<unknown>(partnerProposalBase));if(live&&n===serial.current&&next&&portfolioScopeMatches(next,scope))setData(next);
  }catch{/* No positive receipt, no entry. */}}
  const expiry=()=>{invalidated.current=true;clear()};
  const hidden=()=>{if(document.visibilityState==='hidden')flushSync(clear);else void load()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted)flushSync(clear)};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted)void load()};
  if(enabled)void load();
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',hidden);
  return()=>{live=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',hidden)};
 },[enabled,user.id,scope.countryCode,scope.seriesCode]);
 if(!enabled||!data||!portfolioScopeMatches(data,scope))return null;
 return <section className="participant-section regional-calendar-entry" aria-label="Доступные предложения мероприятий"><div><span className="eyebrow"><CalendarPlus size={16} aria-hidden/> ДОПОЛНИТЕЛЬНОЕ ПРАВО</span><h2>Предложения мероприятий</h2><p>Собственные черновики для национальной серии. Не опубликованные этапы.</p></div><InternalLink href={partnerEventDraftPath} go={go} className="primary-button">Открыть предложения <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
