import SeasonRetention,{type RetentionStats} from './SeasonRetention';
import SeasonDirectionCoverage from './SeasonDirectionCoverage';
import SeasonClassBreakdown,{type SeasonClassRow} from './SeasonClassBreakdown';
import SeasonParticipation from './SeasonParticipation';
import SeasonStageTrends,{type StageTrends} from './SeasonStageTrends';
import {AdminEntityLink} from './AdminEntityLink';
import './season-report.css';
import {useEffect,useState} from 'react';
import {Printer} from 'lucide-react';
import {apiGet,listData} from '../api';
import {compareSeasonClasses} from './season-comparison';

type Totals={stages:number;registered:number;registrations:number;classEntries:number;actualParticipants:number;results:number;teams:number;podiums:number;records:number};
type SeasonReport={
 season:{id:string;name:string;year:number};generatedAt:string;totals:Totals;
 stages:Array<{id:string;name:string;stageNumber:number;registered:number;actual:number}>;
 directions:Array<{id:string;name:string;athletes:number;classEntries:number;actualAthletes:number;results:number;classes:SeasonClassRow[]}>;
 participation?:React.ComponentProps<typeof SeasonParticipation>['data'];
 stageTrends?:StageTrends;
 retention?:RetentionStats;
 notes:string[];
};
type StageOption={id:string;name:string;stageNumber:number};
type FilterOption={id:string;name:string};
type ReportFacets={directions:FilterOption[];classes:Array<FilterOption&{directionId:string}>;teams:FilterOption[]};
type FilterValues={direction:string;class:string;team:string};
type AppliedFacets={direction?:FilterOption;class?:FilterOption;team?:FilterOption};
const emptyFilters:FilterValues={direction:'',class:'',team:''};
const emptyFacets:ReportFacets={directions:[],classes:[],teams:[]};

type Comparison={baseline:SeasonReport;current:SeasonReport;changes:Record<keyof Totals,{difference:number;percent:number|null}>};
const labels:Record<keyof Totals,string>={
 stages:'Проведено этапов',registered:'Уникальных спортсменов с заявкой',registrations:'Активных регистраций',
 classEntries:'Заявок в классы',actualParticipants:'Спортсменов с результатами',results:'Результатов',
 teams:'Команд',podiums:'Подиумов',records:'Рекордов (без BassRace)',
};
const formatChange=(change:{difference:number;percent:number|null})=>
 (change.difference>0?'+':'')+change.difference+' · '+(change.percent===null?'н/д':(change.percent>0?'+':'')+change.percent+'%');
