import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {ArrowLeft,CalendarDays,LogOut,RefreshCw,ShieldCheck,Wallet} from 'lucide-react';
import {apiGet,type User} from '../api';
import {useHeaderSize} from '../navigation/useHeaderSize';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar,parseRegionalCalendar,regionalCalendarReadPath,regionalCalendarPath} from '../regional-calendar/regional-calendar-model';
import {HistoryPane,TariffEditor,TariffSummary} from '../admin/TariffEditorShared';
import type {PriceCountry} from '../admin/tariff-editor-types';
import {partnerTariffUiAvailable} from './partner-tariff-gate';
import {confirmsPartnerReceipt,parsePartnerCountryDetail,parsePartnerStageDetail,parsePartnerStages,parsePartnerTariffCountries,partnerCountryTarget,partnerStageTarget,partnerTariffBase,partnerTariffPath,validPartnerTariffScope,type PartnerTariffScope} from './partner-tariff-model';
import '../regional-calendar/regional-calendar.css';
import '../admin/country-tariff-admin.css';
import '../partner-national-stages/partner-national-admin-light.css';
import './partner-tariff.css';
const deniedStatus=(e:unknown)=>[401,403,404,503].includes((e as {status?:number}|null)?.status??0);
type Proof={scope:PartnerTariffScope;country:PriceCountry;epoch:number};
type State='loading'|'ready'|'denied'|'error';
function useRead<T>(url:string|null,parse:(data:unknown)=>T|null,onDenied:()=>void){
 const [result,setResult]=useState<{url:string;data:T|null;error:boolean}|null>(null),[requestedUrl,setRequestedUrl]=useState(url);
 if(requestedUrl!==url){setRequestedUrl(url);setResult(null);}
 useEffect(()=>{if(!url)return;let live=true;void apiGet<unknown>(url).then(raw=>{if(!live)return;const data=parse(raw);setResult({url,data,error:!data})}).catch(e=>{if(live){if(deniedStatus(e))onDenied();else setResult({url,data:null,error:true})}});return()=>{live=false};},[url]);
 return result?.url===url?{data:result?.data??null,error:result?.error??false,loading:false}:{data:null,error:false,loading:!!url};
}
function ReadState({loading,error,retry}:{loading:boolean;error:boolean;retry:()=>void}){
 if(loading)return <p className="usd-fee-empty" role="status">Загрузка и сверка данных…</p>;
 if(error)return <div role="alert" className="usd-fee-note"><div><strong>Не удалось подтвердить данные</strong><p>Карточка не соответствует назначенной стране или сервер недоступен. Повторите загрузку.</p></div><button type="button" className="secondary-button compact" onClick={retry}>Повторить</button></div>;
 return null;
}
type PaneProps={proof:Proof;locked:boolean;onLockChange:(locked:boolean)=>void;onDenied:()=>void;onRefresh:()=>void};
function CountryPane({proof,onLockChange,onDenied,onRefresh}:PaneProps){
 const {scope}=proof,endpoint=partnerTariffBase+'/countries/'+encodeURIComponent(scope.countryCode);
 const detail=useRead(endpoint,raw=>parsePartnerCountryDetail(raw,scope),onDenied);
 const target=detail.data?partnerCountryTarget(detail.data.country):null;
 return <>
  <section className="participant-section usd-fee-card"><h2>Тариф страны</h2><p className="usd-fee-muted">{proof.country.name} · {proof.country.currencyCode}. Валюту настраивает главный администратор; отдельный тариф этапа может переопределять общую цену.</p><ReadState {...detail} retry={onRefresh}/></section>
  {target&&detail.data&&<><TariffEditor endpoint={endpoint} target={target} initial={detail.data.current} current={detail.data.current} onRefresh={onRefresh} partner={{confirm:(r,b)=>confirmsPartnerReceipt(r,b,target,scope),onDenied,onLockChange}}/><HistoryPane endpoint={endpoint} history={detail.data.history} validatePage={(raw,before)=>parsePartnerCountryDetail(raw,scope,before)?.history??null} onDenied={onDenied}/></>}
 </>;
}
const statuses:Record<string,string>={DRAFT:'Черновик',PUBLISHED:'Опубликован',COMPLETED:'Завершён',CANCELLED:'Отменён'};
function StagePane({proof,locked,onLockChange,onDenied,onRefresh,selection,setSelection,page,setPage}:PaneProps&{selection:string;setSelection:(id:string)=>void;page:number;setPage:(n:number)=>void}){
 const {scope}=proof;
 const list=useRead(partnerTariffBase+'/stages?page='+page,raw=>parsePartnerStages(raw,scope,page),onDenied);
 const selected=list.data?.items.find(s=>s.id===selection);
 const endpoint=selected?partnerTariffBase+'/stages/'+encodeURIComponent(selected.id):null;
 const detail=useRead(endpoint,raw=>parsePartnerStageDetail(raw,scope,selected?.id??''),onDenied);
 const stage=detail.data?.stage??null,target=stage?partnerStageTarget(stage):null;
 return <>
  <section className="participant-section usd-fee-card"><h2>Тарифы отдельных этапов</h2><p className="usd-fee-muted">{proof.country.name} · Только этапы назначенной национальной серии. Международных этапов в списке нет.</p><ReadState {...list} retry={onRefresh}/>
  {list.data&&<>{!list.data.items.length&&<p className="usd-fee-empty">Этапы не найдены.</p>}<div className="usd-fee-list">{list.data.items.map(s=><button type="button" className="usd-fee-select-row" key={s.id} aria-pressed={selection===s.id} disabled={locked} onClick={()=>setSelection(s.id)}><span><strong>№{s.stageNumber} · {s.name}</strong><small>{s.season.name} · {statuses[s.status]}</small></span><span><small>{s.override?'Собственный тариф':'Тариф страны'}</small><TariffSummary tariff={s.effective}/></span></button>)}</div>
  {list.data.pagination.pages>1&&<div className="usd-fee-actions"><button className="secondary-button compact" type="button" disabled={locked||page<=1} onClick={()=>{setSelection('');setPage(page-1)}}>Назад</button><span>Страница {page} из {list.data.pagination.pages}</span><button className="secondary-button compact" type="button" disabled={locked||page>=list.data.pagination.pages} onClick={()=>{setSelection('');setPage(page+1)}}>Далее</button></div>}</>}
  </section>
  {endpoint&&<ReadState {...detail} retry={onRefresh}/>}
  {endpoint&&target&&stage&&detail.data&&<>{!target.hostCountryCode&&<p className="usd-fee-note" role="status">Завершённый или отменённый этап доступен только для просмотра тарифов.</p>}<TariffEditor key={stage.id+':'+target.currentId} endpoint={endpoint} target={target} initial={stage.override??stage.inheritedCountryTariff??null} current={stage.override} inherited={stage.inheritedCountryTariff} onRefresh={onRefresh} partner={{confirm:(r,b)=>confirmsPartnerReceipt(r,b,target,scope),onDenied,onLockChange}}/><HistoryPane key={stage.id} endpoint={endpoint} history={detail.data.history} validatePage={(raw,before)=>parsePartnerStageDetail(raw,scope,stage.id,before)?.history??null} onDenied={onDenied}/></>}
 </>;
}
export default function PartnerTariffWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const enabled=path===partnerTariffPath&&partnerTariffUiAvailable()&&canProbeRegionalCalendar(user);
 const headerRef=useHeaderSize('--usd-member-header-size');
 const [proof,setProof]=useState<Proof|null>(null),[state,setState]=useState<State>(enabled?'loading':'denied'),[tab,setTab]=useState<'country'|'stages'>('country'),[locked,setLocked]=useState(false),[selection,setSelection]=useState(''),[page,setPage]=useState(1),[notice,setNotice]=useState('');
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false),lock=useRef(false);
 function clear(next:State='loading'){serial.current++;setProof(null);setState(next);lock.current=false;setLocked(false);setNotice('');}
 function deny(){invalidated.current=true;clear('denied');setSelection('');setPage(1);}
 async function refresh(reconcile=false){
  if(!enabled||!mounted.current||invalidated.current||document.visibilityState==='hidden')return;
  clear();const n=serial.current;
  try{
   const calendar=parseRegionalCalendar(await apiGet<unknown>(regionalCalendarReadPath));
   if(!mounted.current||invalidated.current||n!==serial.current)return;
   if(!calendar||calendar.role!=='PARTNER'||calendar.stageId!==null||!validPartnerTariffScope(calendar)){deny();return;}
   const scope={countryCode:calendar.countryCode,seriesCode:calendar.seriesCode};
   const country=parsePartnerTariffCountries(await apiGet<unknown>(partnerTariffBase+'/countries'),scope);
   if(!mounted.current||invalidated.current||n!==serial.current)return;
   if(!country)throw Error('Invalid tariff authority');
   setProof({scope,country,epoch:n});setState('ready');if(reconcile)setNotice('Данные сверены с сервером. Автоматической повторной записи не было.');
  }catch(e){if(mounted.current&&!invalidated.current&&n===serial.current){if(deniedStatus(e))deny();else setState('error')}}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;let restoring=false;
  const expiry=()=>flushSync(deny);
  const clearPrivate=()=>{clear(invalidated.current?'denied':'loading');setSelection('');setPage(1)};
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clearPrivate);else if(!restoring)void refresh()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clearPrivate)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clearPrivate);void refresh()}};
  if(enabled)void refresh();else deny();
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('usd:auth-context-changed',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('usd:auth-context-changed',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,user.id,path]);
 const current=enabled&&proof&&state==='ready'&&proof.epoch===serial.current?proof:null;
 const epoch=current?.epoch;
 const active=()=>mounted.current&&!invalidated.current&&epoch===serial.current;
 const callbacks={locked,onLockChange:(next:boolean)=>{if(active()){lock.current=next;setLocked(next)}},onDenied:()=>{if(active())deny()},onRefresh:()=>{if(active())void refresh(true)}};
 return <div className="participant-portal usd-member regional-calendar-workspace partner-admin-scope partner-tariff-workspace">
  <header ref={headerRef} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" disabled={locked} onClick={()=>go(regionalCalendarPath)}><ArrowLeft size={16} aria-hidden/>К календарю</button><strong>USD · ТАРИФЫ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/>Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content usd-country-tariff-page">
   <section className="participant-section regional-calendar-intro"><header className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={16} aria-hidden/> СВОЯ НАЦИОНАЛЬНАЯ СЕРИЯ</span><h1>Тарифы участия</h1>{current&&<p className="partner-tariff-scope">{current.country.name} · {current.country.currencyCode}</p>}</div>{enabled&&!invalidated.current&&<button type="button" className="secondary-button compact" disabled={state==='loading'||locked} onClick={()=>{if(!lock.current)void refresh()}}><RefreshCw size={15} aria-hidden/>Обновить</button>}</header><p>Настройка стоимости участия в своей стране. Не изменяет валюту, не открывает регистрации и не принимает оплату.</p></section>
   {(!enabled||state==='denied')&&<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Нет активного назначения на тарифы страны или эта функция пока отключена.</p><InternalLink href={regionalCalendarPath} go={go} className="secondary-button">К календарю</InternalLink></section>}
   {enabled&&state==='loading'&&<section className="participant-section" role="status">Проверяем назначение и тарифы…</section>}
   {enabled&&state==='error'&&<section className="participant-section" role="alert"><h2>Не удалось подтвердить тарифы</h2><p>Сервер недоступен или вернул неподдерживаемые данные. Предыдущие данные не отображаются.</p><button className="secondary-button" type="button" onClick={()=>void refresh()}>Повторить загрузку</button></section>}
   {current&&<><nav className="usd-fee-tabs" aria-label="Разделы тарифов своей страны"><button type="button" className="secondary-button" disabled={locked} aria-pressed={tab==='country'} onClick={()=>{if(!lock.current)setTab('country')}}><Wallet size={16}/>Тариф страны</button><button type="button" className="secondary-button" disabled={locked} aria-pressed={tab==='stages'} onClick={()=>{if(!lock.current)setTab('stages')}}><CalendarDays size={16}/>Тарифы этапов</button></nav>{notice&&<p role="status" className="usd-fee-note">{notice}</p>}{tab==='country'?<CountryPane key={current.epoch} proof={current} {...callbacks}/>:<StagePane key={current.epoch} proof={current} {...callbacks} selection={selection} setSelection={setSelection} page={page} setPage={setPage}/>}</>}
  </main>
 </div>;
}
