import {useEffect,useRef,useState,type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {ArrowLeft,CalendarDays,CalendarPlus,Edit3,LogOut,MapPin,Plus,RefreshCw,Save,ShieldCheck} from 'lucide-react';
import {apiGet,apiPatchOnce,apiPostOnce,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar,regionalCalendarPath,regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {partnerEventDraftUiAvailable} from './partner-event-draft-gate';
import {civilDateLabel,confirmsProposalCommand,parsePartnerPortfolio,parsePartnerProposal,partnerEventDraftPath,partnerProposalBase,partnerProposalPath,portfolioScopeMatches,proposalCommand,recipientProposalEditable,type PartnerPortfolio,type Proposal,type ProposalCommand,type ProposalForm} from './partner-event-draft-model';
import '../regional-calendar/regional-calendar.css';
import './partner-event-draft.css';
type Editor={prior:Proposal|null;form:ProposalForm};
type Pending={data:PartnerPortfolio;prior:Proposal|null;command:ProposalCommand;responseConfirmed:boolean};
type State='loading'|'ready'|'denied'|'error';
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const deniedStatus=(e:unknown)=>[401,403,404,503].includes(statusOf(e)??0);
const sampleOperation='00000000-0000-4000-8000-000000000001';
const dateFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const initialForm=(p:Proposal|null):ProposalForm=>p?{seasonId:p.seasonId,name:p.name,city:p.city??'',calendarDate:p.calendarDate}:{seasonId:'',name:'',city:'',calendarDate:''};
export default function PartnerEventDraftWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const headerRef=useHeaderSize('--usd-member-header-size');
 const requireReviewProof=import.meta.env?.VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE==='proposal-central-review-v1';
 const enabled=path===partnerEventDraftPath&&partnerEventDraftUiAvailable()&&canProbeRegionalCalendar(user);
 const [data,setData]=useState<PartnerPortfolio|null>(null),[state,setState]=useState<State>(enabled?'loading':'denied'),[editor,setEditor]=useState<Editor|null>(null),[detailLoading,setDetailLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const terminalSeen=useRef(new Set<string>());
 const mounted=useRef(false),serial=useRef(0),invalidated=useRef(false),writeLock=useRef(false),pending=useRef<Pending|null>(null);
 const current=(n:number)=>mounted.current&&!invalidated.current&&serial.current===n;
 function clear(next:State='loading'){serial.current++;setData(null);setEditor(null);setDetailLoading(false);setError('');setNotice('');setState(next)}
 function deny(){invalidated.current=true;pending.current=null;clear('denied')}
 async function refresh(preserveNotice=false){
  if(!enabled||!mounted.current||invalidated.current||writeLock.current||document.visibilityState==='hidden')return;
  const n=++serial.current;setState('loading');setData(null);setEditor(null);setDetailLoading(false);setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parsePartnerPortfolio(await apiGet<unknown>(partnerProposalBase));if(!next)throw Error('Invalid proposal portfolio');
   if(!current(n))return;
   const operation=pending.current;
   if(operation){
    const receipt=next.items.find(item=>item.operationId===operation.command.operationId)??null;
    const confirmed=portfolioScopeMatches(next,operation.data)&&confirmsProposalCommand(receipt,operation.command,operation.prior,operation.data);
    setNotice(confirmed?(receipt?.review?.decision==='APPROVED_DRAFT'?'Предложение уже рассмотрено: создан неопубликованный черновик этапа.':receipt?.review?.decision==='REJECTED'?'Предложение уже рассмотрено и отклонено.':'Черновик подтверждён сервером. Этап не создан и не опубликован.'):operation.responseConfirmed?'Ответ о сохранении был подтверждён, но журнал уже изменился. Показано текущее состояние.':'Сохранение не подтверждено. Показан актуальный список; автоматической повторной записи не было.');
    pending.current=null;
   }
   for(const p of next.items)if(p.review)terminalSeen.current.add(p.id);
   setData(next);setState('ready');
  }catch(e){if(current(n)){if(deniedStatus(e)){deny()}else{setState('error');setError('Не удалось сверить предложения. Предыдущие данные не сохранены. Повторите загрузку.')}}}
 }
 useEffect(()=>{
  mounted.current=true;invalidated.current=false;let restoring=false;
  const expiry=()=>deny();
  const clearPrivate=()=>clear(invalidated.current?'denied':'loading');
  const visibility=()=>{if(document.visibilityState==='hidden')flushSync(clearPrivate);else if(!restoring)void refresh()};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted){restoring=true;flushSync(clearPrivate)}};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted){restoring=false;flushSync(clearPrivate);void refresh()}};
  if(enabled)void refresh();else clear('denied');
  window.addEventListener('usd:session-expired',expiry);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  return()=>{mounted.current=false;serial.current++;window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility)};
 },[enabled,user.id,path]);
 async function openEdit(item:Proposal){
  if(!recipientProposalEditable(item,requireReviewProof,terminalSeen.current.has(item.id))||!data||state!=='ready'||busy||detailLoading||writeLock.current||!data.items.some(row=>row.id===item.id))return;
  const snapshot=data,n=++serial.current;setDetailLoading(true);setEditor(null);setError('');setNotice('');
  try{
   const p=parsePartnerProposal(await apiGet<unknown>(partnerProposalPath(item.id)),snapshot);
   if(!p||p.id!==item.id||p.seasonId!==item.seasonId||p.replayed||p.generation<item.generation||p.generation===item.generation&&(p.revision!==item.revision||p.receiptDigest!==item.receiptDigest))throw Error('Stale proposal');
   if(!current(n))return;
   setData({...snapshot,items:snapshot.items.map(row=>row.id===p.id?p:row).sort((a,b)=>a.calendarDate.localeCompare(b.calendarDate)||a.id.localeCompare(b.id))});
   if(p.review)terminalSeen.current.add(p.id);
   if(!recipientProposalEditable(p,requireReviewProof,terminalSeen.current.has(p.id))){setNotice(p.review?'Предложение уже рассмотрено. Редактирование закрыто.':'Сервер не подтвердил статус рассмотрения. Редактирование недоступно.')}else setEditor({prior:p,form:initialForm(p)});
  }catch(e){if(current(n)){
   if([401,403,503].includes(statusOf(e)??0))deny();
   else {setNotice('Черновик изменился или недоступен. Список сверяется с сервером.');void refresh(true)}
  }}finally{if(current(n))setDetailLoading(false)}
 }
 const canCreate=!!data&&data.seasons.length>0&&data.items.length<data.limit&&!busy&&!detailLoading&&state==='ready';
 const preview=editor&&data?proposalCommand(data,editor.prior,editor.form,sampleOperation):null;
 async function save(event:FormEvent){
  event.preventDefault();if(!data||!editor||!preview||state!=='ready'||writeLock.current||busy||detailLoading||invalidated.current)return;
  const snapshot=data,prior=editor.prior;let command:ProposalCommand|null;
  try{command=proposalCommand(snapshot,prior,editor.form,crypto.randomUUID())}catch{setError('Не удалось создать идентификатор операции.');return}
  if(!command)return;
  writeLock.current=true;setBusy(true);setNotice('');setError('');setEditor(null);setData(null);setState('loading');
  const op:Pending={data:snapshot,prior,command,responseConfirmed:false};pending.current=op;
  const n=++serial.current;
  try{
   const raw=prior?await apiPatchOnce<unknown>(partnerProposalPath(prior.id),command):await apiPostOnce<unknown>(partnerProposalBase,command);
   op.responseConfirmed=confirmsProposalCommand(parsePartnerProposal(raw,snapshot),command,prior,snapshot);
  }catch(e){if([401,403,503].includes(statusOf(e)??0)&&current(n))deny()}
  finally{
   writeLock.current=false;
   if(mounted.current){setBusy(false);if(!invalidated.current&&document.visibilityState!=='hidden')void refresh()}
  }
 }
 const seasonFor=(id:string)=>data?.seasons.find(s=>s.id===id);
 const selectedSeason=editor?seasonFor(editor.form.seasonId):null;
 const selectedDateLabel=selectedSeason&&editor?civilDateLabel(editor.form.calendarDate,selectedSeason.year):null;
 const update=(patch:Partial<ProposalForm>)=>setEditor(old=>old?{...old,form:{...old.form,...patch}}:old);
 return <div className="participant-portal usd-member regional-calendar-workspace partner-draft-workspace">
  <header ref={headerRef} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go(regionalCalendarPath)}><ArrowLeft size={16} aria-hidden/>К календарю</button><strong>USD · ПРЕДЛОЖЕНИЯ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/>Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content partner-draft-content">
   <section className="participant-section partner-draft-intro"><div className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={16} aria-hidden/> ЧЕРНОВИКИ · СОБСТВЕННЫЕ</span><h1>Предложения мероприятий</h1>{data&&<p className="partner-draft-scope">{regionalCountryName(data.countryCode)} · Национальная серия</p>}</div>{enabled&&!invalidated.current&&<button type="button" className="secondary-button compact" aria-label="Обновить предложения" onClick={()=>void refresh()} disabled={state==='loading'||busy||detailLoading}><RefreshCw size={15} aria-hidden/>Обновить</button>}</div><p>Предложите название, город и дату для своего сезона. Только центральное рассмотрение может создать неопубликованный черновик этапа.</p></section>
   {!enabled?<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Ссылка или сборка не разрешает работу с предложениями.</p><InternalLink href={regionalCalendarPath} go={go} className="secondary-button">К календарю</InternalLink></section>:null}
   {enabled&&state==='loading'&&<section className="participant-section" role="status" aria-busy="true">{busy?'Сохраняем предложение…':'Сверяем полномочие и предложения…'}</section>}
   {enabled&&state==='denied'&&<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Отдельное полномочие могло быть отозвано или выпуск отключён. После изменения полномочий войдите заново. Другие данные не подставляются.</p></section>}
   {enabled&&state==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить предложения</h2><p>{error}</p><button type="button" className="secondary-button" onClick={()=>void refresh()}>Повторить загрузку</button></section>}
   {data&&state==='ready'&&<>
    <section className="participant-section partner-draft-list" aria-label="Мои предложения">
     <header className="participant-section-head"><div><h2>Мои предложения</h2><p>{data.items.length?'Показано: '+data.items.length:'Список пока пуст'}</p></div><button type="button" className="primary-button compact" disabled={!canCreate||!!editor} onClick={()=>{setEditor({prior:null,form:initialForm(null)});setNotice('');setError('')}}><Plus size={16} aria-hidden/>Создать черновик</button></header>
     {!data.seasons.length&&<p className="partner-draft-message" role="status">Нет разрешённых активных сезонов. Создание недоступно.</p>}
     {notice&&<p className="partner-draft-message" role="status">{notice}</p>}{error&&<p className="partner-draft-message" role="alert">{error}</p>}
     {detailLoading&&<p role="status">Сверяем выбранный черновик…</p>}
     {editor&&<form className="partner-draft-form" onSubmit={save} aria-label={editor.prior?'Редактирование предложения':'Новое предложение'}>
      <div className="partner-draft-form-heading"><CalendarPlus size={18} aria-hidden/><h3>{editor.prior?'Редактирование предложения':'Новое предложение'}</h3></div>
      <fieldset disabled={busy||detailLoading}><legend className="sr-only">Данные предложения</legend>
       <label>Сезон{editor.prior?<span className="partner-draft-fixed">{selectedSeason?.year} · {selectedSeason?.name}</span>:<select required value={editor.form.seasonId} onChange={event=>update({seasonId:event.target.value,calendarDate:''})}><option value="">Выберите разрешённый сезон</option>{data.seasons.map(s=><option key={s.id} value={s.id}>{s.year} · {s.name}</option>)}</select>}</label>
       <label>Название<input required maxLength={160} value={editor.form.name} onChange={event=>update({name:event.target.value})}/></label>
       <label>Город (необязательно)<input maxLength={120} value={editor.form.city} onChange={event=>update({city:event.target.value})}/></label>
       <label>Дата проведения<input type="date" required disabled={!selectedSeason} min={selectedSeason?selectedSeason.year+'-01-01':undefined} max={selectedSeason?selectedSeason.year+'-12-31':undefined} value={editor.form.calendarDate} onChange={event=>update({calendarDate:event.target.value})}/>{selectedDateLabel&&<small role="status">Дата: {selectedDateLabel}</small>}</label>
      </fieldset>
      <div className="partner-draft-actions"><button type="submit" className="primary-button" disabled={!preview||busy}><Save size={16} aria-hidden/>Сохранить черновик</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditor(null)}>Отмена</button></div>
     </form>}
     {!data.items.length&&!editor?<div className="partner-draft-empty"><CalendarDays size={28} aria-hidden/><strong>Предложений пока нет</strong><p>{data.seasons.length?'Создайте первый черновик в доступном сезоне.':'Дождитесь открытия активного сезона.'}</p></div>:<div className="partner-draft-rows">{data.items.map(item=><article key={item.id} className="partner-draft-row"><div className="partner-draft-date"><CalendarDays size={17} aria-hidden/><time dateTime={item.calendarDate}>{dateFormat.format(new Date(item.calendarDate+'T12:00:00Z'))}</time></div><div className="partner-draft-row-main"><span className="partner-draft-badge">{item.review?.decision==='APPROVED_DRAFT'?'Создан неопубликованный черновик этапа':item.review?.decision==='REJECTED'?'Отклонено':(!recipientProposalEditable(item,requireReviewProof,terminalSeen.current.has(item.id)))?'Статус рассмотрения не подтверждён':'Черновик предложения'}</span><h3>{item.name}</h3><span>{seasonFor(item.seasonId)?.year} · {seasonFor(item.seasonId)?.name}</span><span><MapPin size={14} aria-hidden/>{item.city??'Город не указан'}</span>{item.review?.reason&&<span>{item.review.reason}</span>}</div><button type="button" className="secondary-button compact" disabled={busy||detailLoading||!!editor||item.generation>=256||!recipientProposalEditable(item,requireReviewProof,terminalSeen.current.has(item.id))} onClick={()=>void openEdit(item)}><Edit3 size={15} aria-hidden/>Редактировать</button></article>)}</div>}
    </section>
   </>}
  </main>
 </div>;
}
