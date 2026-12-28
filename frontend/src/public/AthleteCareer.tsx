import {useState} from 'react';
import {athleteSummary,type SportEntry} from './athlete-model';
import {EmptyState,Link} from './PremiumUI';
import {stageDate} from './premium-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';

export default function AthleteCareer({entries,member=false}:{entries:SportEntry[];member?:boolean}){
 const [season,setSeason]=useState('');
 const [direction,setDirection]=useState('');
 const [limit,setLimit]=useState(12);
 const {points,stages,performances}=athleteSummary(entries);
 if(!points.length){const empty=<EmptyState title="История выступлений пока пуста">Здесь появятся опубликованные результаты USD.</EmptyState>;return member?<section className="ath-panel athlete-career" aria-label="Спортивная карьера USD"><h2>Спортивная карьера</h2>{empty}</section>:empty;}
 const years=[...new Set(points.flatMap(point=>point.year==null?[]:[point.year]))].sort((a,b)=>b-a);
 const directions=[...new Set(points.map(point=>point.direction))].sort((a,b)=>a.localeCompare(b,'ru'));
 const debut=points.find(point=>/^\d{4}-\d{2}-\d{2}/.test(point.date))?.date.slice(0,4);
 const timeline=new Map<string,typeof points>();
 for(const point of [...points].reverse()){
  if((season&&String(point.year)!==season)||(direction&&point.direction!==direction))continue;
  const stage=timeline.get(point.stageId);
  if(stage)stage.push(point);
  else timeline.set(point.stageId,[point]);
 }
 return <section className="ath-panel athlete-career" aria-label="Спортивная карьера USD">
  <h2>Спортивная карьера</h2>
  <dl className="ath-metrics">
   {debut&&<div className="ath-metric"><dt>Первое выступление</dt><dd>{debut}</dd></div>}
   <div className="ath-metric"><dt>Сезонов</dt><dd>{years.length}</dd></div>
   <div className="ath-metric"><dt>Этапов</dt><dd>{stages}</dd></div>
   <div className="ath-metric"><dt>Выступлений</dt><dd>{performances}</dd></div>
  </dl>
  <div className="ath-filter-row">
   <label>Сезон<select value={season} onChange={event=>{setSeason(event.target.value);setLimit(12)}}><option value="">Все сезоны</option>{years.map(year=><option key={year}>{year}</option>)}</select></label>
   <label>Направление<select value={direction} onChange={event=>{setDirection(event.target.value);setLimit(12)}}><option value="">Все направления</option>{directions.map(name=><option key={name}>{name}</option>)}</select></label>
  </div>
  {timeline.size===0&&<p role="status">Для выбранных фильтров нет выступлений.</p>}
  <ol className="athlete-career__stages">{Array.from(timeline.values()).slice(0,limit).map(stage=><li key={stage[0].stageId}>
   <time dateTime={stage[0].date}>{stageDate(stage[0].date)}</time>
   <h3><Link to={'/results?stageId='+encodeURIComponent(stage[0].stageId)}>{stage[0].stage}</Link></h3>
   <ul>{stage.map(point=><li key={point.id}><div>
    <strong>{point.direction} · {point.className}</strong>
    {point.car&&<small>{point.car}{point.configurationVersion ? ' · версия '+point.configurationVersion : ''}</small>}
   </div><span>{publicResultValue(point.value)} {publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}})}</span></li>)}</ul>
  </li>)}</ol>
  {timeline.size>limit&&<button className="u-btn u-quiet" type="button" onClick={()=>setLimit(value=>value+12)}>Показать ещё этапы</button>}
 </section>;
}
