import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,CheckCircle2,LogOut,RefreshCw,Search,UserRound,UsersRound} from 'lucide-react';
import {apiGet,apiPostOnce,type User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {canProbeRegionalCalendar,regionalCalendarPath,regionalCountryName} from '../regional-calendar/regional-calendar-model';
import {partnerJudgeRosterUiAvailable} from './country-judge-ui-gate';
import {readPartnerJudgeRoster} from './country-judge-ui-api';
import {candidatePath,grantJudgeCommand,parseJudgeCandidateInput,parseJudgeCandidate,parseJudgeReceipt,partnerJudgeAssignments,partnerJudgesPath,revokeJudgeCommand,revokePath,type JudgeCandidate,type JudgeAssignmentReceipt,type JudgeAssignmentRow,type GrantJudgeCommand,type RevokeJudgeCommand,type PartnerJudgeRoster} from './country-judge-ui-model';
import {judgeReadDenied,useCountryJudgeRead} from './use-country-judge-read';
import '../regional-calendar/regional-calendar.css';
import '../partner-national-stages/partner-national-admin-light.css';
import './country-judge.css';

type Pending={roster:Pick<PartnerJudgeRoster,'countryCode'|'seriesCode'|'release'>;kind:'grant'|'revoke';command:GrantJudgeCommand|RevokeJudgeCommand;prior:Pick<JudgeAssignmentRow,'assignmentId'>|null;receipt:JudgeAssignmentReceipt|null};
const sampleOperation='11111111-1111-4111-8111-111111111111';
export default function PartnerJudgesWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const enabled=path===partnerJudgesPath&&partnerJudgeRosterUiAvailable()&&canProbeRegionalCalendar(user);
 const header=useHeaderSize('--usd-member-header-size');
 const [input,I]=useState(''),[candidate,C]=useState<JudgeCandidate|null>(null),[selection,S]=useState(''),[searching,B]=useState(false),[candidateError,CE]=useState('');
 const [filter,Q]=useState<'all'|'active'|'history'>('all'),[visible,H]=useState(40);
 const [revoking,V]=useState<string|null>(null),[busy,W]=useState(false),[message,M]=useState(''),[problem,P]=useState('');
 const candidateGeneration=useRef(0),pending=useRef<Pending|null>(null),writeLock=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;candidateGeneration.current++;pending.current=null}},[]);
 function clearForm(){candidateGeneration.current++;I('');C(null);S('');B(false);CE('');V(null);M('');P('');Q('all');H(40)}
 const result=useCountryJudgeRead(enabled,user.id,readPartnerJudgeRoster,clearForm),data=result.data;
 useEffect(()=>{
  if(!data||busy||!pending.current)return;
  const op=pending.current;pending.current=null;
  const current=data.items.find(row=>row.operationId===op.command.operationId);
  const expectedStatus=op.kind==='grant'?'ACTIVE_JUDGE_CALENDAR':'REVOKED_JUDGE_CALENDAR';
  const scoped=data.countryCode===op.roster.countryCode&&data.seriesCode===op.roster.seriesCode&&data.release===op.roster.release;
  const command=op.command as GrantJudgeCommand;
  const matchesTarget=!!current&&(op.kind==='revoke'?current.assignmentId===op.prior?.assignmentId:
   current.stageId===command.stageId&&(current.participantId===command.participantId||current.participantId===null)&&current.assignmentId===(op.prior?.assignmentId??op.command.operationId));
  const matchesReceipt=!op.receipt||current&&current.assignmentId===op.receipt.assignmentId&&current.receiptDigest===op.receipt.receiptDigest&&current.operationId===op.receipt.operationId;
  if(scoped&&current&&matchesTarget&&matchesReceipt&&current.status===expectedStatus&&current.generation===op.command.expectedGeneration+1){
   M(op.kind==='grant'?'Судья назначен. Запись подтверждена сервером.':'Доступ отозван. Запись подтверждена сервером.');
  }else P('Не удалось подтвердить результат операции. Список обновлён. Проверьте назначение перед новым действием.');
 },[data,busy]);
 const candidateId=parseJudgeCandidateInput(input);
 async function lookup(event:FormEvent){
  event.preventDefault();if(!data||!candidateId||searching||busy)return;
  const query=candidateId,n=++candidateGeneration.current,authority=result.ticket();B(true);CE('');C(null);S('');
  try{
   const next=parseJudgeCandidate(await apiGet<unknown>(candidatePath(query)),query);
   if(mounted.current&&n===candidateGeneration.current&&result.isCurrent(authority)){if(!next)throw Error('Invalid candidate');C(next)}
  }catch(error){if(mounted.current&&n===candidateGeneration.current&&result.isCurrent(authority)){
   if(judgeReadDenied(error))result.invalidate();else CE('Публичный профиль не найден, недоступен или не может получить назначение.');
  }}finally{if(mounted.current&&n===candidateGeneration.current)B(false)}
 }
 async function write(kind:'grant'|'revoke'){
  if(!data||busy||writeLock.current||pending.current)return;
  const prior=kind==='revoke'?data.items.find(row=>row.assignmentId===revoking)??null:data.items.find(row=>row.participantId===candidate?.participantId&&row.stageId===(selection||null))??null;
  let command:GrantJudgeCommand|RevokeJudgeCommand|null=null;
  try{command=kind==='grant'&&candidate?grantJudgeCommand(data,candidate,selection||null,crypto.randomUUID()):kind==='revoke'&&prior?revokeJudgeCommand(data,prior.assignmentId,crypto.randomUUID()):null}
  catch{P('Не удалось создать идентификатор операции.');return}
  if(!command)return;
  const op:Pending={roster:{countryCode:data.countryCode,seriesCode:data.seriesCode,release:data.release},kind,command,prior:prior?{assignmentId:prior.assignmentId}:null,receipt:null};pending.current=op;writeLock.current=true;W(true);M('');P('');V(null);
  const ticket=result.ticket();
  try{op.receipt=parseJudgeReceipt(await apiPostOnce<unknown>(kind==='revoke'&&prior?revokePath(prior.assignmentId):partnerJudgeAssignments,command))}
  catch(error){if(result.isCurrent(ticket)&&judgeReadDenied(error)){pending.current=null;result.invalidate()}}
  finally{writeLock.current=false;if(mounted.current){void result.refresh();W(false)}}
 }
 const grantReady=!!(candidate&&data&&grantJudgeCommand(data,candidate,selection||null,sampleOperation));
 const label=(row:JudgeAssignmentRow)=>row.displayName??'Профиль недоступен для просмотра';
 const filtered=data?.items.filter(row=>filter==='all'||(filter==='active'?row.status==='ACTIVE_JUDGE_CALENDAR':row.status==='REVOKED_JUDGE_CALENDAR'))??[];
 return <div className="participant-portal usd-member regional-calendar-workspace partner-admin-scope country-judge-workspace">
  <header ref={header} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go(regionalCalendarPath)}><ArrowLeft size={16} aria-hidden/> К календарю</button><strong>USD · СУДЕЙСКАЯ КОМАНДА</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/> Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content">
   <section className="participant-section country-judge-intro"><div className="participant-section-head"><div><span className="eyebrow"><UsersRound size={16} aria-hidden/> УПРАВЛЕНИЕ СТРАНОЙ</span><h1>Судейская команда</h1>{data&&<p>{regionalCountryName(data.countryCode)} · только своя национальная серия</p>}</div>{enabled&&<button type="button" className="secondary-button compact" disabled={busy||result.status==='loading'||result.status==='denied'} onClick={()=>void result.refresh()}><RefreshCw size={15} aria-hidden/> Обновить</button>}</div><p>Назначение открывает судье только просмотр календаря своей страны или этапа. Инспекция и внесение результатов не входят в этот выпуск.</p></section>
   {!enabled?<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Сборка или ссылка не разрешает работу с судейскими назначениями.</p><InternalLink href={regionalCalendarPath} go={go} className="secondary-button">К календарю</InternalLink></section>:null}
   {enabled&&result.status==='loading'&&<section className="participant-section" role="status" aria-busy="true">Сверяем полномочие и список судей…</section>}
   {enabled&&result.status==='denied'&&<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Полномочие могло быть отозвано. Войдите заново. Другие данные не подставляются.</p></section>}
   {enabled&&result.status==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить список судей</h2><p>Сервер не подтвердил полный список. Назначения недоступны до свежей проверки.</p><button type="button" className="secondary-button" onClick={()=>void result.refresh()}>Повторить загрузку</button></section>}
   {data&&result.status==='ready'&&<>
    <section className="participant-section country-judge-assign" aria-label="Новое назначение судьи">
     <header className="participant-section-head"><div><h2>Назначить судью</h2><p>Найдите участника по точной ссылке на открытый профиль USD. Закрытые и неподходящие аккаунты не отображаются.</p></div></header>
     <form className="country-judge-search" onSubmit={lookup}><label>Ссылка на профиль или ID<input autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={400} value={input} disabled={busy} placeholder="https://usd-russia.ru/participants/…" onChange={event=>{candidateGeneration.current++;I(event.target.value);C(null);S('');CE('');B(false)}}/></label><button type="submit" className="secondary-button" disabled={!candidateId||busy||searching}><Search size={16} aria-hidden/>{searching?'Проверяем…':'Найти участника'}</button></form>
     {candidateError&&<p className="country-judge-notice" role="alert">{candidateError}</p>}
     {candidate&&<div className="country-judge-candidate"><div className="country-judge-person"><UserRound size={22} aria-hidden/><div><strong>{candidate.displayName}</strong><small>Публичный профиль подтверждён</small></div></div><label>Область назначения<select value={selection} disabled={busy} onChange={event=>S(event.target.value)}><option value="">Вся страна</option>{data.stages.map(stage=><option key={stage.id} value={stage.id}>{stage.name} · {stage.status==='DRAFT'?'черновик':'опубликован'}</option>)}</select></label><p className="country-judge-help">Судья получит доступ к календарю выбранной области. Действующий сеанс может потребовать повторного входа.</p><button type="button" className="primary-button" disabled={!grantReady||busy} onClick={()=>void write('grant')}>{busy?'Сохраняем…':'Назначить судью'}</button>{!grantReady&&<p role="status">Такое назначение уже активно или недоступно для изменения.</p>}</div>}
    </section>
    <section className="participant-section country-judge-list" aria-label="Назначения судей"><div className="participant-section-head"><div><h2>Назначения</h2><p>Активных: {data.items.filter(row=>row.status==='ACTIVE_JUDGE_CALENDAR').length} · история: {data.items.filter(row=>row.status==='REVOKED_JUDGE_CALENDAR').length}</p></div></div>
     {data.items.length>0&&<div className="country-judge-filter"><label>Показать<select value={filter} disabled={busy} onChange={event=>{Q(event.target.value as 'all'|'active'|'history');H(40);V(null)}}><option value="all">Все назначения</option><option value="active">Действующие</option><option value="history">История</option></select></label></div>}
     {message&&<p className="country-judge-notice country-judge-success" role="status"><CheckCircle2 size={17} aria-hidden/>{message}</p>}{problem&&<p className="country-judge-notice" role="alert">{problem}</p>}
     {!filtered.length?<div className="country-judge-empty"><UsersRound size={32} aria-hidden/><strong>{data.items.length?'В этой группе нет назначений':'Назначений пока нет'}</strong><p>{data.items.length?'Измените фильтр.':'Найдите первого участника и выберите нужную область.'}</p></div>:filtered.slice(0,visible).map(row=><article className="country-judge-row" key={row.assignmentId}><div className="country-judge-person"><UserRound size={20} aria-hidden/><div><strong>{label(row)}</strong><small>{row.stageId?row.stageName??'Этап недоступен':'Вся страна'}</small><span className={'country-judge-badge '+(row.status==='ACTIVE_JUDGE_CALENDAR'?'is-active':'')}>{row.status==='ACTIVE_JUDGE_CALENDAR'?'Назначен':'Доступ отозван'}</span></div></div>{row.status==='ACTIVE_JUDGE_CALENDAR'&&row.editable&&<div className="country-judge-row-actions">{revoking===row.assignmentId?<><p>Закрыть доступ к этой области?</p><button type="button" className="primary-button compact" disabled={busy} onClick={()=>void write('revoke')}>Отозвать доступ</button><button type="button" className="secondary-button compact" disabled={busy} onClick={()=>V(null)}>Отмена</button></>:<button type="button" className="secondary-button compact" disabled={busy||!!revoking} onClick={()=>V(row.assignmentId)}>Отозвать</button>}</div>}</article>)}
     {filtered.length>visible&&<button type="button" className="secondary-button" onClick={()=>H(value=>value+40)}>Показать ещё · {filtered.length-visible}</button>}
    </section>
   </>}
  </main>
 </div>;
}
