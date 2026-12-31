import {countryIntakeUiAvailable} from '../partner-national-intake/gate';
import {selfHref} from '../partner-national-intake/self-route';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight,CalendarDays,Globe2,MapPin,Clock3} from 'lucide-react';
import type {User} from '../api';
import {PageSkeleton} from '../ui/PageSkeleton';
import {PremiumHeader,PremiumProvider} from './PremiumShell';
import {Link,PublicReadError,EmptyState,Eyebrow} from './PremiumUI';
import {publicHeaderNavigationItems} from './navigation-model';
import {getPublicMediaApiBase} from './public-entity-photo-url';
import {regionalStageScheduleView,scheduleUtcOffsetLabel} from './stage-schedule-view';
import {appendCalendarPage,calendarApiRoot,calendarPagePath,publicCalendarEnabled,parseCalendarCatalog,parseCalendarSeasons,parseCalendarStages,publicCalendarHref,type CalendarRoute,type CalendarChoice,type CalendarPage,type CalendarSeason,type CalendarStage} from './public-calendar-v1-model';
import {publicPerformanceEnabled,publicPerformanceHref} from './public-performance-v1-model';
import {isVenueLan} from '../venue-runtime';
import './public-calendar-v1.css';

const dateFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const regionLabel=(country:string|null)=>{if(!country)return 'Россия';try{return new Intl.DisplayNames(['ru'],{type:'region'}).of(country)||country}catch{return country;}};
const kindLabels={OPENING:'Открытие',REGULAR:'Этап чемпионата',FINAL:'Финал',WINTER_CUP:'Зимний кубок'};
class CalendarFailure extends Error{constructor(readonly status:number){super('Calendar read failed');}}
async function readJson(path:string,signal:AbortSignal){
 // This dedicated anonymous API must not inherit a session, RU fallback, or
 // mutable public resource cache. The component aborts superseded reads.
 const response=await fetch(getPublicMediaApiBase()+path,{method:'GET',credentials:'omit',cache:'no-store',signal,headers:{Accept:'application/json'}});
 if(!response.ok)throw new CalendarFailure(response.status);
 return response.json() as Promise<unknown>;
}
function timedRequest(){const controller=new AbortController();const timer=window.setTimeout(()=>controller.abort(),30000);return {controller,close:()=>window.clearTimeout(timer)};}
type Failure='unavailable'|'error';
function failure(error:unknown):Failure{return error instanceof CalendarFailure&&error.status===404?'unavailable':'error';}
function useCatalog(){
 const [state,setState]=useState<{items:CalendarChoice[]|null;loading:boolean;failure:Failure|null}>({items:null,loading:true,failure:null});
 const active=useRef<AbortController|null>(null),generation=useRef(0);
 const reload=useCallback(async()=>{
  const request=++generation.current;active.current?.abort();const {controller,close}=timedRequest();active.current=controller;
  setState({items:null,loading:true,failure:null});try{
   const parsed=parseCalendarCatalog(await readJson(calendarApiRoot+'/catalog',controller.signal));if(!parsed)throw Error('Invalid calendar catalog');
   if(generation.current===request)setState({items:parsed,loading:false,failure:null});
  }catch(e){if(generation.current===request)setState({items:null,loading:false,failure:failure(e)});}finally{close();}
 },[]);
 useEffect(()=>{
  const invalidate=()=>{generation.current++;active.current?.abort();setState({items:null,loading:true,failure:null});};
  // History may restore a frozen page after the public release or a stage was
  // withdrawn. Remove the catalog (unmounting all scoped stage reads) before
  // caching if possible, then revalidate on every persisted restoration.
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted)invalidate();};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted)void reload();};
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);
  void reload();return()=>{generation.current++;active.current?.abort();window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);};
 },[reload]);return {...state,reload};
}
/** Each scope/season component is keyed by its canonical URL context. Within
 * that context, only the newest generation may commit and cursor joins are
 * checked. On any failure, including changed visibility, clear old data. */