function SeasonReportPage({PageFrame,LoadingPage,ErrorPanel}:{PageFrame:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;ErrorPanel:React.ComponentType<any>}){
 const [seasons,setSeasons]=useState<Array<{id:string;name:string;year:number}>>([]);
 const [seasonId,setSeasonId]=useState(''),[baselineId,setBaselineId]=useState('');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [retryIndex,setRetryIndex]=useState(0);
 const retry=()=>setRetryIndex(value=>value+1);
 const [availableStages,setAvailableStages]=useState<StageOption[]>([]);
 const [stageDraft,setStageDraft]=useState<number[]>([]),[appliedStages,setAppliedStages]=useState<number[]>([]);
 const [loadedKey,setLoadedKey]=useState(''),[failedKey,setFailedKey]=useState('');
 const [missingBaseline,setMissingBaseline]=useState<number[]>([]),[missingBaselineFilters,setMissingBaselineFilters]=useState(false);
 const [facets,setFacets]=useState<ReportFacets>(emptyFacets),[confirmedFacets,setConfirmedFacets]=useState<AppliedFacets>({});
 const [facetDraft,setFacetDraft]=useState(emptyFilters),[appliedFacets,setAppliedFacets]=useState(emptyFilters);
 const [report,setReport]=useState<SeasonReport|null>(null),[comparison,setComparison]=useState<Comparison|null>(null);
 useEffect(()=>{if(seasonId)return;let alive=true;setLoading(true);setError('');apiGet<any>('/seasons').then(r=>{
  if(!alive)return;const rows=listData<{id:string;name:string;year:number}>(r).sort((a,b)=>b.year-a.year);
  setSeasons(rows);setSeasonId(rows[0]?.id||'');
 }).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Не удалось получить сезоны')}).finally(()=>{if(alive)setLoading(false)});
  return()=>{alive=false};
 },[retryIndex]);
 const compareId=baselineId!==seasonId?baselineId:'';
 const params=new URLSearchParams();
 if(compareId)params.set('compare',compareId);
 if(appliedStages.length)params.set('stages',appliedStages.join(','));
 for(const [key,value] of Object.entries(appliedFacets)){if(value)params.set(key,value)}
 const query=params.toString(),requestKey=seasonId+'?'+query;
 useEffect(()=>{if(!seasonId){setReport(null);return}let alive=true;setBusy(true);setError('');setFailedKey('');
  apiGet<any>('/statistics/season-report/'+encodeURIComponent(seasonId)+(query?'?'+query:'')).then(r=>{
   if(!alive)return;
   setReport(r.report||null);setComparison(r.comparison||null);setMissingBaseline(r.comparisonUnavailable?.missingStageNumbers||[]);
   setMissingBaselineFilters(r.comparisonUnavailable?.missingFilters===true);setFacets(r.facets||emptyFacets);setConfirmedFacets(r.appliedFilters||{});
   setAvailableStages(r.availableStages||r.report?.stages||[]);setLoadedKey(requestKey);
  }).catch(e=>{if(alive){setError(e instanceof Error?e.message:'Не удалось сформировать отчёт');setReport(null);setComparison(null);setFailedKey(requestKey)}}).finally(()=>{if(alive)setBusy(false)});
  return()=>{alive=false};
 },[seasonId,query,requestKey,retryIndex]);
 const selectedYear=seasons.find(s=>s.id===seasonId)?.year,baselineYear=seasons.find(s=>s.id===compareId)?.year;
 const changing=Boolean(seasonId&&loadedKey!==requestKey&&failedKey!==requestKey);
 const facetCount=Object.values(appliedFacets).filter(Boolean).length;
 const facetKeys=['direction','class','team'] as const;
 const dirty=stageDraft.join(',')!==appliedStages.join(',')||facetKeys.some(key=>facetDraft[key]!==appliedFacets[key]);
 const selectSeason=(id:string)=>{setSeasonId(id);if(baselineId===id)setBaselineId('');setStageDraft([]);setAppliedStages([]);setAvailableStages([]);setFacetDraft(emptyFilters);setAppliedFacets(emptyFilters);setFacets(emptyFacets)};
 const classOptions=facets.classes.filter(option=>!facetDraft.direction||option.directionId===facetDraft.direction);
 const changeDirection=(direction:string)=>setFacetDraft(current=>({...current,direction,class:direction&&facets.classes.find(option=>option.id===current.class)?.directionId!==direction?'':current.class}));
 const resetFilters=()=>{setStageDraft([]);setAppliedStages([]);setFacetDraft(emptyFilters);setAppliedFacets(emptyFilters)};
 const reportDirection=confirmedFacets.direction?.name;
 const reportClass=confirmedFacets.class?.name;
 const reportTeam=confirmedFacets.team?.name;
 const toggleStage=(number:number)=>setStageDraft(current=>current.includes(number)?current.filter(value=>value!==number):[...current,number].sort((a,b)=>a-b));
 const chartMax=Math.max(1,...(report?.stages.map(stage=>Math.max(stage.registered,stage.actual))||[]));
 const classComparison=comparison&&report?compareSeasonClasses(comparison.baseline,report):[];
 const metricOrder=['registered','actualParticipants','stages','results','registrations','classEntries','teams','podiums','records'] as const;
 const sections=[
  {id:'season-stages',label:'Этапы',show:true},
  {id:'season-directions',label:'Направления',show:Boolean(report?.directions.length)},
  {id:'season-classes',label:'Классы',show:true},
  {id:'season-class-compare',label:'Сравнение',show:Boolean(comparison)},
  {id:'season-retention',label:'Возвращаемость',show:Boolean(report?.retention)},
  {id:'season-trends',label:'Динамика',show:Boolean(report?.stageTrends)},
  {id:'season-participation',label:'Участие',show:Boolean(report?.participation)},
 ];

 return <PageFrame className="usd-season-report-page" title="Отчёт по сезону" subtitle="Участники, классы, направления и сравнение сезонов. Данные из USD без расчётной выручки."
  action={<button type="button" className="primary-button compact" disabled={!report||busy||loading||changing||dirty} onClick={()=>window.print()}><Printer size={16} aria-hidden="true"/>Печать / PDF</button>}>
  <section className="season-report-filters">
   <label>Сезон<select value={seasonId} onChange={event=>selectSeason(event.target.value)}><option value="">Выберите сезон</option>{seasons.map(s=><option value={s.id} key={s.id}>{s.year} · {s.name}</option>)}</select></label>
   <label>Сравнить с<select value={baselineId} onChange={event=>setBaselineId(event.target.value)}><option value="">Без сравнения</option>{seasons.filter(s=>s.id!==seasonId).map(s=><option value={s.id} key={s.id}>{s.year} · {s.name}</option>)}</select></label>
   {(availableStages.length>0||facets.directions.length>0||facets.teams.length>0)&&<details className="season-stage-filter">
    <summary>Фильтры отчёта · этапы: {appliedStages.length||'все'}{facetCount>0?' · доп. фильтров: '+facetCount:''}</summary>
    {availableStages.length>0&&<fieldset><legend>Этапы для отчёта</legend><p>Если ничего не выбрано, отчёт включает весь сезон. При сравнении используются те же номера этапов.</p>
     <div className="season-stage-choices">{availableStages.map(stage=><label key={stage.id}>
      <input type="checkbox" checked={stageDraft.includes(stage.stageNumber)} disabled={!stageDraft.includes(stage.stageNumber)&&stageDraft.length>=50} onChange={()=>toggleStage(stage.stageNumber)}/>
      <span>{stage.stageNumber}. {stage.name}</span>
     </label>)}</div>
    </fieldset>}
    {(facets.directions.length>0||facets.teams.length>0)&&<fieldset>
     <legend>Направление, класс и команда</legend>
     <div className="season-facet-controls">
      <label>Направление<select value={facetDraft.direction} onChange={event=>changeDirection(event.target.value)}><option value="">Все направления</option>{facets.directions.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
      <label>Класс<select value={facetDraft.class} onChange={event=>setFacetDraft(current=>({...current,class:event.target.value}))}><option value="">Все классы</option>{classOptions.map(option=><option key={option.id} value={option.id}>{!facetDraft.direction?(facets.directions.find(direction=>direction.id===option.directionId)?.name||'')+' · ':''}{option.name}</option>)}</select></label>
      <label>Команда<select value={facetDraft.team} onChange={event=>setFacetDraft(current=>({...current,team:event.target.value}))}><option value="">Все команды</option>{facets.teams.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
     </div>
     <p>Команды берутся из записи на момент инспекции, а не из текущего профиля.</p>
    </fieldset>}
    <div className="season-stage-actions">
     <button type="button" className="primary-button compact" disabled={!dirty||busy||changing} onClick={()=>{setAppliedStages(stageDraft);setAppliedFacets(facetDraft)}}>Применить фильтры</button>
     <button type="button" className="secondary-button compact" disabled={!stageDraft.length&&!appliedStages.length&&!facetCount&&!dirty} onClick={resetFilters}>Сбросить фильтры</button>
    </div>
   </details>}
  </section>
  {loading||busy||changing?<LoadingPage/>:error?<ErrorPanel message={error} retry={retry}/>:!report?<p className="muted">Пока нет данных для выбранного сезона.</p>:<article className="season-report-document" aria-label="Сводка сезона USD">
   <div className="season-report-intro"><strong>USD · Отчёт по сезону {selectedYear}</strong><small>Сформировано {new Date(report.generatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</small></div>
   <div className="season-report-scope"><span>Этапы: {appliedStages.length?report.stages.map(stage=>stage.stageNumber+'. '+stage.name).join(' · '):'весь сезон'}</span><span>Сравнение: {baselineYear||'нет'}</span>{reportDirection&&<span>Направление: {reportDirection}</span>}{reportClass&&<span>Класс: {reportClass}</span>}{reportTeam&&<span>Команда: {reportTeam}</span>}</div>
   {missingBaselineFilters&&<p className="season-report-coverage" role="status">Сравнение недоступно: в сезоне {baselineYear} нет сопоставимых данных для выбранного направления, класса или команды. Показаны данные только выбранного сезона.</p>}
   {missingBaseline.length>0&&<p className="season-report-coverage" role="status">Сравнение недоступно: в сезоне {baselineYear} нет этапов № {missingBaseline.join(', ')}. Показаны данные только выбранного сезона.</p>}
   <section aria-label="Итоги выбранного сезона">
    <h2 className="season-summary-title">Итоги выбранного сезона</h2>
    <div className="season-report-metrics">{metricOrder.map((key,index)=><div className="season-report-metric" data-primary={index<4||undefined} key={key}><span>{labels[key]}</span><strong>{report.totals[key].toLocaleString('ru-RU')}</strong>{comparison&&<small>К {comparison.baseline.season.year}: {formatChange(comparison.changes[key])}</small>}</div>)}</div>
   </section>
   <nav className="season-report-jump" aria-label="Разделы отчёта">
    {sections.filter(item=>item.show).map(item=><a href={'#'+item.id} key={item.id}>{item.label}</a>)}
   </nav>
   <section id="season-stages" className="season-report-section"><h2>Этапы сезона</h2>{report.stages.length>0&&<p className="season-stage-legend">На полосе: <span>с заявками</span> <b>с результатами</b></p>}<div className="season-report-table-wrap"><table><thead><tr><th>Этап</th><th>Спортсмены с заявками</th><th>С результатами</th></tr></thead><tbody>{report.stages.map(stage=><tr key={stage.id}><th scope="row"><AdminEntityLink kind="stage" id={stage.id}>{stage.stageNumber}. {stage.name}</AdminEntityLink></th><td data-label="С заявками">{stage.registered}</td><td data-label="С результатами"><span>{stage.actual}</span><svg className="season-stage-bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
     <rect width={stage.registered*100/chartMax} height="8" rx="2" fill="#cbd5e1"/><rect width={stage.actual*100/chartMax} height="8" rx="2" fill="#aa1936"/>
    </svg></td></tr>)}</tbody></table></div></section>
   <div id="season-directions"><SeasonDirectionCoverage current={report} baseline={comparison?.baseline}/></div>
   <div id="season-classes"><SeasonClassBreakdown directions={report.directions} filtered={Boolean(facetCount||appliedStages.length)}/></div>

   {comparison&&<section id="season-class-compare" className="season-report-section" aria-label="Сравнение классов двух сезонов">
    <h2>Динамика по классам · {comparison.baseline.season.year} → {report.season.year}</h2>
    <p>Сопоставляются только одинаковые идентификаторы классов внутри неизменённого направления. Новые, упразднённые или переименованные классы не сопоставимы без подтверждённой связи регламентов.</p>
    <div className="season-report-table-wrap"><table><thead><tr><th>Направление / класс</th><th>{comparison.baseline.season.year}: спортсменов</th><th>{report.season.year}: спортсменов</th><th>Изменение</th></tr></thead><tbody>
     {classComparison.map(row=><tr key={row.classId}>
      <th scope="row">{row.direction} · {row.className}{row.baselineName&&row.baselineName!==row.className&&<small>Ранее: {row.baselineName}</small>}</th>
      <td data-label="Базовый сезон">{row.baselineAthletes??'—'}</td><td data-label="Текущий сезон">{row.currentAthletes??'—'}</td>
      <td data-label="Изменение">{row.comparable?(row.difference!>0?'+':'')+row.difference+' · '+(row.percent===null?'н/д':(row.percent>0?'+':'')+row.percent+'%'):'не сопоставимы'}</td>
     </tr>)}
    </tbody></table></div>
   </section>}
   {report.retention&&<div id="season-retention"><SeasonRetention current={{data:report.retention,year:report.season.year}} baseline={comparison?.baseline.retention?{data:comparison.baseline.retention,year:comparison.baseline.season.year}:undefined}/></div>}
   {report.stageTrends&&<div id="season-trends"><SeasonStageTrends data={report.stageTrends} year={report.season.year} baseline={comparison?.baseline.stageTrends?{data:comparison.baseline.stageTrends,year:comparison.baseline.season.year}:undefined}/></div>}
   {report.participation&&<div id="season-participation"><SeasonParticipation key={report.season.id} data={report.participation}/></div>}
   <p className="season-report-notes">{report.notes.join(' ')}</p>
  </article>}
 </PageFrame>;
}
export default SeasonReportPage;
