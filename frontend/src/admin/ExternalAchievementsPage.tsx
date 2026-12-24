import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiPatch, apiPost } from '../api';
import SportFormSteps from '../achievements/SportFormSteps';
import {usePublicQuery} from '../public/use-public-query';
import { usePublicResource } from '../public/use-public-resource';
import SeasonClassificationPanel from './SeasonClassificationPanel';
import ExternalProof from '../achievements/ExternalProof';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import { externalStatusLabels, type ExternalPage, type ExternalSubmission } from '../achievements/external-achievement-model';
import type { ComponentType, ReactNode } from 'react';
import '../achievements/external-achievements.css';

type Reviewer = {id: string; name: string | null; email: string};
type Row = ExternalSubmission & {reviewedBy?: Reviewer | null; user: {participant: {id: string; firstName: string; lastName: string} | null}};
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
      <button className="secondary-button" type="submit" disabled={busy}>{busy ? 'Сверяем…' : 'Сверить достижения'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {check && <p role="status">Победы — {check.wins} · Подиумы — {check.podiums} · Рекорды — {check.records}.
      Проверено <time dateTime={check.checkedAt}>{new Date(check.checkedAt).toLocaleString('ru-RU')}</time>.</p>}
    <a href="/hall-of-fame">Открыть опубликованные достижения и основания</a>
  </section>;
}

type Decision = 'APPROVED' | 'REJECTED' | 'REVOKED' | 'PENDING';
type History = {
  id: string;
  action: string;
  metadata: {status?: Decision; reason?: string; revision?: number; publish?: boolean} | null;
  createdAt: string;
  user: Reviewer | null;
};

const dateText = (date: string) => new Date(date).toLocaleString('ru-RU');

function ModerationHistory({id}: {id: string}) {
  const [page, setPage] = useState<{rows: History[]; cursor: string}>();
  const response = usePublicResource<ExternalPage<History>>(
    path + '/' + encodeURIComponent(id) + '/history' + (page ? '?cursor=' + encodeURIComponent(page.cursor) : ''),
  );
  const rows = [...(page?.rows ?? []), ...(response.data?.data ?? [])];
  return <section aria-label="История решений" className="external-review-history">
    {response.loading && <p role="status">Загружаем историю…</p>}
    {response.failed && <p role="alert">Не удалось загрузить историю. <button className="secondary-button" type="button" onClick={response.retry}>Повторить</button></p>}
    {!response.loading && !response.failed && !rows.length && <p>Записей пока нет.</p>}
    {rows.length > 0 && <ol>{rows.map(row => {
      const details = row.metadata;
      const label = details?.status ? externalStatusLabels[details.status]
        : row.action.endsWith('VISIBILITY') ? details?.publish ? 'Публикация включена' : 'Публикация скрыта'
        : row.action.endsWith('RESUBMITTED') ? 'Повторно отправлено' : 'Заявка отправлена';
      return <li key={row.id}>
        <strong>{label}</strong> · <time dateTime={row.createdAt}>{dateText(row.createdAt)}</time>
        {row.user && <> · {row.user.name || row.user.email}</>}
        {details?.reason && <p>{details.reason}</p>}
      </li>;
    })}</ol>}
    {response.data?.nextCursor && <button className="secondary-button" type="button" onClick={() => {
      if (response.data?.nextCursor) setPage({rows, cursor: response.data.nextCursor});
    }}>Более ранние решения</button>}
  </section>;
}

