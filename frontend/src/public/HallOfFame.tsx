import {Link2} from 'lucide-react';
import './hall-mobile-tools.css';
import CollapsibleFilters from '../CollapsibleFilters';
import { sportAwardLabels } from './SportBadge';
import { PageSkeleton } from '../ui/PageSkeleton';
import { EmptyState, Link, PublicReadError } from './PremiumUI';
import { useEffect, useState } from 'react';
import { personName } from './premium-model';
import PublicAthleteComparison from './PublicAthleteComparison';
import SeasonTitles, {ArchiveHeading, readTitlePlace} from './SeasonTitles';
import RecordTimeline from './RecordTimeline';
import { SportAwardList, useSportAwards } from './SportAwards';
import { usePublicQuery,publicQueryNavigationEvent } from './use-public-query';
import {seasonClassCaption,seasonIdFromTitleSelection} from './season-title-gallery';
import { usePublicResource } from './use-public-resource';

type Filters = {years: number[]; classes: Array<{id: string; name: string; code?:string; direction: {id: string; name: string}}>};

type Total = {id: string; firstName: string; lastName: string; total: number};

function ClassOptions({classes,direction}:{classes:Filters['classes'];direction:string}){
  return <>
    <option value="">Все классы</option>
    {classes.filter(row=>!direction||row.direction.id===direction).map(row=><option key={row.id} value={row.id}>{direction?row.name:seasonClassCaption({direction:row.direction.name,className:row.name,classCode:row.code})}</option>)}
  </>;
}

function TitleClassPicker({classes,direction,value,onApply}:{classes:Filters['classes'];direction:string;value:string;onApply:(value:string)=>void}){
  const [choice,choose]=useState(value);
  return <form className="usd-title-class-picker" onSubmit={event=>{
    event.preventDefault();
    if(choice===value)return;
    const disclosure=event.currentTarget.closest('details');
    onApply(choice);
    // Only an explicit submission closes the picker. Native keyboard
    // navigation through the options must not navigate or trigger requests.
    if(disclosure){disclosure.open=false;disclosure.querySelector('summary')?.focus({preventScroll:true});}
  }}>
    <label>Класс<select id="sport-class" value={choice} onChange={event=>choose(event.target.value)}>
      <ClassOptions classes={classes} direction={direction}/>
    </select></label>
    <button className="u-btn u-quiet" type="submit" disabled={choice===value}>Показать класс</button>
  </form>;
}

function PodiumTotals({query, metric}: {query: string; metric: 'wins' | 'podiums'}) {
  const [page, setPage] = useState<{rows: Total[]; cursor: string}>();
  const response = usePublicResource<{data: Total[]; nextCursor: string | null}>(
    '/sport-achievements/totals?metric='+metric+(query?'&'+query:'')+(page?'&cursor='+encodeURIComponent(page.cursor):''));
  const rows = [...new Map([...(page?.rows??[]), ...(response.data?.data??[])].map(row=>[row.id,row])).values()];
  return <section className="sport-hall-totals" aria-label="Статистика этапов">
    <p className="sport-hall-note">Учитывается лучшее место спортсмена в каждом классе за этап по опубликованному протоколу. Подиум включает места с первого по третье.</p>
    {response.failed&&<PublicReadError retry={response.retry} stale={rows.length>0}>Не удалось загрузить статистику.</PublicReadError>}
    {!!rows.length&&<ul className="sport-award-list">{rows.map(row=><li key={row.id} className="sport-award-card">
      <Link to={'/participants/'+encodeURIComponent(row.id)}>{personName(row)}</Link>
      <span>{metric==='wins'?'Победы':'Подиумы'} <strong>{row.total.toLocaleString('ru-RU')}</strong></span>
    </li>)}</ul>}
    {response.loading&&<PageSkeleton layout="cards" compact label="Загружаем статистику"/>}
    {!response.loading&&!response.failed&&!rows.length&&<EmptyState title="Нет выступлений в выбранном зачёте">Измените фильтры.</EmptyState>}
    {!response.loading&&response.data?.nextCursor&&<button className="u-btn u-quiet" type="button" onClick={()=>setPage({
      rows,cursor:response.data!.nextCursor!,
    })}>Показать ещё спортсменов</button>}
  </section>;
}

