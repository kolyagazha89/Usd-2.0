import { useState, type FormEvent } from 'react';
import { apiPatch, apiPost } from '../api';
import { usePublicResource } from '../public/use-public-resource';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import { externalStatusLabels, type ExternalPage, type ExternalSubmission } from '../achievements/external-achievement-model';
import type { ComponentType, ReactNode } from 'react';
import '../achievements/external-achievements.css';

type Row = ExternalSubmission & {user: {participant: {id: string; firstName: string; lastName: string} | null}};
const path = '/admin/external-achievements';
type Recheck = {wins: number; podiums: number; records: number; checkedAt: string};

function OfficialAchievementsCheck() {
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Recheck>();
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setCheck(await apiPost('/sport-achievements/admin/recheck', year ? {year} : {}));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось сверить спортивные достижения');
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel external-achievements" aria-labelledby="official-check-title">
    <h2 id="official-check-title">Официальные достижения USD</h2>
    <p>Сводка пересчитывается из опубликованных протоколов и истории рекордов при каждом запросе. Проверка сверяет источник и записывает агрегаты в журнал.</p>
    <form className="external-achievements__form" onSubmit={submit} aria-busy={busy}>
      <div>
        <label htmlFor="official-check-year">Год сезона (необязательно)</label>
        <input id="official-check-year" type="number" value={year} min={1900} max={new Date().getFullYear()} disabled={busy}
          onChange={event => {setYear(event.target.value); setCheck(undefined);}}/>
      </div>
      <button className="secondary-button" type="submit" disabled={busy}>{busy ? 'Сверяем…' : 'Пересчитать сводку'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {check && <p role="status">Победы — {check.wins} · Подиумы — {check.podiums} · Рекорды — {check.records}.
      Проверено <time dateTime={check.checkedAt}>{new Date(check.checkedAt).toLocaleString('ru-RU')}</time>.</p>}
    <a href="/hall-of-fame">Открыть опубликованные достижения и основания</a>
  </section>;
}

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

  return <PageFrame title="Спортивные достижения">
    <OfficialAchievementsCheck/>
    <section className="panel external-achievements" aria-label="Проверка достижений">
      <h2>Сторонние достижения</h2>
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
