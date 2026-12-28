import './competition-operator-polish.css';
import {useViewState} from './view-state';

export function EventOperationsStagePicker({viewKey,stageId,stageName,children}:{viewKey:string;stageId:string;stageName?:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useViewState(viewKey+':stageDrawer',false);
 // Only a deliberate summary activation changes this preference. Native toggle
 // events are queued and can arrive after a forced-open picker changes stage.
 return <details className="event-ops-stage-drawer" open={!stageId||expanded}>
  <summary title={'Этап и фильтры: '+(stageName||'Выберите этап')} onClick={event=>{
   event.preventDefault();
   if(stageId)setExpanded(previous=>!previous);
  }}><strong>Этап</strong><span>{stageName||'Выберите этап'}</span></summary>
  {children}
 </details>;
}

export function EventOperationsActions({viewKey,children}:{viewKey:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useViewState(viewKey+':actionsDrawer',false);
 return <details className="event-ops-actions-drawer" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}><summary>Действия</summary>{children}</details>;
}

export function EventOperationsSummary({viewKey,summary,children}:{viewKey:string;summary:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useViewState(viewKey+':summaryDrawer',false);
 return <details className="event-ops-metrics-drawer" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}><summary aria-label={summary}><span className="event-ops-summary-label">Сводка</span><span className="event-ops-summary-description">{summary}</span></summary>{children}</details>;
}
