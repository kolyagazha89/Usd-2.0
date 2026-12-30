import {lazy,Suspense,useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {CalendarDays,ClipboardCheck,ShieldAlert,RefreshCw,Search,ScanLine} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {seasonSeriesOptions,parseScopedSeasonCatalog,parseScopedStageCatalog,type SeasonSeriesOption,type ScopedSeason,type ScopedStage} from '../admin/season-year-readiness';
import {endpoint,formatMinor,input,labels,parseEvidence,lookupEndpoint,lookupInput,parseLookup,inputFromLookup,type LookupOptions,type Scope,type Evidence} from './intake-model';
import './intake.css';
const IntakeQrCamera=lazy(()=>import('./IntakeQrCamera'));
const statusLabels={DRAFT:'Черновик',ACTIVE:'Активен',ARCHIVED:'Архив',PUBLISHED:'Опубликован',COMPLETED:'Завершён',CANCELLED:'Отменён'} as const;
const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const authError=(e:unknown)=>[401,403].includes((e as {status?:number}|null)?.status??0);
const errorText=(e:unknown)=>{const s=(e as {status?:number}|null)?.status;return s===503?'HOLD: диагностический выпуск отключён на сервере.':s===404?'Цель проверки недоступна. Сверьте точные идентификаторы и выбранный этап.':s===409?'Данные изменились во время проверки. Повторите проверку на актуальном контексте.':s===400?'Не удалось подтвердить формат идентификаторов.':'Не удалось получить подтверждённый результат. Повторите проверку.'};
const lookupErrorText=(e:unknown)=>{const s=(e as {status?:number}|null)?.status;return s===409?'HOLD: документы страны не подтверждены или контекст изменился. Личные данные не отображаются.':s===404?'Участник или цель проверки недоступны. Личные данные не отображаются.':s===429?'Слишком много запросов. Повторите поиск позже.':s===503?'HOLD: поиск по USD ID недоступен на сервере.':s===400?'Не удалось подтвердить формат USD ID.':'Не удалось подтвердить сведения по USD ID. Личные данные не отображаются.'};
function optionsFrom(raw:unknown){if(!isObj(raw)||raw.version!==1||raw.capability!=='DRAFT_ADMIN_ONLY'||!Array.isArray(raw.countries))return null;const allowed=raw.countries.filter(x=>isObj(x)&&x.countryEnabled===true&&x.seriesEnabled===true);return seasonSeriesOptions(allowed,[]).filter(s=>s.kind==='NATIONAL'&&s.countryCode!==null&&s.countryCode!=='RU'&&s.code!=='RU'&&s.code!=='INT')}
export default function NationalIntakePage({PageFrame}:{PageFrame:ComponentType<any>}){
 const [options,setOptions]=useState<SeasonSeriesOption[]>([]),[series,setSeries]=useState(''),[seasons,setSeasons]=useState<ScopedSeason[]>([]),[seasonId,setSeasonId]=useState(''),[seasonPage,setSeasonPage]=useState(1),[seasonPages,setSeasonPages]=useState(0),[stages,setStages]=useState<ScopedStage[]>([]),[stageId,setStageId]=useState(''),[stagePage,setStagePage]=useState(1),[stagePages,setStagePages]=useState(0);
 const [person,setPerson]=useState(''),[car,setCar]=useState(''),[classes,setClasses]=useState(''),[result,setResult]=useState<Evidence|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState<'catalog'|'seasons'|'stages'|null>('catalog'),[error,setError]=useState(''),[denied,setDenied]=useState(false),[epoch,setEpoch]=useState(0),[visible,setVisible]=useState(document.visibilityState!=='hidden');
 const [mode,setMode]=useState<'LOOKUP'|'MANUAL'>('LOOKUP'),[token,setToken]=useState(''),[scannerOpen,setScannerOpen]=useState(false),[lookup,setLookup]=useState<LookupOptions|null>(null),[selectedCar,setSelectedCar]=useState(''),[selectedClasses,setSelectedClasses]=useState<string[]>([]),[lookupBusy,setLookupBusy]=useState(false);
 const serial=useRef(0),contextSerial=useRef(0),mounted=useRef(false),lost=useRef(false),writeLock=useRef(false);
 const option=options.find(o=>o.code===series),season=seasons.find(s=>s.id===seasonId),stage=stages.find(s=>s.id===stageId);
 const scope:Scope|null=option?.countryCode&&season&&stage&&stage.hostCountryCode===option.countryCode&&stage.seasonId===season.id&&stage.seriesCode===option.code?{countryCode:option.countryCode,seriesCode:option.code,seasonId:season.id,stageId:stage.id}:null;
 const request=mode==='LOOKUP'?inputFromLookup(scope,lookup,selectedCar,selectedClasses):input(scope,person,car,classes);
 const lookupRequest=lookupInput(scope,token,window.location.origin);
 const clearResult=()=>{serial.current++;setResult(null);setError('')};
 const clearLookup=()=>{setToken('');setScannerOpen(false);setLookup(null);setSelectedCar('');setSelectedClasses([])};
 const clearIds=()=>{clearResult();clearLookup();setPerson('');setCar('');setClasses('')};
 const clearContext=()=>{contextSerial.current++;clearIds();setOptions([]);setSeries('');setSeasons([]);setSeasonId('');setSeasonPage(1);setSeasonPages(0);setStages([]);setStageId('');setStagePage(1);setStagePages(0);setLoading(null)};
 function deny(){lost.current=true;clearContext();setDenied(true)}
 useEffect(()=>{
  mounted.current=true;lost.current=false;
  const hide=()=>{clearContext();setVisible(false)};
  const show=()=>{setVisible(true);setEpoch(n=>n+1)};
  const onVisibility=()=>document.visibilityState==='hidden'?flushSync(hide):show();
  const onPageHide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(hide)};
  const onPageShow=(e:PageTransitionEvent)=>{if(e.persisted)show()};
  const onExpired=()=>flushSync(deny);
  document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',onPageHide);window.addEventListener('pageshow',onPageShow);window.addEventListener('usd:session-expired',onExpired);
  return()=>{mounted.current=false;serial.current++;contextSerial.current++;document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',onPageHide);window.removeEventListener('pageshow',onPageShow);window.removeEventListener('usd:session-expired',onExpired)};
 },[]);
 const currentContext=(n:number)=>mounted.current&&!lost.current&&contextSerial.current===n;
 useEffect(()=>{if(!visible||denied)return;const n=++contextSerial.current;setLoading('catalog');setError('');void apiGet<unknown>('/competition-contexts/admin/catalog').then(raw=>{if(!currentContext(n))return;const o=optionsFrom(raw);if(!o)throw Error('Invalid country catalog');setOptions(o)}).catch(e=>{if(currentContext(n)){if(authError(e))deny();else setError('Не удалось подтвердить страны и серии.')}}).finally(()=>{if(currentContext(n))setLoading(null)})},[epoch,visible,denied]);
 useEffect(()=>{if(!visible||denied||!option)return;const n=++contextSerial.current;setLoading('seasons');setSeasons([]);setError('');void apiGet<unknown>('/competition-contexts/admin/seasons/catalog?'+new URLSearchParams({seriesCode:option.code,page:String(seasonPage)})).then(raw=>{if(!currentContext(n))return;const p=parseScopedSeasonCatalog(raw,option,seasonPage);if(!p)throw Error('Invalid season catalog');setSeasons(p.items);setSeasonPages(p.pages)}).catch(e=>{if(currentContext(n)){if(authError(e))deny();else setError('Не удалось подтвердить сезоны.')}}).finally(()=>{if(currentContext(n))setLoading(null)})},[option?.code,seasonPage,visible,denied]);
 useEffect(()=>{if(!visible||denied||!option||!season)return;const n=++contextSerial.current;setLoading('stages');setStages([]);setError('');void apiGet<unknown>('/competition-contexts/admin/stages/catalog?'+new URLSearchParams({seriesCode:option.code,seasonId:season.id,page:String(stagePage)})).then(raw=>{if(!currentContext(n))return;const p=parseScopedStageCatalog(raw,option,season,stagePage);if(!p)throw Error('Invalid stage catalog');setStages(p.items.filter(row=>row.hostCountryCode===option.countryCode));setStagePages(p.pages)}).catch(e=>{if(currentContext(n)){if(authError(e))deny();else setError('Не удалось подтвердить этапы.')}}).finally(()=>{if(currentContext(n))setLoading(null)})},[option?.code,season?.id,stagePage,visible,denied]);
 function changeSeries(v:string){contextSerial.current++;clearIds();setSeries(v);setSeasons([]);setSeasonId('');setSeasonPage(1);setSeasonPages(0);setStages([]);setStageId('');setStagePage(1);setStagePages(0);setLoading(null)}
 function changeSeason(v:string){contextSerial.current++;clearIds();setSeasonId(v);setStages([]);setStageId('');setStagePage(1);setStagePages(0);setLoading(null)}
 function changeStage(v:string){clearIds();setStageId(v)}
 function pageSeason(delta:number){changeSeason('');setSeasonPage(n=>n+delta)}
 function pageStage(delta:number){clearIds();setStageId('');setStagePage(n=>n+delta)}
 async function check(e:FormEvent){e.preventDefault();if(!request||!scope||writeLock.current||busy||lookupBusy||loading||!visible||denied)return;const body=request,snapshot=scope,n=++serial.current;writeLock.current=true;setBusy(true);setResult(null);setError('');
  try{const raw=await apiPostOnce<unknown>(endpoint,body);if(!mounted.current||lost.current||serial.current!==n)return;const p=parseEvidence(raw,snapshot,body);if(!p)throw Error('Unconfirmed scope or response');setResult(p);if(mode==='LOOKUP'&&p.blockers.some(b=>b.startsWith('LEGAL_')||b==='PARTICIPANT_MERGED'||b==='CAR_INACTIVE'))clearLookup()}
  catch(e){if(mounted.current&&!lost.current&&serial.current===n){if(authError(e))deny();else{if(mode==='LOOKUP')clearLookup();setError(errorText(e))}}}
  finally{writeLock.current=false;if(mounted.current)setBusy(false)}
 }
 async function findByUsdId(raw:string){
  const body=lookupInput(scope,raw,window.location.origin);if(!body||!scope||mode!=='LOOKUP'||writeLock.current||busy||lookupBusy||loading||!visible||denied)return;
  const snapshot=scope,n=++serial.current;writeLock.current=true;setLookupBusy(true);setResult(null);setError('');clearLookup();
  try{const response=await apiPostOnce<unknown>(lookupEndpoint,body);if(!mounted.current||lost.current||serial.current!==n)return;const next=parseLookup(response,snapshot,body);if(!next)throw Error('Unconfirmed lookup');setLookup(next)}
  catch(e){if(mounted.current&&!lost.current&&serial.current===n){clearLookup();if(authError(e))deny();else setError(lookupErrorText(e))}}
  finally{writeLock.current=false;if(mounted.current)setLookupBusy(false)}
 }
 function chooseMode(next:'LOOKUP'|'MANUAL'){if(next!==mode&&!busy&&!lookupBusy){clearIds();setMode(next)}}
 function toggleClass(id:string,checked:boolean){clearResult();setSelectedClasses(old=>checked?(old.length<100&&!old.includes(id)?[...old,id]:old):old.filter(v=>v!==id))}
 return <PageFrame title="Проверка региональной регистрации" subtitle="Диагностика готовности, без оформления участия">
 <div className="national-intake">
 <section className="panel intake-intro"><div><span className="eyebrow"><ClipboardCheck size={16}/> ДИАГНОСТИКА · ТОЛЬКО ЧТЕНИЕ</span><h2>Проверить допуск</h2><p>Проверка существующего участника, автомобиля и классов в точном национальном этапе. Номера не выдаются, запись не создаётся, оплата не проводится.</p></div><button className="secondary-button compact" type="button" disabled={denied} onClick={()=>{clearContext();setEpoch(n=>n+1)}}><RefreshCw size={15}/>Обновить контекст</button></section>
 {denied?<section className="panel" role="alert">Доступ не подтверждён. Войдите заново.</section>:<>
 <section className="panel intake-context"><h3><CalendarDays size={18}/>Контекст этапа</h3>
 <div className="intake-selects"><label>Национальная серия<select value={series} disabled={loading==='catalog'} onChange={e=>changeSeries(e.target.value)}><option value="">Выберите страну и серию</option>{options.map(o=><option key={o.code} value={o.code}>{o.name}</option>)}</select></label>
 <label>Сезон<select value={seasonId} disabled={!option||loading==='seasons'} onChange={e=>changeSeason(e.target.value)}><option value="">Выберите сезон</option>{seasons.map(s=><option key={s.id} value={s.id}>{s.year} · {s.name} ({statusLabels[s.status]})</option>)}</select></label>
 <label>Этап<select value={stageId} disabled={!season||loading==='stages'} onChange={e=>changeStage(e.target.value)}><option value="">Выберите этап</option>{stages.map(s=><option key={s.id} value={s.id}>№{s.stageNumber} · {s.name} ({statusLabels[s.status]})</option>)}</select></label></div>
 {seasonPages>1&&<div className="intake-actions"><button className="secondary-button compact" disabled={seasonPage<=1||loading!==null} onClick={()=>pageSeason(-1)}>Назад</button><span>Сезоны {seasonPage}/{seasonPages}</span><button className="secondary-button compact" disabled={seasonPage>=seasonPages||loading!==null} onClick={()=>pageSeason(1)}>Далее</button></div>}
 {stagePages>1&&<div className="intake-actions"><button className="secondary-button compact" disabled={stagePage<=1||loading!==null} onClick={()=>pageStage(-1)}>Назад</button><span>Этапы {stagePage}/{stagePages}</span><button className="secondary-button compact" disabled={stagePage>=stagePages||loading!==null} onClick={()=>pageStage(1)}>Далее</button></div>}
 {loading&&<p role="status">Сверяем каталог с сервером…</p>}{!loading&&!options.length&&<p>Нет доступных включённых национальных серий за пределами России.</p>}{season&&!loading&&!stages.length&&<p>В выбранной странице нет этапов с подтверждённой страной проведения.</p>}
 </section>
 <form className="panel intake-form" aria-label="Диагностический запрос" onSubmit={check}><header><h3><Search size={18}/>Данные проверки</h3><p>Предъявленный USD ID позволяет выбрать только подтверждённый профиль, активный автомобиль и классы выбранного этапа. Без общего поиска людей.</p></header>
 <div className="intake-mode" role="group" aria-label="Способ ввода"><button type="button" className="secondary-button compact" aria-pressed={mode==='LOOKUP'} disabled={busy||lookupBusy} onClick={()=>chooseMode('LOOKUP')}>USD ID</button><button type="button" className="secondary-button compact" aria-pressed={mode==='MANUAL'} disabled={busy||lookupBusy} onClick={()=>chooseMode('MANUAL')}>Известные ID</button></div>
 {mode==='LOOKUP'?<>
 <fieldset disabled={!scope||busy||lookupBusy||!!loading}><legend className="sr-only">Предъявленный USD ID</legend>
 <label>USD ID или ссылка из QR<input type="password" autoComplete="off" autoCapitalize="none" maxLength={256} spellCheck={false} value={token} onChange={e=>{clearResult();clearLookup();setToken(e.target.value)}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void findByUsdId(token)}}} placeholder="Вставьте предъявленный USD ID"/></label>
 <div className="intake-actions"><button type="button" className="secondary-button compact" onClick={()=>{clearResult();clearLookup();setScannerOpen(true)}}><ScanLine size={16}/>Камера</button><button type="button" className="secondary-button" disabled={!lookupRequest||lookupBusy||busy} onClick={()=>void findByUsdId(token)}>Найти по USD ID</button></div>
 </fieldset>
 {scannerOpen&&scope&&!busy&&!lookupBusy&&<Suspense fallback={<p role="status">Подготавливаем камеру…</p>}><IntakeQrCamera onClose={()=>setScannerOpen(false)} onRead={raw=>void findByUsdId(raw)}/></Suspense>}
 {lookupBusy&&<p role="status">Проверяем документы и предъявленный USD ID…</p>}
 {lookup&&<section className="intake-lookup" aria-label="Подтверждённые варианты"><div className="intake-identity"><small>Подтверждённый профиль</small><strong>{lookup.participant.displayName}</strong></div>
 <fieldset disabled={busy||lookupBusy||!!loading}><legend className="sr-only">Доступные варианты</legend><label>Активный автомобиль<select value={selectedCar} onChange={e=>{clearResult();setSelectedCar(e.target.value)}}><option value="">Выберите автомобиль</option>{lookup.cars.map(c=><option key={c.id} value={c.id} disabled={lookup.cars.filter(v=>v.brand===c.brand&&v.model===c.model).length>1}>{c.brand} {c.model}{lookup.cars.filter(v=>v.brand===c.brand&&v.model===c.model).length>1?' · совпадающее название':''}</option>)}</select></label>
 {!lookup.cars.length&&<p>Нет доступных активных автомобилей.</p>}{lookup.cars.some(c=>lookup.cars.filter(v=>v.brand===c.brand&&v.model===c.model).length>1)&&<p>Есть автомобили с одинаковыми названиями. Для них используйте точный известный ID, не выбирайте наугад.</p>}
 <fieldset className="intake-classes"><legend>Доступные классы · {selectedClasses.length} выбрано</legend>{lookup.classes.length?lookup.classes.map(c=><label key={c.id}><input type="checkbox" checked={selectedClasses.includes(c.id)} disabled={!selectedClasses.includes(c.id)&&selectedClasses.length>=100} onChange={e=>toggleClass(c.id,e.target.checked)}/><span>{c.name}{lookup.classes.filter(v=>v.name===c.name).length>1?' · ID '+c.id:''}</span></label>):<p>Нет доступных классов.</p>}</fieldset></fieldset>
 <p className="intake-lookup-note">Варианты действительны на момент поиска. Отдельная проверка готовности обязательна.</p></section>}
 </>:<>
 <p className="intake-lookup-note">Только если точные ID уже известны из разрешённой записи. Этот режим не показывает личные данные и не обходит юридические ограничения.</p>
 <fieldset disabled={!scope||busy||lookupBusy||!!loading}><legend className="sr-only">Идентификаторы</legend><div className="intake-selects"><label>ID участника<input value={person} autoComplete="off" maxLength={128} spellCheck={false} onChange={e=>{clearResult();setPerson(e.target.value)}}/></label><label>ID автомобиля<input value={car} autoComplete="off" maxLength={128} spellCheck={false} onChange={e=>{clearResult();setCar(e.target.value)}}/></label></div>
 <label>ID классов (от 1 до 100)<small>По одному на строку или через запятую, без повторений. Проверяется принадлежность к выбранному этапу.</small><textarea value={classes} autoComplete="off" maxLength={13000} spellCheck={false} rows={3} onChange={e=>{clearResult();setClasses(e.target.value)}}/></label></fieldset></>}
 <div className="intake-actions"><span>{request?'Выбрано классов: '+request.classIds.length:mode==='LOOKUP'?'Выберите подтверждённые варианты':'Укажите точные идентификаторы'}</span><button className="primary-button" disabled={!request||busy||lookupBusy||!!loading} type="submit">{busy?'Проверяем…':'Проверить готовность'}</button></div></form>
 {error&&<p className="intake-hold" role="alert">{error}</p>}
 {result&&scope&&<section className="panel intake-result" aria-label="Результат диагностики"><div className={'intake-status '+(result.status==='HOLD'?'intake-hold':'intake-ready')}><ShieldAlert size={25}/><div><h3>{result.status==='HOLD'?'HOLD · Есть препятствия':'Диагностические условия подтверждены'}</h3><p>Состояние на момент проверки. Не является разрешением на регистрацию или оплату.</p></div></div>
 {result.blockers.length>0?<ul className="intake-blockers">{result.blockers.map(b=><li key={b}>{labels[b]}</li>)}</ul>:null}
 <div className="intake-numbers"><div><small>Проверено классов</small><strong>{result.selectedClassCount}</strong></div><div><small>Классы на основном номере</small><strong>{result.numberPlan?.primaryClassCount??'—'}</strong></div><div><small>Расчётное количество номеров</small><strong>{result.numberPlan?.requiredNumberCount??'—'}</strong><small>Без резерва</small></div></div>
 <div className="intake-price"><h3>Диагностический расчёт взноса</h3>{result.diagnosticAmount?<><div className="intake-total">{formatMinor(result.diagnosticAmount.totalMinor,result.diagnosticAmount.currencyExponent)} <span>{result.diagnosticAmount.currencyCode}</span></div><ul>{result.diagnosticAmount.lines.map(l=><li key={l.kind}><span>{l.kind==='BASE'?'Основной взнос':'Дополнительные классы'} × {l.quantity}</span><strong>{formatMinor(l.totalMinor,result.diagnosticAmount!.currencyExponent)} {result.diagnosticAmount!.currencyCode}</strong></li>)}</ul><p>Стоимость информационная: не счёт, не платёж и не закреплённый тариф участника.</p></>:<p>Расчёт не подтверждён. Сумма не выставляется.</p>}</div>
 </section>}
 </>}
 </div></PageFrame>;
}
