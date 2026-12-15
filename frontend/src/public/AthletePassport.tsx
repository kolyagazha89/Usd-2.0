import {FollowTarget} from '../garage-journal/GarageFollow';
import CollapsibleFilters from '../CollapsibleFilters';
import {usePublicQuery} from './use-public-query';
import {usePublicResource} from './use-public-resource';
import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useState,type ReactNode} from 'react';
import PublicSeasonBoard from './PublicSeasonBoard';
import PublicAthleteComparison from './PublicAthleteComparison';
import {SeasonPerformance,ConfigurationTimeline} from './SportInsights';
import AthleteCareer from './AthleteCareer';
import {usePublicFavorites} from './use-public-favorites';
import AchievementCardDownload, {profileRevision,type ShareCard} from './AchievementCardDownload';
import {ArrowUpRight,CarFront,Flag,Search,Trophy,Medal,Share2,TrendingUp,Users,MapPin} from 'lucide-react';
import {Link,Photo,EmptyState,Eyebrow,PublicReadError} from './PremiumUI';
import {personName,carName,stageDate} from './premium-model';
import {publicEntityPhotoSource} from './photo-source';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {athleteSummary,athleteSeries,filterAthletes} from './athlete-model';
import AthleteGarage from './AthleteGarage';
import {publicGarage} from './passport-model';
import {SportAwardList, useSportAwards} from './SportAwards';
import {SportBadge, type SportAwardKind} from './SportBadge';
import {useProfileBadges} from './use-sport-highlights';
import PublicExternalAchievements from './PublicExternalAchievements';
import SeasonTitles,{useSeasonTitles} from './SeasonTitles';
import {seasonPerformance} from './sport-insights';
import './athlete-passport.css';

