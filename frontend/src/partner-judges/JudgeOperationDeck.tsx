import {useLayoutEffect,useEffect,useState} from 'react';
import {ClipboardCheck,Gauge} from 'lucide-react';
import {OperationPane,OperationSegments} from '../ui/OperationSegments';
import RegionalJudgeInspectionWorkspace from '../regional-inspection/RegionalJudgeInspectionWorkspace';
import RegionalJudgeMeasurementWorkspace from '../regional-measurement/RegionalJudgeMeasurementWorkspace';
import type {JudgeCalendarStage,JudgeAssignment} from './country-judge-ui-model';
type View='inspection'|'measurement';
type Capability='checking'|'ready'|'denied'|'error';
const caption=(c:Capability)=>c==='ready'?'Допуск подтверждён':c==='checking'?'Проверка допуска':c==='denied'?'Допуск не подтверждён':'Ошибка проверки';
export default function JudgeOperationDeck({accountId,assignment,stage,onBusyChange}:{accountId:string;assignment:JudgeAssignment;stage:JudgeCalendarStage;onBusyChange:(value:boolean)=>void}){
 const [active,setActive]=useState<View>('inspection'),[inspectionBusy,setInspectionBusy]=useState(false),[measurementBusy,setMeasurementBusy]=useState(false),[inspection,setInspection]=useState<Capability>('checking'),[measurement,setMeasurement]=useState<Capability>('checking');
 const busy=inspectionBusy||measurementBusy;
 useLayoutEffect(()=>{onBusyChange(busy)},[busy,onBusyChange]);
 useLayoutEffect(()=>()=>onBusyChange(false),[onBusyChange]);
 const prefix='judge-operation-'+stage.id;
 const tabs=[{key:'inspection' as const,label:'Инспекция',icon:<ClipboardCheck size={18}/>,detail:caption(inspection)},{key:'measurement' as const,label:'Замеры',icon:<Gauge size={18}/>,detail:caption(measurement)}];
 const scope={countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:stage.id};
 const unavailable=(state:Capability)=>state==='ready'?null:<p className="usd-operation-status" role="status">{state==='checking'?'Проверяем полномочие…':state==='error'?'Не удалось подтвердить полномочие. Обновите назначение.':'Операция недоступна без отдельного подтверждения полномочия.'}</p>;
 return <div className="usd-operation-deck judge-operation-deck">
  <section className="participant-section national-operations" aria-label="Операции судьи"><OperationSegments name="Операции судьи" items={tabs} active={active} idPrefix={prefix} locked={busy} onChange={setActive}/>{unavailable(active==='inspection'?inspection:measurement)}</section>
  <OperationPane id={prefix+'-inspection'} active={active==='inspection'}><RegionalJudgeInspectionWorkspace accountId={accountId} assignmentId={assignment.assignmentId} scope={scope} stageName={stage.name} onBusyChange={setInspectionBusy} onCapabilityState={setInspection}/></OperationPane>
  <OperationPane id={prefix+'-measurement'} active={active==='measurement'}><RegionalJudgeMeasurementWorkspace accountId={accountId} assignmentId={assignment.assignmentId} scope={scope} stageName={stage.name} onBusyChange={setMeasurementBusy} onCapabilityState={setMeasurement}/></OperationPane>
 </div>
}
