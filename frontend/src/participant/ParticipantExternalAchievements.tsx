import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiPatch, apiPost, uploadExternalAchievementProof } from '../api';
import SportFormSteps from '../achievements/SportFormSteps';
import ExternalProof from '../achievements/ExternalProof';
import ExternalAchievementDetails from '../achievements/ExternalAchievementDetails';
import { externalAchievementCalendar, externalStatusLabels, type ExternalPage, type ExternalSubmission } from '../achievements/external-achievement-model';
import { usePublicResource } from '../public/use-public-resource';
import { PageSkeleton } from '../ui/PageSkeleton';
import '../achievements/external-achievements.css';

const path = '/external-achievements/me';
const newForm = () => ({
  format: '', event: '', year: String(externalAchievementCalendar().year), eventDate: '', direction: '',
  className: '', result: '', place: '', title: '', evidenceUrl: '', publish: false,
});
const steps=['Соревнование','Результат','Подтверждение'] as const;
type Existing = Pick<ExternalSubmission,'id'|'format'|'event'|'eventDate'|'direction'|'className'>;
type Field = Exclude<keyof ReturnType<typeof newForm>, 'publish'>;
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
  {id: 'evidenceUrl', label: 'HTTPS-ссылка на протокол или документ', type: 'url', maxLength: 2000},
];

