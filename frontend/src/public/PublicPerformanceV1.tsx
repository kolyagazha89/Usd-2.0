import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {ArrowLeft,ArrowRight,BarChart3,CalendarDays,ChevronDown,Globe2,Info,RefreshCw,Trophy} from 'lucide-react';
import type {User} from '../api';
import {PageSkeleton} from '../ui/PageSkeleton';
import {PremiumProvider} from './PremiumShell';
import {EmptyState,Eyebrow,Link,PublicReadError} from './PremiumUI';
import {getPublicMediaApiBase} from './public-entity-photo-url';
import {appendCalendarPage,calendarApiRoot,calendarPagePath,parseCalendarCatalog,parseCalendarSeasons,parseCalendarStages,publicCalendarHref,type CalendarChoice,type CalendarPage,type CalendarSeason,type CalendarStage} from './public-calendar-v1-model';
import {stageScheduleView} from './stage-schedule-view';
import {parsePerformancePage,performanceMaxPage,performancePagePath,provenPerformanceTarget,publicPerformanceHref,type PerformanceKind,type PerformancePage,type PerformanceRoute,type PerformanceRow,type PerformanceSelection} from './public-performance-v1-model';
import './public-performance-v1.css';

type ReadyRoute=Extract<PerformanceRoute,{state:'ready'}>;
type Failure='unavailable'|'limited'|'error';
class ReadFailure extends Error {constructor(readonly status:number){super('Regional read failed')}}
const failure=(error:unknown):Failure=>error instanceof ReadFailure?(error.status===404?'unavailable':error.status===429?'limited':'error'):'error';
async function readJson(path:string,signal:AbortSignal){
 const response=await fetch(getPublicMediaApiBase()+path,{method:'GET',credentials:'omit',cache:'no-store',signal,headers:{Accept:'application/json'}});
 if(!response.ok)throw new ReadFailure(response.status);
 return response.json() as Promise<unknown>;
}
function requestScope(){
 const controller=new AbortController(),timer=window.setTimeout(()=>controller.abort(),15000);
 return {controller,close:()=>window.clearTimeout(timer)};
}
type SingleState<T>={key:string;data:T|null;loading:boolean;failure:Failure|null};
function useSingleRead<T>(key:string,load:(signal:AbortSignal)=>Promise<T|null>){
 const [state,setState]=useState<SingleState<T>>({key:'',data:null,loading:true,failure:null});
 const [revision,setRevision]=useState(0),generation=useRef(0),active=useRef<AbortController|null>(null);
 useEffect(()=>{
  const seq=++generation.current;active.current?.abort();const {controller,close}=requestScope();active.current=controller;
  setState({key,data:null,loading:true,failure:null});
  void load(controller.signal).then(data=>{
   if(!data)throw Error('Invalid regional response');
   if(generation.current===seq)setState({key,data,loading:false,failure:null});
  }).catch(error=>{if(generation.current===seq)setState({key,data:null,loading:false,failure:failure(error)})}).finally(close);
  return()=>{generation.current++;controller.abort();close()};
 },[key,load,revision]);
 const invalidate=()=>{generation.current++;active.current?.abort();setState({key,data:null,loading:true,failure:null})};
 return {...(state.key===key?state:{key,data:null,loading:true,failure:null}),invalidate,retry:()=>{invalidate();setRevision(v=>v+1)}};
}
type PagedState<P>={page:P|null;loading:boolean;failure:Failure|null};
/** Keyed parents remount on exact context. A page response can only commit in
 * the newest generation, and even an old append cannot survive a failed read. */
