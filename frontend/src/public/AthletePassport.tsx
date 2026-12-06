import {useEffect,useState,type ReactNode} from 'react';
import PublicSeasonBoard from './PublicSeasonBoard';
import PublicAthleteComparison from './PublicAthleteComparison';
import {SeasonPerformance} from './SportInsights';
import {usePublicFavorites} from './use-public-favorites';
import AchievementCardDownload from './AchievementCardDownload';
import {ArrowUpRight,CarFront,Flag,Search,Trophy,Medal,Share2,TrendingUp,Users,MapPin} from 'lucide-react';
import {Link,Photo,EmptyState,Eyebrow} from './PremiumUI';
import {personName,carName,stageDate} from './premium-model';
import {publicEntityPhotoSource} from './photo-source';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {athleteSummary,athleteSeries,filterAthletes} from './athlete-model';
import AthleteGarage from './AthleteGarage';
import {publicGarage} from './passport-model';
import './athlete-passport.css';

const personPhoto=(p:any)=>publicEntityPhotoSource('PARTICIPANT_PHOTO',p,getPublicEntityPhotoUrl);
const carPhoto=(c:any)=>publicEntityPhotoSource('CAR_PHOTO',c,getPublicEntityPhotoUrl);
const options=(people:any[],field:string):string[]=>[...new Set<string>(people.map(p=>String(p[field]??'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
function Metric({value,label}:{value:number;label:string}){return <div className="ath-metric"><strong>{value.toLocaleString('ru-RU')}</strong><span>{label}</span></div>}
function AthleteCard({p}:{p:any}){
 const cars=publicGarage<any>(p.cars??[]),car=cars.find((c:any)=>c.photoUrl)??cars[0];
 return <Link to={'/participants/'+encodeURIComponent(p.id)} className="ath-card">
  <div className="ath-cover"><Photo kind="car" src={car?carPhoto(car):undefined} alt={car?carName(car):'USD'} className="ath-cover-img" fallback={<><CarFront size={54} strokeWidth={1}/><span>ULTIMATE SOUND DESTRUCTION</span></>}/><span className="ath-cover-label">USD / Участник</span></div>
  <div className="ath-card-body"><Photo kind="participant" src={personPhoto(p)} alt={personName(p)} className="ath-avatar"/><div className="ath-identity"><h2>{personName(p)}</h2>{p.city&&<span><MapPin size={13}/>{p.city}</span>}{p.team&&<span>{p.team}</span>}</div><ArrowUpRight size={20} className="ath-arrow"/></div>
  <div className="ath-card-foot"><span>{car?carName(car):'Участник USD'}</span>{cars.length>1&&<small>+{cars.length-1} авто</small>}</div>
 </Link>;
}
export function AthleteCatalog({people}:{people:any[]}){
 const [query,Q]=useState(''),[city,C]=useState(''),[team,T]=useState(''),[sort,S]=useState<'name'|'city'|'cars'>('name'),[limit,L]=useState(24);
 const favorites=usePublicFavorites('athletes'),[onlyFavorites,F]=useState(false);
 const cities=options(people,'city'),teams=options(people,'team');
 const filtered=filterAthletes(people,{query,city,team,sort}).filter(p=>!onlyFavorites||favorites.ids.includes(p.id));
 const reset=()=>{Q('');C('');T('');S('name');L(24);F(false)};
 return <div className="ath-shell">
  <section className="ath-hero"><div><Eyebrow>USD / Участники</Eyebrow><h2>Люди, которые<br/>делают <em>громче.</em></h2><p>Автомобили, команды и спортивная история участников USD.</p></div><div className="ath-metrics"><Metric value={people.length} label="Публичных профилей"/><Metric value={teams.length} label="Команд"/><Metric value={cities.length} label="Городов"/></div><div className="ath-wave" aria-hidden>{Array.from({length:42},(_,i)=><i key={i} style={{height:12+Math.abs(Math.sin(i*1.63)*Math.cos(i*.19))*74}}/>)}</div></section>
  <PublicSeasonBoard/>
  <PublicAthleteComparison people={people}/>
  <section className="ath-filters" aria-label="Фильтры участников">
   <label className="ath-search"><Search size={20}/><input aria-label="Поиск участника" placeholder="Имя, город, команда, автомобиль" value={query} onChange={e=>{Q(e.target.value);L(24)}}/></label>
   <div className="ath-filter-row"><label>Город<select value={city} onChange={e=>{C(e.target.value);L(24)}}><option value="">Все города</option>{cities.map(x=><option key={x}>{x}</option>)}</select></label><label>Команда<select value={team} onChange={e=>{T(e.target.value);L(24)}}><option value="">Все команды</option>{teams.map(x=><option key={x}>{x}</option>)}</select></label><label>Сортировка<select value={sort} onChange={e=>{S(e.target.value as typeof sort);L(24)}}><option value="name">По имени</option><option value="city">По городу</option><option value="cars">По числу авто</option></select></label></div>
   <div className="ath-filter-meta"><button type="button" aria-pressed={onlyFavorites} onClick={()=>{F(v=>!v);L(24)}}>{onlyFavorites?'Все участники':'Избранные'} ({favorites.ids.filter(id=>people.some(p=>p.id===id)).length})</button><span aria-live="polite">Найдено: {filtered.length}</span>{(query||city||team||sort!=='name')&&<button type="button" onClick={reset}>Сбросить фильтры</button>}</div>
  </section>
  {filtered.length?<div className="ath-grid">{filtered.slice(0,limit).map(p=><AthleteCard p={p} key={p.id}/>)}</div>:<EmptyState title="Участники не найдены">Измените параметры поиска.</EmptyState>}
  {filtered.length>limit&&<div className="p-show-more"><button type="button" className="u-btn u-quiet" onClick={()=>L(limit+24)}>Показать ещё {Math.min(24,filtered.length-limit)} ↓</button><span>{limit} из {filtered.length}</span></div>}
 </div>;
}
type Tab='overview'|'garage'|'results'|'awards';
const tabs:{id:Tab;label:string}[]=[{id:'overview',label:'Обзор'},{id:'garage',label:'Гараж'},{id:'results',label:'Результаты'},{id:'awards',label:'Награды'}];
const unit=(p:{unit:string;direction:string;className:string})=>publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
export function Progress({entries}:{entries:any[]}){
 const all=athleteSeries(entries);
 const years=[...new Set(all.flatMap(s=>s.points.map(p=>p.year).filter((y):y is number=>typeof y==='number')))].sort((a,b)=>b-a);
 const [year,Y]=useState(''),[selected,S]=useState(''),[car,C]=useState('');
 const cars=[...new Map(all.flatMap(s=>s.points).filter(p=>p.carId&&p.car).map(p=>[p.carId,p.car] as const))];
 const series=all.map(s=>({...s,points:s.points.filter(p=>(!year||String(p.year)===year)&&(!car||p.carId===car))})).filter(s=>s.points.length);
 const active=series.find(s=>s.key===selected)??series[0];
 if(!all.length)return null;
 const points=active?.points??[],values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values),span=hi-lo||1;
 const coords=points.map((p,i)=>({x:26+(points.length===1?184:i*368/(points.length-1)),y:142-(p.value-lo)/span*112}));
 return <section className="ath-panel"><div className="ath-section-title"><TrendingUp size={22}/><h3>Динамика результатов</h3></div><div className="ath-filter-row"><label>Сезон<select value={year} onChange={e=>Y(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>{cars.length>0&&<label>Автомобиль<select value={car} onChange={e=>C(e.target.value)}><option value="">Все автомобили</option>{cars.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>}<label>Класс<select value={active?.key??''} onChange={e=>S(e.target.value)}>{series.map(s=><option value={s.key} key={s.key}>{s.direction} · {s.className} · {unit(s)}</option>)}</select></label></div>
 {points.length?<><div className="ath-trend"><strong>{publicResultValue(points[points.length-1].value)} {unit(points[0])}</strong>{points.length>1&&<span>Изменение: {points[points.length-1].value>=points[0].value?'+':''}{publicResultValue(points[points.length-1].value-points[0].value)} {unit(points[0])}</span>}</div><svg viewBox="0 0 420 166" className="ath-chart" role="img" aria-label={'Динамика класса '+active.className}>{[30,86,142].map(y=><line key={y} x1="20" x2="400" y1={y} y2={y} stroke="currentColor" opacity=".14"/>)}<polyline points={coords.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#ef465e" strokeWidth="3" strokeLinejoin="round"/>{coords.map((p,i)=><circle key={points[i].id} cx={p.x} cy={p.y} r="4" fill="#ef465e"/>)}</svg><details><summary>Все точки графика ({points.length})</summary><ul className="ath-point-list">{points.map(p=><li key={p.id}><span>{stageDate(p.date)} · {p.stage}</span><b>{publicResultValue(p.value)} {unit(p)}</b></li>)}</ul></details><small>Сравниваются только результаты одного класса и единицы измерения.</small></>:<p>Нет результатов для выбранных фильтров.</p>}</section>;
}
export function AthletePassport({entity,history,requestedCar=''}:{entity:any;history:ReactNode;requestedCar?:string}){
 const initialCar=publicGarage<any>(entity.cars??[]).some(c=>c.id===requestedCar)?requestedCar:'';
 const [tab,T]=useState<Tab>(initialCar?'garage':'overview'),[notice,N]=useState(''),[garageCar,G]=useState(initialCar);
 useEffect(()=>{if(initialCar){G(initialCar);T('garage')}},[initialCar]);
 const favorites=usePublicFavorites('athletes');
 const summary=athleteSummary(entity.registrations??[]),cars=publicGarage<any>(entity.cars??[]),car=cars.find((c:any)=>c.photoUrl)??cars[0];
 const share=async()=>{try{const url=new URL('/participants/'+encodeURIComponent(entity.id),window.location.origin).href;if(navigator.share){await navigator.share({title:personName(entity)+' · USD',url});}else if(navigator.clipboard){await navigator.clipboard.writeText(url);N('Ссылка скопирована');}else N(url)}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))N('Не удалось поделиться. Скопируйте адрес страницы.')}};
 const awards=[{name:'Дебют',description:'Первый этап с результатом',earned:summary.stages>0,Icon:Flag},{name:'Победитель',description:'Первое место в классе',earned:summary.wins>0,Icon:Trophy},{name:'На подиуме',description:'Место в тройке',earned:summary.podiums>0,Icon:Medal},{name:'Ветеран USD',description:'25 этапов с результатами',earned:summary.stages>=25,Icon:Users},{name:'Клуб 150+',description:'150 дБ в SPL',earned:summary.points.some(p=>p.direction.trim().toUpperCase()==='SPL'&&p.unit==='DB'&&p.value>=150&&!/bass[ -]?race/i.test(p.className)),Icon:TrendingUp}];
 return <div className="ath-shell">
 <Link className="u-back" to="/participants">← Все участники</Link>
 <section className="ath-profile"><div className="ath-profile-cover"><Photo kind="car" src={car?carPhoto(car):undefined} alt={car?carName(car):'USD'} className="ath-cover-img" fallback={<CarFront size={92} strokeWidth={.8}/>}/><span className="ath-cover-label">USD / Спортивный паспорт</span></div><div className="ath-profile-info"><Photo kind="participant" src={personPhoto(entity)} alt={personName(entity)} className="ath-profile-avatar"/><div className="ath-identity"><Eyebrow>УЧАСТНИК USD</Eyebrow><h2>{personName(entity)}</h2>{entity.city&&<span><MapPin size={15}/>{entity.city}</span>}{entity.team&&<Link className="u-text-link" to={'/teams/'+encodeURIComponent(entity.team)}>{entity.team} ↗</Link>}</div><button className="ath-share" type="button" aria-pressed={favorites.ids.includes(entity.id)} onClick={()=>favorites.toggle(entity.id)}>{favorites.ids.includes(entity.id)?'В избранном':'В избранное'}</button><button className="ath-share" type="button" onClick={()=>void share()}><Share2 size={18}/> <span>Поделиться</span></button></div>{notice&&<p className="ath-notice" role="status">{notice}</p>}
 {summary.performances>0&&<div className="ath-metrics ath-profile-metrics"><Metric value={summary.stages} label="Этапов"/><Metric value={summary.performances} label="Выступлений"/><Metric value={summary.wins} label="Побед"/><Metric value={summary.podiums} label="Подиумов"/></div>}</section>
 <nav className="ath-tabs" aria-label="Разделы профиля">{tabs.map(t=><button type="button" key={t.id} aria-current={tab===t.id?'page':undefined} onClick={()=>T(t.id)}>{t.label}</button>)}</nav>
 {tab==='overview'&&<>{summary.bests.length>0&&<section className="ath-panel"><div className="ath-section-title"><Trophy size={22}/><h3>Лучшие измерения</h3></div><div className="ath-best-grid">{summary.bests.map(p=><div className="ath-best" key={p.direction+'|'+p.unit}><span>{p.direction}</span><strong>{publicResultValue(p.value)} <small>{unit(p)}</small></strong><span>{p.className} · {p.stage}</span></div>)}</div><small>Личные лучшие измерения, не официальные рекорды чемпионата.</small></section>}<Progress entries={entity.registrations??[]}/><SeasonPerformance points={summary.points}/>{summary.bests[0]&&<AchievementCardDownload name={personName(entity)} point={summary.bests[0]}/>}{!summary.performances&&<EmptyState title="Публичных результатов пока нет">Спортивная статистика появится после публикации результатов и при наличии разрешения участника.</EmptyState>}{cars.length>0&&<section className="ath-panel"><div className="ath-section-title"><CarFront size={22}/><h3>Гараж</h3></div><div className="ath-garage-preview">{cars.slice(0,3).map((c:any)=><button type="button" className="ath-mini-car-button" key={c.id} onClick={()=>{G(c.id);T('garage')}}><Photo kind="car" src={carPhoto(c)} className="ath-mini-car" alt={carName(c)} fallback={<CarFront/>}/><strong>{carName(c)}</strong></button>)}</div><button type="button" className="u-btn u-quiet" onClick={()=>{G('');T('garage')}}>Все автомобили ↗</button></section>}</>}
 {tab==='garage'&&<AthleteGarage person={entity} selected={garageCar} onSelect={G} renderProgress={entries=><Progress entries={entries}/>}/>}{tab==='results'&&history}
 {tab==='awards'&&<section className="ath-panel"><div className="ath-section-title"><Medal size={22}/><h3>Достижения USD</h3></div>{summary.performances>0?<div className="ath-awards">{awards.filter(a=>a.earned).map(a=><div key={a.name}><a.Icon size={28}/><strong>{a.name}</strong><span>{a.description}</span></div>)}</div>:<EmptyState title="Нет опубликованных достижений"/>}<small>Начисляются автоматически по опубликованным измерениям. Не заменяют официальные награды и титулы.</small></section>}
 </div>;
}
