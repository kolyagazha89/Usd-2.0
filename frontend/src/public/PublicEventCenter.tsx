import {registrationDirectionLabel} from '../participant/registration-classes';
import {stageCalendarCaption} from './stage-calendar-number';
import {usePublicLive} from './use-public-live';
import {usePublicFavorites} from './use-public-favorites';
import StageCalendarDownload from './StageCalendarDownload';
import {PageSkeleton} from '../ui/PageSkeleton';
import {useCallback,useEffect,useState,type ReactNode} from 'react';
import {CalendarDays,MapPin,Clock,Trophy,ArrowUpRight,Radio,Bookmark,Check,ArrowLeft} from 'lucide-react';
import {apiGet,listData} from '../api';
import {Photo,Link,LiveFreshness} from './PremiumUI';
import {stageActionLinks} from './stage-action-links';
import {stageDate,stageEventDate,stageEventDateTime,stageStartTimestamp,stageCountdownSeconds,personName,safeHref} from './premium-model';
import {eventPhase,eventSummary,LIVE_STAGE_WINDOW_MS} from './passport-model';
import {scorePerson,scoreUnit,measurement} from './scoreboard-model';
import {publicResultValue} from '../public-result-utils';
import {LiveClassCarousel} from './HomeScoreboards';
import './public-passports.css';
import './event-actions.css';
const phaseLabels={upcoming:'Предстоящий этап',live:'Соревнования идут',completed:'Этап завершён',published:'Результаты опубликованы',waiting:'Ожидаем обновления'};
export default function PublicEventCenter({stage,settings,rules}:{stage:any;settings:any;rules:ReactNode;go:(path:string)=>void}){
 const favorites=usePublicFavorites('stages');
 const [now,setNow]=useState(Date.now());
 const live=settings.liveResults??{},phase=eventPhase(stage,live,now),published=Boolean(stage.resultsPublishedAt);
 const liveStart=phase==='live'?stageStartTimestamp(stage):null;
 useEffect(()=>{
  if(phase!=='upcoming'&&liveStart===null)return;
  const refresh=()=>setNow(Date.now());
  const onVisible=()=>{if(!document.hidden)refresh()};
  // The spectator tab may remain open overnight, including while its timers are suspended.
  const countdown=phase==='upcoming'?window.setInterval(refresh,1000):undefined;
  const end=liveStart!==null?window.setTimeout(refresh,Math.max(0,liveStart+LIVE_STAGE_WINDOW_MS-Date.now())):undefined;
  document.addEventListener('visibilitychange',onVisible);
  return ()=>{window.clearInterval(countdown);window.clearTimeout(end);document.removeEventListener('visibilitychange',onVisible)};
 },[phase,liveStart]);
 const read=useCallback(async()=>{
  try { return listData<any>(await apiGet('/results/stage/'+encodeURIComponent(stage.id))); }
  catch(cause){ if((cause as {status?:number})?.status===404)return []; throw cause; }
 },[stage.id]);
 const snapshot=usePublicLive(published?stage.id:'',phase==='live'?Math.min(60,Math.max(5,Number(live.refreshSeconds)||5))*1000:0,read);
 const rows=snapshot.data??[];
 const loading=snapshot.loading;
 const summary=eventSummary(rows),seconds=stageCountdownSeconds(stage,now),classes=Array.isArray(stage.stageClasses)?stage.stageClasses.filter((c:any)=>c.isActive!==false):[],directions=[...new Set<string>(classes.map((c:any)=>registrationDirectionLabel(c,'')).filter(Boolean))];
 const poster=settings.homepage?.stagePosters?.[stage.id],stream=safeHref(settings.stream?.url)||safeHref(settings.stream?.embedUrl),canWatch=phase==='live'&&settings.stream?.enabled===true&&stream.startsWith('https:');
 // The next useful action changes over the life of an event. Utilities never compete with it.
 const canRegister=stage.status!=='COMPLETED'&&stage.registrationOpen;
 const sportLinks=stageActionLinks({stageId:stage.id,phase,canRegister:Boolean(canRegister),stream:canWatch?stream:null,published});
 const saved=favorites.ids.includes(stage.id);
 return <section className="public-stage-detail passport-event"><div className="public-stage-detail-copy passport-shell"><Link className="event-back-link" to="/stages"><ArrowLeft size={16} aria-hidden/>Все этапы</Link><article className="passport-hero passport-event-hero"><div className="passport-hero-copy"><span className="passport-kicker">USD / Этап чемпионата</span><div className="passport-stage-status" data-phase={phase}>{phase==='live'&&<Radio size={16}/>} {phaseLabels[phase]}</div><p className="passport-event-date"><CalendarDays size={17} aria-hidden="true"/><span>{stageEventDateTime(stage)}</span></p><p><MapPin size={17}/> {[stage.city,stage.venue].filter(Boolean).join(' · ')||'Место проведения уточняется'}</p>{stage.address&&<p>{stage.address}</p>}
 {phase==='upcoming'&&seconds!==null&&<div className="passport-countdown" aria-label="До начала этапа"><span>До начала соревнований</span><div>{[[Math.floor(seconds/86400),'Дней'],[Math.floor(seconds/3600)%24,'Часов'],[Math.floor(seconds/60)%60,'Минут']].map(([n,label])=><div key={label}><strong>{String(n).padStart(2,'0')}</strong><small>{label}</small></div>)}</div></div>}
 <div className="public-stage-actions event-actions">
  {sportLinks.length>0&&<div className="event-links">{sportLinks.map(({to,label,external},index)=>{
   const cls='event-action '+(index===0?'event-action-main':'event-action-related');
   return external?<a key={label} href={to} target="_blank" rel="noopener noreferrer" className={cls}>{label}<ArrowUpRight size={16} aria-hidden/></a>
    :<Link key={label} to={to} className={cls}>{label}<ArrowUpRight size={16} aria-hidden/></Link>;
  })}</div>}
  {!canRegister&&stage.status!=='COMPLETED'&&<small className="event-registration-state">Регистрация закрыта</small>}
  <div className="event-tools">
   {phase==='upcoming'&&<StageCalendarDownload stage={stage}/>}
   <button type="button" className="event-tool" title="Сохраняется на этом устройстве" aria-pressed={saved} onClick={()=>favorites.toggle(stage.id)}>{saved?<Check size={16} aria-hidden/>:<Bookmark size={16} aria-hidden/>}{saved?'Этап сохранён':'Сохранить этап'}</button>
  </div>
  {favorites.writeFailed&&<span className="public-favorite-error" role="status">Не удалось сохранить на этом устройстве.</span>}
 </div></div></article>

 {published&&!loading&&snapshot.data&&<div className="passport-metrics">{[[summary.participants,'Участников с результатами'],[summary.results,'Результатов'],[summary.classes,'Классов с результатами']].map(([n,label])=><div key={label}><strong>{n}</strong><span>{label}</span></div>)}</div>}
 {published&&loading&&<PageSkeleton layout="event-results" label="Загружаем результаты этапа"/>}{published&&<LiveFreshness {...snapshot}/>}
 {phase==='live'&&<section className="passport-panel"><h3><Radio size={20}/> Текущие результаты</h3><LiveClassCarousel rows={rows} stageClasses={classes}/>{!published&&<p>Результаты появятся после публикации организатором.</p>}</section>}
 {phase!=='live'&&published&&!loading&&snapshot.data&&summary.winners.length>0&&<section className="passport-panel"><h3><Trophy size={22}/> Победители классов</h3>{summary.winners.slice(0,8).map(group=><article key={group.key} className="passport-winner"><h4>{group.direction} · {group.name}</h4>{group.rows.map((r,i)=>{const p=scorePerson(r);return <div className="passport-result-row" key={r.id??i}><div>{p?.id&&p.publicProfileAvailable===true?<Link to={'/participants/'+encodeURIComponent(p.id)}>{personName(p)}</Link>:<span>{personName(p)}</span>}<small>1 место</small></div><strong>{publicResultValue(measurement(r))} {scoreUnit(r)}</strong></div>})}</article>)}<Link className="u-btn u-quiet" to={'/results?stageId='+encodeURIComponent(stage.id)}>Все результаты этапа <ArrowUpRight size={16}/></Link></section>}
 <section className="passport-panel"><h3><Clock size={22}/> Информация об этапе</h3>{stage.description&&<div className="public-stage-description public-rules-content">{String(stage.description).split(/\n{2,}/).map((text:string,i:number)=><p key={i}>{text}</p>)}</div>}{stage.registrationStartsAt&&<p>Начало регистрации: {stageDate(stage.registrationStartsAt)}</p>}{stage.registrationEndsAt&&<p>Окончание регистрации: {stageDate(stage.registrationEndsAt)}</p>}{directions.length>0&&<><h4>Направления</h4><div className="passport-tags">{directions.map(d=><span key={d}>{d}</span>)}</div><details><summary>Классы этапа ({classes.length})</summary><ul>{classes.map((c:any,i:number)=><li key={c.id??i}>{registrationDirectionLabel(c,'')} · {c.class?.name}</li>)}</ul></details></>}</section>{rules}</div> <aside className="public-stage-detail-poster">{poster||settings.branding?.placeholders?.stage?<Photo className="public-stage-poster" kind="stage" src={poster} alt={'Афиша '+stage.name}/>:<div className="public-stage-poster public-stage-poster-placeholder"><span className="poster-kicker">USD · ЧЕМПИОНАТ ПО АВТОЗВУКУ</span><strong>{stage.name}</strong><span>{stage.city||'ЧЕМПИОНАТ USD'}</span><b>{stageCalendarCaption(stage)}</b><small>{stageEventDate(stage)}</small></div>}</aside>
</section>;
}
