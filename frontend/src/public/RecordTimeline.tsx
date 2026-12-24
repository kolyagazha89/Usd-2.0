import { publicResultUnit, publicResultValue } from '../public-result-utils';
import { PageSkeleton } from '../ui/PageSkeleton';
import { EmptyState, Link, PublicReadError } from './PremiumUI';
import { SportBadge } from './SportBadge';
import { useSportAwards } from './SportAwards';
import { stageDate } from './premium-model';
import { groupRecordTimeline } from './RecordTimelineModel';

export default function RecordTimeline({awards}:{awards:ReturnType<typeof useSportAwards>}) {
 const groups=groupRecordTimeline(awards.data);
 return <section className="sport-record-timeline">
  <h2>Летопись рекордов USD</h2>
  <p className="sport-hall-note">От новых результатов к ранним. Классы, единицы измерения и редакции правил показаны отдельно. Если редакция неизвестна, результат не сравнивается с другими.</p>
  {awards.failed&&<PublicReadError retry={awards.retry} stale={!!groups.length}>Не удалось загрузить историю рекордов.</PublicReadError>}
  {groups.map(({key,points})=>{
   const first=points[0];
   const unit=publicResultUnit(first.unit,{name:first.class.name,direction:{name:first.class.direction}});
   return <section key={key} className="sport-record-group">
    <h3>{first.class.direction} · {first.class.name} · {unit}</h3>
    <p>{first.rulesVersion?.trim()?'Редакция правил: '+first.rulesVersion.trim():'Редакция правил не указана'}</p>
    <ol className="sport-award-list">{points.map(row=><li className="sport-award-card" key={row.sourceId}>
     <div className="sport-record-meta"><time dateTime={row.occurredAt}>{stageDate(row.occurredAt)}</time><SportBadge kind={row.kind}/></div>
     <div className="sport-award-card__headline">
      <Link to={'/participants/'+encodeURIComponent(row.participant.id)}>{row.participant.lastName} {row.participant.firstName}</Link>
      <strong>{publicResultValue(row.value)} {unit}</strong>
     </div>
     {row.car&&<Link className="u-text-link" to={'/cars/'+encodeURIComponent(row.car.id)}>{row.car.brand} {row.car.model}</Link>}
     <Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(row.stage.id)}>Протокол: {row.stage.name}</Link>
    </li>)}</ol>
   </section>;
  })}
  {awards.loading&&<PageSkeleton layout="cards" compact label="Загружаем историю рекордов"/>}
  {!awards.loading&&!awards.failed&&!groups.length&&<EmptyState title="В этом зачёте нет опубликованных рекордов">Измените класс, направление или сезон.</EmptyState>}
  {!awards.loading&&awards.hasNext&&<div className="p-show-more">
    <button className="u-btn u-quiet" type="button" onClick={awards.more}>Показать более ранние рекорды</button>
    <span role="status">Показано {awards.data.length}</span>
  </div>}
 </section>;
}
