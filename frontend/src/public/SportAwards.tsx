import { useState } from 'react';
import { Award, Flag, Medal, Trophy } from 'lucide-react';
import { publicResultUnit, publicResultValue } from '../public-result-utils';
import { PageSkeleton } from '../ui/PageSkeleton';
import { EmptyState, Link, PublicReadError } from './PremiumUI';
import { stageDate } from './premium-model';
import { usePublicResource } from './use-public-resource';
import './sport-awards.css';

export const sportAwardLabels = {
  STAGE_WINNER: 'Победитель этапа',
  STAGE_PODIUM: 'Призёр этапа',
  CURRENT_RECORD: 'Действующий рекордсмен',
  FORMER_RECORD: 'Бывший рекордсмен',
};
type SportAwardKind = keyof typeof sportAwardLabels;
export type SportAward = {
  source: 'result' | 'record';
  sourceId: string;
  kind: SportAwardKind;
  occurredAt: string;
  place: number | null;
  value: string;
  unit: string;
  participant: {id: string; firstName: string; lastName: string};
  stage: {id: string; name: string};
  class: {id: string; name: string; directionId: string; direction: string};
  season: number;
  historical: boolean;
};
type SportAwardResponse = {
  data: SportAward[];
  nextCursor: string | null;
  summary?: {wins: number; podiums: number; records: number};
};

export function SportBadge({kind}: {kind: SportAwardKind}) {
  const Icon = {
    STAGE_WINNER: Trophy,
    STAGE_PODIUM: Medal,
    CURRENT_RECORD: Award,
    FORMER_RECORD: Flag,
  }[kind];
  return <span className="sport-badge" data-award-kind={kind}>
    <Icon aria-hidden="true" size={16}/>{sportAwardLabels[kind]}
  </span>;
}

export function useSportAwards(path: string) {
  const [pagination, setPagination] = useState<{path: string; cursor: string; data: SportAward[]; summary?: SportAwardResponse['summary']}>();
  const current = pagination?.path === path ? pagination : undefined;
  const query = current ? path + (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(current.cursor) : path;
  const response = usePublicResource<SportAwardResponse>(query);
  const items = [...(current?.data ?? []), ...(response.data?.data ?? [])];
  const data = [...new Map(items.map(row => [row.source + row.sourceId, row])).values()];
  const summary = current?.summary ?? response.data?.summary;
  return {
    ...response, data, summary, hasNext: Boolean(response.data?.nextCursor),
    more: () => {
      if (response.data?.nextCursor) setPagination({path, cursor: response.data.nextCursor, data, summary});
    },
  };
}

export function SportAwardList({awards, showAthlete=false}: {awards: ReturnType<typeof useSportAwards>; showAthlete?: boolean}) {
  return <>
    {awards.failed && <PublicReadError retry={awards.retry} stale={awards.data.length > 0}>Не удалось загрузить достижения USD.</PublicReadError>}
    {awards.data.length > 0 && <ul className="sport-award-list">
      {awards.data.map(award => <li className="sport-award-card" key={award.source + award.sourceId}>
        <SportBadge kind={award.kind}/>
        <div className="sport-award-card__headline">
          {showAthlete && <Link to={'/participants/' + encodeURIComponent(award.participant.id)}>{award.participant.lastName} {award.participant.firstName}</Link>}
          <strong>{publicResultValue(award.value)} {publicResultUnit(award.unit, {name: award.class.name, direction: {name: award.class.direction}})}</strong>
        </div>
        <p>{award.class.direction} · {award.class.name} · {award.season}</p>
        <details>
          <summary>Основание</summary>
          <p>
            <time dateTime={award.occurredAt}>{stageDate(award.occurredAt)}</time>
            {award.place ? ' · ' + award.place + '-е место' : ''}
            {award.historical && ' · Исторический результат'}
          </p>
          <Link className="u-text-link" to={'/results?stageId=' + encodeURIComponent(award.stage.id)}>{award.stage.name}</Link>
        </details>
      </li>)}
    </ul>}
    {awards.loading && <PageSkeleton layout="cards" compact label="Загружаем достижения"/>}
    {!awards.loading && !awards.failed && !awards.data.length && <EmptyState title="Достижений пока нет">
      Здесь появятся награды из опубликованных протоколов при наличии согласия спортсмена.
    </EmptyState>}
    {!awards.loading && awards.hasNext && <div className="p-show-more">
      <button className="u-btn u-quiet" type="button" onClick={awards.more}>Показать ещё достижения</button>
      <span role="status">Показано {awards.data.length}</span>
    </div>}
  </>;
}
