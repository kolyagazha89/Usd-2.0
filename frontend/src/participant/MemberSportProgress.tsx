import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,TrendingUp} from 'lucide-react';
import {publicResultValue} from '../public-result-utils';
import {type Point,type SportEntry} from '../public/athlete-model';
import {usePublicResource} from '../public/use-public-resource';
import {measuredValue,memberProgressSeries,pointUnit,progressAxis,progressDate,progressDelta,progressLineSegments,progressSeriesLabel,progressSummary,progressWindow} from './member-progress-model';
import './member-sport-progress.css';

const recordPath=(classId:string)=>'/records/current?classId='+encodeURIComponent(classId);
function PointDetail({point,id}:{point:Point;id:string}){
 return <div id={id} className="member-progress-detail" role="status" aria-live="polite" aria-atomic="true"><div className="member-progress-detail-value"><span>Выбранный замер</span><strong>{measuredValue(point)}</strong></div><div><strong>{point.stage}</strong><p>{progressDate(point.date)} · {point.direction} · {point.className}</p>{point.car&&<p>{point.car}{point.configurationVersion?' · версия '+point.configurationVersion:''}</p>}</div></div>;
}
export default function MemberSportProgress({entries}:{entries:SportEntry[]}){
 const all=useMemo(()=>memberProgressSeries(entries),[entries]);
 const years=[...new Set(all.flatMap(s=>s.points.map(p=>p.year).filter((y):y is number=>typeof y==='number')))].sort((a,b)=>b-a);
 const cars=[...new Map(all.flatMap(s=>s.points).filter(p=>p.carId&&p.car).map(p=>[p.carId,p.car] as const))];
 const [year,Y]=useState(''),[car,C]=useState(''),[selected,S]=useState(''),[olderPages,O]=useState(0),[chosen,P]=useState(''),[width,W]=useState(340);
 const chart=useRef<HTMLDivElement>(null),detailId=useId();
 const series=all.map(s=>({...s,points:s.points.filter(p=>(!year||String(p.year)===year)&&(!car||p.carId===car))})).filter(s=>s.points.length);
 const active=series.find(s=>s.key===selected)??series[0],points=active?.points??[];
 const {latest,previous,best,delta,ambiguousOrder,latestDayKnown,latestDateTied,unknownDates}=progressSummary(points),axis=progressAxis(points.map(p=>p.value));
 const left=Math.max(58,Math.min(110,Math.max(...axis.ticks.map(t=>publicResultValue(t).length))*7+17)),right=36;
 const display=progressWindow(points,width,olderPages,left+right);
 const point=display.points.find(p=>p.id===chosen)??display.points.at(-1);
 const record=usePublicResource<{value:string;unit:string;classId:string;result?:{registration?:{rulesVersion?:string|null}}}[]>(active&&latest?recordPath(active.classId):'');
 const reference=record.data?.find(row=>row.classId===active?.classId&&row.unit===latest?.unit&&(row.result?.registration?.rulesVersion??null)===(latest?.rulesVersion??null)&&String(row.value??'').trim()!==''&&Number.isFinite(Number(row.value))&&Number(row.value)>=0);
 const reset=()=>{O(0);P('')};
 // The chart uses actual pixel width so axis labels and 44px hit areas never
 // shrink with an SVG viewBox. A bounded page avoids overlapping touch points.
 useEffect(()=>{
  const el=chart.current;if(!el)return;
  const measure=()=>{const n=Math.round(el.clientWidth);if(n>0)W(n)};measure();
  if(typeof ResizeObserver==='undefined'){window.addEventListener('resize',measure);return()=>window.removeEventListener('resize',measure)}
  const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();
 },[!!latest]);
 if(!all.length)return null;
 const symbol=latest?pointUnit(latest):'';
 const h=width<500?250:312,top=44,bottom=h-40,plotWidth=Math.max(140,width-left-right);
 const xy=display.points.map((p,i)=>({point:p,x:left+(display.points.length===1?plotWidth/2:i*plotWidth/(display.points.length-1)),y:bottom-(p.value-axis.min)/(axis.max-axis.min)*(bottom-top)}));
 const positions=new Map(xy.map(v=>[v.point.id,v]));
 const lines=progressLineSegments(display.points,points);
 const selectedPosition=point&&positions.get(point.id);
 const labelInset=point?Math.max(28,publicResultValue(point.value).length*4+8):28;
 const y=(value:number)=>bottom-(value-axis.min)/(axis.max-axis.min)*(bottom-top);
 return <section className="ath-panel member-progress-panel" aria-label="Динамика результатов" >
  <div className="ath-section-title"><TrendingUp size={22}/><h3>Динамика результатов</h3></div>
  <p className="member-progress-intro">История опубликованных замеров по классу, сезону и автомобилю.</p>
  <div className="ath-filter-row member-progress-filters"><label>Сезон<select aria-label="Сезон" value={year} onChange={e=>{Y(e.target.value);reset()}}><option value="">Все сезоны</option>{years.map(v=><option key={v}>{v}</option>)}</select></label>{cars.length>0&&<label>Автомобиль<select aria-label="Автомобиль" value={car} onChange={e=>{C(e.target.value);reset()}}><option value="">Все авто</option>{cars.map(([id,n])=><option value={id} key={id}>{n}</option>)}</select></label>}<label>Класс<select aria-label="Класс" value={active?.key??''} onChange={e=>{S(e.target.value);reset()}}>{!series.length&&<option value="">Нет замеров</option>}{series.map(s=><option value={s.key} key={s.key}>{progressSeriesLabel(s,all)}</option>)}</select></label></div>
  {latest&&best&&point?<>
   <dl className="member-progress-summary"><div><dt>{!latestDayKnown?'Замер без даты':latestDateTied?'Замер за последнюю дату':unknownDates?'Последний датированный':'Последний по дате'}</dt><dd>{measuredValue(latest)}</dd><small>{progressDate(latest.date)}</small></div><div><dt>Личный максимум</dt><dd>{measuredValue(best)}</dd><small>{progressDate(best.date)}</small></div><div><dt>К предыдущему замеру</dt><dd data-delta={delta===null?'unknown':delta>0?'positive':delta<0?'negative':'zero'}>{delta===null?'—':progressDelta(delta)+' '+symbol}</dd><small>{delta!==null&&previous?'От '+progressDate(previous.date):ambiguousOrder?'Порядок замеров не известен':'Нужен второй замер'}</small></div></dl>
   <div className="member-progress-board"><PointDetail point={point} id={detailId}/><div className="member-progress-chart-head"><div className="member-progress-legend"><span><i/>Замер</span><span className="member-progress-legend-active"><i/>Выбранный замер</span></div><small>{display.start+1}–{display.end} из {points.length} замеров</small></div>
   <div ref={chart} className="member-progress-plot" style={{height:h}}>
    <svg className="ath-chart member-progress-svg" viewBox={`0 0 ${width} ${h}`} preserveAspectRatio="none" role="img" aria-label={'График по датам этапов, '+active?.direction+' '+active?.className+', '+symbol}>
     <text x={14} y={17} className="member-progress-axis-unit">{symbol}</text>
     {axis.ticks.map(t=><g key={t}><line x1={left} x2={width-right} y1={y(t)} y2={y(t)} className="member-progress-gridline"/><text x={left-9} y={y(t)+4} textAnchor="end" className="member-progress-axis-label">{publicResultValue(t)}</text></g>)}
     <line x1={left} x2={width-right} y1={bottom} y2={bottom} className="member-progress-axis"/>
     {selectedPosition&&<line x1={selectedPosition.x} x2={selectedPosition.x} y1={top-8} y2={bottom} className="member-progress-crosshair"/>}
     {lines.map(line=><polyline key={line[0].id} points={line.map(p=>{const v=positions.get(p.id)!;return v.x+','+v.y}).join(' ')} className="member-progress-line"/>)}
     {xy.map(({point:p,x,y:py})=><g key={p.id}><line x1={x} x2={x} y1={bottom} y2={bottom+5} className="member-progress-axis"/><text x={x} y={bottom+18} textAnchor="middle" className="member-progress-axis-label">{progressDate(p.date,true)==='Дата не указана'?'—':progressDate(p.date,true)}</text><circle cx={x} cy={py} r={p.id===point.id?6:4} className={p.id===point.id?'member-progress-marker is-active':'member-progress-marker'}/></g>)}
     {selectedPosition&&<text x={Math.max(labelInset,Math.min(width-labelInset,selectedPosition.x))} y={selectedPosition.y-15} textAnchor="middle" className="member-progress-point-value">{publicResultValue(point.value)}</text>}
     <text x={left+plotWidth/2} y={h-7} textAnchor="middle" className="member-progress-axis-label">Дата этапа</text>
    </svg>
    <div className="member-progress-hit-layer" role="group" aria-label="Выбрать замер на графике">{xy.map(({point:p,x,y:py},index)=><button key={p.id} type="button" className="member-progress-hit" data-point={p.id} aria-label={`${progressDate(p.date)}, ${p.stage}, ${p.direction} ${p.className}, ${measuredValue(p)}`} aria-pressed={p.id===point.id} aria-controls={detailId} style={{left:x-22,top:py-22}} onFocus={()=>P(p.id)} onPointerEnter={e=>{if(e.pointerType==='mouse')P(p.id)}} onPointerUp={e=>{if(e.pointerType==='touch'||e.pointerType==='pen')P(p.id)}} onClick={()=>P(p.id)} onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const buttons=e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[data-point]'),next=e.key==='Home'?0:e.key==='End'?xy.length-1:index+(e.key==='ArrowLeft'?-1:1);buttons?.[Math.max(0,Math.min(xy.length-1,next))]?.focus()}}/>)}</div>
   </div>
   {display.maxPage>0&&<nav className="member-progress-pages" aria-label="Страницы графика"><button className="secondary-button compact" type="button" disabled={display.page===display.maxPage} onClick={()=>{O(display.page+1);P('')}}><ChevronLeft size={16}/> Более ранние</button><button className="secondary-button compact" type="button" disabled={display.page===0} onClick={()=>{O(display.page-1);P('')}}>Более поздние <ChevronRight size={16}/></button></nav>}
   </div>
   {reference&&<p className="member-progress-record">Рекорд этого класса: {publicResultValue(reference.value)} {symbol}.{latestDayKnown&&!latestDateTied&&!unknownDates&&<> Разница с последним замером: {progressDelta(latest.value-Number(reference.value))} {symbol}.</>}</p>}
   <details className="member-progress-table"><summary>Замеры на этой странице ({display.points.length})</summary><ul className="ath-point-list">{display.points.map(p=><li key={p.id}><button type="button" className="member-progress-list-select" aria-pressed={p.id===point.id} aria-controls={detailId} onClick={()=>P(p.id)}><span><strong>{p.stage}</strong><small>{progressDate(p.date)} · {p.direction} · {p.className}</small></span><b>{measuredValue(p)}</b></button></li>)}</ul></details>
   <small className="member-progress-note">Точки с известной датой идут по датам этапов; «—» означает неизвестную дату. Шаг между выступлениями равный, не пропорционален времени. Между замерами с неизвестным порядком линия не проводится. Сравниваются только одинаковые класс, направление, единица измерения и редакция правил.</small>
  </>:<p className="member-progress-none" role="status">Нет результатов для выбранных фильтров. Измените сезон или автомобиль.</p>}
 </section>;
}
