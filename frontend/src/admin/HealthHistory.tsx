import {useEffect,useState} from 'react';
import {apiGet} from '../api';
type Point={at:number;cpu:number|null;cpuPeak:number|null;ram:number|null;apiRam:number|null;requests:number|null;errors:number|null};
type History={minutes:number;stepMinutes:number;startedAt:string;points:Point[]};
type Series={key:'cpu'|'ram'|'apiRam'|'requests';label:string;unit:string};
const series:Series[]=[{key:'cpu',label:'CPU Ubuntu',unit:'%'},{key:'ram',label:'RAM Ubuntu',unit:'%'},{key:'apiRam',label:'RAM API',unit:'%'},{key:'requests',label:'Запросы к API',unit:''}];
function Sparkline({points,item}:{points:Point[];item:Series}){
 const valid=points.flatMap(p=>p[item.key]===null?[]:[p[item.key]!]),maximum=item.unit==='%'?Math.max(100,...valid):Math.max(1,...valid);
 const x=(i:number)=>28+i*524/Math.max(1,points.length-1),y=(n:number)=>142-n/maximum*116;
 const paths:string[]=[];let segment='';
 for(let i=0;i<points.length;i++){const value=points[i][item.key];if(value===null){if(segment)paths.push(segment);segment='';continue}segment+=(segment?' L':'M')+x(i).toFixed(2)+' '+y(value).toFixed(2)}
 if(segment)paths.push(segment);
 return <article className="usd-health-chart"><div><strong>{item.label}</strong><span>{valid.length?('Макс. '+Math.max(...valid).toLocaleString('ru-RU',{maximumFractionDigits:1})+item.unit):'Нет истории'}</span></div>
 <svg viewBox="0 0 576 164" role="img" aria-label={item.label+' за выбранный период'}>{[0,.25,.5,.75,1].map(n=><g key={n}><line x1="28" x2="552" y1={y(n*maximum)} y2={y(n*maximum)} stroke="currentColor" opacity=".14"/><text x="0" y={y(n*maximum)+3} fontSize="10" fill="currentColor">{Math.round(n*maximum)}</text></g>)}{paths.map((d,i)=><path key={i} d={d} fill="none" stroke="#b4203a" strokeWidth="2.5" strokeLinejoin="round"/>)}
 {points.map((p,i)=>p[item.key]!==null?<circle key={p.at} cx={x(i)} cy={y(p[item.key]!)} r="2" fill="#b4203a"><title>{new Date(p.at).toLocaleString('ru-RU')}: {p[item.key]}{item.unit}</title></circle>:null)}</svg>
 <div><small>{points.length?new Date(points[0].at).toLocaleString('ru-RU',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}</small><small>{points.length?new Date(points[points.length-1].at).toLocaleString('ru-RU',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}</small></div></article>;
}
export default function HealthHistory({refresh}:{refresh:number}){
 const [period,P]=useState('hour'),[data,D]=useState<History|null>(null),[busy,B]=useState(false),[error,E]=useState(false);
 useEffect(()=>{let active=true;B(true);E(false);void apiGet<History>('/admin/system-health/history?period='+period).then(value=>{if(active)D(value)}).catch(()=>{if(active){E(true);D(null)}}).finally(()=>{if(active)B(false)});return()=>{active=false}},[period,refresh]);
 return <section className="panel usd-health-panel"><div className="usd-health-section-head"><div><h3>История нагрузки</h3><small>Показатели собираются раз в минуту с запуска API. После перезапуска история начинается заново.</small></div><div className="usd-health-period" role="group" aria-label="Период истории">{[['hour','Час'],['day','Сутки'],['week','Неделя']].map(([key,label])=><button type="button" className="secondary-button compact" aria-pressed={period===key} key={key} onClick={()=>{P(key);D(null)}}>{label}</button>)}</div></div>
 {busy&&<p role="status">Обновляем историю…</p>}{error&&<p role="alert">Не удалось загрузить историю нагрузки.</p>}{data&&<><small>Шаг графика: {data.stepMinutes} мин. Пропуски не заменяются нулями. Начало сбора: {new Date(data.startedAt).toLocaleString('ru-RU')}.</small><div className="usd-health-grid">{series.map(item=><Sparkline key={item.key} points={data.points} item={item}/>)}</div><details><summary>Числовые данные</summary><div className="table-wrap"><table className="data-table"><thead><tr><th>Время</th><th>CPU, %</th><th>Пик CPU, %</th><th>RAM, %</th><th>RAM API, %</th><th>Запросы</th><th>5xx</th></tr></thead><tbody>{data.points.filter(p=>p.cpu!==null||p.ram!==null||p.requests!==null).slice().reverse().map(p=><tr key={p.at}><td>{new Date(p.at).toLocaleString('ru-RU')}</td><td>{p.cpu??'—'}</td><td>{p.cpuPeak??'—'}</td><td>{p.ram??'—'}</td><td>{p.apiRam??'—'}</td><td>{p.requests??'—'}</td><td>{p.errors??'—'}</td></tr>)}</tbody></table></div></details></>}
 </section>;
}
