import { useState, type FormEvent } from 'react';
import { apiPatch } from '../api';
import { usePublicResource } from '../public/use-public-resource';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import { externalStatusLabels, type ExternalPage, type ExternalSubmission } from '../achievements/external-achievement-model';
import type { ComponentType, ReactNode } from 'react';
import '../achievements/external-achievements.css';

type Row = ExternalSubmission & {user: {participant: {id: string; firstName: string; lastName: string} | null}};
const path = '/admin/external-achievements';

export default function ExternalAchievementsPage({PageFrame}: {PageFrame: ComponentType<{title: string; children?: ReactNode}>}) {
  const [status, setStatus] = useState<Row['status']>('PENDING');
  const [page, setPage] = useState<{cursor: string; data: Row[]}>();
  const [rejection, setRejection] = useState<{id: string; reason: string}>();
  const [feedback, setFeedback] = useState({error: false, text: ''});
  const [busy, setBusy] = useState(false);
  const result = usePublicResource<ExternalPage<Row>>(path + '?status=' + status + (page ? '&cursor=' + page.cursor : ''));
  const rows = [...new Map([...(page?.data ?? []), ...(result.data?.data ?? [])].map(row => [row.id, row])).values()];

  async function review(row: Row, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    if (busy) return;
    setBusy(true);
    setFeedback({error: false, text: ''});
    try {
      await apiPatch(path + '/' + encodeURIComponent(row.id) + '/review', {revision: row.revision, decision, reason});
      setPage(undefined);
      result.retry();
      setRejection(undefined);
      setFeedback({error: false, text: 'Решение сохранено.'});
    } catch (error) {
      setFeedback({error: true, text: error instanceof Error ? error.message : 'Не удалось сохранить решение.'});
    } finally {
      setBusy(false);
    }
  }

  return <PageFrame title="Сторонние достижения">
    <section className="panel external-achievements" aria-label="Проверка достижений">
      <p>Сверьте результат и основание по протоколу организатора. Решение отображается в кабинете спортсмена.</p>
      <label htmlFor="external-review-status">Статус проверки</label>
      <select id="external-review-status" disabled={busy} value={status} onChange={event => {
        setStatus(event.target.value as Row['status']); setPage(undefined); setRejection(undefined);
      }}>
        {Object.entries(externalStatusLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select>
      {feedback.text && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      {result.loading && <p role="status">Загружаем заявки…</p>}
      {result.failed && <div role="alert"><p>Не удалось загрузить заявки.</p><button className="secondary-button" type="button"
        onClick={() => {setPage(undefined); result.retry();}}>Обновить список</button></div>}
      {!result.loading && !result.failed && !rows.length && <p>Заявок с этим статусом нет.</p>}
      <ul className="external-achievements__entries">
        {rows.map(row => <li key={row.id}>
          <ExternalAchievementDetails award={row}/>
          {row.user.participant && <p>Спортсмен — {row.user.participant.lastName} {row.user.participant.firstName}</p>}
          <a href={row.evidenceUrl} target="_blank" rel="noopener noreferrer">Открыть подтверждение (новая вкладка)</a>
          {row.rejectionReason && <p>Причина отклонения — {row.rejectionReason}</p>}
          {row.status === 'PENDING' && <div className="external-achievements__actions">
            <button type="button" className="primary-button" disabled={busy} onClick={() => void review(row, 'APPROVED')}>Подтвердить</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setRejection({id: row.id, reason: ''})}>Отклонить</button>
          </div>}
          {rejection?.id === row.id && <form className="external-achievements__form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault(); void review(row, 'REJECTED', rejection.reason);
          }}>
            <label htmlFor="external-rejection">Причина отклонения</label>
            <textarea id="external-rejection" autoFocus required maxLength={500} value={rejection.reason}
              onChange={event => setRejection({id: row.id, reason: event.target.value})}/>
            <div className="external-achievements__actions">
              <button type="submit" className="primary-button" disabled={busy || !rejection.reason.trim()}>Отправить решение</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setRejection(undefined)}>Отмена</button>
            </div>
          </form>}
        </li>)}
      </ul>
      {!result.loading && result.data?.nextCursor && <button className="secondary-button" type="button" disabled={busy} onClick={() => {
        if (result.data?.nextCursor) setPage({cursor: result.data.nextCursor, data: rows});
      }}>Показать ещё</button>}
    </section>
  </PageFrame>;
}
