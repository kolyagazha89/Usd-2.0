type TrendStage={stageNumber:number;name:string;athletes:number|null};
type Transition={fromStageNumber:number;toStageNumber:number;base:number|null;returned:number|null;percent:number|null};
export type StageTrends={
 completedStages:number;stagesWithResults:number;appearances:number;averagePerStage:number|null;
 frequency:{one:number;two:number;threePlus:number};
 stages:TrendStage[];transitions:Transition[];
};
type Baseline={year:number;data:StageTrends};
const number=(value:number|null|undefined)=>value==null?'н/д':value.toLocaleString('ru-RU');
const percent=(value:number|null|undefined)=>value==null?'н/д':number(value)+'%';
const coverage=(data:StageTrends)=>data.stagesWithResults+' из '+data.completedStages;
const stageExtremes=(stages:TrendStage[])=>{
 const known=stages.filter(s=>s.athletes!==null);
 if(known.length<2)return null;
 const lowest=Math.min(...known.map(s=>s.athletes!)),highest=Math.max(...known.map(s=>s.athletes!));
 const describe=(count:number)=>known.filter(s=>s.athletes===count).map(s=>'№ '+s.stageNumber+' '+s.name).join(', ');
 return lowest===highest?null:{lowest,highest,least:describe(lowest),most:describe(highest)};
};
function TransitionValue({row}:{row?:Transition}){
 return row?.percent==null?<span>н/д</span>:<span><strong>{percent(row.percent)}</strong><small>{row.returned} из {row.base}</small></span>;
}
export default function SeasonStageTrends({data,year,baseline}:{data:StageTrends;year:number;baseline?:Baseline}){
 const old=baseline?.data;
 const metrics=[
  {label:'Выступили на одном этапе',value:data.frequency.one,baseline:old?.frequency.one},
  {label:'Выступили на двух этапах',value:data.frequency.two,baseline:old?.frequency.two},
  {label:'Выступили на трёх и более этапах',value:data.frequency.threePlus,baseline:old?.frequency.threePlus},
  {label:'В среднем спортсменов на этап',value:data.averagePerStage,baseline:old?.averagePerStage},
 ];
 const extremes=stageExtremes(data.stages);
 const currentStages=new Map(data.stages.map(stage=>[stage.stageNumber,stage]));
 const oldStages=new Map((old?.stages||[]).map(stage=>[stage.stageNumber,stage]));
 const numbers=[...new Set([...currentStages.keys(),...oldStages.keys()])].sort((a,b)=>a-b);
 const currentTransitions=new Map(data.transitions.map(row=>[row.fromStageNumber,row]));
 const oldTransitions=new Map((old?.transitions||[]).map(row=>[row.fromStageNumber,row]));
 const adjacent=[...new Set([...currentTransitions.keys(),...oldTransitions.keys()])].sort((a,b)=>a-b);
 return <section className="season-report-section season-stage-trends" aria-label="Динамика и возвращаемость">
  <h2>Динамика и возвращаемость</h2>
  <p>Считаем спортсмена один раз на этапе, если у него есть сохранённый результат. В среднее входят только завершённые этапы с результатами по выбранным фильтрам.</p>
  <p className="season-trend-coverage"><strong>Этапов с результатами</strong> · {year}: {coverage(data)}{baseline&&<> · {baseline.year}: {coverage(baseline.data)}</>}</p>
  {!data.stagesWithResults&&!old?.stagesWithResults?<p>Нет результатов завершённых этапов по выбранным фильтрам.</p>:<>
   <div className="season-report-metrics">{metrics.map(metric=><div className="season-report-metric" key={metric.label}>
    <span>{metric.label}</span><strong>{number(data.stagesWithResults?metric.value:null)}</strong>
    {baseline&&<small>{baseline.year}: {number(old?.stagesWithResults?metric.baseline:null)}</small>}
   </div>)}</div>
   {extremes&&<p className="season-trend-extremes"><span><strong>Больше всего:</strong> {extremes.most} · {extremes.highest}</span><span><strong>Меньше всего:</strong> {extremes.least} · {extremes.lowest}</span></p>}
   {baseline&&numbers.length>0&&<div className="season-report-table-wrap">
    <table aria-label="Сравнение посещаемости по номерам этапов"><thead><tr><th scope="col">Номер этапа</th><th scope="col">{baseline.year}</th><th scope="col">{year}</th></tr></thead>
    <tbody>{numbers.map(n=><tr key={n}><th scope="row">Этап № {n}</th>
     <td data-label={baseline.year}><span>{number(oldStages.get(n)?.athletes)}{oldStages.get(n)&&<small>{oldStages.get(n)?.name}</small>}</span></td>
     <td data-label={year}><span>{number(currentStages.get(n)?.athletes)}{currentStages.get(n)&&<small>{currentStages.get(n)?.name}</small>}</span></td>
    </tr>)}</tbody></table>
   </div>}
   <h3>Вернулись на следующий этап</h3>
   <p>Доля спортсменов предыдущего этапа с результатом на следующем. Сравниваем только соседние номера; без результатов на одном из этапов показываем «н/д».</p>
   {adjacent.length?<div className="season-report-table-wrap"><table aria-label="Переходы между этапами"><thead><tr>
    <th scope="col">Этапы</th>{baseline&&<th scope="col">{baseline.year}</th>}<th scope="col">{year}</th>
   </tr></thead><tbody>{adjacent.map(from=><tr key={from}><th scope="row">№ {from} → № {from+1}</th>
    {baseline&&<td data-label={baseline.year}><TransitionValue row={oldTransitions.get(from)}/></td>}
    <td data-label={year}><TransitionValue row={currentTransitions.get(from)}/></td>
   </tr>)}</tbody></table></div>:<p>Для перехода нужны два соседних завершённых этапа.</p>}
  </>}
 </section>;
}
