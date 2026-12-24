import {stageControlProgress} from './stage-control-progress';
import {type DayRow} from './event-day-model';
import {judgingResultLink} from './results-operations-model';
export default function StageControlProgress({rows,stageId,go,canInspect}:{rows:DayRow[];stageId:string;go:(path:string)=>void;canInspect:boolean}){
 const p=stageControlProgress(rows);
 const check=p.complete&&p.waiting===0&&p.pendingInspection===0&&p.missingClasses===0&&p.pendingVerification===0&&p.measuredWithoutAdmission===0&&p.orphanResults===0;
 return <section className="panel usd-stage-control" aria-label="Готовность протокола этапа">
  <header><div><h3>Ход судейства</h3><p>Замеры по допущенным классам, включая BassRace. Перезамеры одного класса не увеличивают число выступивших.</p></div><strong>{p.complete?p.measured+' / '+p.admitted:'—'}</strong></header>
  {!p.complete?<p role="alert">Данные неполные. Обновите список перед проверкой этапа.</p>:<>
   {p.groups.length>0&&<div className="usd-stage-progress-grid">{p.groups.map(g=><article key={g.key}><div><strong>{g.name}</strong><span>{g.measured} / {g.admitted}</span></div><progress max={Math.max(1,g.admitted)} value={g.measured} aria-label={'Замеры '+g.name}/><small>{g.waiting?'Ожидают замера: '+g.waiting:'Все допущенные классы измерены'}</small><details><summary>По классам</summary>{g.classes.map(c=><div key={c.key} className="usd-stage-class-progress"><span>{c.name}</span><strong>{c.measured} / {c.admitted}</strong><progress max={Math.max(1,c.admitted)} value={c.measured} aria-label={'Замеры '+c.name}/></div>)}</details></article>)}</div>}
   <details className="usd-stage-check"><summary>Проверка перед завершением · {check?'проверены основные показатели':'есть незакрытые позиции'}</summary>
    <ul><li>Допущенные классы без результата: <b>{p.waiting}</b></li><li>Ожидают инспекции: <b>{p.pendingInspection}</b></li><li>Не прошли инспекцию: <b>{p.failedInspection}</b></li><li>Ожидают подтверждения результата: <b>{p.pendingVerification}</b></li><li>Замеры без допуска: <b>{p.measuredWithoutAdmission}</b></li><li>Результаты без соответствующего класса: <b>{p.orphanResults}</b></li><li>Активные заявки без класса: <b>{p.missingClasses}</b></li></ul>
    <p>Это контрольный список, не разрешение на публикацию. Отсутствие результата не доказывает неявку; перезамеры и спорные результаты проверьте в протоколе.</p>
    <div className="usd-stage-control-actions"><button type="button" className="secondary-button" onClick={()=>go(judgingResultLink(stageId)+'&pending=1')}>Не выехали на замер</button>{canInspect&&<button type="button" className="secondary-button" onClick={()=>go('/admin/inspections?stageId='+encodeURIComponent(stageId))}>Проверить инспекции</button>}</div>
   </details>
  </>}
 </section>;
}
