import {useCallback,useRef,useState} from 'react';
import {ClipboardCheck,Wallet} from 'lucide-react';
import {OperationPane,OperationSegments} from '../ui/OperationSegments';
import PartnerStageRegistrationSetup from '../partner-national-stage-setup/PartnerStageRegistrationSetup';
import PartnerNationalIntakePanel from '../partner-national-intake/PartnerNationalIntakePanel';
import type {StageSetup} from '../partner-national-stage-setup/model';
import type {NationalStage} from './partner-national-stage-model';
type View='setup'|'intake';
export default function PartnerStageOperationDeck({accountId,stage,countryCode,seriesCode,setupEnabled,intakeEnabled,onSetupBusy,onIntakeBusy}:{accountId:string;stage:NationalStage;countryCode:string;seriesCode:string;setupEnabled:boolean;intakeEnabled:boolean;onSetupBusy:(value:boolean)=>void;onIntakeBusy:(value:boolean)=>void}){
 const canIntake=intakeEnabled&&stage.status==='PUBLISHED';
 const [view,setView]=useState<View>(setupEnabled?'setup':'intake'),[setup,setSetup]=useState<StageSetup|null>(null),[setupBusy,setSetupBusy]=useState(false),[intakeBusy,setIntakeBusy]=useState(false),[setupEpoch,setSetupEpoch]=useState(0);
 const explicit=useRef(false),firstConfirmed=useRef(false);
 const onSetupState=useCallback((data:StageSetup|null)=>{
  setSetup(data);if(data&&!firstConfirmed.current){firstConfirmed.current=true;if(!explicit.current&&canIntake&&(data.status==='OPEN'||data.status==='CLOSE')&&!data.officialProtocolPublished)setView('intake')}
 },[canIntake]);
 const handleSetupBusy=useCallback((busy:boolean)=>{setSetupBusy(busy);onSetupBusy(busy)},[onSetupBusy]);
 const handleIntakeBusy=useCallback((busy:boolean)=>{setIntakeBusy(busy);onIntakeBusy(busy)},[onIntakeBusy]);
 const tabs=[...(setupEnabled?[{key:'setup' as const,label:'Настройка этапа',icon:<ClipboardCheck size={18}/>}]:[]),...(canIntake?[{key:'intake' as const,label:'Регистрация и взносы',icon:<Wallet size={18}/>}]:[])];
 const idPrefix='national-stage-operation-'+stage.id;
 const active=tabs.some(t=>t.key===view)?view:tabs[0]?.key;
 return <div className="usd-operation-deck">
  <section className="participant-section national-operations" aria-label="Операции выбранного этапа">
   {setup&&<p className="usd-operation-status" role="status"><span>Регистрация:</span><span className={setup.status==='OPEN'?'is-confirmed':setup.status==='CLOSE'?'is-closed':''}>{setup.status==='OPEN'?'открыта':setup.status==='CLOSE'?'закрыта':'не настроена'}</span>{setup.officialProtocolPublished&&<span className="is-confirmed">· Официальный протокол опубликован</span>}</p>}
   {!setup&&tabs.length===1&&<p className="usd-operation-status">Допуск к операциям проверяется отдельно.</p>}
   {tabs.length>1&&active&&<OperationSegments name="Операции этапа" items={tabs} active={active} idPrefix={idPrefix} locked={setupBusy||intakeBusy} onChange={next=>{explicit.current=true;setView(next)}}/>}
  </section>
  {setupEnabled&&<OperationPane id={idPrefix+'-setup'} active={active==='setup'}><PartnerStageRegistrationSetup stageId={stage.id} stageName={stage.name} onChange={()=>setSetupEpoch(epoch=>epoch+1)} disabled={intakeBusy} onBusyChange={handleSetupBusy} onSetupState={onSetupState}/></OperationPane>}
  {canIntake&&<OperationPane id={idPrefix+'-intake'} active={active==='intake'}><PartnerNationalIntakePanel key={accountId+':'+stage.id+':'+setupEpoch} scope={{countryCode,seriesCode,stageId:stage.id}} stageName={stage.name} disabled={setupBusy} onBusyChange={handleIntakeBusy} active={active==='intake'}/></OperationPane>}
 </div>
}