function usePaged<T extends {id:string},P extends CalendarPage<T>>(load:(cursor:string|null,signal:AbortSignal)=>Promise<P|null>,merge:(left:P,right:P,seen:ReadonlySet<string>)=>P|null){
 const [state,setState]=useState<{page:P|null;loading:boolean;failure:Failure|null}>({page:null,loading:true,failure:null});
 const pageRef=useRef<P|null>(null),busy=useRef(false),active=useRef<AbortController|null>(null),generation=useRef(0),seen=useRef(new Set<string>());
 const run=useCallback(async(reset:boolean)=>{
  if(!reset&&(busy.current||!pageRef.current?.nextCursor))return;
  busy.current=true;const request=++generation.current;active.current?.abort();const {controller,close}=timedRequest();active.current=controller;
  const previous=reset?null:pageRef.current,cursor=previous?.nextCursor??null;if(reset){pageRef.current=null;seen.current=new Set();}
  setState({page:previous,loading:true,failure:null});
  try{
   const parsed=await load(cursor,controller.signal);if(!parsed)throw Error('Invalid calendar page');
   if(generation.current!==request)return;
   if(cursor!==null)seen.current.add(cursor);
   const page=previous?merge(previous,parsed,seen.current):parsed;if(!page)throw Error('Invalid calendar page join');
   pageRef.current=page;setState({page,loading:false,failure:null});
  }catch(e){if(generation.current===request){pageRef.current=null;setState({page:null,loading:false,failure:failure(e)});}}
  finally{close();if(generation.current===request)busy.current=false;}
 },[load,merge]);
 useEffect(()=>{void run(true);return()=>{generation.current++;busy.current=false;active.current?.abort();}},[run]);
 return {...state,retry:()=>void run(true),more:()=>void run(false)};
}
function ReadFailure({kind,retry,children}:{kind:Failure;retry:()=>void;children:string}){
 return <PublicReadError retry={retry}>{kind==='unavailable'?'Календарь этой серии или сезона недоступен. Данные другой страны не подставляются.':children}</PublicReadError>;
}
function StageCard({row,season,performanceLinks}:{row:CalendarStage;season:CalendarSeason;performanceLinks:boolean}){
 const schedule=regionalStageScheduleView({...row,season:{seriesCode:season.seriesCode}});
 const time=schedule.kind==='legacy'||schedule.kind==='zoned'?`${schedule.localTime} · ${scheduleUtcOffsetLabel(schedule.calendarDate,schedule.localTime,schedule.timestamp)??schedule.timeZone}`:'Время уточняется';
 const civil=schedule.kind!=='absent'&&schedule.calendarDate?schedule.calendarDate:row.date.slice(0,10);
 return <article className="usd-regional-calendar-card">
  <div className="usd-regional-card-kicker"><span>{row.kind?kindLabels[row.kind]:'Этап'} · {season.year}</span><span className="usd-regional-card-status" data-complete={row.status==='COMPLETED'}>{row.status==='COMPLETED'?'Завершён':'Опубликован'}</span></div>
  <h2>{row.name}</h2><p className="usd-regional-card-date"><CalendarDays size={18} aria-hidden/><time dateTime={civil}>{dateFormat.format(new Date(civil+'T12:00:00Z'))}</time></p>
  <p><Clock3 size={16} aria-hidden/>{time}</p><p><MapPin size={16} aria-hidden/>{row.city?row.city+' · ':''}{regionLabel(row.hostCountryCode)}</p>
  {countryIntakeUiAvailable()&&row.status==='PUBLISHED'&&row.hostCountryCode&&row.hostCountryCode!=='RU'&&row.seriesCode!=='INT'&&<Link className="u-btn u-quiet" to={selfHref({stageId:row.id,countryCode:row.hostCountryCode,seriesCode:row.seriesCode})}>Проверить возможность регистрации <ArrowUpRight size={14} aria-hidden/></Link>}
  {performanceLinks&&row.status==='COMPLETED'&&<div className="usd-regional-card-kicker"><small>Витрины доступны при публикации</small></div>}
  {performanceLinks&&row.status==='COMPLETED'&&<div className="usd-regional-card-kicker"><Link className="u-btn u-quiet" aria-label="Результаты этапа при публикации" to={publicPerformanceHref('RESULTS',row.seriesCode,season.id,row.id)}>Результаты <ArrowUpRight size={14} aria-hidden/></Link><Link className="u-btn u-quiet" aria-label="Рекорды этапа при публикации" to={publicPerformanceHref('RECORDS',row.seriesCode,season.id,row.id)}>Рекорды <ArrowUpRight size={14} aria-hidden/></Link></div>}
 </article>;
}
function mergeSeasonPages(a:CalendarPage<CalendarSeason>,b:CalendarPage<CalendarSeason>,seen:ReadonlySet<string>){return appendCalendarPage(a,b,seen);}
type StagesPage=CalendarPage<CalendarStage>&{season:CalendarSeason};
function mergeStagePages(a:StagesPage,b:StagesPage,seen:ReadonlySet<string>):StagesPage|null{
 if(a.season.id!==b.season.id||a.season.year!==b.season.year||a.season.name!==b.season.name||a.season.status!==b.season.status)return null;
 const page=appendCalendarPage(a,b,seen);return page?{...page,season:b.season}:null;
}
function StageCalendar({choice,seasonId,performanceLinks}:{choice:CalendarChoice;seasonId:string;performanceLinks:boolean}){
 const load=useCallback(async(cursor:string|null,signal:AbortSignal)=>parseCalendarStages(await readJson(calendarPagePath('stages',choice.code,seasonId,cursor),signal),choice,seasonId),[choice,seasonId]);
 const read=usePaged(load,mergeStagePages);
 return <section className="usd-regional-stage-area" aria-label="Этапы выбранного сезона" aria-busy={read.loading}>
  {read.failure?<ReadFailure kind={read.failure} retry={read.retry}>Не удалось загрузить этапы. Проверьте соединение и повторите попытку.</ReadFailure>:null}
  {read.page&&<><header className="usd-regional-stage-heading"><div><Eyebrow>Сезон {read.page.season.year}</Eyebrow><h2>{read.page.season.name}</h2></div><span aria-live="polite">Этапов показано: {read.page.items.length}</span></header>{read.page.items.length?<div className="usd-regional-stage-grid">{read.page.items.map(row=><StageCard key={row.id} row={row} season={read.page!.season} performanceLinks={performanceLinks}/>)}</div>:!read.loading&&<EmptyState title="Опубликованных этапов пока нет">Они появятся после публикации организаторами.</EmptyState>}</>}
  {read.loading&&<PageSkeleton layout="calendar" label="Загружаем этапы"/>}
  {!read.loading&&read.page?.nextCursor&&<div className="p-show-more"><button type="button" className="u-btn u-quiet" onClick={read.more}>Показать ещё этапы</button></div>}
 </section>;
}
function SeriesCalendar({choice,seasonId,go,performanceLinks}:{choice:CalendarChoice;seasonId:string|null;go:(path:string)=>void;performanceLinks:boolean}){
 const load=useCallback(async(cursor:string|null,signal:AbortSignal)=>parseCalendarSeasons(await readJson(calendarPagePath('seasons',choice.code,null,cursor),signal),choice),[choice]);
 const read=usePaged(load,mergeSeasonPages);
 return <>
  <section className="usd-regional-season-area" aria-label="Сезоны выбранной серии" aria-busy={read.loading}>
   {read.loading&&!read.page&&<PageSkeleton layout="form" compact label="Загружаем сезоны"/>}
   {read.failure&&<ReadFailure kind={read.failure} retry={read.retry}>Не удалось загрузить сезоны. Проверьте соединение.</ReadFailure>}
   {read.page&&<><label className="usd-filter-field usd-regional-season-field">Сезон<select aria-label="Сезон" value={seasonId??''} onChange={event=>go(publicCalendarHref(choice.code,event.target.value||null))}><option value="">Выберите сезон</option>{read.page.items.map(row=><option key={row.id} value={row.id}>{row.year} · {row.name}{row.status==='ARCHIVED'?' (архив)':''}</option>)}{seasonId&&!read.page.items.some(row=>row.id===seasonId)&&<option value={seasonId}>Сезон по ссылке</option>}</select></label>
    {!read.page.items.length&&!read.loading&&<EmptyState title="Опубликованных сезонов пока нет">Выберите другую доступную серию.</EmptyState>}
    {read.page.nextCursor&&<button className="u-btn u-quiet" type="button" onClick={read.more} disabled={read.loading}>{read.loading?'Загружаем сезоны…':'Показать ещё сезоны'}</button>}</>}
  </section>
  {read.page&&read.page.items.length>0&&seasonId&&<StageCalendar key={choice.code+'\0'+seasonId} choice={choice} seasonId={seasonId} performanceLinks={performanceLinks}/>}
  {read.page&&read.page.items.length>0&&!seasonId&&<EmptyState title="Выберите сезон">Календарь покажет только опубликованные этапы выбранной серии.</EmptyState>}
 </>;
}
export default function PublicCalendarV1({path,route,go,user}:{path:string;route:CalendarRoute;go:(p:string)=>void;user?:User|null}){
 const performanceLinks=publicCalendarEnabled(import.meta.env?.VITE_USD_PUBLIC_CALENDAR_RELEASE,isVenueLan())&&publicPerformanceEnabled(import.meta.env?.VITE_USD_PUBLIC_PERFORMANCE_RELEASE,isVenueLan());
 const catalog=useCatalog();const selected=route.state==='ready'?route.seriesCode:null;
 const choice=catalog.items?.find(row=>row.code===selected);
 // The adjacent standard navigation is not a scoped sporting switch. Hide
 // unscoped sporting destinations; a separately labeled Russia link remains.
 const menu=publicHeaderNavigationItems(undefined).filter(([href])=>!['/stages','/results','/records','/hall-of-fame'].includes(href));
 return <PremiumProvider go={go}><div className="usd usd-live"><PremiumHeader route={path} go={go} user={user} items={menu} settings={{}}/><main id="public-content" tabIndex={-1} className="u-container usd-regional-calendar">
  <header className="usd-regional-calendar-heading"><div><Eyebrow>USD · Календарь</Eyebrow><h1>Этапы по сериям</h1><p>Даты и места опубликованных этапов отдельных стран и международного зачёта.</p></div><Link className="u-btn u-quiet" to="/stages">К календарю России <ArrowUpRight size={16} aria-hidden/></Link></header>
  <section className="usd-regional-calendar-controls" aria-label="Выбор спортивной серии"><div className="usd-regional-calendar-control-heading"><Globe2 size={22} aria-hidden/><div><h2>Спортивная серия</h2><p>Для смены страны или международного зачёта выберите серию.</p></div></div>
   {route.state!=='ready'?<EmptyState title="Неверная ссылка календаря" action={<Link className="u-btn" to={publicCalendarHref(null)}>Выбрать серию</Link>}>Проверьте код серии или идентификатор сезона.</EmptyState>:catalog.loading?<PageSkeleton layout="form" compact label="Загружаем спортивные серии"/>:catalog.failure?<ReadFailure kind={catalog.failure} retry={catalog.reload}>Не удалось загрузить спортивные серии. Проверьте соединение.</ReadFailure>:catalog.items&&catalog.items.length?<label className="usd-filter-field">Страна или международная серия<select aria-label="Страна или международная серия" value={choice?.code??''} onChange={event=>go(publicCalendarHref(event.target.value||null))}><option value="">Выберите спортивную серию</option>{catalog.items.map(row=><option key={row.code} value={row.code}>{row.label}{row.countryCode?' · '+row.countryCode:''}</option>)}</select></label>:<EmptyState title="Календарь по сериям пока недоступен">Организаторы ещё не открыли ни одной серии.</EmptyState>}
  </section>
  {route.state==='ready'&&Boolean(catalog.items?.length)&&selected&&!choice&&<EmptyState title="Спортивная серия недоступна">Данные другой страны не подставляются. Выберите доступную серию.</EmptyState>}
  {route.state==='ready'&&catalog.items?.length&&!selected?<EmptyState title="Выберите спортивную серию">Будут показаны её собственные сезоны и этапы.</EmptyState>:null}
  {route.state==='ready'&&choice&&<SeriesCalendar key={choice.code} choice={choice} seasonId={route.seasonId} go={go} performanceLinks={performanceLinks}/>}
  <p className="usd-regional-calendar-footnote">{performanceLinks?'Для завершённых этапов отдельные витрины результатов и рекордов могут быть доступны после публикации. Это не официальный протокол. Возможность регистрации проверяется отдельно.':countryIntakeUiAvailable()?'Возможность регистрации проверяется отдельно. Результаты и рекорды пока не подключены.':'Регистрация, результаты и рекорды отдельных серий пока не подключены к этому календарю.'}</p>
 </main></div></PremiumProvider>;
}
