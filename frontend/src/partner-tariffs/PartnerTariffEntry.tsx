import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {ChevronRight,Wallet} from 'lucide-react';
import {apiGet,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {partnerTariffUiAvailable} from './partner-tariff-gate';
import {parsePartnerTariffCountries,partnerTariffBase,partnerTariffPath,validPartnerTariffScope,type PartnerTariffScope} from './partner-tariff-model';
export default function PartnerTariffEntry({user,scope,go}:{user:User;scope:PartnerTariffScope;go:(path:string)=>void}){
 const enabled=partnerTariffUiAvailable()&&canProbeRegionalCalendar(user)&&validPartnerTariffScope(scope);
 const key=user.id+':'+scope.countryCode+':'+scope.seriesCode;
 const [proof,setProof]=useState<string|null>(null),serial=useRef(0);
 useEffect(()=>{
  let live=true,invalidated=false,restoring=false;
  const clear=()=>{serial.current++;setProof(null)};
  async function load(){if(!enabled||invalidated||restoring||document.visibilityState==='hidden')return;const n=++serial.current;setProof(null);try{const next=parsePartnerTariffCountries(await apiGet<unknown>(partnerTariffBase+'/countries'),scope);if(live&&!invalidated&&n===serial.current&&next)setProof(key)}catch{/* No authority proof, no entry. */}}
  const expiry=()=>{invalidated=true;flushSync(clear)};
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clear);else void load()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clear)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;void load()}};
  void load();window.addEventListener('usd:session-expired',expiry);window.addEventListener('usd:auth-context-changed',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{live=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('usd:auth-context-changed',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,key]);
 if(!enabled||proof!==key)return null;
 return <section className="participant-section regional-calendar-entry" aria-label="Тарифы своей страны"><div><span className="eyebrow"><Wallet size={16} aria-hidden/> НАСТРОЙКА ВЗНОСОВ</span><h2>Тарифы участия</h2><p>Стоимость участия в своей стране и на её этапах. Без приёма платежей.</p></div><InternalLink href={partnerTariffPath} go={go} className="primary-button">Открыть тарифы <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
