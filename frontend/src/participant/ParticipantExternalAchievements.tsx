import { useState, type FormEvent } from 'react';
import { apiPatch, apiPost } from '../api';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import { externalStatusLabels, type ExternalPage, type ExternalSubmission } from '../achievements/external-achievement-model';
import { usePublicResource } from '../public/use-public-resource';
import { PageSkeleton } from '../ui/PageSkeleton';
import '../achievements/external-achievements.css';

const path = '/external-achievements/me';
const newForm = {
  format: '', event: '', year: String(new Date().getFullYear()), eventDate: '', direction: '',
  className: '', result: '', place: '', title: '', evidenceUrl: '', publish: false,
};
type Field = Exclude<keyof typeof newForm, 'publish'>;
const fields: Array<{id: Field; label: string; type?: string; maxLength?: number; required?: boolean}> = [
  {id: 'format', label: 'Название формата', maxLength: 120, required: true},
  {id: 'event', label: 'Соревнование', maxLength: 180, required: true},
  {id: 'year', label: 'Год', type: 'number', required: true},
  {id: 'eventDate', label: 'Дата (необязательно)', type: 'date'},
  {id: 'direction', label: 'Направление', maxLength: 120, required: true},
  {id: 'className', label: 'Класс', maxLength: 120, required: true},
  {id: 'result', label: 'Результат', maxLength: 120, required: true},
  {id: 'place', label: 'Место (необязательно)', type: 'number'},
  {id: 'title', label: 'Титул (необязательно)', maxLength: 120},
  {id: 'evidenceUrl', label: 'HTTPS-ссылка на протокол или документ', type: 'url', maxLength: 2000, required: true},
];

export default function ParticipantExternalAchievements() {
  const [form, setForm] = useState(newForm);
  const [editing, setEditing] = useState<ExternalSubmission>();
  const [page, setPage] = useState<{cursor: string; data: ExternalSubmission[]}>();
  const response = usePublicResource<ExternalPage<ExternalSubmission>>(path + (page ? '?cursor=' + page.cursor : ''));
  const rows = [...new Map([...(page?.data ?? []), ...(response.data?.data ?? [])].map(row => [row.id, row])).values()];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [similar, setSimilar] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);

  function edit(row?: ExternalSubmission) {
    setEditing(row);
    setForm(row ? {...row, year: String(row.year), eventDate: row.eventDate?.slice(0, 10) ?? '',
      title: row.title ?? '', place: row.place?.toString() ?? ''} : newForm);
    setNotice('');
    setError('');
    setSimilar(undefined);
    setConfirmed(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    const payload = Object.fromEntries([...fields.map(field => [field.id, form[field.id]]), ['publish', form.publish],
      ['year', Number(form.year)], ['place', form.place ? Number(form.place) : null], ['confirmSeparateEvent', confirmed]]);
    try {
      if (editing) await apiPatch(path + '/' + encodeURIComponent(editing.id), {...payload, revision: editing.revision});
      else await apiPost(path, payload);
      setPage(undefined);
      response.retry();
      edit();
      setNotice('Достижение отправлено на проверку.');
    } catch (problem) {
      const responseBody = (problem as {responseBody?: {code?: string; achievementId?: string}} | null)?.responseBody;
      if (responseBody?.code === 'ACHIEVEMENT_SIMILAR' && responseBody.achievementId) setSimilar(responseBody.achievementId);
      setError(problem instanceof Error ? problem.message : 'Не удалось сохранить достижение');
    } finally {
      setSaving(false);
    }
  }

  async function changeVisibility(row: ExternalSubmission) {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiPatch(path + '/' + encodeURIComponent(row.id) + '/visibility', {revision:row.revision, publish:!row.publish});
      if (editing?.id===row.id) edit();
      setPage(undefined);
      response.retry();
      setNotice(row.publish ? 'Достижение скрыто из публичного паспорта.' : 'Публикация достижения включена.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось изменить видимость');
    } finally {
      setSaving(false);
    }
  }

  return <section className="participant-section external-achievements" aria-labelledby="external-own-title">
    <h2 id="external-own-title">Достижения в других форматах</h2>
    <p>Добавьте результат, подтверждённый протоколом или документом. Эти достижения публикуются отдельно от результатов USD.</p>
    <form className="external-achievements__form" onSubmit={submit} aria-busy={saving}>
      <h3>{editing ? 'Редактировать достижение' : 'Добавить достижение'}</h3>
      <div className="external-achievements__fields">
        {fields.map(field => <div key={field.id}>
          <label htmlFor={'external-'+field.id}>{field.label}</label>
          <input id={'external-'+field.id} value={form[field.id]} onChange={event => setForm({...form, [field.id]: event.target.value})}
            type={field.type ?? 'text'} maxLength={field.maxLength} required={field.required} disabled={saving}
            min={field.id === 'year' ? 1900 : field.id === 'place' ? 1 : undefined}
            max={field.id === 'year' ? new Date().getFullYear() : undefined}/>
        </div>)}
      </div>
      <label className="external-achievements__consent">
        <input type="checkbox" checked={form.publish} disabled={saving} onChange={event => setForm({...form, publish: event.target.checked})}/>
        Показывать подтверждённое достижение в публичном паспорте
      </label>
      <p>В публичном паспорте появятся спортивные данные при включённой публикации результатов. Ссылка на подтверждение останется доступна вам и модератору.</p>
      {similar && <div>
        <a href={'#external-entry-'+similar}>Сверить похожую заявку</a>
        <label className="external-achievements__consent">
          <input type="checkbox" checked={confirmed} disabled={saving} onChange={event=>setConfirmed(event.target.checked)}/>
          Это другое соревнование. Передать на проверку
        </label>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="external-achievements__actions">
        <button className="primary-button" type="submit" disabled={saving || Boolean(similar&&!confirmed)}>{saving ? 'Отправляем…' : editing ? 'Отправить повторно' : 'Отправить на проверку'}</button>
        {editing && <button className="secondary-button" type="button" disabled={saving} onClick={() => edit()}>Отменить правки</button>}
      </div>
    </form>
    <h3>Мои заявки</h3>
    {response.failed && <div role="alert"><p>Не удалось загрузить список.</p><button className="secondary-button" type="button"
      onClick={() => {setPage(undefined); response.retry();}}>Обновить список</button></div>}
    {response.loading && <PageSkeleton layout="cards" compact label="Загружаем достижения"/>}
    {!response.loading && !response.failed && rows.length === 0 && <p>Вы ещё не отправляли достижения.</p>}
    <ul className="external-achievements__entries">
      {rows.map(row => <li key={row.id} id={'external-entry-'+row.id}>
        <ExternalAchievementDetails award={row}/>
        <p>{externalStatusLabels[row.status]}{row.status === 'APPROVED' && (row.publish ? ' · Разрешено к публикации' : ' · Видно только вам')}</p>
        {row.rejectionReason && <p>Причина решения — {row.rejectionReason}</p>}
        {(row.publish || row.status==='APPROVED') && <button className="secondary-button" type="button" disabled={saving}
          onClick={()=>void changeVisibility(row)}>{row.publish ? 'Скрыть из паспорта' : 'Показывать в паспорте'}</button>}
        <button className="secondary-button" type="button" disabled={saving} onClick={() => {
          edit(row);
          document.getElementById('external-format')?.focus();
        }}>Редактировать</button>
      </li>)}
    </ul>
    {!response.loading && response.data?.nextCursor && <button className="secondary-button" type="button" onClick={() => {
      if (response.data?.nextCursor) setPage({cursor: response.data.nextCursor, data: rows});
    }}>Показать ещё</button>}
  </section>;
}
