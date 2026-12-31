import {useEffect,useRef,useState,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {Archive,ArrowLeft,CalendarRange,CheckCircle2,Edit3,Info,LogOut,PlayCircle,Plus,RefreshCw,Save,ShieldCheck} from 'lucide-react';
import {apiGet,apiPatchOnce,apiPostOnce,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {canProbeRegionalCalendar,regionalCalendarPath,regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {partnerSeasonUiAvailable} from './partner-season-gate';
import {canSeasonAction,confirmsSeasonWrite,disabledSeasonReason,matchesSeasonReadiness,matchesSeasonSnapshot,parsePartnerSeason,parsePartnerSeasonPortfolio,partnerSeasonPath,partnerSeasonBase,seasonByIdPath,seasonCommand,seasonScopeMatches,type PartnerSeason,type PartnerSeasonForm,type PartnerSeasonPortfolio,type SeasonAction,type SeasonScope} from './partner-season-model';
import '../regional-calendar/regional-calendar.css';
import '../partner-event-drafts/partner-event-draft.css';
import '../partner-national-stages/partner-national-admin-light.css';
import './partner-season.css';

type State='loading'|'ready'|'denied'|'error';
type Editor={action:'create'|'edit';prior:PartnerSeason|null;form:PartnerSeasonForm}|{action:'activate'|'close';prior:PartnerSeason;form:null};
type Pending={scope:SeasonScope;ack:PartnerSeason|null};
const sampleOperation='00000000-0000-4000-8000-000000000001';
const labels={DRAFT:'Черновик',ACTIVE:'Активный',ARCHIVED:'Архив'};
const initial=(prior:PartnerSeason|null,data:PartnerSeasonPortfolio):PartnerSeasonForm=>{
 let year=new Date().getFullYear()+(new Date().getMonth()===11?1:0);while(year<=3000&&data.items.some(x=>x.year===year))year++;
 return {year:prior?String(prior.year):year<=3000?String(year):'',name:prior?.name??'',description:prior?.description??''};
};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const denied=(e:unknown)=>[401,403,503].includes(statusOf(e)??0);
const formatDate=(date:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date));

export default function PartnerSeasonWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const headerRef=useHeaderSize('--usd-member-header-size'),editorRef=useRef<HTMLHeadingElement>(null);
 const enabled=path===partnerSeasonPath&&partnerSeasonUiAvailable()&&canProbeRegionalCalendar(user);
 const [state,setState]=useState<State>(enabled?'loading':'denied'),[data,setData]=useState<PartnerSeasonPortfolio|null>(null),[editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[detailLoading,setDetailLoading]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[reconcile,setReconcile]=useState(false);
 const mounted=useRef(false),serial=useRef(0),identityEpoch=useRef(0),invalidated=useRef(false),writeLock=useRef(false),pending=useRef<Pending|null>(null);
 const current=(n:number,epoch:number)=>mounted.current&&!invalidated.current&&serial.current===n&&identityEpoch.current===epoch;
 function clear(next:State){
  serial.current++;setData(null);setEditor(null);setState(next);setDetailLoading(false);setNotice('');setError('');
 }
 function deny(){invalidated.current=true;pending.current=null;setReconcile(false);clear('denied');}
 async function refresh(preserveNotice=false){
  if(!enabled||!mounted.current||invalidated.current||writeLock.current||document.visibilityState==='hidden')return;
  const n=++serial.current,epoch=identityEpoch.current;setData(null);setEditor(null);setDetailLoading(false);setState('loading');setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parsePartnerSeasonPortfolio(await apiGet<unknown>(partnerSeasonBase));if(!next)throw Error('Invalid season portfolio');
   if(!current(n,epoch))return;
   const op=pending.current;
   if(op){
    if(!seasonScopeMatches(next,op.scope)){deny();return;}
    if(op.ack&&next.items.some(s=>matchesSeasonSnapshot(s,op.ack!))){setNotice('Изменение сохранено и подтверждено сервером.');pending.current=null;setReconcile(false);}
    else{setReconcile(true);setNotice('Сохранение не подтверждено. Показан актуальный список; автоматического повтора не было. Проверьте данные перед новым действием.');}
   }
   setData(next);setState('ready');
  }catch(e){if(current(n,epoch)){if(denied(e))deny();else{setState('error');setError('Не удалось получить подтверждённый список сезонов. Попробуйте обновить данные.');}}}
 }
 useEffect(()=>{
  mounted.current=true;identityEpoch.current++;invalidated.current=false;writeLock.current=false;pending.current=null;setBusy(false);setReconcile(false);
  let restoring=false;
  const expiry=()=>flushSync(deny);
  const clearPrivate=()=>clear(invalidated.current?'denied':'loading');
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clearPrivate);else if(!restoring)void refresh();};
  const pageHide=(e:PageTransitionEvent)=>{if(e.persisted){restoring=true;flushSync(clearPrivate);}};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted){restoring=false;flushSync(clearPrivate);void refresh();}};
  if(enabled)void refresh();else clear('denied');
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;identityEpoch.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility);};
 },[enabled,user.id,path]);
 useEffect(()=>{
  if(!editor)return;
  const heading=editorRef.current;heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 },[editor?.action,editor?.prior?.id]);
 const locked=state!=='ready'||busy||detailLoading||reconcile||writeLock.current;
 const preview=data&&editor?seasonCommand(data,editor.action,editor.prior,editor.form,sampleOperation):null;
 const canCreate=!!data&&canSeasonAction(data,'create',null)&&!locked&&!editor;
 const update=(patch:Partial<PartnerSeasonForm>)=>setEditor(old=>old&&(old.action==='edit'||old.action==='create')?{...old,form:{...old.form,...patch}}:old);
 async function openAction(item:PartnerSeason,action:Exclude<SeasonAction,'create'>){
  if(!data||!canSeasonAction(data,action,item)||locked||editor)return;
  const snapshot=data,n=++serial.current,epoch=identityEpoch.current;setDetailLoading(true);setError('');setNotice('');
  try{
   const row=parsePartnerSeason(await apiGet<unknown>(seasonByIdPath(item.id)),snapshot,item.id);
   if(!row||!matchesSeasonReadiness(row,item))throw Error('Season changed');
   if(current(n,epoch)&&canSeasonAction(snapshot,action,row))setEditor(action==='edit'?{action,prior:row,form:initial(row,snapshot)}:{action,prior:row,form:null});
  }catch(e){if(current(n,epoch)){if(denied(e))deny();else{setNotice('Сезон изменился или недоступен. Сверяем список с сервером.');void refresh(true);}}}
  finally{if(current(n,epoch))setDetailLoading(false);}
 }
 async function save(event:FormEvent){
  event.preventDefault();
  if(!data||!editor||!preview||locked||invalidated.current)return;
  const snapshot=data,{action,prior,form}=editor;let command;
  try{command=seasonCommand(snapshot,action,prior,form,crypto.randomUUID());}catch{setError('Не удалось подготовить безопасную операцию.');return;}
  if(!command)return;
  writeLock.current=true;setBusy(true);setReconcile(true);clear('loading');const n=serial.current,epoch=identityEpoch.current;
  const op:Pending={scope:{countryCode:snapshot.countryCode,seriesCode:snapshot.seriesCode},ack:null};pending.current=op;
  try{
   const url=prior?seasonByIdPath(prior.id):partnerSeasonBase;
   const raw=action==='edit'?await apiPatchOnce<unknown>(url,command):await apiPostOnce<unknown>(url+(action==='activate'||action==='close'?'/'+action:''),command);
   if(mounted.current&&!invalidated.current&&identityEpoch.current===epoch&&pending.current===op)op.ack=confirmsSeasonWrite(raw,snapshot,action,prior,command);
  }catch(e){if(mounted.current&&!invalidated.current&&identityEpoch.current===epoch){if(denied(e))deny();else if(current(n,epoch))setNotice('Ответ сервера не подтверждён.');}}
  finally{if(mounted.current&&identityEpoch.current===epoch){writeLock.current=false;setBusy(false);if(!invalidated.current&&document.visibilityState!=='hidden')void refresh();}}
 }
 return <div className="participant-portal usd-member regional-calendar-workspace partner-draft-workspace partner-admin-scope partner-season-workspace">
  <header ref={headerRef} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go(regionalCalendarPath)}><ArrowLeft size={16} aria-hidden/>К календарю</button><strong>USD · СЕЗОНЫ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/>Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content partner-draft-content season-management-content">
   <section className="participant-section partner-draft-intro season-management-intro">
    <div className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={16} aria-hidden/> АДМИНИСТРИРОВАНИЕ СТРАНЫ</span><h1>{enabled&&data?'Сезоны · '+regionalCountryName(data.countryCode):'Управление сезонами'}</h1>{enabled&&data&&<p className="partner-draft-scope">Национальная серия</p>}</div>{enabled&&!invalidated.current&&<button type="button" className="secondary-button compact season-refresh-button" aria-label="Обновить сезоны" onClick={()=>void refresh()} disabled={state==='loading'||busy||detailLoading}><RefreshCw size={15} aria-hidden/><span className="season-refresh-label">Обновить</span></button>}</div>
    <p>Планируйте сезоны своей страны и управляйте их состоянием.</p>
    {enabled&&data&&<div className="season-management-summary" aria-label="Состояния сезонов">{(['ACTIVE','DRAFT','ARCHIVED'] as const).map(s=><div key={s}><span>{labels[s]}</span><strong>{data.items.filter(row=>row.status===s).length}</strong></div>)}</div>}
   </section>
   {!enabled&&<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Управление сезонами отключено в этой сборке или не разрешено для вашей учётной записи.</p><InternalLink href={regionalCalendarPath} go={go} className="secondary-button">К календарю</InternalLink></section>}
   {enabled&&state==='loading'&&<section className="participant-section" role="status" aria-busy="true">{busy?'Сохраняем сезон…':'Проверяем полномочие и загружаем сезоны…'}</section>}
   {enabled&&state==='denied'&&<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Право на управление страной не выдано, отозвано или выпуск отключён. Войдите заново после изменения полномочий.</p></section>}
   {enabled&&state==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить сезоны</h2><p>{error}</p><button type="button" className="secondary-button" onClick={()=>void refresh()}>Повторить загрузку</button></section>}
   {enabled&&!invalidated.current&&data&&state==='ready'&&<section className="participant-section partner-draft-list season-management-list" aria-label="Национальные сезоны">
    <header className="participant-section-head"><div><h2>Список сезонов</h2><p>{data.items.length?'Показано: '+data.items.length:'Список пока пуст'}</p></div><button type="button" className="primary-button compact" disabled={!canCreate} onClick={()=>{setEditor({action:'create',prior:null,form:initial(null,data)});setNotice('');setError('')}}><Plus size={16} aria-hidden/>Создать сезон</button></header>
    <p className="season-management-note"><Info size={17} aria-hidden/><span>{!data.schemaContractObserved?'Переход на раздельные сезоны ещё не завершён. Доступен только просмотр.':!data.operationsEnabled?'Управление сезонами пока отключено. Доступен только просмотр.':data.activationReleaseEnabled?'Новый сезон создаётся черновиком. В этом выпуске активация и архивирование доступны только сезонам без спортивной истории.':'Новый сезон создаётся черновиком. Активация пока отключена. Архивирование доступно только сезонам без спортивной истории.'}</span></p>
    {notice&&<p className="partner-draft-message" role="status">{notice}</p>}{error&&<p className="partner-draft-message" role="alert">{error}</p>}
    {reconcile&&<button className="secondary-button" type="button" disabled={busy||detailLoading} onClick={()=>{pending.current=null;setReconcile(false);setNotice('Список проверен. Новое действие разрешено.');}}>Проверил список, продолжить</button>}
    {detailLoading&&<p role="status">Сверяем выбранный сезон…</p>}
    {editor&&(editor.action==='create'||editor.action==='edit')&&<form className="partner-draft-form season-management-form" onSubmit={save} aria-label={editor.action==='create'?'Новый сезон':'Редактирование сезона'}>
     <div className="partner-draft-form-heading"><CalendarRange size={19} aria-hidden/><h3 ref={editorRef} tabIndex={-1}>{editor.action==='create'?'Новый сезон':'Редактировать сезон'}</h3></div>
     <fieldset disabled={busy||detailLoading||reconcile}><legend className="sr-only">Данные сезона</legend>
      <label>Год{editor.prior?<span className="partner-draft-fixed">{editor.prior.year}</span>:<input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={editor.form.year} onChange={event=>update({year:event.target.value})}/>}</label>
      <label>Название<input required maxLength={160} value={editor.form.name} onChange={event=>update({name:event.target.value})}/></label>
      <label className="season-description-field">Описание (необязательно)<textarea rows={4} maxLength={2000} value={editor.form.description} onChange={event=>update({description:event.target.value})}/></label>
     </fieldset>
     {editor.action==='create'&&/^\d{4}$/.test(editor.form.year)&&data.items.some(row=>row.year===Number(editor.form!.year))&&<p className="partner-draft-message" role="status">Сезон этого года уже существует.</p>}
     <div className="partner-draft-actions"><button type="submit" className="primary-button" disabled={!preview||locked}><Save size={16} aria-hidden/>Сохранить {editor.action==='create'?'черновик':'сезон'}</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditor(null)}>Отмена</button></div>
    </form>}
    {editor&&(editor.action==='activate'||editor.action==='close')&&<form className="partner-draft-form season-management-form season-transition-form" onSubmit={save} aria-label={editor.action==='activate'?'Подтверждение активации':'Подтверждение архивирования'}>
     <div className="partner-draft-form-heading">{editor.action==='activate'?<PlayCircle size={19} aria-hidden/>:<Archive size={19} aria-hidden/>}<h3 ref={editorRef} tabIndex={-1}>{editor.action==='activate'?'Активировать сезон?':'Перевести в архив?'}</h3></div>
     <strong>{editor.prior.year} · {editor.prior.name}</strong>
     <p>{editor.action==='activate'?'Сезон станет активным и сможет использоваться для планирования этапов. Регистрация, публикация этапов и результатов не включаются автоматически.':'Сезон станет недоступен для изменения. Данные не удаляются, но вернуть сезон из архива нельзя.'}</p>
     <div className="partner-draft-actions"><button type="submit" className="primary-button" disabled={!preview||locked}>{editor.action==='activate'?<PlayCircle size={16} aria-hidden/>:<Archive size={16} aria-hidden/>}{editor.action==='activate'?'Активировать':'Архивировать'}</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditor(null)}>Отмена</button></div>
    </form>}
    {!data.items.length&&!editor?<div className="partner-draft-empty"><CalendarRange size={28} aria-hidden/><strong>Сезонов пока нет</strong><p>{data.operationsEnabled?'Создайте первый черновик национального сезона.':'Управление сезонами пока отключено.'}</p></div>:<div className="season-management-rows">{data.items.map(item=><article key={item.id} className="season-management-row" aria-label={'Сезон '+item.year}>
     <div className="season-management-year">{item.year}</div>
     <div className="season-management-row-main"><div className="season-management-title"><span className={'season-state-badge season-state-'+item.status.toLowerCase()}>{item.status==='ACTIVE'&&<CheckCircle2 size={13} aria-hidden/>}{labels[item.status]}</span><h3>{item.name}</h3></div>{item.description&&<p>{item.description}</p>}<span className="season-management-date">Обновлено: {formatDate(item.updatedAt)}</span>
      {item.status!=='ARCHIVED'&&data.operationsEnabled&&(!item.canClose||item.status==='DRAFT'&&!item.canActivate)&&<span className="season-management-help">{!item.canClose?disabledSeasonReason(data,item,'close'):disabledSeasonReason(data,item,'activate')}</span>}
     </div>
     {item.status!=='ARCHIVED'&&data.operationsEnabled?<div className="season-management-actions"><button type="button" className="secondary-button compact" aria-label={'Редактировать сезон '+item.year} disabled={locked||!!editor||!item.canEdit} onClick={()=>void openAction(item,'edit')}><Edit3 size={15} aria-hidden/>Редактировать</button>{item.status==='DRAFT'&&<button type="button" className="secondary-button compact" aria-label={'Активировать сезон '+item.year} disabled={locked||!!editor||!item.canActivate} title={disabledSeasonReason(data,item,'activate')||undefined} onClick={()=>void openAction(item,'activate')}><PlayCircle size={15} aria-hidden/>Активировать</button>}<button type="button" className="secondary-button compact" aria-label={'Архивировать сезон '+item.year} disabled={locked||!!editor||!item.canClose} title={disabledSeasonReason(data,item,'close')||undefined} onClick={()=>void openAction(item,'close')}><Archive size={15} aria-hidden/>В архив</button></div>:<span className="season-management-help">Только просмотр</span>}
    </article>)}</div>}
   </section>}
  </main>
 </div>;
}