function useCalendarList<T extends {id:string},P extends CalendarPage<T>>(load:(cursor:string|null,signal:AbortSignal)=>Promise<P|null>,merge:(a:P,b:P,seen:ReadonlySet<string>)=>P|null){
 const [state,setState]=useState<PagedState<P>>({page:null,loading:true,failure:null});
 const page=useRef<P|null>(null),active=useRef<AbortController|null>(null),generation=useRef(0),busy=useRef(false),seen=useRef(new Set<string>());
 const read=useCallback(async(reset:boolean)=>{
  if(!reset&&(busy.current||!page.current?.nextCursor))return;
  busy.current=true;const seq=++generation.current;active.current?.abort();const {controller,close}=requestScope();active.current=controller;
  const previous=reset?null:page.current,cursor=previous?.nextCursor??null;
  if(reset){seen.current.clear();page.current=null}
  setState({page:previous,loading:true,failure:null});
  try{
   const next=await load(cursor,controller.signal);if(!next)throw Error('Invalid calendar evidence');
   if(generation.current!==seq)return;
   if(cursor!==null)seen.current.add(cursor);
   const merged=previous?merge(previous,next,seen.current):next;if(!merged)throw Error('Invalid calendar page join');
   page.current=merged;setState({page:merged,loading:false,failure:null});
  }catch(error){if(generation.current===seq){page.current=null;setState({page:null,loading:false,failure:failure(error)})}}
  finally{close();if(generation.current===seq)busy.current=false}
 },[load,merge]);
 useEffect(()=>{void read(true);return()=>{generation.current++;busy.current=false;active.current?.abort()}},[read]);
 return {...state,retry:()=>void read(true),more:()=>void read(false)};
}
function ErrorBox({kind,retry,children}:{kind:Failure;retry:()=>void;children:string}){
 return <PublicReadError retry={retry}>{kind==='unavailable'?'Публикация выбранной серии или этапа недоступна. Данные другой страны не подставляются.':kind==='limited'?'Слишком много запросов. Подождите немного, затем повторите загрузку.':children}</PublicReadError>;
}
function SelectField({label,value,onChange,disabled=false,children}:{label:string;value:string;onChange:(value:string)=>void;disabled?:boolean;children:ReactNode}){
 return <label className="usd-perf-field"><span>{label}</span><div className="usd-perf-select"><select aria-label={label} value={value} onChange={event=>onChange(event.target.value)} disabled={disabled}>{children}</select><ChevronDown size={16} aria-hidden/></div></label>;
}
function mergeSeasons(a:CalendarPage<CalendarSeason>,b:CalendarPage<CalendarSeason>,seen:ReadonlySet<string>){return appendCalendarPage(a,b,seen)}
type StagesPage=CalendarPage<CalendarStage>&{season:CalendarSeason};
function mergeStages(a:StagesPage,b:StagesPage,seen:ReadonlySet<string>):StagesPage|null{
 if(a.season.id!==b.season.id||a.season.seriesCode!==b.season.seriesCode||a.season.year!==b.season.year||a.season.name!==b.season.name||a.season.status!==b.season.status)return null;
 const merged=appendCalendarPage(a,b,seen);return merged?{...merged,season:b.season}:null;
}
const measureUnit={DB:'дБ',MPS:'м/с',OTHER:''};
const civilFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const hostName=(country:string|null)=>{if(!country)return 'Не указана';try{return new Intl.DisplayNames(['ru'],{type:'region'}).of(country)||country}catch{return country}};
function ResultRow({row}:{row:PerformanceRow}){
 const result='place' in row;
 const position=result&&typeof row.place==='number'&&row.place>0?String(row.place):'—';
 const amount=row.value.replace('.',',');
 return <article className="usd-perf-row" aria-label={row.athlete.firstName+' '+row.athlete.lastName}>
  <div className="usd-perf-position">{result?<><span>{position}</span><small>Место в протоколе</small></>:<><Trophy size={21} aria-hidden/><small>{row.isCurrent?'Текущая запись':'История рекордов'}</small></>}</div>
  <div className="usd-perf-person"><span className="usd-perf-class">{row.directionName} <span aria-hidden>·</span> {row.className}</span><strong>{row.athlete.firstName} {row.athlete.lastName}</strong>{result&&row.isBest&&<span className="usd-perf-best">Лучший замер по протоколу</span>}</div>
  <div className="usd-perf-measure"><strong>{amount}</strong>{measureUnit[row.unit]&&<span>{measureUnit[row.unit]}</span>}</div>
 </article>;
}
function PerformancePane({initial,stage,season}:{initial:PerformanceSelection;stage:CalendarStage;season:CalendarSeason}){
 const [page,setPage]=useState(1);
 const selection={...initial,page};
 const path=performancePagePath(selection);
 const load=useCallback(async(signal:AbortSignal)=>parsePerformancePage(await readJson(path,signal),{kind:initial.kind,seriesCode:initial.seriesCode,seasonId:initial.seasonId,stageId:initial.stageId,page}),[path,initial.kind,initial.seriesCode,initial.seasonId,initial.stageId,page]);
 const read=useSingleRead<PerformancePage>(path,load);
 // Clear the rendered consented snapshot before a BFCache freeze, and
 // revalidate on persisted restore. A visibility return also reads afresh.
 // Synchronous invalidation prevents the old names appearing while the new
 // request is pending, including a cached document restored by back/forward.
 const retryRef=useRef(read.retry),invalidateRef=useRef(read.invalidate);
 retryRef.current=read.retry;invalidateRef.current=read.invalidate;
 useEffect(()=>{
  const clear=()=>flushSync(()=>invalidateRef.current());
  const revalidate=()=>flushSync(()=>retryRef.current());
  const onHide=(event:PageTransitionEvent)=>{if(event.persisted)clear()};
  const onShow=(event:PageTransitionEvent)=>{if(event.persisted)revalidate()};
  const onVisibility=()=>{if(document.visibilityState==='visible')revalidate();else clear()};
  window.addEventListener('pagehide',onHide);window.addEventListener('pageshow',onShow);document.addEventListener('visibilitychange',onVisibility);
  return()=>{window.removeEventListener('pagehide',onHide);window.removeEventListener('pageshow',onShow);document.removeEventListener('visibilitychange',onVisibility)};
 },[]);
 const kindName=initial.kind==='RESULTS'?'Результаты':'Рекорды';
 const schedule=stageScheduleView({...stage,season:{seriesCode:season.seriesCode}});
 const day=schedule.kind!=='absent'&&schedule.calendarDate?civilFormat.format(new Date(schedule.calendarDate+'T12:00:00Z')):'Дата уточняется';
 return <section className="usd-perf-stage" aria-labelledby="usd-perf-stage-title">
  <header className="usd-perf-stage-heading"><div><Eyebrow>{season.year} · Этап {stage.stageNumber}</Eyebrow><h2 id="usd-perf-stage-title">{stage.name}</h2><p>{day} · {stage.city?stage.city+' · ':''}{stage.status==='COMPLETED'?'Завершён':'Опубликован'}</p><p>Страна проведения: {hostName(stage.hostCountryCode)}</p></div><div className="usd-perf-stage-actions"><div className="usd-perf-tabs" aria-label="Вид витрины">
   <Link to={publicPerformanceHref('RESULTS',initial.seriesCode,initial.seasonId,initial.stageId)} aria-current={initial.kind==='RESULTS'?'page':undefined}><BarChart3 size={17} aria-hidden/>Результаты</Link>
   <Link to={publicPerformanceHref('RECORDS',initial.seriesCode,initial.seasonId,initial.stageId)} aria-current={initial.kind==='RECORDS'?'page':undefined}><Trophy size={17} aria-hidden/>Рекорды</Link>
  </div><button className="u-btn u-quiet" type="button" onClick={read.retry} disabled={read.loading}><RefreshCw size={16} aria-hidden/>Обновить</button></div></header>
  <div className="usd-perf-disclosure" role="note"><Info size={20} aria-hidden/><div><strong>Частичная витрина, не официальный протокол</strong><p>Показаны только записи участников с разрешением на публикацию имени и результатов. Места сохранены из протокола и не пересчитаны; в списке могут быть пропуски.</p></div></div>
  <div className="usd-perf-content" aria-busy={read.loading} aria-label={kindName+' этапа'}>
   {read.loading?<PageSkeleton layout="table" label={'Загружаем '+kindName.toLowerCase()}/>:read.failure?<ErrorBox kind={read.failure} retry={read.retry}>Не удалось загрузить витрину. Проверьте соединение и повторите попытку.</ErrorBox>:read.data?.items.length?<div className="usd-perf-list">{read.data.items.map((row,index)=><ResultRow key={page+':'+index} row={row}/>)}</div>:<EmptyState title={initial.kind==='RESULTS'?'Нет доступных результатов':'Нет доступных рекордов'}>Для выбранного этапа пока нет записей, разрешённых к показу в этой витрине.</EmptyState>}
  </div>
  {!read.loading&&!read.failure&&read.data&&<><nav className="usd-perf-pagination" aria-label="Страницы витрины"><button type="button" className="u-btn u-quiet" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}><ArrowLeft size={16} aria-hidden/>Назад</button><span aria-live="polite">Страница {page}</span><button type="button" className="u-btn u-quiet" disabled={!read.data?.pagination.hasMore||page>=performanceMaxPage} onClick={()=>setPage(value=>Math.min(performanceMaxPage,value+1))}>Далее<ArrowRight size={16} aria-hidden/></button></nav>{read.data.pagination.windowLimitReached&&<p className="usd-perf-window" role="status">Достигнут предел витрины: показано не более 20 страниц. Это не полный объём результатов этапа.</p>}</>}
  {!read.loading&&read.failure&&page>1&&<button type="button" className="u-btn u-quiet usd-perf-reset-page" onClick={()=>setPage(1)}>Вернуться на первую страницу</button>}
 </section>;
}
function StageChoice({route,choice,go}:{route:ReadyRoute&{seasonId:string};choice:CalendarChoice;go:(path:string)=>void}){
 const load=useCallback(async(cursor:string|null,signal:AbortSignal)=>parseCalendarStages(await readJson(calendarPagePath('stages',choice.code,route.seasonId,cursor),signal),choice,route.seasonId),[choice,route.seasonId]);
 const read=useCalendarList(load,mergeStages);
 const selected=read.page?.items.find(row=>row.id===route.stageId);
 const auto=useRef({id:route.stageId,count:0});
 // A direct link can be on a later published calendar page. Search at most
 // five additional pages automatically; the reader may explicitly ask for more.
 useEffect(()=>{
  if(auto.current.id!==route.stageId)auto.current={id:route.stageId,count:0};
  if(route.stageId&&!selected&&!read.loading&&!read.failure&&read.page?.nextCursor&&auto.current.count<5){auto.current.count++;read.more()}
 },[route.stageId,selected,read.loading,read.failure,read.page?.nextCursor]);
 const target=route.stageId&&read.page?provenPerformanceTarget({kind:route.kind,seriesCode:choice.code,seasonId:route.seasonId,stageId:route.stageId,page:1},choice,read.page):null;
 return <><section className="usd-perf-select-block" aria-label="Выбор опубликованного этапа">
  {read.loading&&!read.page?<PageSkeleton layout="form" compact label="Загружаем опубликованные этапы"/>:read.failure?<ErrorBox kind={read.failure} retry={read.retry}>Не удалось подтвердить опубликованные этапы из календаря.</ErrorBox>:read.page?<><SelectField label="Этап" value={selected?.id??''} onChange={id=>go(publicPerformanceHref(route.kind,choice.code,route.seasonId,id||null))}><option value="">Выберите опубликованный этап</option>{read.page.items.map(row=><option key={row.id} value={row.id}>{row.stageNumber} · {row.name}{row.city?' · '+row.city:''}</option>)}</SelectField>
   {read.page.nextCursor&&<button type="button" className="u-btn u-quiet usd-perf-more" onClick={read.more} disabled={read.loading}>{read.loading?'Ищем этапы…':'Показать ещё этапы'}</button>}</>:null}
  </section>
  {route.stageId&&!selected&&!read.loading&&!read.failure&&read.page&&<EmptyState title="Этап не подтверждён календарём">{read.page.nextCursor?'Можно загрузить следующую страницу этапов или выбрать опубликованный этап из списка.':'Этап недоступен. Результаты другой страны или этапа не подставляются.'}</EmptyState>}
  {!route.stageId&&read.page&&!read.failure&&<EmptyState title="Выберите этап">Витрина откроется только после подтверждения выбранного опубликованного этапа календарём.</EmptyState>}
  {target&&selected&&read.page&&!read.failure&&<PerformancePane key={[target.kind,target.seriesCode,target.seasonId,target.stageId].join(':')} initial={target} stage={selected} season={read.page.season}/>}
 </>;
}
function SeasonChoice({route,choice,go}:{route:ReadyRoute;choice:CalendarChoice;go:(path:string)=>void}){
 const load=useCallback(async(cursor:string|null,signal:AbortSignal)=>parseCalendarSeasons(await readJson(calendarPagePath('seasons',choice.code,null,cursor),signal),choice),[choice]);
 const read=useCalendarList(load,mergeSeasons);
 const selected=read.page?.items.some(row=>row.id===route.seasonId);
 return <><section className="usd-perf-select-block" aria-label="Выбор сезона">
  {read.loading&&!read.page?<PageSkeleton layout="form" compact label="Загружаем сезоны"/>:read.failure?<ErrorBox kind={read.failure} retry={read.retry}>Не удалось загрузить сезоны выбранной серии.</ErrorBox>:read.page?<><SelectField label="Сезон" value={route.seasonId??''} onChange={id=>go(publicPerformanceHref(route.kind,choice.code,id||null))}><option value="">Выберите сезон</option>{read.page.items.map(row=><option key={row.id} value={row.id}>{row.year} · {row.name}{row.status==='ARCHIVED'?' (архив)':''}</option>)}{route.seasonId&&!selected&&<option value={route.seasonId}>Сезон по ссылке · проверяется</option>}</SelectField>
   {read.page.nextCursor&&<button type="button" className="u-btn u-quiet usd-perf-more" onClick={read.more} disabled={read.loading}>{read.loading?'Загружаем сезоны…':'Показать ещё сезоны'}</button>}</>:null}
 </section>
 {route.seasonId&&read.page&&read.page.items.length>0&&!read.failure&&<StageChoice key={choice.code+':'+route.seasonId} route={{...route,seasonId:route.seasonId}} choice={choice} go={go}/>}
 {read.page&&!read.failure&&(!route.seasonId||!read.page.items.length)&&<EmptyState title={read.page.items.length?'Выберите сезон':'Нет опубликованных сезонов'}>Витрина использует опубликованные сезоны и этапы только выбранной серии.</EmptyState>}
 </>;
}
export default function PublicPerformanceV1({route,go}:{path:string;route:ReadyRoute;go:(path:string)=>void;user?:User|null}){
 const catalogLoad=useCallback(async(signal:AbortSignal)=>parseCalendarCatalog(await readJson(calendarApiRoot+'/catalog',signal)),[]);
 const catalog=useSingleRead('regional-performance-catalog',catalogLoad);
 const choices=(catalog.data??[]).filter(row=>row.code!=='RU');
 const choice=choices.find(row=>row.code===route.seriesCode);
 return <PremiumProvider go={go}><div className="usd usd-live usd-perf-shell"><header className="usd-perf-top"><div className="u-container usd-perf-top-inner"><div className="usd-perf-brand"><img src="/usd/usd-emblem-192.webp" alt="USD" width={58} height={52}/><span>СПОРТИВНЫЕ ДАННЫЕ</span></div><Link className="u-btn u-quiet" to={publicCalendarHref(choice?.code??null,choice?route.seasonId:null)}><ArrowLeft size={16} aria-hidden/>К календарю по сериям</Link></div></header>
 <main id="public-content" className="u-container usd-perf-main" tabIndex={-1}>
  <header className="usd-perf-hero"><div><Eyebrow>USD · Национальные и международные серии</Eyebrow><h1>{route.kind==='RESULTS'?'Результаты этапов':'Рекорды этапов'}</h1><p>Выберите серию, сезон и опубликованный этап, чтобы открыть его доступную витрину.</p></div><div className="usd-perf-hero-symbol" aria-hidden>{route.kind==='RESULTS'?<BarChart3 size={56} strokeWidth={1.2}/>:<Trophy size={56} strokeWidth={1.2}/>}</div></header>
  <section className="usd-perf-control" aria-label="Выбор спортивной серии"><div className="usd-perf-control-heading"><Globe2 size={22} aria-hidden/><div><h2>Спортивная серия</h2><p>Календарь подтверждает выбранную страну и этап.</p></div></div>
   {catalog.loading?<PageSkeleton layout="form" compact label="Загружаем спортивные серии"/>:catalog.failure?<ErrorBox kind={catalog.failure} retry={catalog.retry}>Не удалось загрузить справочник опубликованного календаря.</ErrorBox>:choices.length?<SelectField label="Страна или международная серия" value={choice?.code??''} onChange={value=>go(publicPerformanceHref(route.kind,value||null))}><option value="">Выберите спортивную серию</option>{choices.map(row=><option key={row.code} value={row.code}>{row.label} · {row.countryCode??'Международная'}</option>)}</SelectField>:<EmptyState title="Витрина по сериям пока недоступна">Нет доступных иностранных или международных серий в опубликованном календаре.</EmptyState>}
  </section>
  {catalog.data&&route.seriesCode&&!choice&&<EmptyState title="Спортивная серия недоступна">Выберите доступную серию. Данные другой страны не подставляются.</EmptyState>}
  {catalog.data&&choices.length>0&&!route.seriesCode&&<EmptyState title="Выберите спортивную серию">В этой витрине нет автоматической подстановки страны или зачёта.</EmptyState>}
  {choice&&<SeasonChoice key={choice.code} route={route} choice={choice} go={go}/>}
  <footer className="usd-perf-foot"><CalendarDays size={16} aria-hidden/>Отдельная витрина опубликованных записей. Не предназначена для регистрации, судейства или расчёта зачёта.</footer>
 </main></div></PremiumProvider>;
}
