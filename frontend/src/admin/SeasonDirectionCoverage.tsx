import {summarizeDirectionCoverage,type DirectionReport} from './season-direction-coverage';

const number=(n:number|null|undefined)=>n==null?'н/д':n.toLocaleString('ru-RU',{maximumFractionDigits:2});
const signed=(n:number)=>(n>0?'+':'')+number(n);

export default function SeasonDirectionCoverage({current,baseline}:{current:DirectionReport;baseline?:DirectionReport}){
 const rows=summarizeDirectionCoverage(current,baseline);
 if(!rows.length)return null;
 return <section className="season-report-section" aria-label="Сводка по направлениям">
  <h2>Сводка по направлениям</h2>
  <p>Доля от всех спортсменов с результатами в выбранном периоде. Один спортсмен может выступать в разных направлениях, поэтому доли не складываются в 100%.</p>
  {baseline&&<p>Изменение считается по числу спортсменов с результатами и только для совпадающих направлений с данными в обоих сезонах.</p>}
  <div className="season-report-table-wrap season-detail-scroll" role="region" aria-label="Таблица по направлениям" tabIndex={0}>
   <table className="season-direction-coverage-table" aria-label="Участие по направлениям">
    <thead><tr>
     <th scope="col">Направление</th>
     <th scope="col">Спортсменов с заявками</th>
     <th scope="col">Заявок в классы</th>
     <th scope="col">Спортсменов с результатами</th>
     <th scope="col">Доля с результатами{baseline?' · '+current.season.year:''}</th>
     {baseline&&<><th scope="col">С результатами · {baseline.season.year}</th><th scope="col">Изменение к {baseline.season.year}</th></>}
    </tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}>
     <th scope="row">{row.name}{baseline&&(!row.current||!row.baseline?
      <small className="season-direction-history">В выборке только {row.current?current.season.year:baseline.season.year}</small>:
      !row.compatible&&<small className="season-direction-history">Ранее: {row.baseline.name}</small>)}</th>
     <td data-label="С заявками">{number(row.current?.athletes)}</td>
     <td data-label="Заявок в классы">{number(row.current?.classEntries)}</td>
     <td data-label="С результатами">{number(row.current?.actualAthletes)}</td>
     <td data-label="Доля с результатами">
      {row.current?.share!=null?<span className="season-direction-share"><span>{number(row.current.share)}%</span>
       <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="8" rx="2" fill="#e1e7ef"/><rect width={row.current.share} height="8" rx="2" fill="#aa1936"/>
       </svg></span>:'н/д'}
     </td>
     {baseline&&<>
      <td data-label={'С результатами · '+baseline.season.year}>{number(row.baseline?.actualAthletes)}{row.baseline?.share!=null&&<span className="season-direction-prior"> · {number(row.baseline.share)}%</span>}</td>
      <td data-label={'Изменение к '+baseline.season.year}>{row.change?signed(row.change.difference)+' · '+(row.change.percent===null?'н/д':signed(row.change.percent)+'%'):row.compatible?'н/д':'не сопоставимы'}</td>
     </>}
    </tr>)}</tbody>
   </table>
  </div>
 </section>;
}
