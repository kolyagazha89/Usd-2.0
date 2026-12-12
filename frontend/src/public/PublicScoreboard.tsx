import CollapsibleFilters from '../CollapsibleFilters';
import {usePublicQuery} from './use-public-query';
import {useMemo,useState,type ReactNode} from 'react';
import {Search,Trophy,Share2,ArrowUpRight} from 'lucide-react';
import {EmptyState,Photo,Link} from './PremiumUI';
import {personName,stageDate} from './premium-model';
import {publicEntityPhotoSource} from './photo-source';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {publicResultValue} from '../public-result-utils';
import {groupProtocol,officialPlace,leaderGap,measurement,protocolMatches,scorePerson,type ProtocolGroup} from './scoreboard-model';
import './public-scoreboard.css';

const yearOf=(s:any)=>String(s.season?.year??new Date(s.date).getFullYear());
export function ResultsStagePicker({stages,value,onChange,formatDate}:{stages:any[];value:string;onChange:(id:string)=>void;formatDate:(date:any)=>string}){
 const [season,S]=usePublicQuery('season');
 const years=[...new Set(stages.map(yearOf).filter(y=>/^\d{4}$/.test(y)))].sort((a,b)=>Number(b)-Number(a));
 const visible=stages.filter(s=>!season||yearOf(s)===season||s.id===value).slice().sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime());
 return <div className="score-stage-picker"><label>Сезон<select value={season} onChange={e=>S(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label><label className="public-stage-select">Выберите этап<select value={value} onChange={e=>onChange(e.target.value)}><option value="">Выберите этап</option>{visible.map(s=><option key={s.id} value={s.id}>{s.name} · {formatDate(s.date)}</option>)}</select></label></div>;
}
function Podium({group}:{group:ProtocolGroup}){
 const places=[2,1,3].map(place=>({place,rows:group.rows.filter(r=>officialPlace(r)===place&&measurement(r)!==null)}));
 if(!places.some(p=>p.rows.length))return null;
 return <><div className="score-podium-label"><Trophy size={18}/> Пьедестал</div><div className="score-podium" aria-label={'Пьедестал '+group.name}>{places.map(({place,rows})=><div key={place} className={'score-podium-slot score-place-'+place}>{rows.map((r,i)=>{
  const p=scorePerson(r),name=personName(p),publicProfile=p?.id&&p.publicProfileAvailable===true;
  return <div className="score-medalist" key={r.id??i}><Photo kind="participant" src={p?.isPublic===true&&publicProfile?publicEntityPhotoSource('PARTICIPANT_PHOTO',p,getPublicEntityPhotoUrl):undefined} alt={name} className="score-medal-avatar"/>{publicProfile?<Link to={'/participants/'+encodeURIComponent(p.id)} className="score-medal-name">{name}<ArrowUpRight size={13} aria-hidden/></Link>:<span className="score-medal-name">{name}</span>}<strong>{publicResultValue(measurement(r))}</strong><small>{group.unit}</small></div>
 })}<div className="score-step"><b>{place}</b><span>МЕСТО</span></div>{!rows.length&&<small className="score-no-place">Нет результата</small>}</div>)}</div></>;
}
export default function PublicScoreboard({rows,stage,children}:{rows:any[];stage?:any;children:(rows:any[],gapFor:(r:any)=>number|null)=>ReactNode}){
 const groups=useMemo(()=>groupProtocol(rows),[rows]);
 const [direction,D]=usePublicQuery('direction'),[classKey,C]=usePublicQuery('class'),[query,Q]=usePublicQuery('q'),[limit,L]=useState(24),[notice,N]=useState('');
 const directions=[...new Set(groups.map(g=>g.direction))];
 const classes=groups.filter(g=>!direction||g.direction===direction);
 const filtered=classes.filter(g=>!classKey||g.key===classKey).map(g=>({group:g,matching:g.rows.filter(r=>protocolMatches(r,query))})).filter(g=>g.matching.length);
 let remaining=limit;const visible=filtered.flatMap(item=>{const shown=item.matching.slice(0,Math.max(0,remaining));remaining-=shown.length;return shown.length?[{...item,shown}]:[]});
 const scoreFilterCount=[direction,classKey].filter(Boolean).length;
 const count=filtered.reduce((n,g)=>n+g.matching.length,0);
 const share=async()=>{N('');const url=new URL(location.href);if(stage?.id)url.searchParams.set('stageId',stage.id);
 try{if(navigator.share){await navigator.share({title:stage?.name??'Результаты USD',url:url.href});return}await navigator.clipboard.writeText(url.href);N('Ссылка скопирована')}catch(e){if(!(e instanceof Error&&e.name==='AbortError'))N('Не удалось поделиться. Скопируйте адрес страницы.')}};
 const participants=new Set(rows.map(r=>scorePerson(r)?.id??r.registration?.participantId).filter(Boolean));
 const stageTitle=stage?.name??rows[0]?.registration?.stage?.name??'Этап USD';
 return <section className="usd-scoreboard">
  <header className="score-stage-hero"><div><div className="score-kicker">USD / Официальные результаты</div><div className="score-stage-state">{stage?.status==='COMPLETED'?'ЭТАП ЗАВЕРШЁН':'ОПУБЛИКОВАННЫЕ РЕЗУЛЬТАТЫ'}</div><h2>{stageTitle}</h2><p>{[stage?.city,stage?.date?stageDate(stage.date):''].filter(Boolean).join(' · ')}</p><div className="score-stage-actions">{stage?.id&&<Link to={'/stages/'+encodeURIComponent(stage.id)}>Карточка этапа <ArrowUpRight size={15}/></Link>}<button type="button" onClick={()=>void share()}><Share2 size={16}/> Поделиться</button><span role="status">{notice}</span></div></div><div className="score-metrics">{participants.size>0&&<div><strong>{participants.size}</strong><span>Участников с результатами</span></div>}<div><strong>{rows.length}</strong><span>Результатов</span></div><div><strong>{new Set(groups.map(g=>JSON.parse(g.key).slice(0,2).join('|'))).size}</strong><span>Классов</span></div></div></header>
  <div className="score-filters usd-filter-layout">
   <label className="usd-filter-field">Поиск измерений<span className="score-search"><Search size={18} aria-hidden/><input type="search" aria-label="Поиск по измерениям" placeholder="Участник, автомобиль, номер" value={query} onChange={e=>{Q(e.target.value);L(24)}}/></span></label>
   <CollapsibleFilters theme="public" activeCount={scoreFilterCount} compactGrid>
    <label>Направление<select value={direction} onChange={e=>{D(e.target.value);C('');L(24)}}><option value="">Все направления</option>{directions.map(d=><option key={d}>{d}</option>)}</select></label>
    <label>Класс<select value={classKey} onChange={e=>{C(e.target.value);L(24)}}><option value="">Все классы</option>{classes.map(g=><option key={g.key} value={g.key}>{g.name} · {g.direction} · {g.unit}</option>)}</select></label>
   </CollapsibleFilters>
   <div className="score-count"><span aria-live="polite">Найдено: {count}</span>{(scoreFilterCount>0||query)&&<button type="button" onClick={()=>{D('');C('');Q('');L(24)}}>Сбросить фильтры ×</button>}</div>
  </div>
  {visible.length?visible.map(({group,shown})=><section className="score-class" key={group.key}><header className="score-class-heading"><div><div className="score-kicker">{group.direction} · {group.unit}</div><h3>{group.name}</h3></div><span>{group.rows.length} результатов</span></header>{!query.trim()&&<details className="score-podium-panel"><summary>Пьедестал класса</summary><Podium group={group}/></details>}<h4 className="score-protocol-heading">Протокол класса</h4>{children(shown,r=>leaderGap(group,r))}</section>):<EmptyState title="Таких измерений не нашли">Измените запрос или сбросьте фильтры.</EmptyState>}
  {count>limit&&<div className="p-show-more"><button type="button" className="u-btn u-quiet" onClick={()=>L(n=>n+24)}>Показать ещё {Math.min(24,count-limit)}</button><span>{Math.min(limit,count)} из {count}</span></div>}
 </section>;
}