export default function ParticipantExternalAchievements() {
  const [step, setStep] = useState(-1);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(step>=0)titleRef.current?.focus();},[step]);
  const [submitted,setSubmitted]=useState<ExternalSubmission>();
  const [form, setForm] = useState(newForm);
  const [editing, setEditing] = useState<ExternalSubmission>();
  const [page, setPage] = useState<{cursor: string; data: ExternalSubmission[]}>();
  const response = usePublicResource<ExternalPage<ExternalSubmission>>(path + (page ? '?cursor=' + page.cursor : ''));
  const rows = [...new Map([...(submitted?[submitted]:[]), ...(page?.data ?? []), ...(response.data?.data ?? [])].map(row => [row.id, row])).values()];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [similar, setSimilar] = useState<{id:string;distinct:boolean;existing?:Existing}>();
  const [confirmed, setConfirmed] = useState(false);
  const [file, setFile] = useState<File>();
  const [proofId, setProofId] = useState<string | null>(null);
  const [inputVersion, setInputVersion] = useState(0);

  function edit(row?: ExternalSubmission) {
    setStep(0);
    setEditing(row);
    setProofId(row?.proofUpload?.id ?? null);
    setFile(undefined);
    setInputVersion(value=>value+1);
    setForm(row ? {...row, year: String(row.year), eventDate: row.eventDate?.slice(0, 10) ?? '',
      title: row.title ?? '', place: row.place?.toString() ?? ''} : newForm());
    setNotice('');
    setError('');
    setSimilar(undefined);
    setConfirmed(false);
  }

  const currentFields=step===0?fields.slice(0,4):step===1?fields.slice(4,9):fields.slice(9);
  const hasProof=Boolean(form.evidenceUrl.trim()||file||proofId);
  const setField=(id:Field,value:string)=>{
    setForm(previous=>({...previous,[id]:value}));
    if(['format','event','year','direction','className'].includes(id)||(id==='eventDate'&&similar&&!similar.distinct)){
      setSimilar(undefined);setConfirmed(false);
    }
    setError('');
  };
  const {year: maxYear, maxDate}=externalAchievementCalendar();
  const changeProof=()=>{setFile(undefined);setProofId(null);setInputVersion(value=>value+1);};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving||step<0) return;
    if(currentFields.some(field=>field.required&&!form[field.id].trim())){
      setError('Заполните обязательные поля.'); return;
    }
    if(step===0&&(!/^\d{4}$/.test(form.year)||Number(form.year)<1900||Number(form.year)>maxYear)){
      setError('Укажите год от 1900 до '+maxYear+'.');return;
    }
    if(step===0&&form.eventDate&&(!form.eventDate.startsWith(form.year+'-')||form.eventDate>maxDate)){
      setError('Дата должна относиться к указанному году и уже прошедшему соревнованию.');return;
    }
    if(step<2){setError('');setStep(step+1);return;}
    if(!hasProof){setError('Добавьте ссылку или файл, чтобы модератор мог проверить результат.');return;}
    if(form.evidenceUrl.trim()&&!/^https:\/\//i.test(form.evidenceUrl.trim())){
      setError('Ссылка на подтверждение должна начинаться с https://');return;
    }
    if(similar&&(!similar.distinct||!confirmed||!form.eventDate))return;
    setSaving(true);
    setError('');
    setNotice('');
    const payload = Object.fromEntries([...fields.map(field => [field.id, form[field.id]]), ['publish', form.publish],
      ['year', Number(form.year)], ['place', form.place ? Number(form.place) : null], ['confirmSeparateEvent', confirmed]]);
    try {
      let uploadId=proofId;
      if(file){
        uploadId=await uploadExternalAchievementProof(file);
        setProofId(uploadId);
        setFile(undefined);
        setInputVersion(value=>value+1);
      }
      payload.proofUploadId=uploadId;
      const saved=editing?await apiPatch<ExternalSubmission>(path + '/' + encodeURIComponent(editing.id), {...payload, revision: editing.revision})
        :await apiPost<ExternalSubmission>(path, payload);
      setSubmitted(saved?.id?saved:undefined);
      setPage(undefined);
      response.retry();
      edit();
      setStep(-1);
      setNotice('Достижение отправлено на проверку.');
    } catch (problem) {
      const responseBody = (problem as {responseBody?: {code?: string; achievementId?: string;existing?:Existing}} | null)?.responseBody;
      if (responseBody?.achievementId&&(responseBody.code==='ACHIEVEMENT_SIMILAR'||responseBody.code==='ACHIEVEMENT_DUPLICATE')){
        setSimilar({id:responseBody.achievementId,distinct:responseBody.code==='ACHIEVEMENT_SIMILAR',existing:responseBody?.existing});
      }
      if(problem instanceof Error&&problem.message.includes('Файл недоступен'))changeProof();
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
      if (editing?.id===row.id) {edit();setStep(-1);}
      setSubmitted(undefined);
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
    <p>Добавьте результат другого формата автозвука. После проверки его можно показать в паспорте отдельно от результатов USD.</p>
    {step<0&&<button ref={startRef} type="button" className="primary-button" onClick={()=>edit()}>Добавить достижение</button>}
    {step>=0&&<form className="external-achievements__form usd-sport-form" onSubmit={submit} aria-busy={saving}>
      <SportFormSteps steps={steps} current={step}/>
      <h3 ref={titleRef} tabIndex={-1}>{steps[step]}{editing?' · редактирование заявки':''}</h3>
      <p>{['Укажите формат, название соревнования и год.','Перенесите класс и результат из итогового протокола.','Приложите подтверждение и проверьте, что увидит модератор.'][step]}</p>
      <div className="external-achievements__fields">
        {currentFields.map(field => <div key={field.id}>
          <label htmlFor={'external-'+field.id}>{field.label}</label>
          <input id={'external-'+field.id} value={form[field.id]} onChange={event => setField(field.id,event.target.value)}
            type={field.type ?? 'text'} maxLength={field.maxLength} required={field.required} disabled={saving}
            min={field.id === 'year' ? 1900 : field.id === 'place' ? 1 : undefined}
            max={field.id === 'year' ? maxYear : field.id==='place'?100000:field.id==='eventDate'?maxDate:undefined}/>
        </div>)}
      </div>
      {step===2&&<>
      <div>
        <label htmlFor="external-proof-file">Файл подтверждения</label>
        <input key={inputVersion} id="external-proof-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={saving} onChange={event=>{
           const chosen=event.target.files?.[0];
           if(chosen&&(chosen.size>10*1024*1024||!['image/jpeg','image/png','image/webp','application/pdf'].includes(chosen.type))){
             setError('Выберите PDF, JPG, PNG или WebP до 10 МБ.');
             event.target.value='';
             setFile(undefined);
             return;
           }
           setError('');
           setFile(chosen);
          }}/>
        <p>PDF, JPG, PNG или WebP до 10 МБ. Укажите ссылку или выберите файл.</p>
        {file&&<p>Выбран файл: <strong>{file.name}</strong></p>}
        {(proofId||file)&&<button type="button" className="secondary-button" disabled={saving} onClick={changeProof}>Убрать приложенный файл</button>}
      </div>
      <label className="external-achievements__consent">
        <input type="checkbox" checked={form.publish} disabled={saving} onChange={event => setForm({...form, publish: event.target.checked})}/>
        Показывать подтверждённое достижение в публичном паспорте
      </label>
      <p>В публичном паспорте появятся спортивные данные при включённой публикации результатов. Подтверждение доступно вам и модератору.</p>
      <div className="usd-sport-recap"><strong>{form.event} · {form.year}</strong><span>{form.format} · {form.direction} · {form.className}</span><span>{form.result}{form.place?' · '+form.place+' место':''}</span></div>
      {similar && <div className="usd-sport-recap">
        <strong>{similar.distinct?'Похожая заявка':'Эта заявка уже существует'}</strong>
        {similar.existing&&<span>{similar.existing.event} · {similar.existing.eventDate?.slice(0,10)??'дата не указана'} · {similar.existing.className}</span>}
        {rows.some(row=>row.id===similar.id)&&<a href={'#external-entry-'+similar.id}>Открыть заявку в списке</a>}
        {similar.distinct&&<><label className="external-achievements__consent">
          <input type="checkbox" checked={confirmed} disabled={saving} onChange={event=>setConfirmed(event.target.checked)}/>
          Это другое соревнование
        </label>{!form.eventDate&&<button type="button" className="secondary-button" onClick={()=>setStep(0)}>Указать дату соревнования</button>}</>}
      </div>}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="external-achievements__actions">
        {step>0&&<button className="secondary-button" type="button" disabled={saving} onClick={()=>{setError('');setStep(step-1);}}>Назад</button>}
        <button className="primary-button" type="submit" disabled={saving || (step===2&&Boolean(similar&&(!similar.distinct||!confirmed||!form.eventDate)))}>{saving ? 'Отправляем…' : step<2?'Далее': editing ? 'Отправить повторно' : 'Отправить на проверку'}</button>
        <button className="secondary-button" type="button" disabled={saving} onClick={()=>{edit();setStep(-1);requestAnimationFrame(()=>startRef.current?.focus());}}>Отмена</button>
      </div>
    </form>}
    {notice&&<p className="usd-sport-recap" role="status">{notice} После решения статус изменится в списке ниже.</p>}
    {step<0&&error&&<p role="alert">{error}</p>}
    <h3>Мои заявки</h3>
    {response.failed && <div role="alert"><p>Не удалось загрузить список.</p><button className="secondary-button" type="button"
      onClick={() => {setPage(undefined); response.retry();}}>Обновить список</button></div>}
    {response.loading && <PageSkeleton layout="cards" compact label="Загружаем достижения"/>}
    {!response.loading && !response.failed && rows.length === 0 && <p className="member-achievement-empty">Вы ещё не отправляли достижения.</p>}
    {rows.length>0&&<ul className="external-achievements__entries">
      {rows.map(row => <li key={row.id} id={'external-entry-'+row.id}>
        <ExternalAchievementDetails award={row}/>
        <p>{externalStatusLabels[row.status]}{row.status === 'APPROVED' && (row.publish ? ' · Разрешено к публикации' : ' · Видно только вам')}</p>
        {row.proofUpload&&<ExternalProof key={row.proofUpload.id} achievementId={row.id} contentType={row.proofUpload.contentType}/>}
        {row.rejectionReason && <p>Причина решения — {row.rejectionReason}</p>}
        {(row.publish || row.status==='APPROVED') && <button className="secondary-button" type="button" disabled={saving}
          onClick={()=>void changeVisibility(row)}>{row.publish ? 'Скрыть из паспорта' : 'Показывать в паспорте'}</button>}
        <button className="secondary-button" type="button" disabled={saving} onClick={() => {
          edit(row);
          requestAnimationFrame(()=>titleRef.current?.focus());
        }}>Редактировать</button>
      </li>)}
    </ul>}
    {!response.loading && response.data?.nextCursor && <button className="secondary-button" type="button" onClick={() => {
      if (response.data?.nextCursor) setPage({cursor: response.data.nextCursor, data: rows});
    }}>Показать ещё</button>}
  </section>;
}
