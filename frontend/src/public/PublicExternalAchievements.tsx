import { useState } from 'react';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import type { ExternalAchievement, ExternalPage } from '../achievements/external-achievement-model';
import { PageSkeleton } from '../ui/PageSkeleton';
import { PublicReadError } from './PremiumUI';
import { usePublicResource } from './use-public-resource';

export default function PublicExternalAchievements({participantId}: {participantId: string}) {
  const [page, setPage] = useState<{cursor: string; data: ExternalAchievement[]}>();
  const response = usePublicResource<ExternalPage>('/external-achievements/athlete/' + encodeURIComponent(participantId)
    + (page ? '?cursor=' + page.cursor : ''));
  const rows = [...new Map([...(page?.data ?? []), ...(response.data?.data ?? [])].map(row => [row.id, row])).values()];
  if (!rows.length && !response.loading && !response.failed) return null;
  return <section className="ath-panel">
    <div className="ath-section-title"><h3>Подтверждённые достижения в других форматах</h3></div>
    {response.failed && <PublicReadError stale={rows.length > 0} retry={() => {setPage(undefined); response.retry();}}>Не удалось загрузить сторонние достижения.</PublicReadError>}
    {response.loading && <PageSkeleton layout="cards" compact label="Загружаем сторонние достижения"/>}
    {rows.length > 0 && <ul className="sport-award-list">
      {rows.map(row => <li className="sport-award-card" key={row.id}><ExternalAchievementDetails award={row}/></li>)}
    </ul>}
    {!response.loading && response.data?.nextCursor && <button type="button" className="u-btn u-quiet" onClick={() => {
      if (response.data?.nextCursor) setPage({cursor: response.data.nextCursor, data: rows});
    }}>Показать ещё сторонние достижения</button>}
  </section>;
}
