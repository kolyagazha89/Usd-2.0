import { sportAwardLabels } from './SportBadge';
import { PageSkeleton } from '../ui/PageSkeleton';
import { EmptyState, Link, PublicReadError } from './PremiumUI';
import { useState } from 'react';
import { personName } from './premium-model';
import PublicAthleteComparison from './PublicAthleteComparison';
import SeasonTitles from './SeasonTitles';
import { SportAwardList, useSportAwards } from './SportAwards';
import { usePublicQuery } from './use-public-query';
import { usePublicResource } from './use-public-resource';

type Filters = {years: number[]; classes: Array<{id: string; name: string; direction: {id: string; name: string}}>};

type Total = {id: string; firstName: string; lastName: string; total: number};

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

export default function HallOfFame() {
  const [year, setYear] = usePublicQuery('year');
  const [direction, setDirection] = usePublicQuery('directionId');
  const [sportClass, setSportClass] = usePublicQuery('classId');
  const [kind, setKind] = usePublicQuery('kind');
  const [requestedView, setView] = usePublicQuery('view');
  const view = requestedView==='wins'||requestedView==='podiums'||requestedView==='titles'||requestedView==='compare'?requestedView:'awards';
  const filters = usePublicResource<Filters>(view==='compare'?'':'/sport-achievements/filters');
  const classes = filters.data?.classes ?? [];
  const directions = [...new Map(classes.map(row => [row.direction.id, row.direction])).values()];
  const params = new URLSearchParams(Object.entries({year, directionId: direction, classId: sportClass, kind:view==='awards'?kind:''})
    .filter(([, value]) => value));
  const awards = useSportAwards(view==='awards'?'/sport-achievements?' + params:'');
  const clear = () => {setYear(''); setDirection(''); setSportClass(''); setKind('');};
  return <div className="sport-hall">
    <p className="sport-hall-intro">Победители и призёры этапов, действующие рекордсмены и история рекордов USD.</p>
    <nav className="u-actions" aria-label="Разделы Зала славы">
      {([['awards','Достижения'],['wins','Победы'],['podiums','Подиумы'],['titles','Титулы сезонов'],['compare','Сравнение']] as const).map(([id,label])=>
        <button key={id} type="button" className="u-btn u-quiet" aria-pressed={view===id}
          onClick={()=>setView(id==='awards'?'':id)}>{label}</button>)}
    </nav>
    {filters.loading && <PageSkeleton layout="cards" compact label="Загружаем фильтры"/>}
    {filters.failed && <PublicReadError retry={filters.retry}>Не удалось загрузить фильтры.</PublicReadError>}
    {filters.data && <section className="sport-hall-filters" aria-label="Фильтры достижений">
      <div><label htmlFor="sport-season">Сезон</label><select id="sport-season" value={year} onChange={event => setYear(event.target.value)}>
        <option value="">Все сезоны</option>
        {filters.data.years.map(value => <option key={value} value={value}>{value}</option>)}
      </select></div>
      <div><label htmlFor="sport-direction">Направление</label><select id="sport-direction" value={direction} onChange={event => {setDirection(event.target.value); setSportClass('');}}>
        <option value="">Все направления</option>
        {directions.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></div>
      <div><label htmlFor="sport-class">Класс</label><select id="sport-class" value={sportClass} onChange={event => setSportClass(event.target.value)}>
        <option value="">Все классы</option>
        {classes.filter(row => !direction || row.direction.id === direction).map(row => <option key={row.id} value={row.id}>{direction ? row.name : row.direction.name + ' · ' + row.name}</option>)}
      </select></div>
      {view==='awards'&&<div><label htmlFor="sport-kind">Достижение</label><select id="sport-kind" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">Все достижения</option>
        {Object.entries(sportAwardLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></div>}
      {Boolean(params.size) && <button className="u-btn u-quiet" type="button" onClick={clear}>Сбросить фильтры</button>}
    </section>}
    {view==='awards'&&<SportAwardList awards={awards} showAthlete/>}
    {(view==='wins'||view==='podiums')&&<PodiumTotals key={view+params} query={params.toString()} metric={view}/>}
    {view==='titles'&&<SeasonTitles key={params.toString()} path={'/sport-achievements/classifications?'+params} showAthlete/>}
    {view==='compare'&&<PublicAthleteComparison/>}
  </div>;
}
