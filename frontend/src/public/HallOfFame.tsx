import { sportAwardLabels } from './SportBadge';
import { PageSkeleton } from '../ui/PageSkeleton';
import { PublicReadError } from './PremiumUI';
import { SportAwardList, useSportAwards } from './SportAwards';
import { usePublicQuery } from './use-public-query';
import { usePublicResource } from './use-public-resource';

type Filters = {years: number[]; classes: Array<{id: string; name: string; direction: {id: string; name: string}}>};

export default function HallOfFame() {
  const [year, setYear] = usePublicQuery('year');
  const [direction, setDirection] = usePublicQuery('directionId');
  const [sportClass, setSportClass] = usePublicQuery('classId');
  const [kind, setKind] = usePublicQuery('kind');
  const filters = usePublicResource<Filters>('/sport-achievements/filters');
  const classes = filters.data?.classes ?? [];
  const directions = [...new Map(classes.map(row => [row.direction.id, row.direction])).values()];
  const params = new URLSearchParams(Object.entries({year, directionId: direction, classId: sportClass, kind})
    .filter(([, value]) => value));
  const awards = useSportAwards('/sport-achievements?' + params);
  const clear = () => {setYear(''); setDirection(''); setSportClass(''); setKind('');};
  return <div className="sport-hall">
    <p className="sport-hall-intro">Победители и призёры этапов, действующие рекордсмены и история рекордов USD.</p>
    <p className="sport-hall-note">Сезонные титулы появятся после публикации утверждённой итоговой классификации.</p>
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
      <div><label htmlFor="sport-kind">Достижение</label><select id="sport-kind" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">Все достижения</option>
        {Object.entries(sportAwardLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></div>
      {Boolean(params.size) && <button className="u-btn u-quiet" type="button" onClick={clear}>Сбросить фильтры</button>}
    </section>}
    <SportAwardList awards={awards} showAthlete/>
  </div>;
}
