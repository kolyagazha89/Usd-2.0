type ClassDetail={
 stagesWithResults:number;
 averageAthletesPerStage:number|null;
 winningAppearances:number|null;
 best:Array<{unit:'DB'|'MPS';value:number}>;
 bassRace:boolean;
};
export type SeasonClassRow={
 id:string;name:string;athletes:number;classEntries:number;actualAthletes:number;results:number;
 detail?:ClassDetail;
};
type Direction={id:string;name:string;athletes:number;classEntries:number;actualAthletes:number;classes:SeasonClassRow[]};
const columns=['Класс','С заявками','Заявок','С результатами','Этапов с результатами','В среднем на этап','Первых мест','Лучший замер'];
const format=(value:number|null|undefined)=>value==null?'н/д':value.toLocaleString('ru-RU',{maximumFractionDigits:3});

export default function SeasonClassBreakdown({directions,filtered}:{directions:Direction[];filtered:boolean}){
 return <section className="season-report-section" aria-label="Направления и классы">
  <h2>Направления и классы</h2>
  {!directions.length?<p>{filtered?'Нет заявок в классы по выбранным фильтрам.':'Нет зарегистрированных классов в сезоне.'}</p>:<>
   <p>Этапы, среднее, первые места и лучшие замеры показаны по завершённым этапам. Среднее считается только по этапам с результатами в этом классе: дополнительные номера не увеличивают число спортсменов.</p>
   <p>Записанное первое место считается один раз на спортсмена за этап в классе. Лучшие замеры берутся только из результатов с присвоенным местом и разделяются по единицам. В BassRace сравниваются места, а не громкость.</p>
   {directions.map(direction=><div className="season-report-direction" key={direction.id}>
    <h3>{direction.name}</h3>
    <p>{direction.athletes} уникальных спортсменов · {direction.classEntries} заявок в классы · {direction.actualAthletes} с результатами</p>
    <div className="season-report-table-wrap season-detail-scroll" role="region" aria-label={'Статистика классов · '+direction.name} tabIndex={0}>
     <table className="season-class-detail-table" aria-label={'Классы '+direction.name}>
      <thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{direction.classes.map(({id,name,athletes,classEntries,actualAthletes,detail})=><tr key={id}>
       <th scope="row">{name}</th>
       <td data-label={columns[1]}>{athletes}</td>
       <td data-label={columns[2]}>{classEntries}</td>
       <td data-label={columns[3]}>{actualAthletes}</td>
       <td data-label={columns[4]}>{format(detail?.stagesWithResults)}</td>
       <td data-label={columns[5]}>{format(detail?.averageAthletesPerStage)}</td>
       <td data-label={columns[6]}>{format(detail?.winningAppearances)}</td>
       <td data-label={columns[7]}><span>{detail?.bassRace?'По местам':detail?.best.length?
        detail.best.map(({unit,value})=><span className="season-class-score" key={unit}>{format(value)} {unit==='DB'?'дБ':'м/с'}</span>):'н/д'}</span></td>
      </tr>)}</tbody>
     </table>
    </div>
   </div>)}
  </>}
 </section>;
}
