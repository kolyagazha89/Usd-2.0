import {diffConfigurationVersions} from '../participant/configuration-diff';
import {seasonPerformance,configurationTimeline} from './sport-insights';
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
 const rows=configurationTimeline(entries,athletePoints(entries));if(!rows.length)return <p className="usd-sport-note">Для сравнения нужны опубликованные замеры одного класса и автомобиля с разными подтверждёнными версиями конфигурации.</p>;
 return <section className="ath-panel usd-sport-insights"><h3>Изменения конфигурации и результаты</h3>{rows.slice(0,10).map(row=><article className="usd-config-comparison" key={row.key}><div><small>{row.before.stage} · {row.from.name} v{row.from.version}</small><strong>{measure(row.before)}</strong></div><div><small>{row.after.stage} · {row.to.name} v{row.to.version}</small><strong>{measure(row.after)}</strong></div><div><small>{row.after.direction} · {row.after.className}</small><strong>{diff(row.delta,row.after)}</strong></div><SnapshotChanges before={entries.find(e=>e.id===row.before.registrationId)?.configurationSnapshot} after={entries.find(e=>e.id===row.after.registrationId)?.configurationSnapshot}/></article>)}<small>Сравнение сохранённых снимков на этапах, не доказательство причинно-следственной связи между оборудованием и результатом.</small></section>;
}
