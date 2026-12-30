import {useEffect,useRef,useState,type ComponentType} from 'react';
import {flushSync} from 'react-dom';
import {CalendarDays,ClipboardCheck,Eye,RefreshCw,ShieldAlert} from 'lucide-react';
import {apiGet} from '../api';
import {seasonSeriesOptions,parseScopedSeasonCatalog,parseScopedStageCatalog,type SeasonSeriesOption,type ScopedSeason,type ScopedStage} from '../admin/season-year-readiness';
import {blockerLabels,detailPath,parseDetail,parseQueue,queuePath,valueLabel,type Queue,type Row,type Scope} from './review-model';
import './review.css';
const statusLabels={DRAFT:'Черновик',ACTIVE:'Активен',ARCHIVED:'Архив',PUBLISHED:'Опубликован',COMPLETED:'Завершён',CANCELLED:'Отменён'} as const;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const authError=(e:unknown)=>[401,403].includes((e as {status?:number}|null)?.status??0);
const errorText=(e:unknown)=>{const s=(e as {status?:number}|null)?.status;return s===503?'Просмотр закрыт или временно недоступен.':s===404?'Точный этап или запись недоступны.':s===409?'Данные изменились во время сверки. Обновите список.':'Не удалось подтвердить журнал. Данные не отображаются.'};
const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
const stamp=(s:string)=>dateFormat.format(new Date(s))+' UTC';
function optionsFrom(raw:unknown){if(!object(raw)||raw.version!==1||raw.capability!=='DRAFT_ADMIN_ONLY'||!Array.isArray(raw.countries))return null;return seasonSeriesOptions(raw.countries,[]).filter(s=>s.kind==='NATIONAL'&&s.countryCode!==null&&s.countryCode!=='RU'&&s.code!=='RU'&&s.code!=='INT')}
export default function MeasurementReviewPage({PageFrame}:{PageFrame:ComponentType<any>}){
 const [options,setOptions]=useState<SeasonSeriesOption[]>([]),[series,setSeries]=useState(''),[seasons,setSeasons]=useState<ScopedSeason[]>([]),[seasonId,setSeasonId]=useState(''),[seasonPage,setSeasonPage]=useState(1),[seasonPages,setSeasonPages]=useState(0),[stages,setStages]=useState<ScopedStage[]>([]),[stageId,setStageId]=useState(''),[stagePage,setStagePage]=useState(1),[stagePages,setStagePages]=useState(0);
 const [queue,setQueue]=useState<Queue|null>(null),[cursor,setCursor]=useState<string|null>(null),[detail,setDetail]=useState<Row|null>(null),[loading,setLoading]=useState<'catalog'|'seasons'|'stages'|'queue'|'detail'|null>('catalog'),[error,setError]=useState(''),[denied,setDenied]=useState(false),[epoch,setEpoch]=useState(0),[visible,setVisible]=useState(document.visibilityState!=='hidden');
 const serial=useRef(0),mounted=useRef(false),lost=useRef(false),detailRegion=useRef<HTMLElement>(null);
 const option=options.find(o=>o.code===series),season=seasons.find(s=>s.id===seasonId),stage=stages.find(s=>s.id===stageId);
 const scope:Scope|null=option?.countryCode&&season&&stage&&stage.hostCountryCode===option.countryCode&&stage.seasonId===season.id&&stage.seriesCode===option.code?{countryCode:option.countryCode,seriesCode:option.code,stageId:stage.id}:null;
 const scopeKey=scope?JSON.stringify(scope):'';
 const current=(n:number)=>mounted.current&&!lost.current&&serial.current===n;
 const clearRows=()=>{serial.current++;setQueue(null);setDetail(null);setCursor(null);setError('');setLoading(null)};
 const clearContext=()=>{clearRows();setOptions([]);setSeries('');setSeasons([]);setSeasonId('');setSeasonPage(1);setSeasonPages(0);setStages([]);setStageId('');setStagePage(1);setStagePages(0)};
 function deny(){lost.current=true;clearContext();setDenied(true)}
 useEffect(()=>{
  mounted.current=true;lost.current=false;
  const hide=()=>{clearContext();setVisible(false)};
  const show=()=>{setVisible(true);setEpoch(n=>n+1)};
  const v=()=>document.visibilityState==='hidden'?flushSync(hide):show();
  const h=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(hide)};
  const p=(e:PageTransitionEvent)=>{if(e.persisted)show()};
  const expiry=()=>flushSync(deny);
  document.addEventListener('visibilitychange',v);window.addEventListener('pagehide',h);window.addEventListener('pageshow',p);window.addEventListener('usd:session-expired',expiry);
  return()=>{mounted.current=false;serial.current++;document.removeEventListener('visibilitychange',v);window.removeEventListener('pagehide',h);window.removeEventListener('pageshow',p);window.removeEventListener('usd:session-expired',expiry)};
 },[]);
 useEffect(()=>{if(!visible||denied)return;const n=++serial.current;setLoading('catalog');setError('');void apiGet<unknown>('/competition-contexts/admin/catalog').then(raw=>{if(!current(n))return;const o=optionsFrom(raw);if(!o)throw Error('Invalid country catalog');setOptions(o)}).catch(e=>{if(current(n)){if(authError(e))deny();else setError('Не удалось подтвердить страны и серии.')}}).finally(()=>{if(current(n))setLoading(null)})},[epoch,visible,denied]);
 useEffect(()=>{if(!visible||denied||!option)return;const n=++serial.current;setLoading('seasons');setSeasons([]);setError('');void apiGet<unknown>('/competition-contexts/admin/seasons/catalog?'+new URLSearchParams({seriesCode:option.code,page:String(seasonPage)})).then(raw=>{if(!current(n))return;const p=parseScopedSeasonCatalog(raw,option,seasonPage);if(!p)throw Error('Invalid season catalog');setSeasons(p.items);setSeasonPages(p.pages)}).catch(e=>{if(current(n)){if(authError(e))deny();else setError('Не удалось подтвердить сезоны.')}}).finally(()=>{if(current(n))setLoading(null)})},[option?.code,seasonPage,visible,denied]);
 useEffect(()=>{if(!visible||denied||!option||!season)return;const n=++serial.current;setLoading('stages');setStages([]);setError('');void apiGet<unknown>('/competition-contexts/admin/stages/catalog?'+new URLSearchParams({seriesCode:option.code,seasonId:season.id,page:String(stagePage)})).then(raw=>{if(!current(n))return;const p=parseScopedStageCatalog(raw,option,season,stagePage);if(!p)throw Error('Invalid stage catalog');setStages(p.items.filter(row=>row.hostCountryCode===option.countryCode));setStagePages(p.pages)}).catch(e=>{if(current(n)){if(authError(e))deny();else setError('Не удалось подтвердить этапы.')}}).finally(()=>{if(current(n))setLoading(null)})},[option?.code,season?.id,stagePage,visible,denied]);
 function load(s:Scope,c:string|null){const n=++serial.current;setQueue(null);setDetail(null);setLoading('queue');setError('');void apiGet<unknown>(queuePath(s,c)).then(raw=>{if(!current(n))return;const p=parseQueue(raw,s);if(!p||c!==null&&p.nextCursor===c)throw Error('Invalid review queue');setQueue(p)}).catch(e=>{if(current(n)){if(authError(e))deny();else setError(errorText(e))}}).finally(()=>{if(current(n))setLoading(null)})}
 useEffect(()=>{if(scope&&visible&&!denied)load(scope,cursor)},[scopeKey,cursor,visible,denied]);
 function changeSeries(v:string){clearRows();setSeries(v);setSeasons([]);setSeasonId('');setSeasonPage(1);setSeasonPages(0);setStages([]);setStageId('');setStagePage(1);setStagePages(0)}
 function changeSeason(v:string){clearRows();setSeasonId(v);setStages([]);setStageId('');setStagePage(1);setStagePages(0)}
 function changeStage(v:string){clearRows();setStageId(v)}
 function pageSeason(delta:number){changeSeason('');setSeasonPage(n=>n+delta)}
 function pageStage(delta:number){clearRows();setStageId('');setStagePage(n=>n+delta)}
 function pageQueue(next:string|null){setDetail(null);setQueue(null);setCursor(next)}
 async function open(row:Row){if(!scope||loading||!queue)return;const n=++serial.current,s=scope;setDetail(null);setLoading('detail');setError('');
  try{const parsed=parseDetail(await apiGet<unknown>(detailPath(s,row.operationId)),s,row);if(!current(n))return;if(!parsed)throw Error('Invalid detail');setQueue(q=>q?{...q,items:q.items.map(item=>item.operationId===row.operationId?parsed:item)}:null);setDetail(parsed)}
  catch(e){if(current(n)){setQueue(null);setDetail(null);if(authError(e))deny();else setError(errorText(e))}}
  finally{if(current(n))setLoading(null)}
 }
 useEffect(()=>{if(detail&&!loading){detailRegion.current?.focus({preventScroll:true});detailRegion.current?.scrollIntoView({block:'start',behavior:'auto'})}},[detail?.operationId,loading]);
 return <PageFrame title="Черновые замеры" subtitle="Закрытая проверка квитанций региональных судей">
 <div className="measurement-review">
 <section className="panel mr-intro"><div><span className="eyebrow"><ClipboardCheck size={16}/> ЦЕНТРАЛЬНЫЙ ПРОСМОТР</span><h2>Проверка замеров</h2><p>Просматривайте отложенные измерения по точному этапу. При недостаточных доказательствах значения скрываются. Это не официальный протокол соревнований.</p></div><button className="secondary-button compact" type="button" disabled={denied} onClick={()=>{clearContext();setEpoch(n=>n+1)}}><RefreshCw size={15}/>Обновить контекст</button></section>
 <div className="mr-hold mr-permanent" role="status"><ShieldAlert size={20}/><div><strong>Официальный результат недоступен</strong><p>Даже подтверждённая квитанция остаётся черновой. Принятие, отклонение, редактирование, расчёт мест, публикация и оплата отключены.</p></div></div>
 {denied?<section className="panel" role="alert">Доступ не подтверждён. Войдите заново.</section>:<>
 <section className="panel mr-context"><h3><CalendarDays size={18}/>Контекст этапа</h3><div className="mr-selects">
 <label>Национальная серия<select value={series} disabled={loading==='catalog'} onChange={e=>changeSeries(e.target.value)}><option value="">Выберите страну и серию</option>{options.map(o=><option key={o.code} value={o.code}>{o.name}</option>)}</select></label>
 <label>Сезон<select value={seasonId} disabled={!option||loading==='seasons'} onChange={e=>changeSeason(e.target.value)}><option value="">Выберите сезон</option>{seasons.map(s=><option key={s.id} value={s.id}>{s.year} · {s.name} ({statusLabels[s.status]})</option>)}</select></label>
 <label>Этап<select value={stageId} disabled={!season||loading==='stages'} onChange={e=>changeStage(e.target.value)}><option value="">Выберите этап</option>{stages.map(s=><option key={s.id} value={s.id}>№{s.stageNumber} · {s.name} ({statusLabels[s.status]})</option>)}</select></label></div>
 {seasonPages>1&&<div className="mr-actions"><button className="secondary-button compact" disabled={seasonPage<=1||loading!==null} onClick={()=>pageSeason(-1)}>Назад</button><span>Сезоны {seasonPage}/{seasonPages}</span><button className="secondary-button compact" disabled={seasonPage>=seasonPages||loading!==null} onClick={()=>pageSeason(1)}>Далее</button></div>}
 {stagePages>1&&<div className="mr-actions"><button className="secondary-button compact" disabled={stagePage<=1||loading!==null} onClick={()=>pageStage(-1)}>Назад</button><span>Этапы {stagePage}/{stagePages}</span><button className="secondary-button compact" disabled={stagePage>=stagePages||loading!==null} onClick={()=>pageStage(1)}>Далее</button></div>}
 {!loading&&!options.length&&<p>Нет доступных национальных серий за пределами России.</p>}{season&&!loading&&!stages.length&&<p>В выбранной странице нет этапов с подтверждённой страной проведения.</p>}
 </section>
 {error&&<p className="mr-hold" role="alert">{error}</p>}
 {loading&&<section className="panel" role="status">{loading==='detail'?'Повторная сверка квитанции…':'Сверяем данные с сервером…'}</section>}
 {scope&&!loading&&<section className="panel mr-queue" aria-label="Очередь черновых замеров"><div className="mr-heading"><div><h3>Отложенные замеры</h3><p>{option?.name} · {season?.year} · {stage?.name}</p></div><button className="secondary-button compact" type="button" onClick={()=>load(scope,cursor)}><RefreshCw size={15}/>Обновить</button></div>
 {queue?.items.map(r=><button type="button" className={'mr-row '+(detail?.operationId===r.operationId?'mr-selected':'')} key={r.operationId} onClick={()=>void open(r)} aria-expanded={detail?.operationId===r.operationId}>
 <div className="mr-row-copy"><strong>{r.evidenceStatus==='HOLD'?'Замер скрыт до проверки':r.className}</strong><span>{stamp(r.createdAt)}{r.evidenceStatus==='HOLD'?' · Требуется проверка':' · Наклейка №'+r.stickerNumber}</span></div>
 <div className="mr-row-value">{r.evidenceStatus==='HOLD'?<span className="mr-pill mr-pill-hold">На проверке</span>:<><strong>{valueLabel(r)}</strong><small>Черновой</small></>}<Eye size={16} aria-hidden="true"/></div></button>)}
 {queue?.items.length===0&&<div className="mr-empty">Черновых замеров в этом контексте пока нет.</div>}
 {queue&&<div className="mr-actions">{cursor&&<button className="secondary-button compact" onClick={()=>pageQueue(null)}>В начало</button>}{queue.nextCursor&&<button className="secondary-button compact" onClick={()=>pageQueue(queue.nextCursor)}>Следующие 50</button>}</div>}
 </section>}
 {scope&&detail&&!loading&&<section ref={detailRegion} tabIndex={-1} className="panel mr-detail" aria-label="Деталь чернового замера"><div className="mr-heading"><div><h3>{detail.evidenceStatus==='HOLD'?'Квитанция требует проверки':'Подтверждённая квитанция замера'}</h3><p>{stamp(detail.createdAt)}</p></div><button className="secondary-button compact" onClick={()=>setDetail(null)}>Закрыть</button></div>
 {detail.evidenceStatus==='HOLD'?<><p className="mr-hold">Измерение и связанные данные скрыты. Причины проверки:</p><ul className="mr-blockers">{detail.blockers.map(b=><li key={b}>{blockerLabels[b]}</li>)}</ul></>:<><div className="mr-measurement"><div><small>Черновой замер</small><strong>{valueLabel(detail)}</strong></div><div><small>Класс</small><strong>{detail.className}</strong></div><div><small>Наклейка</small><strong>№{detail.stickerNumber}</strong></div></div><p>Связи и квитанция согласованы на момент сверки. Это не официальный результат.</p></>}
 </section>}
 </>}
 </div></PageFrame>;
}
