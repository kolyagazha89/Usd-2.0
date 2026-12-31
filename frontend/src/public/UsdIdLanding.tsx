import AthleteCountryBadge from './AthleteCountryBadge';
import type {AthleteCountry} from './athlete-country-model';
import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useState} from 'react';
import {flushSync} from 'react-dom';
import {ShieldCheck,QrCode,ArrowUpRight} from 'lucide-react';
import {apiGet,type User} from '../api';
import {hasAdminPanelAccess} from '../navigation/accountAccess';

type PublicProfile={id:string;firstName?:string;lastName?:string;middleName?:string;team?:string;city?:string;registrations?:unknown[];representedCountry?:AthleteCountry|null};
/** QR landing is safe for public sharing: private profiles never leak personal data. */
export default function UsdIdLanding({token,user,go}:{token:string;user?:User|null;go:(path:string)=>void}){
 const [profile,setProfile]=useState<PublicProfile|null>(null),[loadedToken,setLoadedToken]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{
  let active=true,generation=0;
  const clear=()=>{generation++;setLoading(true);setProfile(null);setLoadedToken(token)};
  const reload=()=>{clear();if(document.visibilityState==='hidden')return;const ticket=generation;
   void apiGet<PublicProfile>('/participants/usd-id/'+encodeURIComponent(token)).then(p=>{if(active&&ticket===generation)setProfile(p)}).catch(()=>{}).finally(()=>{if(active&&ticket===generation)setLoading(false)});
  };
  const pageHide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(clear)};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted)reload()};
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clear);else reload()};
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  window.addEventListener('usd:participant-publication-changed',reload);window.addEventListener('usd:athlete-country-changed',reload);
  reload();return()=>{active=false;generation++;window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('usd:participant-publication-changed',reload);window.removeEventListener('usd:athlete-country-changed',reload)};
 },[token]);
 const target='/admin/inspections?usdId='+encodeURIComponent(token);
 const inspector=hasAdminPanelAccess(user)?target:'/login?next='+encodeURIComponent(target);
 return <section className="u-panel usd-id-public-landing" style={{padding:'clamp(22px,5vw,44px)',maxWidth:720,display:'grid',gap:16}}>
  <div style={{display:'flex',gap:12,alignItems:'center',color:'#fff'}}><QrCode size={28} color="#f0475f"/><strong>ЦИФРОВАЯ КАРТОЧКА USD</strong></div>
  {(loading||loadedToken!==token)?<PageSkeleton layout="profile" compact label="Проверяем публичную карточку участника"/>:profile?<div><h2 style={{color:'#fff',fontSize:'clamp(24px,5vw,38px)',margin:'0 0 8px'}}>{[profile.firstName,profile.lastName].filter(Boolean).join(' ')}</h2><AthleteCountryBadge value={profile.representedCountry}/><p>{[profile.city,profile.team].filter(Boolean).join(' · ')||'Участник USD'}</p><button type="button" className="u-btn u-quiet" onClick={()=>go('/participants/'+encodeURIComponent(profile.id))}>Открыть публичный профиль ↗</button></div>:<p>Публичный профиль недоступен. Участник мог скрыть его или перевыпустить USD ID.</p>}
  <p><ShieldCheck size={17} style={{verticalAlign:'middle',color:'#f0475f'}}/> Судья может найти активную регистрацию и статус допуска в закрытой панели инспекции. Контактные данные в QR не записываются.</p>
  <button type="button" className="u-btn" onClick={()=>go(inspector)}>Открыть инспекцию <ArrowUpRight size={16}/></button>
  <small>USD ID не является пропуском и не заменяет проверку судьи.</small>
 </section>;
}
