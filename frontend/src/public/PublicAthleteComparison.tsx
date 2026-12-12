import {usePublicResource} from './use-public-resource';
import {PublicReadError} from './PremiumUI';
import {useEffect,useRef,useState} from 'react';
import {apiGet} from '../api';
import {athletePoints,type Point} from './athlete-model';
import {headToHead} from './sport-next';
import {compareAthleteMeasurements} from './sport-insights';
import {personName} from './premium-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import './sport-insights.css';
export default function PublicAthleteComparison(){
 const [open,O]=useState(false),[query,Q]=useState(''),[slots,S]=useState<[string,string]>(['','']),[points,P]=useState<Point[][]|null>(null),[busy,B]=useState(false),[error,E]=useState(''),[year,Y]=useState('');
 const [search, setSearch] = useState('');
 const [chosen, setChosen] = useState<Record<string, any>>({});
 useEffect(() => {
  const timer=window.setTimeout(()=>setSearch(query.trim()),250);
  return ()=>window.clearTimeout(timer);
 },[query]);
 const resource=usePublicResource<{data:any[]}>(open&&search?'/participants/directory?q='+encodeURIComponent(search):'');
 const people=Object.values(chosen);
 const selected=slots.filter(Boolean);
 const request=useRef(0);useEffect(()=>()=>{request.current++},[]);
 const change=(id:string,slot?:number)=>{
  request.current++;B(false);P(null);E('');
  S(old=>{
   if(slot!==undefined)return slot===0?['',old[1]]:[old[0],''];
   if(old.includes(id)||old.every(Boolean))return old;
   return old[0]?[old[0],id]:[id,old[1]];
  });
 };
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
 <p>Выберите два публичных профиля. Сравниваем лучшие опубликованные замеры по совпадающим классам, единицам и редакциям правил. BassRace исключён.</p>
 <input type="search" aria-label="Найти спортсмена для сравнения" placeholder="Имя, команда, автомобиль" value={query} onChange={e=>Q(e.target.value)}/>
 <div className="usd-compare-selected" aria-label="Выбрано спортсменов">
  {slots.map((id,index)=><div className="usd-compare-slot" key={index}><small>Спортсмен {index+1}</small>
   <strong>{id?personName(people.find(p=>p.id===id)??{}):'Не выбран'}</strong>
   {id&&<button type="button" className="u-btn u-quiet" aria-label={'Убрать спортсмена '+(index+1)} onClick={()=>change(id,index)}>Убрать</button>}
  </div>)}
 </div>
 {selected.length===2&&<p>Чтобы сравнить другого спортсмена, освободите одно место.</p>}
 {resource.failed&&<PublicReadError retry={resource.retry}>Не удалось найти участников.</PublicReadError>}
 <div className="usd-compare-options">{query.trim()&&resource.data?.data.slice(0,10).map(p=><button type="button" className="u-btn u-quiet" aria-pressed={selected.includes(p.id)} disabled={selected.length===2||selected.includes(p.id)} key={p.id} onClick={()=>{setChosen(prev=>({...prev,[p.id]:p}));change(p.id)}}>{personName(p)}</button>)}</div>
 <button type="button" className="u-btn u-primary" disabled={selected.length!==2||busy} onClick={()=>void load()}>{busy?'Загрузка…':'Сравнить результаты'}</button>
 {error&&<p role="alert">{error}</p>}
 {points&&<><label>Сезон<select value={year} onChange={e=>Y(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>
 {!rows.length?<p>Нет сопоставимых опубликованных результатов.</p>:rows.map(row=><article className="usd-config-comparison" key={row.key}><div><small>{row.direction} · {row.className}</small><strong>{publicResultUnit(row.unit,{name:row.className,direction:{name:row.direction}})}</strong></div><div><small>{personName(people.find(p=>p.id===selected[0])??{})}</small><strong>{publicResultValue(row.left.value)}</strong></div><div><small>{personName(people.find(p=>p.id===selected[1])??{})}</small><strong>{publicResultValue(row.right.value)}</strong></div></article>)}</>}
 {points&&<details className="usd-head-to-head"><summary>Личные встречи · {meetings.length} сопоставимых выступлений</summary>{meetings.length?<><div className="passport-tags"><span>{names[0]}: выше замер {meetings.filter(x=>x.outcome==='left').length}</span><span>{names[1]}: выше замер {meetings.filter(x=>x.outcome==='right').length}</span><span>Равные: {meetings.filter(x=>x.outcome==='tie').length}</span></div><ol>{meetings.map(x=><li key={x.key}><strong>{x.left.stage} · {x.left.className}</strong><span>{names[0]}: {publicResultValue(x.left.value)} / {names[1]}: {publicResultValue(x.right.value)} {publicResultUnit(x.left.unit,{name:x.left.className,direction:{name:x.left.direction}})}</span></li>)}</ol><small>Один лучший замер каждого спортсмена на одном этапе в одном классе и единице. Это не официальный зачёт побед.</small></>:<p>Нет общих выступлений в сопоставимых классах.</p>}</details>}
 </>}</section>;
}
