import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,CalendarDays,LogOut,MapPin,RefreshCw,ShieldCheck} from 'lucide-react';
import type {User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {useHeaderSize} from '../navigation/useHeaderSize';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {judgeAssignmentUiAvailable} from './country-judge-ui-gate';
import {readJudgeAssignments,readSelectedJudgeCalendar} from './country-judge-ui-api';
import {judgeAssignmentsPath,type JudgeAssignment} from './country-judge-ui-model';
import {useCountryJudgeRead} from './use-country-judge-read';
import '../regional-calendar/regional-calendar.css';
import '../partner-national-stages/partner-national-admin-light.css';
import './country-judge.css';
import RegionalJudgeInspectionWorkspace from '../regional-inspection/RegionalJudgeInspectionWorkspace';
import RegionalJudgeMeasurementWorkspace from '../regional-measurement/RegionalJudgeMeasurementWorkspace';
import {countryJudgeOperationsUiAvailable} from './country-judge-operations-gate';

function Calendar({accountId,assignment,reloadAssignments}:{accountId:string;assignment:JudgeAssignment;reloadAssignments:()=>Promise<void>}){
 // Calendar read is keyed by the exact granted UUID and never by a free country/series parameter.
 const read=useCallback(()=>readSelectedJudgeCalendar(assignment),[assignment]);
 const result=useCountryJudgeRead(true,accountId+':'+assignment.assignmentId,read),calendar=result.data;
 const [operationalStageId,selectOperationalStage]=useState('');
 const operationsEnabled=countryJudgeOperationsUiAvailable();
 const selectedStage=calendar?.stages.find(stage=>stage.id===operationalStageId&&stage.status==='PUBLISHED');
 const seasons=calendar?[...new Map(calendar.stages.map(stage=>[stage.seasonId,{id:stage.seasonId,year:stage.year,name:stage.seasonName}])).values()]:[];
 const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
 return <>
  {result.status==='loading'&&<section className="participant-section" role="status" aria-busy="true">Проверяем выбранное назначение…</section>}
  {result.status==='denied'&&<section className="participant-section" role="alert"><h2>Назначение больше не подтверждено</h2><p>Доступ мог быть отозван. Другой календарь автоматически не подставляется.</p><button type="button" className="secondary-button" onClick={()=>void reloadAssignments()}>Обновить назначения</button></section>}
  {result.status==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить календарь</h2><p>Предыдущие данные не сохранены.</p><button type="button" className="secondary-button" onClick={()=>void reloadAssignments()}>Проверить назначения заново</button></section>}
  {calendar&&result.status==='ready'&&operationsEnabled&&calendar.stages.some(stage=>stage.status==='PUBLISHED')&&<section className="participant-section country-judge-calendar-selection"><h2>Рабочее место судьи</h2><p>Выберите опубликованный этап. Допуск к каждой операции проверяется отдельно.</p><div className="country-judge-calendar-fields"><label>Этап для судейства<select aria-label="Этап для судейства" value={selectedStage?.id??''} onChange={event=>selectOperationalStage(event.target.value)}><option value="">Выберите этап</option>{calendar.stages.filter(stage=>stage.status==='PUBLISHED').map(stage=><option key={stage.id} value={stage.id}>{stage.year} · {stage.name}</option>)}</select></label></div></section>}
  {calendar&&result.status==='ready'&&operationsEnabled&&selectedStage&&<><RegionalJudgeInspectionWorkspace key={'inspection:'+accountId+':'+assignment.assignmentId+':'+selectedStage.id} accountId={accountId} assignmentId={assignment.assignmentId} scope={{countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:selectedStage.id}} stageName={selectedStage.name}/><RegionalJudgeMeasurementWorkspace key={'measurement:'+accountId+':'+assignment.assignmentId+':'+selectedStage.id} accountId={accountId} assignmentId={assignment.assignmentId} scope={{countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:selectedStage.id}} stageName={selectedStage.name}/></>}
  {calendar&&result.status==='ready'&&(!calendar.stages.length?<section className="participant-section" role="status"><h2>Опубликованных этапов пока нет</h2><p>В выбранной области нет опубликованных или завершённых этапов. Черновики в календарь не подставляются.</p></section>:seasons.map(season=><section className="participant-section regional-calendar-season" key={season.id} aria-label={'Сезон '+season.year}><div className="participant-section-head"><h2>{season.year} · {season.name}</h2></div><div className="regional-calendar-stage-list">{calendar.stages.filter(stage=>stage.seasonId===season.id).map(stage=><article key={stage.id} className="regional-calendar-stage"><div className="regional-calendar-stage-number">{String(stage.stageNumber).padStart(2,'0')}</div><div><h3>{stage.name}</h3><span><CalendarDays size={15} aria-hidden/><time dateTime={stage.date.slice(0,10)}>{dateFormat.format(new Date(stage.date))}</time></span><span><MapPin size={15} aria-hidden/>{stage.city?.trim()||'Город не указан'}</span></div><span className="regional-calendar-status">{stage.status==='PUBLISHED'?'Опубликован':'Завершён'}</span></article>)}</div></section>))}
 </>
}
export default function JudgeAssignmentsWorkspace({user,path,go,onLogout}:{user:User;path:string;go:(path:string)=>void;onLogout:()=>Promise<void>}){
 const enabled=path===judgeAssignmentsPath&&judgeAssignmentUiAvailable()&&canProbeRegionalCalendar(user);
 const header=useHeaderSize('--usd-member-header-size'),[country,C]=useState(''),[selected,S]=useState('');
 const initial=useRef(true);
 const result=useCountryJudgeRead(enabled,user.id,readJudgeAssignments),items=result.data;
 const countries=items?[...new Map(items.map(row=>[row.countryCode,{code:row.countryCode,name:row.countryName}])).values()]:[];
 const currentCountry=countries.find(row=>row.code===country),allowed=items?.filter(row=>row.countryCode===currentCountry?.code)??[];
 const assignment=allowed.find(row=>row.assignmentId===selected);
 useEffect(()=>{
  if(!items)return;
  // Only a sole initial grant may be selected automatically. A revoked
  // selected grant never switches the judge to a different area silently.
  const current=items.find(row=>row.assignmentId===selected&&row.countryCode===country);
  if(current){initial.current=false;return}
  if(initial.current&&items.length===1){initial.current=false;C(items[0].countryCode);S(items[0].assignmentId);return}
  initial.current=false;
  if(!items.some(row=>row.countryCode===country))C('');
  S('');
 },[items,country,selected]);
 function changeCountry(code:string){
  const list=items?.filter(row=>row.countryCode===code)??[];
  const valid=!!list.length;
  C(valid?code:'');S(valid&&list.length===1?list[0].assignmentId:'');
 }
 function selectGrant(id:string){S(allowed.some(row=>row.assignmentId===id)?id:'')}
 return <div className="participant-portal usd-member regional-calendar-workspace partner-admin-scope country-judge-workspace judge-operational-scope">
  <header ref={header} className="participant-portal-header regional-calendar-header"><button type="button" className="secondary-button compact" onClick={()=>go('/participant')}><ArrowLeft size={16} aria-hidden/> Личный кабинет</button><strong>USD · КАЛЕНДАРЬ СУДЬИ</strong><button type="button" className="secondary-button compact" onClick={()=>void onLogout()}><LogOut size={15} aria-hidden/> Выйти</button></header>
  <main className="participant-portal-main regional-calendar-content">
   <section className="participant-section country-judge-intro"><div className="participant-section-head"><div><span className="eyebrow"><ShieldCheck size={16} aria-hidden/> ТОЛЬКО ЧТЕНИЕ</span><h1>Календарь судьи</h1><p>Выберите подтверждённое назначение. Доступ к чужим странам не предоставляется. Рабочие операции доступны только после отдельной проверки полномочий.</p></div>{enabled&&<button type="button" className="secondary-button compact" disabled={result.status==='loading'} onClick={()=>void result.refresh()}><RefreshCw size={15} aria-hidden/> Обновить</button>}</div></section>
   {!enabled?<section className="participant-section" role="status"><h2>Раздел недоступен</h2><p>Сборка, ссылка или аккаунт не разрешают использование календаря судьи.</p><InternalLink href="/participant" go={go} className="secondary-button">Вернуться в кабинет</InternalLink></section>:null}
   {enabled&&result.status==='loading'&&<section className="participant-section" role="status" aria-busy="true">Загружаем действующие назначения…</section>}
   {enabled&&result.status==='denied'&&<section className="participant-section" role="alert"><h2>Доступ не подтверждён</h2><p>Назначение могло измениться или быть отозвано. Войдите заново.</p></section>}
   {enabled&&result.status==='error'&&<section className="participant-section" role="alert"><h2>Не удалось загрузить назначения</h2><button type="button" className="secondary-button" onClick={()=>void result.refresh()}>Повторить загрузку</button></section>}
   {items&&result.status==='ready'&&(!items.length?<section className="participant-section" role="status"><h2>Нет действующих назначений</h2><p>Дождитесь назначения партнёром. Другие страны не подставляются.</p></section>:<>
    <section className="participant-section country-judge-calendar-selection" aria-label="Выбор назначения"><div className="participant-section-head"><div><h2>Моя область работы</h2><p>Доступных стран: {countries.length} · назначений: {items.length}</p></div></div>
     <div className="country-judge-calendar-fields"><label>Страна судейства<select value={currentCountry?.code??''} onChange={event=>changeCountry(event.target.value)}><option value="">Выберите назначенную страну</option>{countries.map(row=><option key={row.code} value={row.code}>{row.name}</option>)}</select></label>
      <label>Назначение<select value={assignment?.assignmentId??''} disabled={!currentCountry} onChange={event=>selectGrant(event.target.value)}><option value="">Выберите область работы</option>{allowed.map(row=><option key={row.assignmentId} value={row.assignmentId}>{row.stageId?row.stageName??'Назначенный этап':'Вся страна'}</option>)}</select></label></div>
     {assignment?<p role="status">Выбрано: {assignment.countryName} · {assignment.stageName??'Вся страна'}</p>:<p role="status">Календарь откроется после выбора действующего назначения.</p>}
    </section>
    {assignment&&<Calendar key={user.id+':'+assignment.assignmentId} accountId={user.id} assignment={assignment} reloadAssignments={result.refresh}/>}
   </>)}
  </main>
 </div>;
}
