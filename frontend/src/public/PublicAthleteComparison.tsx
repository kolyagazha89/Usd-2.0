import {useEffect,useRef,useState} from 'react';
import {apiGet} from '../api';
import {athletePoints,filterAthletes,type Point} from './athlete-model';
import {headToHead} from './sport-next';
import {compareAthleteMeasurements} from './sport-insights';
import {personName} from './premium-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import './sport-insights.css';
export default function PublicAthleteComparison({people}:{people:any[]}){
 const [open,O]=useState(false),[query,Q]=useState(''),[selected,S]=useState<string[]>([]),[points,P]=useState<Point[][]|null>(null),[busy,B]=useState(false),[error,E]=useState(''),[year,Y]=useState('');
 const request=useRef(0);useEffect(()=>()=>{request.current++},[]);
 const change=(id:string)=>{request.current++;B(false);P(null);E('');S(old=>old.includes(id)?old.filter(x=>x!==id):old.length<2?[...old,id]:[old[0],id])};
 const load=async()=>{if(selected.length!==2||busy)return;const token=++request.current;B(true);E('');P(null);Y('');
  try{const rows=await Promise.all(selected.map(id=>apiGet<any>('/participants/'+encodeURIComponent(id))));if(token===request.current)P(rows.map(x=>athletePoints((x?.data??x)?.registrations??[])));}
  catch{if(token===request.current)E('Не удалось получить оба публичных профиля. Возможно, один из них закрыт.')}
  finally{if(token===request.current)B(false)}
 };
 const years=points?[...new Set(points.flat().flatMap(p=>typeof p.year==='number'?[p.year]:[]))].sort((a,b)=>b-a):[];
 const rows=points?compareAthleteMeasurements(points[0],points[1],year?Number(year):undefined):[];
 const meetings=points?headToHead(points[0],points[1],year?Number(year):undefined):[];
 const names=selected.map(id=>personName(people.find(p=>p.id===id)??{}));
 return <section className="ath-panel usd-sport-insights"><button type="button" className="u-btn u-quiet" aria-expanded={open} onClick={()=>O(v=>!v)}>{open?'Скрыть сравнение':'Сравнить спортсменов'}</button>{open&&<>
 <p>Выберите два публичных профиля. Сравниваем лучшие опубликованные замеры только в одинаковых классах и единицах. BassRace исключён.</p>
 <input type="search" aria-label="Найти спортсмена для сравнения" placeholder="Имя, команда, автомобиль" value={query} onChange={e=>Q(e.target.value)}/>
 <div className="usd-compare-selected">{selected.map(id=><button type="button" className="u-btn u-quiet" key={id} onClick={()=>change(id)}>{personName(people.find(p=>p.id===id)??{})} ×</button>)}</div>
 <div className="usd-compare-options">{query.trim()&&filterAthletes(people,{query}).slice(0,10).map(p=><button type="button" className="u-btn u-quiet" aria-pressed={selected.includes(p.id)} key={p.id} onClick={()=>change(p.id)}>{personName(p)}</button>)}</div>
 <button type="button" className="u-btn u-primary" disabled={selected.length!==2||busy} onClick={()=>void load()}>{busy?'Загрузка…':'Сравнить результаты'}</button>
 {error&&<p role="alert">{error}</p>}
 {points&&<><label>Сезон<select value={year} onChange={e=>Y(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>
 {!rows.length?<p>Нет сопоставимых опубликованных результатов.</p>:rows.map(row=><article className="usd-config-comparison" key={row.key}><div><small>{row.direction} · {row.className}</small><strong>{publicResultUnit(row.unit,{name:row.className,direction:{name:row.direction}})}</strong></div><div><small>{personName(people.find(p=>p.id===selected[0])??{})}</small><strong>{publicResultValue(row.left.value)}</strong></div><div><small>{personName(people.find(p=>p.id===selected[1])??{})}</small><strong>{publicResultValue(row.right.value)}</strong></div></article>)}</>}
 {points&&<details className="usd-head-to-head"><summary>Личные встречи · {meetings.length} сопоставимых выступлений</summary>{meetings.length?<><div className="passport-tags"><span>{names[0]}: выше замер {meetings.filter(x=>x.outcome==='left').length}</span><span>{names[1]}: выше замер {meetings.filter(x=>x.outcome==='right').length}</span><span>Равные: {meetings.filter(x=>x.outcome==='tie').length}</span></div><ol>{meetings.map(x=><li key={x.key}><strong>{x.left.stage} · {x.left.className}</strong><span>{names[0]}: {publicResultValue(x.left.value)} / {names[1]}: {publicResultValue(x.right.value)} {publicResultUnit(x.left.unit,{name:x.left.className,direction:{name:x.left.direction}})}</span></li>)}</ol><small>Один лучший замер каждого спортсмена на одном этапе в одном классе и единице. Это не официальный зачёт побед.</small></>:<p>Нет общих выступлений в сопоставимых классах.</p>}</details>}
 </>}</section>;
}
