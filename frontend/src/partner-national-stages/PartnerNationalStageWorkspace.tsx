import {useEffect,useRef,useState,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {ArrowLeft,CalendarDays,CalendarPlus,Edit3,LogOut,MapPin,Plus,RefreshCw,Save,ShieldCheck} from 'lucide-react';
import {apiGet,apiPostOnce,apiPatchOnce,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {canProbeRegionalCalendar,regionalCalendarPath,regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {partnerEventDraftPath} from '../partner-event-drafts/partner-event-draft-model';
import {partnerNationalStageUiAvailable} from './partner-national-stage-gate';
import {calendarPublicationUiAvailable} from '../partner-calendar-publication/partner-calendar-publication-gate';
import PartnerStageCalendarPublicationPanel from '../partner-calendar-publication/PartnerStageCalendarPublicationPanel';
import {calendarWithdrawalUiAvailable} from '../partner-calendar-withdrawal/partner-calendar-withdrawal-gate';
import PartnerStageCalendarWithdrawalPanel from '../partner-calendar-withdrawal/PartnerStageCalendarWithdrawalPanel';
import {canCreateSeasonStage,canEditStage,confirmsPartnerStageWrite,matchesStageSnapshot,parsePartnerStage,parsePartnerStagePortfolio,partnerNationalStagesPath,partnerNationalStageBase,partnerStageCommand,partnerStagePath,portfolioMatchesScope,type NationalStage,type PartnerStageForm,type PartnerStagePortfolio} from './partner-national-stage-model';
import '../regional-calendar/regional-calendar.css';
import '../partner-event-drafts/partner-event-draft.css';
import './partner-national-stage.css';
import PartnerNationalIntakePanel from '../partner-national-intake/PartnerNationalIntakePanel';
import {countryIntakeUiAvailable} from '../partner-national-intake/gate';
import PartnerStageRegistrationSetup from '../partner-national-stage-setup/PartnerStageRegistrationSetup';
import {stageSetupUiAvailable} from '../partner-national-stage-setup/gate';
import './partner-national-admin-light.css';

type State='loading'|'ready'|'denied'|'error';
type Editor={prior:NationalStage|null;form:PartnerStageForm};
type Pending={scope:Pick<PartnerStagePortfolio,'countryCode'|'seriesCode'>;ack:NationalStage|null};
const sampleOperation='00000000-0000-4000-8000-000000000001';
const initial=(prior:NationalStage|null):PartnerStageForm=>({seasonId:prior?.seasonId??'',name:prior?.name??'',city:prior?.city??'',calendarDate:prior?.calendarDate??''});
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const denied=(e:unknown)=>[401,403,503].includes(statusOf(e)??0);
const formatDate=(date:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
const stageLabels:Record<NationalStage['status'],string>={DRAFT:'Черновик этапа',PUBLISHED:'Опубликован',COMPLETED:'Завершён',CANCELLED:'Отменён'};

export default function PartnerNationalStageWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const headerRef=useHeaderSize('--usd-member-header-size');
 const enabled=(path===partnerNationalStagesPath||path===partnerEventDraftPath)&&partnerNationalStageUiAvailable()&&canProbeRegionalCalendar(user);
 const [intakeStageId,setIntakeStageId]=useState(''),[setupEpoch,setSetupEpoch]=useState(0),[intakeBusy,setIntakeBusy]=useState(false),[setupBusy,setSetupBusy]=useState(false);
 const setupEnabled=enabled&&stageSetupUiAvailable();
 const intakeEnabled=enabled&&countryIntakeUiAvailable();
 const publishEnabled=enabled&&calendarPublicationUiAvailable();
 const withdrawEnabled=enabled&&calendarWithdrawalUiAvailable();
 const [state,setState]=useState<State>(enabled?'loading':'denied'),[data,setData]=useState<PartnerStagePortfolio|null>(null),[editor,setEditor]=useState<Editor|null>(null),[busy,setBusy]=useState(false),[detailLoading,setDetailLoading]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[reconcile,setReconcile]=useState(false),[publicationSelection,setPublicationSelection]=useState<NationalStage|null>(null),[withdrawalSelection,setWithdrawalSelection]=useState<NationalStage|null>(null),[publicationBusy,setPublicationBusy]=useState(false);
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false),writeLock=useRef(false),pending=useRef<Pending|null>(null),publicationLock=useRef(false),publicationRefreshNeeded=useRef(false);
 const current=(n:number)=>mounted.current&&!invalidated.current&&serial.current===n;
 function clear(next:State){
  if(publicationLock.current)publicationRefreshNeeded.current=true;
  serial.current++;setData(null);setEditor(null);setPublicationSelection(null);setWithdrawalSelection(null);setState(next);setDetailLoading(false);setNotice('');setError('');
 }
 function deny(){invalidated.current=true;pending.current=null;setReconcile(false);clear('denied')}
 async function refresh(preserveNotice=false){
  if(!enabled||!mounted.current||invalidated.current||writeLock.current||publicationLock.current||document.visibilityState==='hidden')return;
  const n=++serial.current;setData(null);setEditor(null);setPublicationSelection(null);setWithdrawalSelection(null);setDetailLoading(false);setState('loading');setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parsePartnerStagePortfolio(await apiGet<unknown>(partnerNationalStageBase));
   if(!next)throw Error('Invalid stage portfolio');
   if(!current(n))return;
   const op=pending.current;
   if(op){
    // Do not infer the success of a lost response from coincident form values.
    if(!portfolioMatchesScope(next,op.scope)){deny();return}
    if(op.ack&&next.stages.some(s=>matchesStageSnapshot(s,op.ack!))){setNotice('Этап сохранён. Запись подтверждена сервером.');pending.current=null;setReconcile(false)}
    else{setReconcile(true);setNotice('Сохранение не подтверждено. Показан актуальный список. Проверьте его перед следующим действием; автоматического повтора не было.')}
   }
   setData(next);setState('ready');
  }catch(e){if(current(n)){if(denied(e))deny();else{setState('error');setError('Не удалось получить подтверждённый список. Попробуйте обновить данные.')}}}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;let restoring=false;
  const expiry=()=>flushSync(deny);
  const clearPrivate=()=>clear(invalidated.current?'denied':'loading');
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clearPrivate);else if(!restoring)void refresh()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clearPrivate)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clearPrivate);void refresh()}};
  if(enabled)void refresh();else clear('denied');
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,user.id,path]);
 const locked=state!=='ready'||busy||detailLoading||reconcile||writeLock.current||publicationBusy||publicationLock.current;
 const seasons=data?.seasons.filter(canCreateSeasonStage)??[];
 const canCreate=!!data&&seasons.length>0&&data.stages.length<data.limit&&!locked&&!editor&&!publicationSelection&&!withdrawalSelection;
 const selectedSeason=data?.seasons.find(s=>s.id===editor?.form.seasonId);
 const preview=data&&editor?partnerStageCommand(data,editor.prior,editor.form,sampleOperation):null;
 const update=(patch:Partial<PartnerStageForm>)=>setEditor(old=>old?{...old,form:{...old.form,...patch}}:old);
 async function openEdit(item:NationalStage){
  if(!data||!canEditStage(data,item)||locked||editor||publicationSelection||withdrawalSelection)return;
  const snapshot=data,n=++serial.current;setDetailLoading(true);setError('');setNotice('');
  try{
   const stage=parsePartnerStage(await apiGet<unknown>(partnerStagePath(item.id)),snapshot,item.id);
   if(!stage||!matchesStageSnapshot(stage,item))throw Error('Stage changed');
   if(current(n)&&canEditStage(snapshot,stage))setEditor({prior:stage,form:initial(stage)});
  }catch(e){if(current(n)){if(denied(e))deny();else{setNotice('Этап изменился или недоступен. Сверяем список с сервером.');void refresh(true)}}}
  finally{if(current(n))setDetailLoading(false)}
 }
 async function save(event:FormEvent){
  event.preventDefault();
  if(!data||!editor||!preview||locked||invalidated.current||publicationSelection||withdrawalSelection)return;
  const snapshot=data,prior=editor.prior;let command;
  try{command=partnerStageCommand(snapshot,prior,editor.form,crypto.randomUUID())}catch{setError('Не удалось подготовить безопасную операцию.');return}
  if(!command)return;
  writeLock.current=true;setBusy(true);setReconcile(true);clear('loading');const n=serial.current;
  const op:Pending={scope:{countryCode:snapshot.countryCode,seriesCode:snapshot.seriesCode},ack:null};pending.current=op;
  try{
   const raw=prior?await apiPatchOnce<unknown>(partnerStagePath(prior.id),command):await apiPostOnce<unknown>(partnerNationalStageBase,command);
   if(mounted.current&&!invalidated.current&&pending.current===op)op.ack=confirmsPartnerStageWrite(raw,snapshot,prior,command);
  }catch(e){if(denied(e)&&mounted.current&&!invalidated.current)deny();else if(current(n))setNotice('Ответ сервера не подтверждён.')}
  finally{writeLock.current=false;if(mounted.current){setBusy(false);if(!invalidated.current&&document.visibilityState!=='hidden')void refresh();}}
 }
 function publicationBusyChanged(next:boolean){
  publicationLock.current=next;
  if(!mounted.current)return;
  setPublicationBusy(next);
  if(!next&&publicationRefreshNeeded.current){
   publicationRefreshNeeded.current=false;
   if(!invalidated.current&&document.visibilityState!=='hidden')void refresh();
  }
 }
 function publicationRefresh(message?:string){
  if(!mounted.current||invalidated.current)return;
  setPublicationSelection(null);setWithdrawalSelection(null);
  if(message)setNotice(message);
  void refresh(true);
 }
 return <div className="participant-portal usd-member regional-calendar-workspace partner-draft-workspace national-stage-workspace partner-admin-scope">
  <header ref={headerRef} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go(regionalCalendarPath)}><ArrowLeft size={16} aria-hidden/>К календарю</button><strong>USD · ЭТАПЫ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/>Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content partner-draft-content">
   <section className="participant-section partner-draft-intro"><div className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={16} aria-hidden/> АДМИНИСТРИРОВАНИЕ СТРАНЫ</span><h1>{data?'Этапы · '+regionalCountryName(data.countryCode):'Управление этапами'}</h1>{data&&<p className="partner-draft-scope">Национальная серия</p>}</div>{enabled&&!invalidated.current&&<button type="button" className="secondary-button compact" aria-label="Обновить этапы" onClick={()=>void refresh()} disabled={state==='loading'||busy||detailLoading||publicationBusy||intakeBusy||setupBusy}><RefreshCw size={15} aria-hidden/><span className="national-stage-refresh-label">Обновить</span></button>}</div><p>Создавайте и редактируйте этапы своей страны без согласования.</p></section>
   {!enabled?<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Управление этапами отключено в этой сборке или не разрешено для вашей учётной записи.</p><InternalLink href={regionalCalendarPath} go={go} className="secondary-button">К календарю</InternalLink></section>:null}
   {enabled&&state==='loading'&&<section className="participant-section" role="status" aria-busy="true">{busy?'Сохраняем этап…':'Проверяем полномочие и загружаем этапы…'}</section>}
   {enabled&&state==='denied'&&<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Право на управление страной не выдано, отозвано или выпуск отключён. Войдите заново после изменения полномочий.</p></section>}
   {enabled&&state==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить этапы</h2><p>{error}</p><button type="button" className="secondary-button" onClick={()=>void refresh()}>Повторить загрузку</button></section>}
   {data&&state==='ready'&&<>
    {(intakeEnabled||setupEnabled)&&data.stages.some(stage=>stage.status==='PUBLISHED')&&<section className="participant-section national-operations"><h2>Регистрация на месте</h2><label>Этап<select aria-label="Этап" disabled={intakeBusy||setupBusy} value={data.stages.some(s=>s.id===intakeStageId&&s.status==='PUBLISHED')?intakeStageId:''} onChange={event=>setIntakeStageId(event.target.value)}><option value="">Выберите опубликованный этап</option>{data.stages.filter(s=>s.status==='PUBLISHED').map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></section>}
    {setupEnabled&&data.stages.some(s=>s.id===intakeStageId&&s.status==='PUBLISHED')&&<PartnerStageRegistrationSetup key={'setup:'+user.id+':'+intakeStageId} stageId={intakeStageId} stageName={data.stages.find(s=>s.id===intakeStageId)!.name} onChange={()=>setSetupEpoch(epoch=>epoch+1)} disabled={intakeBusy} onBusyChange={setSetupBusy}/>}
    {intakeEnabled&&data.stages.some(s=>s.id===intakeStageId&&s.status==='PUBLISHED')&&<PartnerNationalIntakePanel key={user.id+':'+intakeStageId+':'+setupEpoch} scope={{countryCode:data.countryCode,seriesCode:data.seriesCode,stageId:intakeStageId}} stageName={data.stages.find(s=>s.id===intakeStageId)!.name} disabled={setupBusy} onBusyChange={setIntakeBusy}/>} 
    <section className="participant-section partner-draft-list" aria-label="Национальные этапы">
     <header className="participant-section-head"><div><h2>Этапы страны</h2><p>{data.stages.length?'Показано: '+data.stages.length:'Список пока пуст'}</p></div><button type="button" className="primary-button compact" disabled={!canCreate} onClick={()=>{setEditor({prior:null,form:initial(null)});setNotice('');setError('')}}><Plus size={16} aria-hidden/>Создать этап</button></header>
     <p className="national-stage-notice"><ShieldCheck size={16} aria-hidden/><span>{(intakeEnabled||setupEnabled)?'Регистрация настраивается отдельно для опубликованного этапа. Доступ проверяется сервером; платежи через сайт не проводятся.':publishEnabled&&withdrawEnabled?'Создание, публикация и отмена этапов — отдельные проверяемые действия. Регистрация и оплата этим режимом не открываются.':publishEnabled?'Сохраняется настоящий черновик этапа. Публикация в календаре — отдельное действие; регистрация и оплата закрыты.':withdrawEnabled?'Новая публикация пока отключена. Для ранее опубликованных этапов можно проверить возможность окончательной отмены.':'Сохраняется настоящий черновик этапа. Публикация, регистрация и оплата пока отключены.'}</span></p>
     {!seasons.length&&<p className="partner-draft-message" role="status">Нет разрешённых активных сезонов. Создание недоступно.</p>}
     {notice&&<p className="partner-draft-message" role="status">{notice}</p>}{error&&<p className="partner-draft-message" role="alert">{error}</p>}
     {reconcile&&<button className="secondary-button" type="button" disabled={busy||detailLoading} onClick={()=>{pending.current=null;setReconcile(false);setNotice('Список проверен. Новое действие разрешено.')}}>Проверил список, продолжить</button>}
     {detailLoading&&<p role="status">Сверяем выбранный этап…</p>}
     {publishEnabled&&publicationSelection&&<PartnerStageCalendarPublicationPanel key={publicationSelection.id+':'+publicationSelection.revision} stage={publicationSelection} disabled={busy||detailLoading||reconcile} onClose={()=>{if(!publicationLock.current)setPublicationSelection(null)}} onBusyChange={publicationBusyChanged} onRefresh={publicationRefresh} onDenied={deny}/>}
     {withdrawEnabled&&withdrawalSelection&&<PartnerStageCalendarWithdrawalPanel key={withdrawalSelection.id+':'+withdrawalSelection.revision} stage={withdrawalSelection} disabled={busy||detailLoading||reconcile} onClose={()=>{if(!publicationLock.current)setWithdrawalSelection(null)}} onBusyChange={publicationBusyChanged} onRefresh={publicationRefresh} onDenied={deny}/>}
     {editor&&<form className="partner-draft-form" onSubmit={save} aria-label={editor.prior?'Редактирование этапа':'Новый этап'}>
      <div className="partner-draft-form-heading"><CalendarPlus size={18} aria-hidden/><h3>{editor.prior?'Редактировать этап':'Новый этап'}</h3></div>
      <fieldset disabled={busy||detailLoading||reconcile}><legend className="sr-only">Данные этапа</legend>
       <label>Сезон{editor.prior?<span className="partner-draft-fixed">{selectedSeason?.year} · {selectedSeason?.name}</span>:<select required value={editor.form.seasonId} onChange={event=>update({seasonId:event.target.value,calendarDate:''})}><option value="">Выберите активный сезон</option>{seasons.map(s=><option key={s.id} value={s.id}>{s.year} · {s.name}</option>)}</select>}</label>
       <label>Название<input required maxLength={160} value={editor.form.name} onChange={event=>update({name:event.target.value})}/></label>
       <label>Город (необязательно)<input maxLength={120} value={editor.form.city} onChange={event=>update({city:event.target.value})}/></label>
       <label>Дата проведения<input type="date" required disabled={!selectedSeason} min={selectedSeason?selectedSeason.year+'-01-01':undefined} max={selectedSeason?selectedSeason.year+'-12-31':undefined} value={editor.form.calendarDate} onChange={event=>update({calendarDate:event.target.value})}/></label>
      </fieldset>
      <div className="partner-draft-actions"><button type="submit" className="primary-button" disabled={!preview||locked}><Save size={16} aria-hidden/>Сохранить этап</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditor(null)}>Отмена</button></div>
     </form>}
     {!data.stages.length&&!editor?<div className="partner-draft-empty"><CalendarDays size={28} aria-hidden/><strong>Этапов пока нет</strong><p>{seasons.length?'Создайте первый этап своей серии.':'Дождитесь открытия активного сезона.'}</p></div>:<div className="partner-draft-rows">{data.stages.map(item=><article key={item.id} className="partner-draft-row"><div className="partner-draft-date"><CalendarDays size={17} aria-hidden/><time dateTime={item.calendarDate}>{formatDate(item.calendarDate)}</time></div><div className="partner-draft-row-main"><span className="partner-draft-badge">{stageLabels[item.status]}</span><h3>{item.stageNumber}. {item.name}</h3><span>{data.seasons.find(s=>s.id===item.seasonId)?.year} · {data.seasons.find(s=>s.id===item.seasonId)?.name}</span><span><MapPin size={14} aria-hidden/>{item.city??'Город не указан'}</span></div>{publishEnabled||withdrawEnabled?<div className="calendar-publication-row-actions">{canEditStage(data,item)?<button type="button" className="secondary-button compact" disabled={locked||!!editor||!!publicationSelection||!!withdrawalSelection} onClick={()=>void openEdit(item)}><Edit3 size={15} aria-hidden/>Редактировать</button>:<span className="national-stage-readonly">Только просмотр</span>}{publishEnabled&&(item.status==='DRAFT'||item.status==='PUBLISHED'||item.status==='CANCELLED')&&<button type="button" className="secondary-button compact" disabled={locked||!!editor||!!publicationSelection||!!withdrawalSelection} onClick={()=>{setNotice('');setError('');setPublicationSelection(item)}}>{item.status==='DRAFT'?'Проверить публикацию':item.status==='CANCELLED'?'История расписания':'Расписание'}</button>}{withdrawEnabled&&(item.status==='PUBLISHED'||item.status==='CANCELLED')&&<button type="button" className="secondary-button compact" disabled={locked||!!editor||!!publicationSelection||!!withdrawalSelection} onClick={()=>{setNotice('');setError('');setWithdrawalSelection(item)}}>{item.status==='PUBLISHED'?'Проверить отмену':'Причина отмены'}</button>}</div>:<>{canEditStage(data,item)?<button type="button" className="secondary-button compact" disabled={locked||!!editor} onClick={()=>void openEdit(item)}><Edit3 size={15} aria-hidden/>Редактировать</button>:<span className="national-stage-readonly">Только просмотр</span>}</>}</article>)}</div>}
    </section>
   </>}
  </main>
 </div>;
}