export default function HallOfFame({sportShowcase=true}:{sportShowcase?:boolean}={}) {
  const [year, setYear] = usePublicQuery('year');
  const [direction, setDirection] = usePublicQuery('directionId');
  const [sportClass, setSportClass] = usePublicQuery('classId');
  const [podiumClass,setPodiumClass]=usePublicQuery('podium');
  const [titlePlace,setTitlePlace]=usePublicQuery('titlePlace');
  const place=readTitlePlace(titlePlace);
  const [kind, setKind] = usePublicQuery('kind');
  const [requestedView, setView] = usePublicQuery('view');
  const view = requestedView==='wins'||requestedView==='podiums'||requestedView==='titles'||requestedView==='compare'?requestedView:'awards';
  // Only an externally entered exact share link creates a season read filter.
  // Clicking a class in the ordinary archive updates the share query but must
  // not restart the cursor or hide other already loaded seasons.
  const [directSeasonId,setDirectSeasonId]=useState(()=>view==='titles'?seasonIdFromTitleSelection(podiumClass):undefined);
  useEffect(()=>{const restore=()=>{const query=new URLSearchParams(location.search);setDirectSeasonId(query.get('view')==='titles'?seasonIdFromTitleSelection(query.get('podium')??''):undefined)};window.addEventListener('popstate',restore);window.addEventListener(publicQueryNavigationEvent,restore);return()=>{window.removeEventListener('popstate',restore);window.removeEventListener(publicQueryNavigationEvent,restore)}},[]);
  const focusSeasonId=view==='titles'?directSeasonId:undefined;
  const clearTitleSelection=()=>{setPodiumClass('');setDirectSeasonId(undefined);};
  const filters = usePublicResource<Filters>(view==='compare'?'':'/sport-achievements/filters');
  const classes = filters.data?.classes ?? [];
  const directions = [...new Map(classes.map(row => [row.direction.id, row.direction])).values()];
  const recordHistory = sportShowcase && kind==='RECORD_HISTORY';
  const activeKind = kind==='RECORD_HISTORY' && !sportShowcase ? '' : kind;
  const params = new URLSearchParams(Object.entries({year, directionId: direction, classId: sportClass, kind:view==='awards'?activeKind:''})
    .filter(([, value]) => value));
  const titleParams=new URLSearchParams(params);if(focusSeasonId)titleParams.set('seasonId',focusSeasonId);
  const [shareState,setShareState]=useState<'idle'|'copied'|'manual'>('idle');
  const currentQuery=new URLSearchParams(view==='compare'?'':params);
  if(view!=='awards')currentQuery.set('view',view);
  if(view==='titles'&&(sportShowcase||focusSeasonId)){
    if(place!==1)currentQuery.set('titlePlace',String(place));
    if(podiumClass)currentQuery.set('podium',podiumClass);
  }
  const shareUrl=()=>new URL('/hall-of-fame'+(currentQuery.size?'?'+currentQuery:''),window.location.origin).href;
  const shareKey=currentQuery.toString();
  useEffect(()=>setShareState('idle'),[shareKey]);
  const share=async()=>{
    try{await navigator.clipboard.writeText(shareUrl());setShareState('copied');}
    catch{setShareState('manual');}
  };
  const awards = useSportAwards(view==='awards'?'/sport-achievements?' + params:'');
  const clear = () => {setYear(''); setDirection(''); setSportClass(''); setKind(''); if(view==='titles'){setTitlePlace('');clearTitleSelection();}};
  const shareControl=(compact:boolean)=><>
    <button type="button" className={compact?'sport-hall-copy':'u-btn u-quiet'} aria-label="Скопировать ссылку на зачёт" onClick={()=>void share()}>
      {compact?<><Link2 size={16} aria-hidden/>Скопировать ссылку</>:'Скопировать ссылку на зачёт'}
    </button>
    {shareState==='copied'&&<span role="status">Ссылка скопирована</span>}
    {shareState==='manual'&&<label>Ссылка на текущий зачёт<input value={shareUrl()} readOnly onFocus={event=>event.target.select()}/></label>}
  </>;
  const selectedClass=classes.find(row=>row.id===sportClass);
  const hallFilterCount=params.size+Number(view==='titles'&&sportShowcase&&place!==1)+Number(!!focusSeasonId);
  const directionLabel=directions.find(row=>row.id===direction)?.name;
  const titleFilterContext=[focusSeasonId?'Выбранный сезон':year?'Сезон '+year:'Все сезоны',directionLabel,selectedClass?'Класс: '+selectedClass.name:undefined,place===2?'Вице-чемпионы':place===3?'Бронзовые призёры':undefined].filter(Boolean).join(' · ');
  return <div className="sport-hall" data-hall-view={view}>
    <div className="sport-hall-intro-bar">
      <p className="sport-hall-intro">Победители и призёры этапов, действующие рекордсмены и история рекордов USD.</p>
      {view!=='compare'&&shareControl(false)}
    </div>
    <div className="sport-hall-workbar"><nav className="u-actions" aria-label="Разделы Зала славы">
      {([['awards','Достижения','Награды'],['wins','Победы','Победы'],['podiums','Подиумы','Подиумы'],['titles','Титулы сезонов','Титулы'],['compare','Сравнение','Сравнение']] as const).map(([id,label,short])=>
        <button key={id} type="button" className={view===id?'u-btn u-primary':'u-btn u-quiet'} aria-pressed={view===id}
          aria-label={id==='titles'?label:undefined} onClick={()=>{if(id!=='titles')setDirectSeasonId(undefined);setView(id==='awards'?'':id)}}>{label===short?label:<><span className="sport-hall-label-wide">{label}</span><span className="sport-hall-label-short">{short}</span></>}</button>)}
    </nav>
    {filters.loading && <span className="sport-hall-filter-pending" role="status">Загружаем фильтры…</span>}
    {filters.failed && <PublicReadError retry={filters.retry}>Не удалось загрузить фильтры.</PublicReadError>}
    {filters.data && <div className="usd-filter-layout" onKeyDown={event=>{
      if(view!=='titles'||event.key!=='Escape')return;
      const disclosure=event.currentTarget.querySelector('details[open]') as HTMLDetailsElement|null;
      if(disclosure){event.preventDefault();disclosure.open=false;disclosure.querySelector('summary')?.focus({preventScroll:true});}
    }}>
      {view==='titles'&&<p className="usd-title-filter-summary" role="status">{titleFilterContext}</p>}
      <CollapsibleFilters theme="public" activeCount={hallFilterCount} compactGrid label="Фильтры">
      {view==='titles'&&<TitleClassPicker key={JSON.stringify([year,direction,sportClass])} classes={classes} direction={direction} value={sportClass} onApply={value=>{setSportClass(value);clearTitleSelection();}}/>}
      <label>Сезон<select id="sport-season" value={focusSeasonId?'__exact__':year} onChange={event => {setYear(event.target.value);if(view==='titles')clearTitleSelection();}}>
        {focusSeasonId&&<option value="__exact__">Выбранный сезон</option>}<option value="">Все сезоны</option>
        {filters.data.years.map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label>Направление<select id="sport-direction" value={direction} onChange={event => {setDirection(event.target.value); setSportClass('');if(view==='titles')clearTitleSelection();}}>
        <option value="">Все направления</option>
        {directions.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      {view!=='titles'&&<label>Класс<select id="sport-class" value={sportClass} onChange={event=>setSportClass(event.target.value)}>
        <ClassOptions classes={classes} direction={direction}/>
      </select></label>}
      {view==='titles'&&sportShowcase&&<div className="usd-title-rank-filter" role="group" aria-labelledby="usd-title-rank-label">
        <span id="usd-title-rank-label">Титул</span>
        {([[1,'Чемпионы'],[2,'Вице-чемпионы'],[3,'Бронзовые призёры']] as const).map(([rank,label])=><button
          key={rank} type="button" aria-pressed={place===rank} onClick={event=>{
            setTitlePlace(rank===1?'':String(rank));
            const disclosure=event.currentTarget.closest('details');
            if(disclosure){disclosure.open=false;disclosure.querySelector('summary')?.focus({preventScroll:true});}
          }}>{label}</button>)}
      </div>}
      {view==='awards'&&<label>Достижение<select id="sport-kind" value={activeKind} onChange={event => setKind(event.target.value)}>
        <option value="">Все достижения</option>
        {sportShowcase&&<option value="RECORD_HISTORY">История рекордов</option>}
        {Object.entries(sportAwardLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>}
      {view==='titles'&&hallFilterCount>0&&<button className="u-btn u-quiet" type="button" onClick={clear}>Сбросить фильтры</button>}
      </CollapsibleFilters>
      {view!=='titles'&&Boolean(params.size)&&<button className="u-btn u-quiet" type="button" onClick={clear}>Сбросить фильтры</button>}
    </div>}
    {view!=='compare'&&<div className="sport-hall-mobile-share">{shareControl(true)}</div>}
    </div>
    {view==='awards'&&<>
      {sportShowcase&&<button className="u-btn u-quiet" type="button" aria-pressed={recordHistory}
        onClick={()=>setKind(recordHistory?'':'RECORD_HISTORY')}>История рекордов</button>}
      {recordHistory?<RecordTimeline awards={awards}/>:<SportAwardList awards={awards} showAthlete/>}
    </>}
    {(view==='wins'||view==='podiums')&&<PodiumTotals key={view+params} query={params.toString()} metric={view}/>}
    {view==='titles'&&<div className={sportShowcase?'usd-archive-shell':undefined} role={sportShowcase?'region':undefined} aria-label={sportShowcase?'Сезонные титулы':undefined}>
      {sportShowcase&&<ArchiveHeading year={year} years={filters.data?.years??[]} exactSeason={!!focusSeasonId} onYear={value=>{setYear(value);clearTitleSelection();}}/>}
      <SeasonTitles key={titleParams.toString()} path={'/sport-achievements/classifications?'+titleParams} focusSeasonId={focusSeasonId} showAthlete showcase={sportShowcase} catalog={classes} place={place} podiumClass={podiumClass} onSelect={setPodiumClass} onPlace={rank=>setTitlePlace(rank===1?'':String(rank))} year={year} embedded={sportShowcase}/>
    </div>}
    {view==='compare'&&<PublicAthleteComparison initialOpen shareable/>}
  </div>;
}
