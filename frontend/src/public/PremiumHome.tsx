import {stageCalendarCaption} from './stage-calendar-number';
import {HeroEmblem} from './HeroEmblem';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {publicEntityPhotoSource} from './photo-source';
import {lazy,Suspense,useEffect,useState} from 'react';
import './dark-velocity.css';
import './home-results.css';
import './home-records-podium.css';
import {HomeResultRow,LiveClassCarousel,RecordMinis} from './HomeScoreboards';
import {groupLiveDirections,recordHolderName} from './home-results-model';
import {Trophy,ChartNoAxesCombined,Users,Settings,Gem,Play,MapPin,ArrowUpRight} from 'lucide-react';
import {publicResultUnit,publicResultValue,selectHomepageResults} from '../public-result-utils';
import {Link,Button,Eyebrow,EmptyState,Photo,NewsCard,LiveFreshness} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import type {ReactNode} from 'react';
import {visiblePartners} from './partner-model';
import {homepageCopy,type HomepageCopyKey} from './homepage-copy';
import {countLabel,highestDbRecord,initials,nextPublishedStage,personName,publishedNews,safeHref,stageDate,stageStartTimestamp,stageStartLabel,stageRegistrationPath,teamGroups} from './premium-model';
const PartnerShowcase=lazy(()=>import('./PartnerShowcase'));
// Match the site's default public copy while the CMS request is pending.
const DEFAULT_HERO_SUBTITLE='Официальный чемпионат по автозвуку';
const DEFAULT_HERO_ABOUT='Что такое USD';

