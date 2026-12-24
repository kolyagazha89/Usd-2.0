import {useState} from 'react';
import {Link} from './PremiumUI';
import {diffConfigurationVersions} from '../participant/configuration-diff';
import {seasonPerformance,configurationTimeline,configurationPerformance} from './sport-insights';
import {athletePoints,type Point} from './athlete-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import './sport-insights.css';
const measure=(p:Point)=>publicResultValue(p.value)+' '+publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
const diff=(delta:number,p:Point)=>(delta>0?'+':'')+publicResultValue(delta)+' '+publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
export function SeasonPerformance({points}:{points:Point[]}){
 const rows=seasonPerformance(points);if(!rows.length)return null;
 return <section className="ath-panel usd-sport-insights"><h3>Сравнение сезонов</h3><div className="usd-season-rows">{rows.map(row=><article key={row.year}><strong>{row.year}</strong><dl><div><dt>Этапы</dt><dd>{row.stages}</dd></div><div><dt>Замеры</dt><dd>{row.performances}</dd></div><div><dt>Победы</dt><dd>{row.wins}</dd></div><div><dt>Подиумы</dt><dd>{row.podiums}</dd></div></dl></article>)}</div><small>По опубликованным результатам. Не официальный зачёт сезона.</small></section>;
}
function SnapshotChanges({before,after}:{before:any;after:any}){
 const fields=['audioComponents','amplifiers','headUnits','batteries','generators'];
 if(!before||!after||!fields.every(key=>Array.isArray(before[key])&&Array.isArray(after[key])))return <small>Детальный состав сохранён не полностью.</small>;
 const sections=diffConfigurationVersions(before,after);
 if(!sections.length)return <small>В сравниваемых полях нет изменений.</small>;
 return <details><summary>Что поменялось</summary>{sections.map(section=><div key={section.key}><strong>{section.title}</strong><ul>{section.changes.map((c,i)=><li key={i}>{c.label}: {c.before} → {c.after}</li>)}</ul></div>)}</details>;
}
export function ConfigurationTimeline({entries}:{entries:any[]}){
 const [year,setYear]=useState(''),[limit,setLimit]=useState(8);
 const points=athletePoints(entries);
 const years=[...new Set(points.flatMap(point=>typeof point.year==='number'?[point.year]:[]))].sort((a,b)=>b-a);
 const versions=configurationPerformance(entries,points.filter(point=>!year||String(point.year)===year));
 const rows=configurationTimeline(entries,points).filter(row=>!year||String(row.after.year)===year||String(row.before.year)===year);
 const byId=new Map(entries.map(entry=>[entry.id,entry]));
 if(!versions.length&&!year)return <p className="usd-sport-note">Связанные с конфигурацией замеры появятся здесь после публикации результатов.</p>;
 return <section className="ath-panel usd-sport-insights">
  <h3>История конфигураций</h3>
  {!!years.length&&<div className="ath-filter-row"><label>Сезон конфигурации<select value={year} onChange={event=>{setYear(event.target.value);setLimit(8);}}>
   <option value="">Все сезоны</option>{years.map(value=><option key={value}>{value}</option>)}
  </select></label></div>}
  {versions.length===0&&<p role="status">За этот сезон нет замеров с подтверждённой версией.</p>}
  {versions.slice(0,limit).map(({key,config,stages,best,count,years:versionYears})=><details key={key} className="usd-config-version">
   <summary>{config.name} · версия {config.version}</summary>
   <p>{versionYears.size>0&&<>Сезоны {[...versionYears].sort((a,b)=>a-b).join(', ')} · </>}Этапы {stages.size} · Замеры {count}</p>
   <ul className="ath-point-list">{[...best].map(([id,point])=><li key={id}>
    <span>{point.direction} · {point.className}</span>
    <strong>{measure(point)}</strong>
    <Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(point.stageId)}>{point.stage}</Link>
   </li>)}</ul>
  </details>)}
  {!!rows.length&&<h4>До и после изменения</h4>}
  {rows.slice(0,limit).map(row=><article className="usd-config-comparison" key={row.key}>
   <div><small>{row.before.stage} · {row.from.name} v{row.from.version}</small><strong>{measure(row.before)}</strong></div>
   <div><small>{row.after.stage} · {row.to.name} v{row.to.version}</small><strong>{measure(row.after)}</strong></div>
   <div><small>{row.after.direction} · {row.after.className}</small><strong>{diff(row.delta,row.after)}</strong></div>
   <SnapshotChanges before={byId.get(row.before.registrationId)?.configurationSnapshot} after={byId.get(row.after.registrationId)?.configurationSnapshot}/>
  </article>)}
  {Math.max(rows.length,versions.length)>limit&&<button type="button" className="u-btn u-quiet" onClick={()=>setLimit(value=>value+8)}>Показать ещё версии и замеры</button>}
 </section>;
}