export default function ExternalAchievementsPage({PageFrame}: {PageFrame: ComponentType<{title: string; children?: ReactNode}>}) {
  const [workspace,setWorkspace]=usePublicQuery('view','applications');
  const view=workspace==='season'||workspace==='recheck'?workspace:'applications';
  const [openReview,setOpenReview]=useState<string>();
  const detailTitle=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(openReview&&view==='applications')detailTitle.current?.focus();},[openReview,view]);
  const [status, setStatus] = useState<Row['status'] | 'ALL'>('PENDING');
  const [page, setPage] = useState<{cursor: string; data: Row[]}>();
  const [decisionForm, setDecisionForm] = useState<{id: string; decision: Decision; reason: string}>();
  const [distinct, setDistinct] = useState<string>();
  const [history, setHistory] = useState<string>();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState({error: false, text: ''});
  const [busy, setBusy] = useState(false);
  const result = usePublicResource<ExternalPage<Row>>(view==='applications'?path + '?' + new URLSearchParams({status, q:query, ...(page ? {cursor:page.cursor} : {})}):'');
  const rows = [...new Map([...(page?.data ?? []), ...(result.data?.data ?? [])].map(row => [row.id, row])).values()];

  async function review(row: Row, decision: Decision, reason?: string) {
    if (busy) return;
    setBusy(true);
    setFeedback({error: false, text: ''});
    try {
      await apiPatch(path + '/' + encodeURIComponent(row.id) + '/review', {revision: row.revision, decision, reason, ...(distinct===row.id ? {confirmSeparateEvent:true} : {})});
      setPage(undefined);
      result.retry();
      setDecisionForm(undefined);
      setDistinct(undefined);
      setHistory(undefined);
      setOpenReview(undefined);
      setFeedback({error: false, text: 'Решение сохранено.'});
    } catch (error) {
      setFeedback({error: true, text: error instanceof Error ? error.message : 'Не удалось сохранить решение.'});
    } finally {
      setBusy(false);
    }
  }

  return <PageFrame title="Спортивные достижения">
    <nav className="usd-sport-workspace-tabs" aria-label="Разделы спортивных достижений">
      {([['applications','Заявки спортсменов'],['season','Сезонные титулы'],['recheck','Сверка USD']] as const).map(([id,label])=><button
        key={id} type="button" className="secondary-button" disabled={busy} aria-pressed={view===id}
        onClick={()=>setWorkspace(id)}>{label}</button>)}
    </nav>
    {view==='recheck'&&<OfficialAchievementsCheck/>}
    {view==='season'&&<SeasonClassificationPanel/>}
    {view==='applications'&&<section className="panel external-achievements" aria-label="Проверка достижений">
      <h2>Сторонние достижения</h2>
      <p>Сверьте результат и основание по протоколу организатора. Решение отображается в кабинете спортсмена.</p>
      <form className="external-achievements__actions" onSubmit={event => {
        event.preventDefault(); setOpenReview(undefined); setQuery(search.trim()); setPage(undefined); setHistory(undefined); setDecisionForm(undefined); setDistinct(undefined);
      }}>
        <label htmlFor="external-review-search">Спортсмен, формат или соревнование</label>
        <input id="external-review-search" type="search" maxLength={120} value={search} onChange={event => setSearch(event.target.value)}/>
        <button type="submit" className="secondary-button" disabled={busy}>Найти заявки</button>
      </form>
      <label htmlFor="external-review-status">Статус проверки</label>
      <select id="external-review-status" disabled={busy} value={status} onChange={event => {
        setStatus(event.target.value as Row['status'] | 'ALL'); setOpenReview(undefined); setPage(undefined); setDecisionForm(undefined);
      setDistinct(undefined);
      setHistory(undefined);
      }}>
        <option value="ALL">Все статусы</option>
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
          <p><strong>{externalStatusLabels[row.status]}</strong> · Подано {row.submittedAt ? <time dateTime={row.submittedAt}>{dateText(row.submittedAt)}</time> : '—'}</p>
          <button type="button" className={row.status==='PENDING'?'primary-button':'secondary-button'} aria-expanded={openReview===row.id} disabled={busy}
            onClick={()=>{setOpenReview(openReview===row.id?undefined:row.id);setDecisionForm(undefined);setDistinct(undefined);setHistory(undefined);}}>{openReview===row.id?'Закрыть заявку':row.status==='PENDING'?'Открыть заявку на проверку':'Открыть решение'}</button>
          {openReview===row.id&&<section className="usd-sport-form external-achievements__form" aria-label="Карточка проверки">
          <SportFormSteps steps={['Проверить данные','Выбрать решение','Подтвердить']} current={decisionForm?.id===row.id?2:0}/>
          <h3 ref={detailTitle} tabIndex={-1}>Подтверждение и решение</h3>
          {!row.evidenceUrl&&!row.proofUpload&&<p role="status">К заявке не приложено подтверждение.</p>}
          {row.reviewedAt && <p>Решение от <time dateTime={row.reviewedAt}>{dateText(row.reviewedAt)}</time>
            {row.reviewedBy && <> · {row.reviewedBy.name || row.reviewedBy.email}</>}</p>}
          {row.evidenceUrl&&<a href={row.evidenceUrl} target="_blank" rel="noopener noreferrer">Открыть подтверждение (новая вкладка)</a>}
          {row.proofUpload&&<ExternalProof key={row.proofUpload.id} achievementId={row.id} contentType={row.proofUpload.contentType}/>}
          {row.rejectionReason && <p>Причина решения — {row.rejectionReason}</p>}
          {row.duplicateWarning && <p>У спортсмена есть похожие заявки. Сверьте даты и первичные протоколы.</p>}
          {row.status === 'PENDING' && row.duplicateWarning && <label className="external-achievements__consent">
            <input type="checkbox" checked={distinct===row.id} onChange={event=>setDistinct(event.target.checked ? row.id : undefined)}/>
            Подтверждаю, что это отдельное соревнование
          </label>}
          <div className="external-achievements__actions">
            {row.status === 'PENDING' && <>
              <button type="button" className="primary-button" disabled={busy || (row.duplicateWarning && distinct!==row.id)}
                onClick={() => setDecisionForm({id:row.id,decision:'APPROVED',reason:''})}>Одобрить</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setDecisionForm({id: row.id, decision:'REJECTED', reason: ''})}>Отклонить</button>
            </>}
            {row.status === 'APPROVED' && <button type="button" className="secondary-button" disabled={busy}
              onClick={() => setDecisionForm({id:row.id,decision:'REVOKED',reason:''})}>Отозвать подтверждение</button>}
            {row.status !== 'PENDING' && <button type="button" className="secondary-button" disabled={busy}
              onClick={() => setDecisionForm({id:row.id,decision:'PENDING',reason:''})}>Вернуть на проверку</button>}
            <button type="button" className="secondary-button" aria-expanded={history===row.id}
              onClick={()=>setHistory(history===row.id ? undefined : row.id)}>История решений</button>
          </div>
          {history===row.id && <ModerationHistory id={row.id}/>}
          {decisionForm?.id === row.id && <form className="external-achievements__form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault(); void review(row, decisionForm.decision, decisionForm.reason);
          }}>
            {decisionForm.decision==='APPROVED'?<p>Результат получит статус «Подтверждено». В публичном паспорте он появится только при разрешении спортсмена.</p>:<>
            <label htmlFor="external-rejection">{decisionForm.decision === 'REJECTED' ? 'Причина отклонения'
              : decisionForm.decision === 'REVOKED' ? 'Причина отзыва' : 'Причина повторной проверки'}</label>
            <textarea id="external-rejection" autoFocus required maxLength={500} value={decisionForm.reason}
              onChange={event => setDecisionForm({...decisionForm, reason: event.target.value})}/>
            </>}
            <div className="external-achievements__actions">
              <button type="submit" className="primary-button" disabled={busy || (decisionForm.decision==='APPROVED'?Boolean(row.duplicateWarning&&distinct!==row.id):!decisionForm.reason.trim())}>Отправить решение</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setDecisionForm(undefined)}>Отмена</button>
            </div>
          </form>}
          </section>}
        </li>)}
      </ul>
      {!result.loading && result.data?.nextCursor && <button className="secondary-button" type="button" disabled={busy} onClick={() => {
        if (result.data?.nextCursor) setPage({cursor: result.data.nextCursor, data: rows});
      }}>Показать ещё</button>}
    </section>}
  </PageFrame>;
}
