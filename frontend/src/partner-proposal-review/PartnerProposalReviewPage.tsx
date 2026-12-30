import {useEffect,useRef,useState,type ComponentType} from 'react';
import {flushSync} from 'react-dom';
import {CalendarDays,ClipboardCheck,MapPin,RefreshCw} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {seasonSeriesOptions,parseScopedSeasonCatalog,type SeasonSeriesOption,type ScopedSeason} from '../admin/season-year-readiness';
import {command,confirms,detailPath,parseDetail,parseQueue,parseWrite,queuePath,reconciliationOutcome,type Command,type Decision,type Detail,type Item,type Queue,type Scope,type Status} from './review-model';
import './review.css';
const labels={PENDING:'На рассмотрении',APPROVED_DRAFT:'Создан черновик этапа',REJECTED:'Отклонено',ALL:'Все'} as const;
const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
const fmt=(x:string)=>dateFormat.format(new Date(x+'T00:00:00Z'));
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const failure=(e:unknown)=>statusOf(e)===409?'HOLD: изменились данные, полномочия или ограничение базы. Решение не подтверждено; повторной записи не было.':statusOf(e)===503?'HOLD: выпуск или создание черновиков отключено. Решение не подтверждено.':statusOf(e)===401||statusOf(e)===403?'Доступ не подтверждён. Войдите заново.':'Ответ не подтверждён. Повторной записи не было.';
const noAuth=(e:unknown)=>[401,403].includes(statusOf(e)??0);
const sample='00000000-0000-4000-8000-000000000001';
function catalogOptions(x:unknown){if(!x||typeof x!=='object')return [];const v=x as Record<string,unknown>;return v.version===1&&v.capability==='DRAFT_ADMIN_ONLY'?seasonSeriesOptions(v.countries,v.internationalSeries).filter(s=>s.kind==='NATIONAL'&&s.countryCode!=='RU'&&s.countryCode!==null&&s.code!=='RU'&&s.code!=='INT'):[]}
export default function PartnerProposalReviewPage({PageFrame}:{PageFrame:ComponentType<any>}){
 const [options,setOptions]=useState<SeasonSeriesOption[]>([]),[series,setSeries]=useState(''),[seasons,setSeasons]=useState<ScopedSeason[]>([]),[seasonId,setSeasonId]=useState(''),[seasonPage,setSeasonPage]=useState(1),[seasonPages,setSeasonPages]=useState(0),[filter,setFilter]=useState<Status>('PENDING'),[queue,setQueue]=useState<Queue|null>(null),[cursor,setCursor]=useState<string|null>(null),[detail,setDetail]=useState<Detail|null>(null),[decision,setDecision]=useState<Decision|' '>(' '),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[epoch,setEpoch]=useState(0),[denied,setDenied]=useState(false);
 const [unresolved,setUnresolved]=useState<{proposalId:string;body:Command;postConfirmed:boolean;filter:Status;cursor:string|null}|null>(null);
 const detailRegion=useRef<HTMLElement>(null),reconcileRegion=useRef<HTMLElement>(null);
 const live=useRef(false),serial=useRef(0),locked=useRef(false),lost=useRef(false);
 const option=options.find(x=>x.code===series),season=seasons.find(x=>x.id===seasonId);
 const scope:Scope|null=option?.countryCode&&season?{countryCode:option.countryCode,seriesCode:option.code,seasonId:season.id}:null;
 const scopeKey=scope?JSON.stringify(scope):'';
 const current=(n:number)=>live.current&&!lost.current&&serial.current===n;
 const resetDetail=()=>{setDetail(null);setDecision(' ');setReason('');setConfirm(false)};
 const clear=()=>{serial.current++;setQueue(null);setCursor(null);resetDetail();setSeasons([]);setSeasonPages(0);setSeasonId('');setOptions([]);setSeries('');setSeasonPage(1);setError('');setNotice('');setLoading(false)};
 function deny(){lost.current=true;clear();setUnresolved(null);setDenied(true)}
 useEffect(()=>{
  live.current=true;lost.current=false;
  const h=()=>{if(document.visibilityState==='hidden')flushSync(clear);else setEpoch(n=>n+1)};
  const hide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(clear)};
  const show=(e:PageTransitionEvent)=>{if(e.persisted){flushSync(clear);setEpoch(n=>n+1)}};
  const expiry=()=>flushSync(deny);
  document.addEventListener('visibilitychange',h);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('usd:session-expired',expiry);
  return()=>{live.current=false;serial.current++;document.removeEventListener('visibilitychange',h);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('usd:session-expired',expiry)};
 },[]);
 useEffect(()=>{if(denied||document.visibilityState==='hidden'||locked.current)return;const n=++serial.current;setLoading(true);void apiGet<unknown>('/competition-contexts/admin/catalog').then(raw=>{if(current(n))setOptions(catalogOptions(raw))}).catch(e=>{if(current(n)){if(noAuth(e))deny();else setError('Не удалось получить страны и серии')}}).finally(()=>{if(current(n))setLoading(false)})},[epoch,denied]);
 useEffect(()=>{if(!option||denied||locked.current)return;const n=++serial.current;setSeasons([]);setSeasonPages(0);setLoading(true);void apiGet<unknown>('/competition-contexts/admin/seasons/catalog?'+new URLSearchParams({seriesCode:option.code,page:String(seasonPage)})).then(raw=>{if(!current(n))return;const p=parseScopedSeasonCatalog(raw,option,seasonPage);if(!p)throw Error('Invalid seasons');setSeasons(p.items);setSeasonPages(p.pages)}).catch(e=>{if(current(n)){if(noAuth(e))deny();else setError('Не удалось подтвердить сезоны выбранной серии')}}).finally(()=>{if(current(n))setLoading(false)})},[option?.code,seasonPage,denied]);
 function load(s:Scope,f:Status,c:string|null=null){const n=++serial.current;resetDetail();setQueue(null);setLoading(true);setError('');void apiGet<unknown>(queuePath(s,f,c)).then(raw=>{if(!current(n))return;const p=parseQueue(raw,s,f);if(!p)throw Error('Invalid queue');setQueue(p)}).catch(e=>{if(current(n)){if(noAuth(e))deny();else setError(failure(e))}}).finally(()=>{if(current(n))setLoading(false)})}
 useEffect(()=>{if(scope&&!denied&&!locked.current)load(scope,filter,cursor)},[scopeKey,filter,cursor,denied]);
 async function open(p:Item){if(!scope||loading||busy||locked.current||unresolved)return;const n=++serial.current;resetDetail();setLoading(true);setNotice('');setError('');try{const next=parseDetail(await apiGet<unknown>(detailPath(p.id)),scope,p.id);if(!next)throw Error('Invalid detail');if(current(n)){setDetail(next);setQueue(q=>q?{...q,items:q.items.map(i=>i.id===next.id?next:i).filter(i=>filter==='ALL'||(i.review?.decision??'PENDING')===filter)}:null)}}catch(e){if(current(n)){if(noAuth(e))deny();else setError(failure(e))}}finally{if(current(n))setLoading(false)}}
 useEffect(()=>{if(unresolved&&!busy){reconcileRegion.current?.focus({preventScroll:true});reconcileRegion.current?.scrollIntoView({block:'start',behavior:'auto'})}else if(detail&&!loading&&!busy){detailRegion.current?.focus({preventScroll:true});detailRegion.current?.scrollIntoView({block:'start',behavior:'auto'})}},[detail?.id,loading,busy,!!unresolved]);
 const preview=detail&&decision!==' '?command(detail,decision,reason,sample):null;
 async function save(){
  if(!scope||!detail||!preview||!confirm||busy||locked.current||unresolved||!queue?.reviewEnabled||decision===' ')return;
  const prior=detail,s=scope;let body;try{body=command(prior,decision,reason,crypto.randomUUID())}catch{setError('Не удалось создать идентификатор операции');return}if(!body)return;
  locked.current=true;setBusy(true);setError('');setNotice('');resetDetail();setQueue(null);setUnresolved({proposalId:prior.id,body,postConfirmed:false,filter,cursor});const n=++serial.current;
  let writeError:unknown=null,postConfirmed=false;
  try{postConfirmed=!!parseWrite(await apiPostOnce<unknown>(detailPath(prior.id)+'/review',body),body)}catch(e){writeError=e}
  if(live.current&&!lost.current)setUnresolved(old=>old?.body.operationId===body.operationId?{...old,postConfirmed}:old);
  try{
   if(noAuth(writeError)){if(current(n))deny();return}
   const updated=parseDetail(await apiGet<unknown>(detailPath(prior.id)),s,prior.id);
   if(!current(n))return;
   if(!updated)throw Error('Invalid readback');
   setDetail(updated);
   if(confirms(updated.review,body)){setUnresolved(null);setNotice(updated.review!.decision==='APPROVED_DRAFT'?'Решение сверено с журналом. Создан неопубликованный черновик этапа №'+updated.review!.stageNumber+'. При создании регистрация была закрыта.':'Отклонение сверено с журналом.');}
   else setError(postConfirmed?'Ответ был получен, но журнал не подтвердил операцию. Не повторяйте её автоматически.':failure(writeError));
   try{const q=parseQueue(await apiGet<unknown>(queuePath(s,filter,cursor)),s,filter);
    if(current(n)&&q)setQueue(q);else if(current(n))setError('Список не подтверждён. Обновите очередь.')}catch(e){if(current(n)){if(noAuth(e))deny();else setError('Не удалось обновить очередь. Решение проверено отдельно.')}}
  }catch(e){if(current(n)){if(noAuth(e))deny();else setError(failure(writeError??e))}}
  finally{locked.current=false;if(live.current){setBusy(false);if(!current(n)&&!lost.current&&document.visibilityState!=='hidden')setEpoch(v=>v+1)}}
 }
 async function reconcile(){
  if(!unresolved||busy||loading||locked.current)return;
  const op=unresolved,s:Scope={countryCode:op.body.expectedCountryCode,seriesCode:op.body.expectedSeriesCode,seasonId:op.body.expectedSeasonId},n=++serial.current;
  const visibleScope=scope?.countryCode===s.countryCode&&scope.seriesCode===s.seriesCode&&scope.seasonId===s.seasonId;locked.current=true;setBusy(true);setError('');setNotice('');resetDetail();setQueue(null);
  try{
   const fresh=parseDetail(await apiGet<unknown>(detailPath(op.proposalId)),s,op.proposalId);
   if(!current(n))return;
   const q=parseQueue(await apiGet<unknown>(queuePath(s,op.filter,op.cursor)),s,op.filter);
   if(!current(n))return;
   const outcome=reconciliationOutcome(fresh,q,op.body,op.postConfirmed);
   if(visibleScope){setDetail(fresh);setQueue(q)}
   if(outcome==='HOLD'){setError('HOLD: журнал и очередь не подтвердили текущее состояние. Новая запись заблокирована.');return}
   setUnresolved(null);
   if(outcome==='CONFIRMED')setNotice(fresh!.review!.decision==='APPROVED_DRAFT'?'Решение сверено с журналом. Создан неопубликованный черновик этапа №'+fresh!.review!.stageNumber+'.':'Отклонение сверено с журналом.');
   else if(outcome==='OTHER_TERMINAL')setNotice('Другим решением заявка уже рассмотрена. Новая запись недоступна.');
   else setNotice('Очередь и деталь повторно сверены. Заявка остаётся на рассмотрении. При необходимости выберите решение заново.');
  }catch(e){if(current(n)){if(noAuth(e))deny();else setError('HOLD: повторная сверка не завершилась. Новая запись заблокирована.')}}
  finally{locked.current=false;if(live.current){setBusy(false);if(!current(n)&&!lost.current&&document.visibilityState!=='hidden')setEpoch(v=>v+1)}}
 }
 function chooseSeries(v:string){serial.current++;resetDetail();setQueue(null);setCursor(null);setSeasonId('');setSeasonPage(1);setSeries(v);setError('');setNotice('')}
 return <PageFrame title="Предложения партнёров" subtitle="Центральное рассмотрение национальных мероприятий">
 <div className="proposal-review">
 <section className="panel proposal-review-intro"><div><span className="eyebrow"><ClipboardCheck size={16}/> ЦЕНТРАЛЬНОЕ РАССМОТРЕНИЕ</span><h2>Очередь предложений</h2><p>Проверяйте заявки по стране и сезону. Одобрение создаёт только черновик этапа. Публикация, регистрация и финансовые операции недоступны.</p></div><button type="button" className="secondary-button compact" disabled={busy||loading||denied||!!unresolved} onClick={()=>{clear();setEpoch(n=>n+1)}}><RefreshCw size={15}/>Обновить контекст</button></section>
 {denied?<section className="panel" role="alert">Доступ не подтверждён. Войдите заново.</section>:<>
 <section className="panel proposal-review-filters">
 <label>Национальная серия<select disabled={busy||loading||!!unresolved} value={series} onChange={e=>chooseSeries(e.target.value)}><option value="">Выберите страну и серию</option>{options.map(o=><option key={o.code} value={o.code}>{o.name}</option>)}</select></label>
 <label>Сезон<select disabled={!option||busy||loading||!!unresolved} value={seasonId} onChange={e=>{resetDetail();setQueue(null);setCursor(null);setSeasonId(e.target.value);setNotice('')}}><option value="">Выберите сезон</option>{seasons.map(s=><option key={s.id} value={s.id}>{s.year} · {s.name}</option>)}</select></label>
 <label>Решение<select disabled={!scope||busy||loading||!!unresolved} value={filter} onChange={e=>{resetDetail();setQueue(null);setCursor(null);setFilter(e.target.value as Status);setNotice('')}}>{Object.entries(labels).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
 {seasonPages>1&&<div className="proposal-review-actions"><button className="secondary-button compact" disabled={busy||loading||!!unresolved||seasonPage<=1} onClick={()=>{setSeasonId('');setQueue(null);resetDetail();setCursor(null);setSeasonPage(n=>n-1)}}>Назад</button><span>Сезоны: {seasonPage}/{seasonPages}</span><button className="secondary-button compact" disabled={busy||loading||!!unresolved||seasonPage>=seasonPages} onClick={()=>{setSeasonId('');setQueue(null);resetDetail();setCursor(null);setSeasonPage(n=>n+1)}}>Далее</button></div>}
 </section>
 {unresolved&&!busy&&<section ref={reconcileRegion} tabIndex={-1} className="panel" aria-label="Сверка решения"><h2>Решение не подтверждено</h2><p>Перед новой записью требуется отдельная сверка с журналом и очередью. Повторного POST не будет.</p><button className="secondary-button" type="button" disabled={loading} onClick={()=>void reconcile()}><RefreshCw size={15}/>Сверить решение с журналом</button></section>}
 {error&&<p className="proposal-review-hold" role="alert">{error}</p>}{notice&&<p className="proposal-review-notice" role="status">{notice}</p>}
 {loading||busy?<div className="panel" role="status">{busy?'Проверяем решение и журнал…':'Сверяем данные с сервером…'}</div>:null}
 {scope&&!loading&&!busy&&<section className="panel proposal-review-queue"><div className="proposal-review-heading"><div><h2>{labels[filter]}</h2><p>{option?.name} · {season?.year}</p></div><button type="button" className="secondary-button compact" disabled={!!unresolved} onClick={()=>load(scope,filter,cursor)}><RefreshCw size={15}/>Обновить</button></div>
 {queue&&!queue.reviewEnabled&&<p className="proposal-review-hold" role="status">HOLD: рассмотрение отключено. Доступен только просмотр.</p>}
 {queue?.items.map(p=><button type="button" className="proposal-review-row" key={p.id} disabled={!!unresolved} onClick={()=>void open(p)} aria-expanded={detail?.id===p.id}><div><strong>{p.name}</strong><span><CalendarDays size={14}/>{fmt(p.calendarDate)} · <MapPin size={14}/>{p.city??'Город не указан'}</span></div><span className="badge">{labels[p.review?.decision??'PENDING']}</span></button>)}
 {queue?.items.length===0&&<p>Предложений с этим статусом нет.</p>}
 {queue&&<div className="proposal-review-actions">{cursor&&<button className="secondary-button compact" disabled={!!unresolved} onClick={()=>setCursor(null)}>В начало</button>}{queue.nextCursor&&<button className="secondary-button compact" disabled={!!unresolved} onClick={()=>setCursor(queue.nextCursor)}>Следующие 50</button>}</div>}
 </section>}
 {detail&&!busy&&!loading&&<section ref={detailRegion} tabIndex={-1} className="panel proposal-review-detail" aria-label="Рассмотрение предложения"><div className="proposal-review-heading"><div><h2>{detail.name}</h2><p>{fmt(detail.calendarDate)} · {detail.city??'Город не указан'}</p></div><button className="secondary-button compact" disabled={!!unresolved} onClick={resetDetail}>Закрыть</button></div><p>Отправитель: <code>{detail.ownerId}</code> · Версия {detail.generation}</p>
 {detail.review?<div className="proposal-review-notice"><strong>{labels[detail.review.decision]}{detail.review.stageNumber!==null?' №'+detail.review.stageNumber:''}</strong><p>{detail.review.reason??'Причина не указана'}</p><small>Зафиксировано {new Date(detail.review.createdAt).toLocaleString('ru-RU')}</small></div>:<>
 <p className="proposal-review-hold">Проверка полномочий, ограничений базы и уникальности этапа выполняется сервером при операции. Даже при включённом выпуске сервер может отклонить создание черновика.</p>
 {!unresolved&&detail.reviewEnabled&&queue?.reviewEnabled?<><fieldset><legend>Решение</legend><label><input type="radio" name="review-decision" checked={decision==='APPROVED_DRAFT'} onChange={()=>{setDecision('APPROVED_DRAFT');setConfirm(false)}}/>Одобрить в неопубликованный черновик</label><label><input type="radio" name="review-decision" checked={decision==='REJECTED'} onChange={()=>{setDecision('REJECTED');setConfirm(false)}}/>Отклонить</label></fieldset><label>Основание {decision==='REJECTED'?'(обязательно)':'(необязательно)'}<small>Одна строка, до 1000 символов.</small><textarea maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false)}}/></label><label className="proposal-review-confirm"><input type="checkbox" checked={confirm} disabled={!preview} onChange={e=>setConfirm(e.target.checked)}/>Подтверждаю окончательное решение. Публикации и регистрации не будет.</label><button className="primary-button" disabled={!preview||!confirm} onClick={()=>void save()}>Подтвердить решение</button></>:<p role="status">HOLD: решение недоступно.</p>}</>}
 </section>}
 </>}
 </div></PageFrame>;
}