function HomeNextStagePlaceholder(){
 return <div className="usd-next-event-loading" role="status" aria-label="Загружаем этапы">
  <span className="usd-sk-status-text">Загружаем этапы</span>
  <div className="usd-next-event-placeholder" aria-hidden="true"><i/><i/><i/></div>
 </div>;
}
function Countdown({date,startTimeMsk}:{date:string;startTimeMsk?:string|null}){
 const [now,N]=useState(Date.now());useEffect(()=>{const t=setInterval(()=>N(Date.now()),1000);return()=>clearInterval(t)},[]);
 const target=stageStartTimestamp({date,startTimeMsk});
 if(target===null)return null;
 const seconds=Math.max(0,Math.floor((target-now)/1000));
 if(target<=now)return <div className="u-countdown" role="status" aria-label="Время начала этапа наступило"><strong>ЭТАП НАЧАЛСЯ</strong></div>;
 return <div className="u-countdown" aria-label="До начала этапа">{[Math.floor(seconds/86400),Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map((v,i)=><div key={i}><b>{String(v).padStart(2,'0')}</b><span>{['ДНЕЙ','ЧАСОВ','МИНУТ','СЕКУНД'][i]}</span></div>)}</div>;
}
const idleBlocks = {settingsError:null,stagesError:null,recordsError:null,latestError:null,teamsError:null,
 loadingStages:false,loadingRecords:false,loadingLatest:false,loadingTeams:false,
 live:{failed:false,loading:false,retry:()=>{}}};
export default function PremiumHome({settings,stages,results,latestProtocolStageId='',records,teams=[],participants=[],liveResults,liveResultsStageId='',liveActive=false,liveArchived=false,liveStageClasses=[],loading,blocks=idleBlocks,heroActive=true}:{settings:any;stages:any[];results:any[];latestProtocolStageId?:string;records:any[];teams?:any[];participants?:any[];liveResults:any[];liveResultsStageId?:string;liveActive?:boolean;liveArchived?:boolean;liveStageClasses?:any[];loading:boolean;blocks?:{settingsError:ReactNode;stagesError:ReactNode;recordsError:ReactNode;latestError:ReactNode;teamsError:ReactNode;loadingStages:boolean;loadingRecords:boolean;loadingLatest:boolean;loadingTeams:boolean;live:{updatedAt?:number;failed:boolean;loading:boolean;retry:()=>void}};heroActive?:boolean}){
 const enabled=(id:string,fallback=true)=>{const block=settings.homepage?.blocks?.find((b:any)=>b.id===id);return block?block.enabled!==false:fallback};
 const order=(id:string,fallback:number)=>{const i=settings.homepage?.blocks?.findIndex((b:any)=>b.id===id)??-1;return i<0?fallback:i};
 const title=(id:string,fallback:string)=>settings.homepage?.blocks?.find((b:any)=>b.id===id)?.title||fallback;
 const next=nextPublishedStage(stages);
 const nextCalendarNumber=next?.calendarNumber===undefined?next?.stageNumber:next.calendarNumber;
 const nextIsRegular=!next?.stageKind||next.stageKind==='REGULAR';
 const nextUrl=next?'/stages/'+encodeURIComponent(next.id):'/stages';
 const best=highestDbRecord(records),news=publishedNews(settings.news).filter(row=>!row.wiki);
 const partners=visiblePartners(settings.partners);
 const stream=safeHref(settings.stream?.embedUrl);
 const streamAllowed=stream.startsWith('https:');
 const showBroadcast=!loading&&enabled('live-stream')&&settings.homepage?.showLiveStream!==false;
 const showLive=!loading&&enabled('live-results')&&settings.homepage?.showLiveResults!==false;
 const broadcastActive=showBroadcast&&settings.stream?.enabled===true;
 const liveDirections=groupLiveDirections(liveResults,liveStageClasses);
 const liveRows=liveDirections.flatMap(g=>g.rows);
 const latestWinners=selectHomepageResults(results);
 const liveStage=stages.find(s=>s.id===(liveResultsStageId||settings.liveResults?.stageId));
 const liveEnabled=settings.liveResults?.enabled!==false;
 const liveState=liveEnabled&&liveActive?'live':liveEnabled&&liveArchived?'archive':'waiting';
 const liveStatus=liveState==='live'?(liveRows.length?'ОБНОВЛЯЕТСЯ':'ОЖИДАНИЕ ЗАМЕРОВ'):liveState==='archive'?'АРХИВ ЭТАПА':'ОЖИДАНИЕ';
 const liveTitle=liveState==='archive'?'Результаты этапа':title('live-results','Результаты в прямом эфире');
 const valueCards=(Array.isArray(settings.homepage?.valuesCards)?settings.homepage.valuesCards:[]).filter((card:any)=>card&&typeof card==='object'&&card.enabled!==false);
 const showValues=!loading&&enabled('values')&&valueCards.length>0;
 const heroImage=safeHref(settings.homepage?.heroImageUrl);
 const showHeroImage=heroImage.startsWith('/')||/^https?:\/\//.test(heroImage);
 const heroTitle=String(settings.homepage?.heroTitle??'').trim();
 const heroTopics=Array.isArray(settings.homepage?.heroTopics)?settings.homepage.heroTopics:['СОРЕВНОВАНИЯ','РЕКОРДЫ','СООБЩЕСТВО','РАЗВИТИЕ','АВТОЗВУК'];
 const homeText=(key:string,fallback:string)=>typeof settings.homepage?.[key]==='string' ? settings.homepage[key] : fallback;
 const homeCopy=(key:HomepageCopyKey)=>homepageCopy(settings.homepage,key);

 return <>
 {enabled('hero')&&<section className="u-cinema-hero" style={{order:order('hero',0)}}>{showHeroImage&&<img className="usd-hero-backdrop" src={heroImage} alt="" aria-hidden="true" decoding="async" fetchPriority="high"/>}<div className="u-container u-cinema-inner"><div className="u-cinema-copy"><span className="usd-hero-kicker">{homeText('heroKicker','USD / ЧЕМПИОНАТ ПО АВТОЗВУКУ')}</span><h1 className="u-wordmark-title">{heroTitle?heroTitle:<>Ultimate<br/><span>Sound</span><br/><em>Destruction</em></>}</h1><p>{settings.homepage?.heroSubtitle||DEFAULT_HERO_SUBTITLE}</p><div className="u-actions"><Button to={nextUrl}>{next?homeText('heroPrimaryButtonLabel','Ближайший этап'):homeText('heroCalendarButtonLabel','Календарь этапов')}</Button><Link className="u-watch-button" to="/about">{homeText('heroWatchLabel',DEFAULT_HERO_ABOUT)}</Link></div></div><div className="u-cinema-stage"><HeroEmblem active={heroActive}/><div className="u-stage-label">{homeText('heroStageLabel','ULTIMATE SOUND DESTRUCTION')} <span>{homeText('heroStageTagline','СИЛА ЗВУКА')}</span></div><div className="usd-hero-pulse-hint" aria-hidden="true">{homeText('heroPulseHint','Нажми на эмблему — запусти импульс')}</div></div><div className="u-cinema-right" aria-hidden>{heroTopics.filter((topic:unknown)=>typeof topic==='string'&&topic.trim()).slice(0,8).map((topic:string,index:number)=><span key={index}>{topic}</span>)}</div></div></section>}
 {(blocks.settingsError||blocks.stagesError)&&<div className="u-container">{blocks.settingsError}{blocks.stagesError}</div>}
 <div className="u-home-content p-home-blocks" style={{display:'contents'}}>
 {enabled('next-stage')&&settings.homepage?.showNextStage!==false&&(!blocks.stagesError||stages.length>0)&&<section className="u-container u-next-event u-panel" data-loading-stage={blocks.loadingStages||undefined} data-awaiting-stage={!blocks.loadingStages&&!next||undefined} style={{order:order('next-stage',1)}}>{blocks.loadingStages?<HomeNextStagePlaceholder/>:(next?<><div className="u-next-info"><Eyebrow>{homeCopy('nextStageEyebrow')}</Eyebrow><h2>{nextIsRegular&&nextCalendarNumber?<><span>{nextCalendarNumber}</span> ЭТАП</>:stageCalendarCaption(next)}</h2><h3><MapPin size={24}/>{next.city||next.name}</h3><p>{next.venue||next.name}</p></div><div className="u-next-center"><span className="u-tag">{stageDate(next.date)} · {stageStartLabel(next)}</span><Countdown date={next.date} startTimeMsk={next.startTimeMsk}/><div className="u-actions"><Button to={nextUrl}>{homeCopy('nextStageDetailsButton')}</Button>{next.registrationOpen&&<Button quiet to={stageRegistrationPath(next.id)}>{homeCopy('nextStageRegistrationButton')}</Button>}</div></div><Link to={nextUrl} className="u-event-mini">{(settings.homepage?.stagePosters?.[next.id]||settings.branding?.placeholders?.stage)?<Photo kind="stage" src={settings.homepage?.stagePosters?.[next.id]} alt={next.name} className="p-next-poster"/>:<><img className="p-mini-logo" src="/usd/usd-original.png" alt=""/><strong>{next.name}</strong><span>{next.registrationOpen?'РЕГИСТРАЦИЯ ОТКРЫТА':'СЛЕДИТЕ ЗА НОВОСТЯМИ'}</span></>}</Link></>:<><div className="u-next-info"><Eyebrow>{homeCopy('nextStageEmptyEyebrow')}</Eyebrow><h2>{homeCopy('nextStageEmptyTitle')}</h2><p>{homeCopy('nextStageEmptyDescription')}</p></div><div className="usd-calendar-actions"><Button quiet to="/stages">{homeCopy('nextStageAllButton')}</Button><Link to="/news">Анонсы сезона <ArrowUpRight size={16} aria-hidden/></Link></div></>)}</section>}
  {enabled('latest-results')&&settings.homepage?.showLatestResults!==false&&(!blocks.stagesError||results.length>0)&&<section className="u-container u-home-dashboard u-home-dashboard--single" data-home-block="latest-results" style={{order:order('latest-results',3)}}><div className="u-panel"><div className="u-panel-heading"><Eyebrow>{title('latest-results','ПОСЛЕДНИЕ РЕЗУЛЬТАТЫ')}</Eyebrow><div className="usd-latest-protocol-actions">{latestProtocolStageId&&<Link className="u-btn u-quiet" to={'/results?stageId='+encodeURIComponent(latestProtocolStageId)}>Последний протокол <ArrowUpRight size={16} aria-hidden/></Link>}<Link to="/results">{homeCopy('latestResultsAllButton')}</Link></div></div>{blocks.latestError||(blocks.loadingLatest?<PageSkeleton layout="results" compact label="Загружаем результаты"/>:latestWinners.length?<div className="u-mini-results" data-count={latestWinners.length}>{latestWinners.map(r=><HomeResultRow row={r} key={r.id} winner/>)}</div>:<EmptyState title={loading?'Загружаем результаты…' :homeCopy('latestResultsEmptyTitle')}>{homeCopy('latestResultsEmptyDescription')}</EmptyState>)}</div></section>}
 {enabled('records')&&settings.homepage?.showRecords!==false&&<section className="u-container u-home-dashboard u-home-dashboard--single" data-home-block="records" style={{order:order('records',4)}}><div className="u-panel u-gold-panel"><div className="u-panel-heading"><Eyebrow>{title('records','РЕКОРДЫ USD')}</Eyebrow><Link to="/records">{homeCopy('recordsAllButton')}</Link></div>{blocks.recordsError||(blocks.loadingRecords?<PageSkeleton layout="records" compact label="Загружаем рекорды"/>:best?<><div className="usd-record-spotlight">
  <div className="usd-record-spotlight__aura" aria-hidden="true"/>
  <span className="usd-record-spotlight__eyebrow"><Trophy size={15} aria-hidden="true"/> АБСОЛЮТНЫЙ РЕКОРД USD</span>
  <Link to="/records" className="u-gold-record usd-record-spotlight__value"><Trophy size={32} aria-hidden="true"/><strong>{publicResultValue(best.value)}<small> {publicResultUnit(best.class?.unit??best.unit,best.class)}</small></strong><Trophy size={32} aria-hidden="true"/></Link>
  <div className="u-record-description usd-record-spotlight__meta">
   <strong>{recordHolderName(best)}</strong>
   <small>{best.class?.direction?.name||'USD'} · {best.class?.name||'Класс не указан'}</small>
  </div>
 </div><RecordMinis rows={records} bestId={best.id}/></>:<EmptyState title={loading?'Загружаем рекорды…' :homeCopy('recordsEmptyTitle')}>{homeCopy('recordsEmptyDescription')}</EmptyState>)}</div></section>}
 {enabled('teams')&&<section className="u-container u-home-dashboard u-home-dashboard--single" data-home-block="teams" style={{order:order('teams',5)}}><div className="u-panel"><div className="u-panel-heading"><Eyebrow>{title('teams','СООБЩЕСТВО USD')}</Eyebrow><Link to="/teams">{homeCopy('teamsAllButton')}</Link></div>{blocks.teamsError||(blocks.loadingTeams||loading?<PageSkeleton layout="cards" compact label="Загружаем команды"/>:teams.length?<div className="u-mini-teams">{teams.slice(0,3).map(t=><Link key={t.name} to={'/teams/'+encodeURIComponent(t.name)}><div className="u-team-monogram">{initials(t.name)}</div><div><b>{t.name}</b><small>{t.isActive?'Активная команда':'Архив команды'}</small></div><ArrowUpRight size={18}/></Link>)}</div>:<EmptyState title={homeText('teamsEmptyTitle','Твоя команда. Твой звук.')}>{homeText('teamsEmptyDescription','Публичные команды участников появятся здесь.')}</EmptyState>)}</div></section>}
 {showValues&&<section className="u-container u-panel u-values" id="usd-values" style={{order:order('values',8)}}><details><summary>{homeText('valuesTitle','Почему USD')}</summary><p>{homeText('valuesSubtitle','')}</p><div className="u-value-grid">{valueCards.map((card:any)=>{const Icon=({competitions:Trophy,records:ChartNoAxesCombined,people:Users,culture:Settings,organization:Gem} as Record<string,typeof Trophy>)[card.id]??Gem;const to=/^\/(stages|records|participants|news|about)$/.test(String(card.path))?card.path:'/about';return <Link key={card.id} to={to}><span><Icon size={30} strokeWidth={1.5}/></span><div><b>{card.heading}<br/>{card.subtitle}</b><small>{card.description}</small></div></Link>})}</div></details></section>}
 {showBroadcast&&<section className="u-container usd-broadcast-center usd-broadcast-center--single" data-home-block="live-stream" style={{order:order('live-stream',3)}} aria-label="Прямая трансляция USD">
  <div className="usd-broadcast-heading"><div><Eyebrow>{homeCopy('broadcastEyebrow')}</Eyebrow><h2 >USD <em>В эфире</em></h2><p>{homeCopy('broadcastDescription')}</p></div><span className={'usd-broadcast-state '+(broadcastActive&&streamAllowed?'is-on':'is-off')}><i aria-hidden/>{broadcastActive&&streamAllowed?'В ЭФИРЕ':'ОЖИДАНИЕ ЭФИРА'}</span></div>
  <div className="usd-broadcast-grid is-single"><article className="usd-broadcast-player u-panel"><div className="usd-broadcast-panel-header"><div><Play size={18}/><strong>{settings.stream?.title||'Прямая трансляция USD'}</strong></div><span>ВИДЕО / 16:9</span></div>
    {broadcastActive&&streamAllowed?<iframe className="usd-broadcast-frame" title={settings.stream?.title||'Прямая трансляция USD'} src={stream} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin"/>:<div className="usd-broadcast-standby"><span className="usd-broadcast-standby-emblem">USD<span>ЭФИР</span></span><strong>{broadcastActive?'Видео скоро появится':'Следующий эфир готовится'}</strong><p>{broadcastActive?'Организатор ещё не указал доступный адрес трансляции.':'Когда начнётся этап, здесь появится прямая трансляция чемпионата.'}</p></div>}
    <div className="usd-broadcast-panel-footer"><span><i aria-hidden/> {broadcastActive&&streamAllowed?'Трансляция доступна':'Ожидаем начало соревнований'}</span><Link to="/stages">Календарь этапов</Link></div></article></div>
 </section>}
 {showLive&&<section className="u-container usd-broadcast-center usd-broadcast-center--single" data-home-block="live-results" style={{order:order('live-results',4)}} data-live-state={liveState} aria-label={liveState==='archive'?'Архив результатов этапа':'Результаты LIVE'}><LiveFreshness {...blocks.live}/>
  <div className="usd-broadcast-heading"><div><Eyebrow>{liveTitle}</Eyebrow><h2 >USD <em>{liveState==='archive'?'Архив результатов':'В эфире'}</em></h2><p>{liveState==='archive'?'Опубликованные результаты выбранного этапа.':homeCopy('broadcastDescription')}</p></div><span className={'usd-broadcast-state '+(liveState==='live'?'is-on':'is-off')}><i aria-hidden/>{liveStatus}</span></div>
  <div className="usd-broadcast-grid is-single"><article className="usd-broadcast-results u-panel"><div className="usd-broadcast-panel-header"><div><ChartNoAxesCombined size={19}/><strong>{liveTitle}</strong></div><span>{liveState==='archive'?'RESULTS / ARCHIVE':'RESULTS / LIVE'}</span></div>
    <div className="usd-broadcast-score-head"><span>{liveStage?.name||'Текущие измерения USD'}</span><b>{liveStatus}</b></div>
    {blocks.live.loading?<PageSkeleton layout="results" compact label={liveState==='archive'?'Загружаем результаты':'Загружаем LIVE'}/>:liveEnabled&&liveDirections.length?<LiveClassCarousel rows={liveRows} stageClasses={liveStageClasses} key={liveResultsStageId||liveStage?.id||'live'}/>:blocks.live.failed?null:<div className="usd-broadcast-empty"><ChartNoAxesCombined size={35} strokeWidth={1.2}/><strong>{liveState==='archive'?'Нет измерений в протоколе':homeCopy('liveEmptyTitle')}</strong><p>{liveState==='archive'?'Опубликованные измерения появятся здесь после обновления протокола.':homeCopy('liveEmptyDescription')}</p></div>}
    <div className="usd-broadcast-panel-footer"><span>{liveEnabled&&liveRows.length?liveRows.length+' результатов':liveState==='archive'?'Опубликованные результаты':'Обновляется во время этапа'}</span><Link to="/results">Все результаты</Link></div></article></div>
 </section>}
 {!loading&&enabled('news')&&<section className="u-container u-home-news" style={{order:order('news',6)}}><div className="u-panel-heading"><Eyebrow>{title('news','НОВОСТИ')}</Eyebrow><Link to="/news">{homeCopy('newsAllButton')}</Link></div>{news.length?<div className="u-grid u-grid-3" data-count={news.length}>{news.slice(0,3).map(n=><NewsCard key={n.id} post={n}/>)}</div>:<EmptyState title={homeCopy('newsEmptyTitle')}>{homeCopy('newsEmptyDescription')}</EmptyState>}</section>}
 {enabled('partners')&&partners.length>0&&<section className="u-container u-home-partners" style={{order:order('partners',5)}}><div className="u-panel-heading"><Eyebrow>{title('partners','ПАРТНЁРЫ')}</Eyebrow><Link to="/partners">{homeCopy('partnersAllButton')}</Link></div><Suspense fallback={<PageSkeleton layout="cards" compact label="Загружаем партнёров"/>}><PartnerShowcase partners={partners} variant="home"/></Suspense></section>}
 {enabled('participants',false)&&settings.homepage?.showParticipants!==false&&participants.length>0&&<section className="u-container p-section" style={{order:order('participants',5)}}><div className="u-panel-heading"><Eyebrow>{title('participants','ЛЮДИ USD')}</Eyebrow><Link to="/participants">{homeCopy('participantsAllButton')}</Link></div><div className="u-grid u-grid-3" data-count={news.length}>{participants.slice(0,3).map(p=><Link key={p.id} to={'/participants/'+encodeURIComponent(p.id)} className="u-person-card"><Photo kind="participant" src={publicEntityPhotoSource('PARTICIPANT_PHOTO',p,getPublicEntityPhotoUrl)} alt={personName(p)} className="p-person-photo"/><h3>{personName(p)}</h3><p>{[p.city,p.team].filter(Boolean).join(' · ')}</p></Link>)}</div></section>}
 {enabled('community')&&<section className="u-container u-home-bottom u-home-bottom--single" data-home-block="community" style={{order:order('community',10)}}><div className="u-panel u-community-call"><div><h2>{homeText('communityTitle','СТАНЬ ЧАСТЬЮ\nСООБЩЕСТВА USD')}</h2><p>{homeText('communitySubtitle','УЧАСТВУЙ. РАЗВИВАЙСЯ. УСТАНАВЛИВАЙ РЕКОРДЫ.')}</p></div><Button to="/login">{homeText('communityButtonLabel','Присоединиться')}</Button></div></section>}
 {enabled('documents')&&<section className="u-container u-home-bottom u-home-bottom--single" data-home-block="documents" style={{order:order('documents',11)}}><div className="u-panel u-doc-call"><div><Eyebrow>{homeCopy('documentsEyebrow')}</Eyebrow><p>{homeText('documentsDescription','Правила, регламенты и технические требования.')}</p><Button quiet to="/documents">{homeText('documentsButtonLabel','Перейти к документам')}</Button></div><span aria-hidden>USD<br/>RULE<br/>BOOK.</span></div></section>}
 </div></>;
}
