export type RetentionStats={
 measuredAthletes:number;
 withPriorResult:number|null;
 withoutPriorResult:number|null;
 priorStageCount:number;
 priorStagesWithResults:number;
};

type Season={year:number;data:RetentionStats};
const rows=[
 {key:'measuredAthletes',label:'Спортсмены с подтверждённым результатом'},
 {key:'withPriorResult',label:'С результатом в более раннем сезоне'},
 {key:'withoutPriorResult',label:'Без более ранней записи в архиве'},
] as const;
const format=(n:number|null)=>n?.toLocaleString('ru-RU')??'н/д';
const signed=(n:number)=>(n>0?'+':'')+n.toLocaleString('ru-RU');

function change(value:number|null,previous:number|null){
 if(value===null||previous===null)return 'н/д';
 const difference=value-previous;
 return signed(difference)+' · '+(previous===0?'н/д':signed(Math.round(difference*10000/previous)/100)+'%');
}
function coverage({data,year}:Season){
 return data.priorStageCount===0?year+': нет завершённых этапов более ранних сезонов в архиве':
  year+': результаты есть у '+data.priorStagesWithResults+' из '+data.priorStageCount+' более ранних этапов';
}

export default function SeasonRetention({current,baseline}:{current:Season;baseline?:Season}){
 return <section className="season-report-section season-retention" aria-label="Возвращаемость между сезонами">
  <h2>Возвращаемость между сезонами</h2>
  <p>Считаем спортсменов один раз по подтверждённым результатам завершённых этапов. Фильтры задают состав отчёта, а прошлые результаты ищем во всех более ранних сезонах, независимо от класса, направления и команды.</p>
  <p>«Без более ранней записи» не означает дебют. Если в архиве нет результатов прошлых сезонов, деление на группы недоступно.</p>
  <div className="season-report-coverage">
   <strong>Покрытие архива</strong>
   <div>{coverage(current)}</div>
   {baseline&&<div>{coverage(baseline)}</div>}
  </div>
  <div className="season-report-table-wrap">
   <table aria-label="Спортсмены по истории результатов">
    <thead><tr><th scope="col">Группа</th><th scope="col">{current.year}</th>
     {baseline&&<><th scope="col">{baseline.year}</th><th scope="col">Изменение</th></>}
    </tr></thead>
    <tbody>{rows.map(({key,label})=><tr key={key}>
     <th scope="row">{label}</th>
     <td data-label={String(current.year)}>{format(current.data[key])}</td>
     {baseline&&<><td data-label={String(baseline.year)}>{format(baseline.data[key])}</td>
      <td data-label="Изменение">{change(current.data[key],baseline.data[key])}</td></>}
    </tr>)}</tbody>
   </table>
  </div>
 </section>;
}
