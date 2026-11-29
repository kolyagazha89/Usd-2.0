import {AdminEntityLink} from './AdminEntityLink';
import type {buildStageAttendanceReport} from './stage-attendance-report';
type Report=ReturnType<typeof buildStageAttendanceReport>;
type R=Report['registrations'][number];
const sourceLabel={PRE_REGISTRATION:'Предварительно',ON_SITE:'На площадке',IMPORT:'Импорт',UNKNOWN:'Не указан'};
const inspectionLabel=(s:string)=>s==='PASSED'?'Допущен':s==='FAILED'?'Не прошёл':'Нет инспекции';
const fmt=(n:number|null)=>n===null?'—':String(n).padStart(3,'0');
const time=(value:unknown)=>{if(!value)return '—';const date=new Date(String(value));return Number.isNaN(date.getTime())?'—':date.toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК'};
const unit=(s:string)=>s==='DB'?'дБ':s==='MPS'?'м/с':s==='OTHER'?'':s;
function PeopleTable({rows,label}:{rows:R[];label:string}){
 return rows.length?<div className="usd-report-table-wrap"><table className="usd-report-table usd-report-detail-table" aria-label={label}><thead><tr><th>№ / ФИО</th><th>Авто / город</th><th>Источник / время</th><th>Инспекция</th><th>Классы и замеры</th></tr></thead><tbody>
  {rows.map(r=><tr key={r.id}><td data-label="Участник"><strong>№{fmt(r.number)} · <AdminEntityLink kind="participant" id={r.personId}>{r.participant}</AdminEntityLink></strong><small>{r.team}</small></td>
   <td data-label="Авто"><AdminEntityLink kind="car" id={r.carId}>{r.car}</AdminEntityLink><small>{[r.plate,r.city].filter(Boolean).join(' · ')||'—'}</small></td>
   <td data-label="Регистрация">{sourceLabel[r.source]}<small>{time(r.registeredAt)}</small>{r.status==='CANCELLED'&&<small>Отменена</small>}</td>
   <td data-label="Инспекция">{r.explicitNoShow?'Не приехал (отметка)':inspectionLabel(r.inspection)}<small>{time(r.inspectedAt)}</small>{r.inspector&&<small>Судья: {r.inspector}</small>}{r.reason&&<small>{r.reason}</small>}</td>
   <td data-label="Классы"><div>{r.classes.length===0?'Классы не указаны':r.classes.map(c=><div key={c.classId}>№{fmt(c.number)} · {c.direction} / {c.name}<small>{c.measured?c.results.map(m=>m.value+' '+unit(m.unit)+(m.place?' · место '+m.place:'')).join('; '):'Результат отсутствует'}</small></div>)}</div></td>
  </tr>)}
 </tbody></table></div>:<p className="usd-report-empty">Нет записей.</p>;
}
type Group=Report['directions'][number];
function CompletionTable({rows,label}:{rows:(Group&{direction?:string})[];label:string}){
 return rows.length?<div className="usd-report-table-wrap"><table className="usd-report-table usd-report-detail-table" aria-label={label}><thead><tr><th>Направление / класс</th><th>Заявки / люди / авто</th><th>Предв. / на месте / прочие</th><th>Допуск / отказ / нет проверки</th><th>С замером / без замера (допущ.)</th><th>Без признаков явки (предв.)</th></tr></thead><tbody>
 {rows.map(r=><tr key={r.id}><td data-label="Направление / класс"><strong>{r.direction?r.direction+' · ':''}{r.name}</strong></td><td data-label="Заявки / люди / авто">{r.entries} / {r.people} / {r.cars}</td><td data-label="Предв. / на месте / прочие">{r.pre} / {r.onSite} / {r.other}</td><td data-label="Допуск / отказ / ожидание">{r.passed} / {r.failed} / {r.pending}</td><td data-label="С замером / без замера"><strong>{r.measured} / {r.missing}</strong>{r.measuredWithoutAdmission>0&&<small>Без текущего допуска: {r.measuredWithoutAdmission}</small>}</td><td data-label="Нет признаков явки">{r.unconfirmed}</td></tr>)}
 </tbody></table></div>:<p className="usd-report-empty">Классы не назначены.</p>;
}
function SummaryBlock({title,rows}:{title:string;rows:[string,number][]}){
 return <div className="usd-report-summary-block"><h3>{title}</h3><dl>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div>;
}
function Fold({title,count,children}:{title:string;count?:number;children:React.ReactNode}){
 return <details className="usd-report-fold"><summary><span>{title}</span>{count!==undefined&&<strong>{count}</strong>}</summary><div className="usd-report-fold-body">{children}</div></details>;
}
export default function StageAttendanceReport({report:r}:{report:Report}){
 const unconfirmedIds=new Set(r.unconfirmed.map(n=>n.id));
 const pending=r.registrations.filter(x=>x.status==='ACTIVE'&&x.inspection==='PENDING'&&!unconfirmedIds.has(x.id));
 const cancelled=r.registrations.filter(x=>x.status==='CANCELLED');
 const partial=r.registrations.filter(x=>x.status==='ACTIVE'&&x.inspection==='PASSED'&&x.measured>0&&x.missing>0);
 return <>
 <section className="usd-report-compact-summary" aria-label="Сводные показатели">
  <SummaryBlock title="Регистрация" rows={[
   ['Участники (люди)',r.people],['Активные регистрации',r.active],['Автомобили',r.cars],['Предварительно',r.sources[0].active],['На площадке',r.sources[1].active],...(r.sources[2].active+r.sources[3].active>0?[['Другие источники',r.sources[2].active+r.sources[3].active] as [string,number]]:[]),['Отменено',r.cancelled]
  ]}/>
  <SummaryBlock title="Явка и инспекция" rows={[
   ['С признаками явки (люди)',r.arrivalPeople],['Не приехали (предположительно)',r.unconfirmedPeople.length],['Прошли инспекцию',r.passed],['Не приехали / не прошли (рег.)',r.failed+r.pending],['Отказ / причина требует проверки',r.otherFailed.length]
  ]}/>
  <SummaryBlock title="Замеры" rows={[
   ['Участники с результатом',r.measuredPeople],['Заявок на классы',r.entries],['Классов с замером',r.measured],['Допущены, но нет замера (классы)',r.missing],['Нет ни одного замера (рег.)',r.noMeasurements],['Частично замерены (рег.)',r.partial]
  ]}/>
 </section>
 <p className="usd-report-summary-note">Не приехали — предварительные заявки без признаков явки и явные отметки о неявке. Неявка не подтверждена без сверки с судьёй; отказ по правилам не считается неявкой. Показатели инспекции — по активным регистрациям, замеры — по классам.</p>
 <section className="usd-report-section" aria-label="Замеры по направлениям">
  <div className="usd-report-heading"><h3>По направлениям</h3></div>
  {r.directions.length?<div className="usd-report-table-wrap"><table className="usd-report-table usd-report-detail-table usd-report-direction-compact" aria-label="Замеры по направлениям"><thead><tr><th scope="col">Направление</th><th scope="col">Заявки</th><th scope="col">Допуск</th><th scope="col">Замер</th><th scope="col">Без замера*</th></tr></thead><tbody>{r.directions.map(d=><tr key={d.id}><td data-label="Направление"><strong>{d.name}</strong></td><td data-label="Заявки">{d.entries}</td><td data-label="Допущены">{d.passed}</td><td data-label="С замером">{d.measured}</td><td data-label="Без замера">{d.missing}</td></tr>)}</tbody></table></div>:<p className="usd-report-empty">Нет заявок на классы.</p>}
  <p className="usd-report-summary-note">* Среди допущенных классов.</p>
 </section>
 <section className="usd-report-section usd-report-lists" aria-label="Подробности этапа">
  <div className="usd-report-heading"><h3>Списки участников</h3></div>
  <Fold title="Не приехали (предположительно)" count={r.unconfirmedPeople.length}><PeopleTable rows={r.unconfirmedPeople} label="Предположительно не приехали"/><p className="usd-report-help">Явные отметки о неявке: {r.explicitNoShows.length} регистраций. Все заявки без признаков явки: {r.unconfirmed.length}; один человек может иметь несколько заявок.</p></Fold>
  <Fold title="Допущенные классы без замера" count={r.missing}>
   {r.missingRows.length?<div className="usd-report-table-wrap"><table className="usd-report-table usd-report-detail-table" aria-label="Допущенные классы без замера"><thead><tr><th>Направление / класс</th><th>№</th><th>Участник</th><th>Авто / госномер</th></tr></thead><tbody>{r.missingRows.map(c=><tr key={c.classId}><td data-label="Класс">{c.direction} · {c.name}</td><td data-label="№">{fmt(c.number)}</td><td data-label="Участник"><AdminEntityLink kind="participant" id={c.personId}>{c.participant}</AdminEntityLink><small>{c.team}</small></td><td data-label="Авто">{c.car}<small>{c.plate||'—'}</small></td></tr>)}</tbody></table></div>:<p className="usd-report-empty">Нет незакрытых допущенных классов.</p>}
   <p className="usd-report-summary-note">Отсутствует сохранённый результат. Сверьте с судьёй перед выводом, что участник не выехал.</p>
  </Fold>
  <Fold title="Не прошли инспекцию · причины" count={r.otherFailed.length}><PeopleTable rows={r.otherFailed} label="Не прошли инспекцию"/></Fold>
  <Fold title="Без решения инспекции · прочие" count={pending.length}><PeopleTable rows={pending} label="Без решения инспекции"/></Fold>
  <Fold title="Замерены не все классы" count={partial.length}><PeopleTable rows={partial} label="Частично замерены"/></Fold>
  <Fold title="Отменённые регистрации" count={cancelled.length}><PeopleTable rows={cancelled} label="Отменённые регистрации"/></Fold>
  <Fold title="Подробная статистика по классам" count={r.classes.length}><CompletionTable rows={r.classes} label="Замеры по классам"/></Fold>
  <Fold title="Полный реестр этапа" count={r.total}><PeopleTable rows={r.registrations} label="Полный реестр этапа"/></Fold>
 </section>
 </>;
}
