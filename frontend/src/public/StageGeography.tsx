import {useState} from 'react';
import {stageCoordinates,stageGeography} from './sport-next';
import {stageDate} from './premium-model';
import {Link} from './PremiumUI';
import './sport-next.css';

export default function StageGeography({stages}:{stages:any[]}){
 const [city,setCity]=useState(''),[selected,setSelected]=useState('');
 const groups=stageGeography(stages);
 if(!groups.length)return null;
 const active=groups.find(g=>g.key===city);
 const shown=(active?[active]:groups).flatMap(g=>g.stages);
 const points=shown.flatMap(s=>{const coord=stageCoordinates(s);return coord?[{stage:s,...coord}]:[]});
 const selectedPoint=points.find(p=>p.stage.id===selected);
 // A local coordinate plot, not a road map. No network geocoding or tracking.
 const minLat=Math.min(...points.map(p=>p.lat),55)-3,maxLat=Math.max(...points.map(p=>p.lat),55)+3;
 const minLon=Math.min(...points.map(p=>p.lon),65)-5,maxLon=Math.max(...points.map(p=>p.lon),65)+5;
 const x=(lon:number)=>32+(lon-minLon)/(maxLon-minLon)*536;
 const y=(lat:number)=>20+(maxLat-lat)/(maxLat-minLat)*224;
 return <details className="ath-panel usd-stage-geography"><summary>География соревнований · {groups.length} городов</summary>
  <div className="ath-filter-row"><label>Город проведения<select value={active?.key??''} onChange={e=>{setCity(e.target.value);setSelected('')}}><option value="">Все города</option>{groups.map(g=><option key={g.key} value={g.key}>{g.city} ({g.stages.length})</option>)}</select></label></div>
  <div className="passport-tags"><span>Этапов: {shown.length}</span><span>С координатами: {points.length}</span></div>
  {points.length>0&&<><svg viewBox="0 0 600 270" className="usd-geography-map" role="group" aria-label="Схема расположения этапов по сохранённым координатам">
  {[0,.25,.5,.75,1].map(n=><g key={n}><line x1="32" x2="568" y1={20+n*224} y2={20+n*224} stroke="currentColor" opacity=".15"/><line x1={32+n*536} x2={32+n*536} y1="20" y2="244" stroke="currentColor" opacity=".15"/><text x="0" y={24+n*224} fontSize="10" fill="currentColor">{(maxLat-n*(maxLat-minLat)).toFixed(1)}°</text><text x={32+n*536} y="262" textAnchor="middle" fontSize="10" fill="currentColor">{(minLon+n*(maxLon-minLon)).toFixed(1)}°</text></g>)}
  {points.map(p=><g key={p.stage.id} role="button" tabIndex={0} aria-label={String(p.stage.name||p.stage.city)} aria-pressed={selected===p.stage.id} onClick={()=>setSelected(p.stage.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(p.stage.id)}}}><circle cx={x(p.lon)} cy={y(p.lat)} r="12" fill="transparent"/><circle cx={x(p.lon)} cy={y(p.lat)} r={selected===p.stage.id?7:4} fill="#ef465e" stroke="white" strokeWidth="1.5"/><title>{p.stage.name} · {p.stage.city}</title></g>)}</svg>
  <small>Схема по координатам, без картографической подложки. Север сверху. Для этапов без координат точка не рисуется.</small>
  {selectedPoint&&<p><Link to={'/stages/'+encodeURIComponent(selectedPoint.stage.id)}>{selectedPoint.stage.name||selectedPoint.stage.city} ↗</Link></p>}</>}
  <div className="usd-geography-list">{shown.map(s=><div key={s.id}><Link to={'/stages/'+encodeURIComponent(s.id)}>{s.name||s.city}</Link><small>{s.city} · {stageDate(s.date)}</small>{!stageCoordinates(s)&&<small>Координаты не указаны</small>}</div>)}</div>
 </details>;
}