const personPhoto=(p:any)=>publicEntityPhotoSource('PARTICIPANT_PHOTO',p,getPublicEntityPhotoUrl);
const carPhoto=(c:any)=>publicEntityPhotoSource('CAR_PHOTO',c,getPublicEntityPhotoUrl);
const options=(people:any[],field:string):string[]=>[...new Set<string>(people.map(p=>String(p[field]??'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
function Metric({value,label}:{value:number;label:string}){return <div className="ath-metric"><strong>{value.toLocaleString('ru-RU')}</strong><span>{label}</span></div>}
function AthleteCard({p,badge}:{p:any;badge?:SportAwardKind}){
 const cars=publicGarage<any>(p.cars??[]),car=cars.find((c:any)=>c.photoUrl)??cars[0];
 return <Link to={'/participants/'+encodeURIComponent(p.id)} className="ath-card">
  <div className="ath-cover"><Photo kind="car" src={car?carPhoto(car):undefined} alt={car?carName(car):'USD'} className="ath-cover-img" fallback={<><CarFront size={54} strokeWidth={1}/><span>ULTIMATE SOUND DESTRUCTION</span></>}/><span className="ath-cover-label">{p.hasUsdAppearances===true?'Выступает в USD':p.hasUsdAppearances===false?'Спортивное сообщество':'Спортивный профиль'}</span></div>
  <div className="ath-card-body"><Photo kind="participant" src={personPhoto(p)} alt={personName(p)} className="ath-avatar"/><div className="ath-identity"><h2>{personName(p)}</h2>{p.city&&<span><MapPin size={13}/>{p.city}</span>}{p.team&&<span>{p.team}</span>}{badge&&<SportBadge kind={badge}/>}</div><ArrowUpRight size={20} className="ath-arrow"/></div>
  <div className="ath-card-foot"><span>{car?carName(car):'Участник USD'}</span>{cars.length>1&&<small>+{cars.length-1} авто</small>}</div>
 </Link>;
}
export function AthleteCatalog(){
 const [query, setQuery] = usePublicQuery('q');
 const [city, setCity] = usePublicQuery('city');
 const [team, setTeam] = usePublicQuery('team');
 const [sort, setSort] = usePublicQuery('sort', 'name');
 const [garage, setGarage] = usePublicQuery('garage');
 const [saved, setSaved] = usePublicQuery('saved');
 const [directionId,setDirection]=usePublicQuery('directionId');
 const [appearances,setAppearances]=usePublicQuery('appearances');
 const [verified,setVerified]=usePublicQuery('verified');
 const filtersResource=usePublicResource<{classes:{direction:{id:string;name:string}}[]}>('/sport-achievements/filters');
 const directions=[...new Map((filtersResource.data?.classes??[]).map(row=>[row.direction.id,row.direction.name]))];
 const favorites = usePublicFavorites('athletes');
 const filters = new URLSearchParams({q:query,city,team,sort,garage,directionId,appearances:directionId?'':appearances,verified});
 if(saved) filters.set('ids', favorites.ids.join(','));
 const requested = filters.toString();
 const [debounced, setDebounced] = useState(requested);
 useEffect(()=>{
  const timer = window.setTimeout(()=>setDebounced(requested), 250);
  return ()=>window.clearTimeout(timer);
 },[requested]);
 const [pages, setPages] = useState<{filter:string;cursor:string;rows:any[]} | null>(null);
 const current = pages?.filter === debounced ? pages : null;
 const cursor = current?.cursor ?? '';
 const resource = usePublicResource<{data:any[];nextCursor:string|null}>('/participants/directory?'+debounced+'&cursor='+encodeURIComponent(cursor));
 const rows = [...new Map([...(current?.rows??[]),...(resource.data?.data??[])].map(person=>[person.id,person])).values()];
 const badges=useProfileBadges(rows.map(row=>row.id));
 const directoryFilterCount=[city,team,sort!=='name',garage,saved,directionId,!directionId&&appearances,verified].filter(Boolean).length;
 const reset = ()=>{setQuery('');setCity('');setTeam('');setSort('name');setGarage('');setSaved('');setDirection('');setAppearances('');setVerified('');};
 return <div className="ath-shell">
  <div className="u-actions"><Link className="u-btn u-quiet" to="/hall-of-fame?view=compare">Сравнить спортсменов</Link></div>
  <section className="ath-filters" aria-label="Фильтры участников">
   <label className="ath-search"><Search size={20} aria-hidden/><input type="search" aria-label="Поиск участника" placeholder="Имя, город, команда, автомобиль" value={query} onChange={event=>setQuery(event.target.value)}/></label>
   <CollapsibleFilters theme="public" activeCount={directoryFilterCount} compactGrid>
    <label>Город<input value={city} onChange={event=>setCity(event.target.value)}/></label>
    <label>Команда<input value={team} onChange={event=>setTeam(event.target.value)}/></label>
    <label>Сортировка<select value={sort} onChange={event=>setSort(event.target.value)}><option value="name">По имени</option><option value="city">По городу</option><option value="cars">По числу авто</option></select></label>
    <label>Направление<select value={directionId} disabled={!directions.length} onChange={event=>setDirection(event.target.value)}><option value="">Все направления</option>
     {directions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label>Выступления USD<select value={directionId?'usd':appearances} disabled={Boolean(directionId)} onChange={event=>setAppearances(event.target.value)}>
     <option value="">Все профили</option><option value="usd">С выступлениями USD</option><option value="community">Сообщество без выступлений</option>
    </select></label>
    <label>Сторонние достижения<select value={verified} onChange={event=>setVerified(event.target.value)}>
     <option value="">Все профили</option><option value="external">Со сторонними достижениями</option>
    </select></label>
   <div className="ath-filter-meta usd-filter-options">
    <button type="button" aria-pressed={Boolean(garage)} onClick={()=>setGarage(garage?'':'1')}>С автомобилем</button>
    <button type="button" aria-pressed={Boolean(saved)} onClick={()=>setSaved(saved?'':'1')}>Избранные ({favorites.ids.length})</button>
   </div>
   </CollapsibleFilters>
   {filtersResource.failed&&<PublicReadError retry={filtersResource.retry}>Не удалось загрузить направления.</PublicReadError>}
   {(query||directoryFilterCount>0)&&<button className="u-btn u-quiet usd-filter-clear" type="button" onClick={reset}>Сбросить фильтры</button>}
  </section>
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить каталог участников.</PublicReadError>}
  {rows.length>0&&<div className="ath-grid">{rows.map(person=><AthleteCard p={person} badge={badges.get(person.id)} key={person.id}/>)}</div>}
  {(resource.loading||requested!==debounced)&&<PageSkeleton layout="athlete-catalog" label="Загружаем участников"/>}
  {!rows.length&&!resource.loading&&!resource.failed&&requested===debounced&&<EmptyState title="Участники не найдены">Измените параметры поиска.</EmptyState>}
  {resource.data?.nextCursor&&!resource.loading&&<div className="p-show-more"><button className="u-btn u-quiet" type="button" onClick={()=>setPages({filter:debounced,cursor:resource.data!.nextCursor!,rows})}>Показать ещё участников</button><span role="status">Показано {rows.length}</span></div>}
  <div className="u-actions"><Link className="u-btn u-quiet" to="/teams">Команды USD</Link><Link className="u-btn u-quiet" to="/hall-of-fame">Зал славы</Link></div>
  <PublicSeasonBoard/>
  <PublicAthleteComparison/>
 </div>;
}

type Tab='overview'|'career'|'garage'|'results'|'awards';
const tabs:{id:Tab;label:string}[]=[{id:'overview',label:'Обзор'},{id:'career',label:'Карьера'},{id:'garage',label:'Гараж'},{id:'results',label:'Результаты'},{id:'awards',label:'Награды'}];
const unit=(p:{unit:string;direction:string;className:string})=>publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
export function Progress({entries}:{entries:any[]}){
 const all=athleteSeries(entries);
 const years=[...new Set(all.flatMap(s=>s.points.map(p=>p.year).filter((y):y is number=>typeof y==='number')))].sort((a,b)=>b-a);
 const [year,Y]=useState(''),[selected,S]=useState(''),[car,C]=useState('');
 const cars=[...new Map(all.flatMap(s=>s.points).filter(p=>p.carId&&p.car).map(p=>[p.carId,p.car] as const))];
 const series=all.map(s=>({...s,points:s.points.filter(p=>(!year||String(p.year)===year)&&(!car||p.carId===car))})).filter(s=>s.points.length);
 const active=series.find(s=>s.key===selected)??series[0];

 const points=active?.points??[];
 const latest=points.at(-1),prior=points.at(-2);
 const record=usePublicResource<{value:string;unit:string;classId:string;result?:{registration?:{rulesVersion?:string|null}}}[]>(
  active&&latest?'/records/current?classId='+encodeURIComponent(active.classId):'');
 const reference=record.data?.find(row=>row.classId===active?.classId&&row.unit===latest?.unit&&(row.result?.registration?.rulesVersion??null)===(latest?.rulesVersion??null));
 const values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values),span=hi-lo||1;
 if(!all.length)return null;
 const coords=points.map((p,i)=>({x:26+(points.length===1?184:i*368/(points.length-1)),y:142-(p.value-lo)/span*112}));
 return <section className="ath-panel"><div className="ath-section-title"><TrendingUp size={22}/><h3>Динамика результатов</h3></div><div className="ath-filter-row"><label>Сезон<select value={year} onChange={e=>Y(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>{cars.length>0&&<label>Автомобиль<select value={car} onChange={e=>C(e.target.value)}><option value="">Все автомобили</option>{cars.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>}<label>Класс<select value={active?.key??''} onChange={e=>S(e.target.value)}>{series.map(s=><option value={s.key} key={s.key}>{s.direction} · {s.className} · {unit(s)}</option>)}</select></label></div>
 {latest?<><div className="ath-trend">
  <strong>{publicResultValue(latest.value)} {unit(latest)}</strong>
  {prior&&<span>К предыдущему замеру {latest.value>=prior.value?'+':''}{publicResultValue(latest.value-prior.value)} {unit(latest)}</span>}
 </div>{reference&&Number.isFinite(Number(reference.value))&&<p>Рекорд этого класса {publicResultValue(reference.value)} {unit(latest)}.
  Разница с последним замером {publicResultValue(latest.value-Number(reference.value))} {unit(latest)}.</p>}
 <svg viewBox="0 0 420 166" className="ath-chart" role="img" aria-label={'Динамика класса '+latest.className}>{[30,86,142].map(y=><line key={y} x1="20" x2="400" y1={y} y2={y} stroke="currentColor" opacity=".14"/>)}<polyline points={coords.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#ef465e" strokeWidth="3" strokeLinejoin="round"/>{coords.map((p,i)=><circle key={points[i].id} cx={p.x} cy={p.y} r="4" fill="#ef465e"/>)}</svg><details><summary>Все точки графика ({points.length})</summary><ul className="ath-point-list">{points.map(p=><li key={p.id}><span>{stageDate(p.date)} · {p.stage}</span><b>{publicResultValue(p.value)} {unit(p)}</b></li>)}</ul></details><small>Сравниваются замеры с совпадающими классом, единицей измерения и редакцией правил.</small></>:<p>Нет результатов для выбранных фильтров.</p>}</section>;
}
export function AthletePassport({entity,history,requestedCar='',accountId,followingEnabled,postersEnabled}:{postersEnabled?:boolean;entity:any;history:ReactNode;requestedCar?:string;accountId?:string;followingEnabled?:boolean}){
 const sportAwards=useSportAwards(entity.sportAwardsVisible?'/sport-achievements/athlete/'+encodeURIComponent(entity.id):'');
 const initialCar=publicGarage<any>(entity.cars??[]).some(c=>c.id===requestedCar)?requestedCar:'';
 const [tab,T]=useState<Tab>(initialCar?'garage':'overview'),[notice,N]=useState(''),[garageCar,G]=useState(initialCar);
 useEffect(()=>{if(initialCar){G(initialCar);T('garage')}},[initialCar]);
 const favorites=usePublicFavorites('athletes');
 const summary=athleteSummary(entity.registrations??[]),cars=publicGarage<any>(entity.cars??[]),car=cars.find((c:any)=>c.photoUrl)??cars[0];
 const titlePath='/sport-achievements/classifications?athleteId='+encodeURIComponent(entity.id);
 const titles=useSeasonTitles(postersEnabled&&entity.sportAwardsVisible?titlePath:'');
 const shareCards: ShareCard[] = [
  {id:'passport',title:'Спортивный паспорт',detail:[entity.city,entity.team].filter(Boolean)},
  ...titles.rows.filter(row=>row.participantId===entity.id&&row.place>=1&&row.place<=3).map(row=>({
   id:'title-'+row.id,title:['Чемпион USD','Вице-чемпион USD','Призёр сезона'][row.place-1],measure:row.place+'-е место',
   detail:[row.direction+' · '+row.className,'Сезон '+row.year],verifyPath:titles.sourcePath(row),verifyRow:row,
  })),
  ...sportAwards.data.filter(award=>award.kind!=='FORMER_RECORD').map(award=>({
   id:award.source+'-'+award.sourceId,verifyPath:sportAwards.sourcePath(award),verifyRow:award,
   title:award.kind==='CURRENT_RECORD'?'Рекорд USD':award.kind==='STAGE_WINNER'?'Победа на этапе':'Призовое место',
   measure:publicResultValue(award.value)+' '+unit({...award,className:award.class.name,direction:award.class.direction}),
   detail:[award.class.direction+' · '+award.class.name,award.stage.name+' · '+award.season,...(award.place?[award.place+'-е место']:[])],
  })),
  ...summary.bests.map(point=>({id:'personal-'+point.id,title:'Личное лучшее измерение',measure:publicResultValue(point.value)+' '+unit(point),
   detail:[point.direction+' · '+point.className,point.stage+' · '+stageDate(point.date)]})),
  ...seasonPerformance(summary.points).map(season=>({id:'season-'+season.year,title:'Итоги выступлений за сезон',
   detail:[String(season.year),'Этапов: '+season.stages,'Выступлений: '+season.performances]})),
  ...(summary.stages?[{id:'career',title:'Спортивная карьера',detail:['Этапов: '+summary.stages,'Выступлений: '+summary.performances]}]:[]),
 ];
 const share=async()=>{try{const url=new URL('/participants/'+encodeURIComponent(entity.id),window.location.origin).href;if(navigator.share){await navigator.share({title:personName(entity)+' · USD',url});}else if(navigator.clipboard){await navigator.clipboard.writeText(url);N('Ссылка скопирована');}else N(url)}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))N('Не удалось поделиться. Скопируйте адрес страницы.')}};
 const awards=[{name:'Дебют',description:'Первый этап с результатом',earned:summary.stages>0,Icon:Flag},{name:'Победитель',description:'Первое место в классе',earned:summary.wins>0,Icon:Trophy},{name:'На подиуме',description:'Место в тройке',earned:summary.podiums>0,Icon:Medal},{name:'Ветеран USD',description:'25 этапов с результатами',earned:summary.stages>=25,Icon:Users},{name:'Клуб 150+',description:'150 дБ в SPL',earned:summary.points.some(p=>p.direction.trim().toUpperCase()==='SPL'&&p.unit==='DB'&&p.value>=150&&!/bass[ -]?race/i.test(p.className)),Icon:TrendingUp}];
 return <div className="ath-shell">
 <Link className="u-back" to="/participants">Все участники</Link>
 <section className="ath-profile"><div className="ath-profile-cover"><Photo kind="car" src={car?carPhoto(car):undefined} alt={car?carName(car):'USD'} className="ath-cover-img" fallback={<CarFront size={92} strokeWidth={.8}/>}/><span className="ath-cover-label">USD / Спортивный паспорт</span></div><div className="ath-profile-info"><Photo kind="participant" src={personPhoto(entity)} alt={personName(entity)} className="ath-profile-avatar"/><div className="ath-identity"><Eyebrow>УЧАСТНИК USD</Eyebrow><h1>{personName(entity)}</h1>{entity.city&&<span><MapPin size={15}/>{entity.city}</span>}{entity.team&&<Link className="u-text-link" to={'/teams/'+encodeURIComponent(entity.team)}>{entity.team}</Link>}</div><div className="ath-profile-actions"><button className="ath-share" type="button" title="Избранное сохраняется на этом устройстве" aria-pressed={favorites.ids.includes(entity.id)} onClick={()=>favorites.toggle(entity.id)}>{favorites.ids.includes(entity.id)?'В избранном':'В избранное'}</button>{favorites.writeFailed&&<span className="public-favorite-error" role="status">Не удалось сохранить на этом устройстве.</span>}<button className="ath-share" type="button" onClick={()=>void share()}><Share2 size={18}/> <span>Поделиться</span></button><Link className="ath-share" to={'/hall-of-fame?view=compare&athletes='+encodeURIComponent(entity.id)}>Сравнить результаты</Link> {followingEnabled&&<section className="ath-follow-action" aria-label="Обновления спортсмена"><FollowTarget
  key={JSON.stringify([entity.id,accountId])} accountId={accountId} label="Подписка на спортсмена"
  endpoint={'/garage-journal/community/athletes/'+encodeURIComponent(entity.id)+'/follow'} returnTo={'/participants/'+encodeURIComponent(entity.id)}/></section>}
</div></div>{notice&&<p className="ath-notice" role="status">{notice}</p>}
 {summary.performances>0&&<div className="ath-metrics ath-profile-metrics"><Metric value={summary.stages} label="Этапов"/><Metric value={summary.performances} label="Выступлений"/>{sportAwards.summary&&<><Metric value={sportAwards.summary.wins} label="Побед"/><Metric value={sportAwards.summary.podiums} label="Подиумов"/></>}</div>}</section>
 <nav className="ath-tabs" aria-label="Разделы профиля">{tabs.map(t=><button type="button" key={t.id} aria-current={tab===t.id?'page':undefined} onClick={()=>T(t.id)}>{t.label}</button>)}</nav>
 {(tab==='overview'||tab==='awards')&&<h2 className="ath-tab-heading">{tab==='awards'?'Коллекция наград':'Обзор спортивного паспорта'}</h2>}
 {tab==='overview'&&<div className="ath-overview-layout"><div className="ath-overview-performance">{sportAwards.data.length>0&&<div className="u-actions">{[...new Set(sportAwards.data.map(award=>award.kind))].slice(0,3).map(kind=><SportBadge key={kind} kind={kind}/>)}<button type="button" className="u-btn u-quiet" onClick={()=>T('awards')}>Все награды</button></div>}{summary.bests.length>0&&<section className="ath-panel"><div className="ath-section-title"><Trophy size={22}/><h3>Лучшие измерения</h3></div><div className="ath-best-grid">{summary.bests.map(p=><div className="ath-best" key={p.direction+'|'+p.unit}><span>{p.direction}</span><strong>{publicResultValue(p.value)} <small>{unit(p)}</small></strong><span>{p.className} · {p.stage}</span></div>)}</div><small>Личные лучшие измерения, не официальные рекорды чемпионата.</small></section>}<Progress entries={entity.registrations??[]}/><SeasonPerformance points={summary.points}/>{!summary.performances&&<EmptyState title="Публичных результатов пока нет">Спортивная статистика появится после публикации результатов и при наличии разрешения участника.</EmptyState>}</div>{((postersEnabled&&shareCards.length>0)||cars.length>0)&&<div className="ath-overview-tools">{postersEnabled&&<AchievementCardDownload name={personName(entity)} profilePath={'/participants/'+encodeURIComponent(entity.id)} cards={shareCards}
 loadTitles={titles.resource.data?.nextCursor?titles.more:undefined}
 loadAwards={sportAwards.hasNext?sportAwards.more:undefined}
 retryTitles={titles.resource.failed?titles.resource.retry:undefined}
 retryAwards={sportAwards.failed?sportAwards.retry:undefined}
 loadingMore={titles.resource.loading||sportAwards.loading}
 profileStamp={profileRevision(entity)} photos={cars.map(c=>({id:c.id,name:carName(c),url:carPhoto(c)})).filter(c=>c.url)}/>}{cars.length>0&&<section className="ath-panel"><div className="ath-section-title"><CarFront size={22}/><h3>Гараж</h3></div><div className="ath-garage-preview">{cars.slice(0,3).map((c:any)=><button type="button" className="ath-mini-car-button" key={c.id} onClick={()=>{G(c.id);T('garage')}}><Photo kind="car" src={carPhoto(c)} className="ath-mini-car" alt={carName(c)} fallback={<CarFront/>}/><strong>{carName(c)}</strong></button>)}</div><button type="button" className="u-btn u-quiet" onClick={()=>{G('');T('garage')}}>Все автомобили</button></section>}</div>}</div>}
 {tab==='career'&&<AthleteCareer entries={entity.registrations??[]}/>}
 {tab==='garage'&&<AthleteGarage person={entity} selected={garageCar} onSelect={G} renderProgress={entries=><><Progress entries={entries}/><ConfigurationTimeline entries={entries}/></>}/>}{tab==='results'&&history}
 {tab==='awards'&&<>{entity.sportAwardsVisible&&<section className="ath-panel">
  <div className="ath-section-title"><Medal size={22} aria-hidden/><h3>Официальные достижения USD</h3></div>
  {sportAwards.summary&&<><div className="ath-metrics ath-collection">
   <Metric value={sportAwards.summary.wins} label="Побед"/>
   <Metric value={sportAwards.summary.podiums} label="Подиумов"/>
   <Metric value={sportAwards.summary.records} label="Записей о рекордах"/>
  </div><small>Победы входят в число подиумов. Учитывается лучшее место в классе за этап.</small></>}
  <SportAwardList awards={sportAwards}/>
 </section>}{entity.sportAwardsVisible&&<>
  <SeasonTitles key={entity.id} path={'/sport-achievements/classifications?athleteId='+encodeURIComponent(entity.id)}/>
  <PublicExternalAchievements participantId={entity.id}/>
 </>}<section className="ath-panel"><div className="ath-section-title"><Medal size={22}/><h3>Личные достижения</h3></div>{summary.performances>0?<div className="ath-awards">{awards.filter(a=>a.earned).map(a=><div key={a.name}><a.Icon size={28}/><strong>{a.name}</strong><span>{a.description}</span></div>)}</div>:<EmptyState title="Нет опубликованных достижений"/>}<small>Рассчитаны по опубликованным результатам. Не влияют на официальный зачёт.</small></section></>}
 </div>;
}
