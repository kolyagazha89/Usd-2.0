import {onsiteQuoteConflictMessage} from './inspection-entry-fee-model';
import OnSiteEntryFeeQuote,{useOnSiteEntryFee} from './OnSiteEntryFeeQuote';
import InspectionEntryPayment from './InspectionEntryPayment';
import {VenueEntryPanel,type AdditionalCarVisit,type VenueVisit} from './VenueEntryPanel';
import type {VenueEntryCode} from './venue-entry-code';
import {useMarketStatus} from '../market/market-status';
import {useEventPickupContext} from '../market/MarketEventPickupDesk';
import {usePublicResource} from '../public/use-public-resource';
import {commercialOrdersPath} from '../market/market-commercial-operator-actions-model';
import type {PickupContext} from '../market/market-pickup-proof-model';
import {isVenueLan} from '../venue-runtime';
import {OperationDetailHeader,OperationFacts} from './OperationDetailCard';
import {InspectionQrScanner} from './InspectionQrScanner';
import QuickIntake from './QuickIntake';
import {matchingIntakeProfiles,type IntakeFields} from './quick-intake-model';
import {EventOperationsPrimaryActions} from './EventOperationsPrimaryActions';
import {AdminLoadMore,useIncrementalRows} from './AdminLoadMore';
import {EventOperationsStagePicker,EventOperationsActions,EventOperationsSummary} from './EventOperationsControls';
import {InspectionSearchResults} from './InspectionSearchResults';
import {ActionError} from '../ActionError';
import {loadOperationalStages} from './operational-stages';
import {isPastStageCalendar} from './stage-calendar';
import {AdminEntityLink} from './AdminEntityLink';
import './form-journey.css';
import {walkInEquipmentReadiness,walkInConfigurationOptions,walkInNextStep,walkInStepProgress,walkInConsentAfterSelection,canSubmitWalkIn,chooseWalkInClass,searchWalkInProfiles,retainWalkInConfiguration} from './walk-in-form-journey';
import {readViewState,useViewState,useEditorScroll,seasonYears,matchesSeason,stageYear} from './view-state';
import {canOpenWalkInRegistration,filterInspections,isPendingEquipment,isPendingInspection,summarizeInspections} from './event-ops-model';
import {EventOperationsNavigation} from './EventOperationsNavigation';
import {judgingResultLink} from './results-operations-model';
import {returnFromInspectionLink} from './judging-inspection-return';
import {hasDayPermission} from './event-day-model';
import {compareRegistrationClasses,matchSavedInspection,matchSavedOnSiteRegistration,needsWriteReadback,recoveryRows,summarizeBulkInspectionReadback,type BulkInspectionAttempt,type ClassUpdateAttempt,type InspectionAttempt,type OnSiteAttempt} from './competition-write-recovery';
import {Fragment,useEffect,useMemo,useRef,useState} from 'react';
import {AlertTriangle,Check,ChevronLeft,ChevronRight,ClipboardCheck,Info,Loader2,Plus,RefreshCw,ScanQrCode,Search,Users,ShieldAlert,Trophy,UserRound,CarFront,CalendarDays,Flag,X} from 'lucide-react';
import {apiGet,apiPatch,apiPost,listData,type User} from '../api';
import {useVehicleDirectory} from '../use-vehicle-directory';
import {equipmentDeferralLabels} from '../participant/pending-equipment-policy';
import {formatPlateInput,isValidPlate} from '../profile-validation';
import {MAX_PRIMARY_NUMBER_CLASSES,MAX_REGISTRATION_CLASSES,primaryNumberClassCount} from '../participant/registration-classes';


function inspectionClassGroups(registration:any){
 const groups=new Map<number,Map<string,any[]>>();
 const entries=(registration?.classes??[]).slice().sort((a:any,b:any)=>{
  const na=Number(a.number?.number??registration.participantNumber??0),nb=Number(b.number?.number??registration.participantNumber??0);
  if(na!==nb)return na-nb;
  const da=a.class?.direction??{},db=b.class?.direction??{};
  const directionOrder=Number(da.sortOrder??0)-Number(db.sortOrder??0);
  if(directionOrder)return directionOrder;
  const nameA=String(a.class?.name??a.name??''),nameB=String(b.class?.name??b.name??'');
  const bass=/bass\s*[-_]?\s*race/i.test(String(da.name??'')+' '+nameA)&&/bass\s*[-_]?\s*race/i.test(String(db.name??'')+' '+nameB);
  if(bass){const n=(v:string)=>Number(v.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.'))||Number.MAX_SAFE_INTEGER;return n(nameA)-n(nameB)||nameA.localeCompare(nameB,'ru',{numeric:true});}
  return Number(a.class?.sortOrder??0)-Number(b.class?.sortOrder??0)||nameA.localeCompare(nameB,'ru',{numeric:true});
 });
 for(const item of entries){
  const number=Number(item.number?.number??registration.participantNumber??0);
  const direction=String(item.class?.direction?.name??'Без направления');
  if(!groups.has(number))groups.set(number,new Map());
  const directions=groups.get(number)!;
  if(!directions.has(direction))directions.set(direction,[]);
  directions.get(direction)!.push(item);
 }
 return [...groups.entries()].sort((a,b)=>a[0]-b[0]).map(([number,directions])=>({number,directions:[...directions.entries()].map(([name,items])=>({name,items}))}));
}
function InspectionClassGroups({groups,compact=false}:{groups:any[];compact?:boolean}){
 if(!groups.length)return <span>—</span>;
 return <div className={'inspection-number-class-groups'+(compact?' is-compact':'')}>{groups.map(group=><section className="inspection-number-class-group" key={group.number}><strong className="inspection-number-title">№ {String(group.number||0).padStart(3,'0')}</strong>{group.directions.map((direction:any)=><div className="inspection-class-direction" key={direction.name}><span>{direction.name}</span><b>{direction.items.map((item:any)=>item.class?.name||item.name).join(', ')}</b></div>)}</section>)}</div>;
}
function InspectionRow({registration:r,onOpen,readOnly,displayCarName}:{registration:any;onOpen:()=>void;readOnly:boolean;displayCarName:(car:any,fallback?:string)=>string}){
 const classGroups=inspectionClassGroups(r);
 const inspection=r.stageInspection??r.inspection,status=inspection?.status;
 const numbers=(r.numbers??[]).map((x:any)=>x.number).filter((x:any)=>x!==null&&x!==undefined).join(', ');
 return <tr className="clickable-row" onClick={onOpen} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpen()}}} tabIndex={0} aria-label={"Открыть инспекцию: "+[r.participant?.lastName,r.participant?.firstName,r.participant?.middleName].filter(Boolean).join(" ")}><td data-label="№"><strong>{numbers||r.participantNumber||'—'}</strong></td><td data-label="Участник"><strong>{[r.participant?.lastName,r.participant?.firstName,r.participant?.middleName].filter(Boolean).join(' ')}</strong>{r.participant?.team&&<small className="table-sub">{typeof r.participant.team==='string'?r.participant.team:r.participant.team.name}</small>}</td><td data-label="Автомобиль"><strong><AdminEntityLink kind="car" id={r.car?.id??r.carId}>{displayCarName(r.car)}</AdminEntityLink></strong>{isPendingEquipment(r)&&<small className="table-sub">Конфигурация ожидает заполнения</small>}{r.car?.registrationNumber&&<small className="table-sub">{r.car.registrationNumber}</small>}{r.cars?.length>1&&<small className="table-sub">+ ещё {r.cars.length-1} авто</small>}</td><td data-label="Классы"><InspectionClassGroups groups={classGroups} compact/></td><td data-label="Инспекция">{status==='PASSED'?<span className="badge good"><Check size={11}/>Прошёл</span>:status==='FAILED'?<span className="badge bad"><X size={11}/>Не прошёл</span>:<span className="badge">Ожидает</span>}</td><td data-label="Действие" className="row-actions" onClick={e=>e.stopPropagation()}><button type="button" className="secondary-button compact event-ops-open" onClick={onOpen}>{readOnly?'Подробнее':'Открыть'}<ChevronRight size={14}/></button></td></tr>;
}
function InspectionDetailPage({registration:r,stageName,user,readOnly,onBack,onSaved,go,displayCarName}:{registration:any;stageName?:string;user:User;readOnly:boolean;onBack:()=>void;onSaved:()=>Promise<void>;go:(path:string)=>void;displayCarName:(car:any,fallback?:string)=>string}){
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[noteOpen,setNoteOpen]=useState(false),[notes,setNotes]=useState((r.stageInspection??r.inspection)?.notes??'');
 const[configurationError,setConfigurationError]=useState(''),[classesError,setClassesError]=useState('');
 const[confirmChoices,setConfirmChoices]=useState<Array<{id:string;label:string}>>([]),[chosenConfiguration,setChosenConfiguration]=useState(''),[confirmLoading,setConfirmLoading]=useState(false),[confirmBusy,setConfirmBusy]=useState(false);
 const[editClasses,setEditClasses]=useState(false),[stageClasses,setStageClasses]=useState<any[]>([]),[selectedClassIds,setSelectedClassIds]=useState<string[]>([]),[classSelections,setClassSelections]=useState<Record<string,string[]>>({}),[classesLoading,setClassesLoading]=useState(false);
 const classSavePending=useRef(false),decisionBusy=useRef(false);
 const pendingClassUpdate=useRef<ClassUpdateAttempt|null>(null);
 const [classCheckNeeded,setClassCheckNeeded]=useState(false),[classSnapshot,setClassSnapshot]=useState<{base:any;row:any}|null>(null);
 const [classNotice,setClassNotice]=useState('');
 const classRegistration=classSnapshot?.base===r?classSnapshot?.row:null;
 const sourceClasses=classRegistration?.classes??r.classes;
 const pendingDecision=useRef<InspectionAttempt|null>(null);
 const [checkNeeded,setCheckNeeded]=useState(false),[inspectionSnapshot,setInspectionSnapshot]=useState<{base:any;row:any}|null>(null);
 const [decisionNotice,setDecisionNotice]=useState('');
 const canDocumentEquipment=!readOnly||user.role==='ADMIN';
 const inspection=(inspectionSnapshot?.base===r?inspectionSnapshot?.row:null)??r.stageInspection??r.inspection;
 const confirmed=inspectionSnapshot?.row;
 const noticeStillCurrent=!confirmed||(inspection?.id===confirmed.id&&
   matchSavedInspection(inspection,confirmed,confirmed.checkedByUserId??confirmed.createdByUserId)==='confirmed');
 const status=inspection?.status,canEdit=!readOnly&&(!inspection||(user.role==='ADMIN'||inspection.checkedByUserId===user.id||inspection.createdByUserId===user.id));
 const canEditClasses=!readOnly&&r.status==='ACTIVE'&&hasDayPermission(user,'inspections','view')&&hasDayPermission(user,'inspections','update');
 const classes=inspectionClassGroups(classRegistration??r);
 const directionGroups=stageClasses.reduce((groups:Record<string,{id:string;name:string;sortOrder:number;items:any[]}>,item:any)=>{const direction=item.class?.direction??item.direction??{};const key=String(direction.id??direction.name??'Без направления');if(!groups[key])groups[key]={id:key,name:String(direction.name??'Без направления'),sortOrder:Number(direction.sortOrder??0),items:[]};groups[key].items.push(item);return groups;},{});
 const sortedDirectionGroups=Object.values(directionGroups).map(group=>({...group,items:group.items.slice().sort((a:any,b:any)=>Number(a.sortOrder??a.class?.sortOrder??0)-Number(b.sortOrder??b.class?.sortOrder??0)||String(a.customName||a.class?.name||a.name||'').localeCompare(String(b.customName||b.class?.name||b.name||''),'ru',{numeric:true}))})).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'ru',{numeric:true}));
 const registrationId=String(r.registrationId??r.id),stageId=String(r.stageId??r.stage?.id??'');
 const query=new URLSearchParams(location.search);
 const pendingEquipment=isPendingEquipment({...r,classes:sourceClasses});
 const pendingZones=equipmentDeferralLabels(r.configurationSnapshot,sourceClasses);
 const judgingBack=returnFromInspectionLink(stageId,registrationId,query);
 const fromJudging=judgingBack!==judgingResultLink(stageId,registrationId);
 useEffect(()=>{
   if(!canDocumentEquipment||!pendingEquipment||!r.car?.id)return;
   let current=true;setConfirmLoading(true);setConfirmChoices([]);
   apiGet<any>('/cars/'+encodeURIComponent(r.car.id)+'/configurations').then(response=>{
     if(!current)return;
     const options=listData(response).flatMap((cfg:any)=>(cfg.versions??[]).filter((v:any)=>v.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING').map((v:any)=>({
       id:v.id,label:(cfg.name||'Конфигурация')+' · версия '+v.version,
     })));
     setConfirmChoices(options);setChosenConfiguration('');
   }).catch(e=>{if(current)setConfigurationError(e instanceof Error?e.message:'Не удалось загрузить конфигурации автомобиля')})
     .finally(()=>{if(current)setConfirmLoading(false)});
   return()=>{current=false};
 },[canDocumentEquipment,r.car?.id,pendingEquipment]);
 const confirmConfiguration=async()=>{
   if(!chosenConfiguration||confirmBusy)return;
   setConfirmBusy(true);setConfigurationError('');
   try{
     await apiPatch('/registrations/'+encodeURIComponent(registrationId)+'/configuration',{configurationVersionId:chosenConfiguration});
     await onSaved();
   }catch(e){setConfigurationError(e instanceof Error?e.message:'Не удалось подтвердить конфигурацию')}finally{setConfirmBusy(false)}
 };
 useEffect(()=>{setSelectedClassIds((sourceClasses??[]).map((item:any)=>String(item.classId??item.class?.id??'')).filter(Boolean))},[sourceClasses]);
 useEffect(()=>{if(!editClasses||!stageClasses.length)return;const current=(sourceClasses??[]).reduce((map:Record<string,string[]>,item:any)=>{const direction=item.class?.direction??item.direction??{};const key=String(direction.id??item.class?.directionId??item.directionId??direction.name??'Без направления');const id=String(item.classId??item.class?.id??'');if(id)(map[key]??=[]).push(id);return map;},{});const next:Record<string,string[]>={};for(const group of sortedDirectionGroups){const key=group.id;const selected=(current[key]??[]).filter((id:string)=>group.items.some((item:any)=>String(item.classId??item.class?.id??'')===id));const bass=group.name.toLowerCase().replace(/[\s_-]/g,'').includes('bassrace')||group.items.some((item:any)=>String(item.customName||item.class?.name||item.name||'').toLowerCase().replace(/[\s_-]/g,'').startsWith('bassrace'));next[key]=selected.length?selected:(bass?[]:['']);}setClassSelections(next)},[editClasses,stageClasses]);
 useEffect(()=>{if(!editClasses||!stageId)return;let active=true;setClassesLoading(true);apiGet('/stages/'+encodeURIComponent(stageId)+'/classes').then(result=>{if(active)setStageClasses(listData(result))}).catch(e=>{if(active)setClassesError(e instanceof Error?e.message:'Не удалось загрузить классы этапа')}).finally(()=>{if(active)setClassesLoading(false)});return()=>{active=false}},[editClasses,stageId]);
 const completeClassUpdate=async()=>{
  if(fromJudging){go(judgingBack);return}
  setEditClasses(false);
  await onSaved().catch(()=>setClassNotice('Классы сохранены, но общий список пока не обновился.'));
 };
 const readClassUpdate=async()=>{
  const attempt=pendingClassUpdate.current;if(!attempt)return;
  try{
   // Operational custom roles can read the stage roster, while the
   // individual registration endpoint also enforces participant ownership.
   const rows=recoveryRows(await apiGet('/registrations?stageId='+encodeURIComponent(attempt.stageId)+'&status=ACTIVE'));
   const matches=rows?.filter(row=>row?.id===attempt.registrationId);
   const stored=matches?.length===1?matches[0]:null;
   const state=compareRegistrationClasses(stored,attempt);
   if(state==='unknown')throw new Error('Сервер не вернул классы этой заявки');
   pendingClassUpdate.current=null;setClassCheckNeeded(false);
   if(state==='unchanged'){
    setClassesError('Классы на сервере не изменились. Проверьте выбор перед ручным сохранением.');
    return;
   }
   setClassSnapshot({base:r,row:stored});
   if(state==='different'){
    setEditClasses(false);
    setClassesError('На сервере уже другой набор классов. Показаны актуальные классы. Ничего не перезаписано.');
    await onSaved().catch(()=>undefined);
    return;
   }
   setClassesError('');setClassNotice('Сервер подтвердил обновлённые классы. Повторное сохранение не нужно.');
   await completeClassUpdate();
  }catch{setClassesError('Не удалось сверить классы. Следующая проверка не отправит изменения повторно.')}
 };
 const recheckClasses=async()=>{
  if(classSavePending.current||!pendingClassUpdate.current)return;
  classSavePending.current=true;setBusy(true);
  try{await readClassUpdate()}finally{classSavePending.current=false;setBusy(false)}
 };
 const saveClasses=async()=>{
  if(!canEditClasses||busy||confirmBusy||classesLoading||classSavePending.current||pendingClassUpdate.current)return;
  const classIds=[...new Set(Object.values(classSelections).flat().filter(Boolean))];
  if(!classIds.length){setClassesError('У регистрации должен остаться хотя бы один класс');return}
  if(classIds.length>MAX_REGISTRATION_CLASSES||primaryNumberClassCount(classIds,stageClasses)>MAX_PRIMARY_NUMBER_CLASSES){setClassesError('На основном номере не более 5 классов. В BassRace дополнительные классы получают новые номера.');return}
  const original=(sourceClasses??[]).map((item:any)=>String(item.classId??item.class?.id??'')).filter(Boolean);
  classSavePending.current=true;setBusy(true);setClassesError('');setClassNotice('');
  try{
   await apiPatch('/inspections/registration/'+encodeURIComponent(registrationId)+'/classes',{classIds});
   setClassSnapshot(null);setSelectedClassIds(classIds);await completeClassUpdate();
  }catch(e){
   if(needsWriteReadback(e)&&(e as {status?:number}|null)?.status!==409){
    pendingClassUpdate.current={registrationId,stageId,original,requested:classIds};setClassCheckNeeded(true);
    await readClassUpdate();
   }else setClassesError(e instanceof Error?e.message:'Не удалось изменить классы');
  }finally{classSavePending.current=false;setBusy(false)}
 };
 const updateDirectionSelection=(directionId:string,index:number,classId:string)=>{const rows=[...(classSelections[directionId]??[])];rows[index]=classId;const next={...classSelections,[directionId]:rows};setClassSelections(next);setSelectedClassIds([...new Set(Object.values(next).flat().filter(Boolean))])};


 const scopedInspection=()=>r.isClassInspection?'/inspections/class/'+encodeURIComponent(r.registrationClassId):
  '/inspections/registration/'+encodeURIComponent(registrationId);
 const checkDecision=async()=>{
  const attempt=pendingDecision.current;if(!attempt)return;
  try{
   const stored=await apiGet<any>(scopedInspection());
   if(!stored?.id)throw new Error('Сервер не вернул текущую инспекцию');
   const outcome=matchSavedInspection(stored,attempt,user.id);
   pendingDecision.current=null;setCheckNeeded(false);setInspectionSnapshot({base:r,row:stored});
   if(outcome==='confirmed'){
    setNoteOpen(false);setError('');setDecisionNotice('Инспекция подтверждена сервером. Повторять запись не нужно.');
   }else setError('На сервере другая отметка или комментарий. Ничего не перезаписано. Сверьте текущий допуск.');
   await onSaved().catch(()=>undefined);
  }catch(error){
   if((error as {status?:number}|null)?.status===404){
    pendingDecision.current=null;setCheckNeeded(false);
    setError('Инспекция ещё не появилась. Проверьте решение и сохраните его вручную.');
   }else setError('Не удалось сверить допуск. Следующая проверка не отправит решение повторно.');
  }
 };
 const refreshDecision=async()=>{
  if(decisionBusy.current)return;
  decisionBusy.current=true;setBusy(true);
  try{await checkDecision()}finally{decisionBusy.current=false;setBusy(false)}
 };
 const save=async(nextStatus:'PASSED'|'FAILED')=>{
  if(!canEdit||decisionBusy.current||pendingDecision.current)return;
  if(nextStatus==='FAILED'&&!notes.trim()){setNoteOpen(true);setError('Для статуса «Не прошёл» укажите причину');return}
  decisionBusy.current=true;setBusy(true);setError('');setDecisionNotice('');
  const attempt={status:nextStatus,notes:notes.trim()};
  const data={status:nextStatus,notes:attempt.notes||null};
  try{
   const stored=r.isClassInspection
    ?inspection?await apiPatch('/inspections/class/'+encodeURIComponent(inspection.id),data)
      :await apiPost('/inspections/class',{registrationClassId:r.registrationClassId,status:nextStatus,notes:attempt.notes||undefined})
    :inspection?await apiPatch('/inspections/'+encodeURIComponent(inspection.id),data)
      :await apiPost('/inspections',{registrationId,status:nextStatus,notes:attempt.notes||undefined});
   const scoped=r.isClassInspection?(stored as any)?.registrationClassId===r.registrationClassId
    :(stored as any)?.registrationId===registrationId;
   if(!scoped||matchSavedInspection(stored as any,attempt,user.id)!=='confirmed'){
    throw new Error('Сервер не подтвердил сохранение инспекции');
   }
   setInspectionSnapshot({base:r,row:stored});
   setNoteOpen(false);
   await onSaved().catch(()=>setDecisionNotice('Инспекция сохранена, но список пока не обновился.'));
  }catch(error){
   if(needsWriteReadback(error)){
    pendingDecision.current=attempt;setCheckNeeded(true);
    await checkDecision();
   }else setError(error instanceof Error?error.message:'Не удалось сохранить инспекцию');
  }finally{decisionBusy.current=false;setBusy(false)}
 };
 return <section className="panel resource-editor-page operation-detail-card inspection-operation-detail"><OperationDetailHeader title="Инспекция" registration={r} status={<span className={'badge '+(status==='PASSED'?'good':status==='FAILED'?'bad':'')}>{status==='PASSED'?'Прошёл':status==='FAILED'?'Не прошёл':'Ожидает'}</span>} onBack={onBack} displayCarName={displayCarName}/><div className="inspection-status-summary" role="status"><strong>{status==='PASSED'?'Автомобиль допущен':status==='FAILED'?'Допуск не пройден':'Инспекция ожидает проверки'}</strong></div><ActionError message={!noteOpen?error:''}/>{decisionNotice&&noticeStillCurrent&&<p className="notice" role="status">{decisionNotice}</p>}{checkNeeded&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void refreshDecision()}><RefreshCw size={15}/>Сверить сохранение инспекции</button>}{(fromJudging||status==='PASSED')&&stageId&&!(fromJudging&&editClasses)&&<div className="detail-actions"><button type="button" className="primary-button" disabled={busy||confirmBusy||editClasses} onClick={()=>go(judgingBack)}><Trophy size={16}/>{fromJudging?'Вернуться к внесению результата':'Перейти к судейству этого участника'}</button></div>}{canEdit&&<div className="detail-actions inspection-decision-actions"><button className="primary-button" disabled={busy||checkNeeded} onClick={()=>void save('PASSED')}><Check size={16}/>{busy?'Сохраняем…':'Подтвердить: прошёл'}</button><button className="danger-button" disabled={busy||checkNeeded} onClick={()=>{setError('');if(!noteOpen)setNotes(inspection?.notes??'');setNoteOpen(true)}}><X size={16}/>Не прошёл</button></div>}{noteOpen&&canEdit&&<div className="inspection-confirm-box"><label>Причина непрохождения<textarea rows={4} disabled={busy||checkNeeded} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Укажите, что именно не соответствует требованиям" autoFocus/></label><div className="detail-actions"><button className="secondary-button" disabled={busy} onClick={()=>{setError('');setNoteOpen(false)}}>Отмена</button><button className="danger-button" disabled={busy||checkNeeded||!notes.trim()} onClick={()=>void save('FAILED')}>{busy?'Сохраняем…':'Подтвердить: не прошёл'}</button><ActionError message={error}/></div></div>}<InspectionEntryPayment registrationId={registrationId} user={user} readOnly={readOnly} registrationRevision={JSON.stringify([r.status,sourceClasses?.map((row:any)=>row.classId??row.class?.id).sort(),r.entryFee?.assessmentId,r.entryFee?.revision])}/>{pendingEquipment&&<section className="event-ops-pending-config" aria-labelledby="pending-config-title"><div className="notice" role="status"><Info size={16}/><span id="pending-config-title">{pendingZones.length?('Не заполнено оборудование: '+pendingZones.join(', ')+'. '):'Заявка создана без списка оборудования. '}Конфигурацию можно заполнить после этапа и подтвердить здесь или в личном кабинете. Протокол и результат останутся неизменными.</span></div>{canDocumentEquipment&&<div className="event-ops-confirm-config"><label>Подтверждение оборудования<select value={chosenConfiguration} onChange={e=>setChosenConfiguration(e.target.value)} disabled={confirmLoading||confirmBusy}><option value="">{confirmLoading?'Загрузка версий…':'Выберите заполненную конфигурацию'}</option>{confirmChoices.map(choice=><option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label><button type="button" className="primary-button compact" disabled={!chosenConfiguration||confirmLoading||confirmBusy} onClick={()=>void confirmConfiguration()}>{confirmBusy?'Проверяем…':'Подтвердить конфигурацию'}</button><ActionError message={configurationError}/>{!confirmChoices.length&&!confirmLoading&&<p className="field-help">Заполненных конфигураций пока нет. Сначала внесите оборудование в профиль автомобиля.</p>}</div>}</section>}<OperationFacts items={[{label:'Этап',value:r.stage?.name||stageName||'Выбранный этап'},{label:'Команда',value:(typeof r.participant?.team==='string'?r.participant.team:r.participant?.team?.name)||'Без команды'}]}/><section className="operation-detail-section inspection-detail-classes"><h3>Классы и направления</h3>{classNotice&&<p className="notice" role="status">{classNotice}</p>}{classCheckNeeded&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void recheckClasses()}><RefreshCw size={15}/>Сверить сохранение классов</button>}{canEditClasses&&editClasses? <div className="inspection-class-editor-panel"><p>Выбирай класс через список в нужном направлении. В BassRace можно добавить несколько классов кнопкой. Статус инспекции сохраняется; изменения записываются в историю. На основном номере не более 5 классов; дополнительные BassRace получают отдельные номера.</p>{classesLoading?<span>Загружаем классы этапа…</span>:sortedDirectionGroups.length?sortedDirectionGroups.map(group=>{const bass=group.name.toLowerCase().replace(/[\s_-]/g,'').includes('bassrace')||group.items.some((item:any)=>String(item.customName||item.class?.name||item.name||'').toLowerCase().replace(/[\s_-]/g,'').startsWith('bassrace'));const available=group.items.filter((item:any)=>item.isActive!==false&&item.class?.isActive!==false);const rows=classSelections[group.id]??(bass?[]:['']);const effectiveRows=rows.length?rows:(bass?[]:['']);const selectedInOtherDirections=new Set(Object.entries(classSelections).filter(([key])=>key!==group.id).flatMap(([,ids])=>ids).filter(Boolean));return <section className="inspection-direction-editor" key={group.id}><div className="inspection-direction-editor-heading"><strong>{group.name}</strong>{bass&&<button type="button" className="secondary-button compact" disabled={busy||classCheckNeeded||!available.length||new Set(Object.values(classSelections).flat().filter(Boolean)).size>=MAX_REGISTRATION_CLASSES} onClick={()=>setClassSelections(current=>({...current,[group.id]:[...(current[group.id]??[]),'']}))}><Plus size={14}/>Добавить BassRace</button>}</div>{effectiveRows.map((selectedId,index)=><div className="inspection-class-select-row" key={group.id+'-'+index}><select aria-label={'Класс направления '+group.name} value={selectedId} disabled={busy||classCheckNeeded} onChange={e=>updateDirectionSelection(group.id,index,e.target.value)}><option value="">Выберите класс</option>{group.items.map((item:any)=>{const id=String(item.classId??item.class?.id??'');if(!id)return null;const active=item.isActive!==false&&item.class?.isActive!==false;const name=item.customName||item.class?.name||item.name||'Класс';const alreadyUsed=selectedInOtherDirections.has(id)||effectiveRows.some((otherId:string,otherIndex:number)=>otherIndex!==index&&otherId===id);return <option key={id} value={id} disabled={(!active&&!selectedId)||alreadyUsed}>{name}{!active?' · недоступен':alreadyUsed?' · уже выбран':''}</option>})}</select>{bass&&rows.length>1&&<button type="button" className="secondary-button compact" disabled={busy||classCheckNeeded} onClick={()=>setClassSelections(current=>({...current,[group.id]:(current[group.id]??[]).filter((_,rowIndex)=>rowIndex!==index)}))}>Убрать</button>}</div>)}{!bass&&<small className="inspection-direction-hint">Выбери один класс в этом направлении.</small>}</section>}):<span>Для этапа нет доступных классов.</span>}<div className="detail-actions"><button type="button" className="secondary-button compact" disabled={busy||classCheckNeeded} onClick={()=>{setEditClasses(false);setClassesError('');setSelectedClassIds((sourceClasses??[]).map((item:any)=>String(item.classId??item.class?.id??'')).filter(Boolean));setError('')}}>Отмена</button><button type="button" className="primary-button compact" disabled={busy||classCheckNeeded||confirmBusy||classesLoading||!Object.values(classSelections).flat().some(Boolean)||new Set(Object.values(classSelections).flat().filter(Boolean)).size>MAX_REGISTRATION_CLASSES||primaryNumberClassCount([...new Set(Object.values(classSelections).flat().filter(Boolean))],stageClasses)>MAX_PRIMARY_NUMBER_CLASSES} onClick={()=>void saveClasses()}>{busy?'Сохраняем…':fromJudging?'Сохранить и вернуться':'Сохранить классы'}</button><ActionError message={classesError}/></div></div>:<><InspectionClassGroups groups={classes}/><ActionError message={classesError}/>{canEditClasses&&<div className="inspection-class-editor"><button type="button" className="secondary-button compact" disabled={busy} onClick={()=>{setClassesError('');setEditClasses(true)}}>Изменить классы и направления</button></div>}</>}</section>{inspection?.notes&&<OperationFacts items={[{label:'Причина / комментарий',value:inspection.notes}]}/>}{readOnly&&<div className="notice"><ClipboardCheck size={16}/><span>Этап завершён. Изменение инспекции отключено.</span></div>}</section>;
}
export function InspectionsPage({user,go,PageFrame,Empty,LoadingPage,SearchableSelect,displayCarName,enumLabel}:{user:User;go:(path:string)=>void;PageFrame:React.ComponentType<any>;Empty:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;SearchableSelect:React.ComponentType<any>;displayCarName:(car:any,fallback?:string)=>string;enumLabel:(v:any)=>string}){
 const[scanOpen,setScanOpen]=useState(()=>{const query=new URLSearchParams(location.search);return query.has('usdId')||query.get('scan')==='1';});
 const initialStageId=(()=>{try{return new URLSearchParams(location.search).get('stageId')??readViewState('inspections:stage','')}catch{return ''}})();
 const[stageId,setStageId]=useViewState('inspections:stage',initialStageId),[stages,setStages]=useState<any[]>([]),[loadingStages,setLoadingStages]=useState(true),[stageError,setStageError]=useState('');
 const isPastStage=isPastStageCalendar;
 const selectedStage=stages.find(stage=>stage.id===stageId);
 const readOnly=!selectedStage||isPastStage(selectedStage);
 const onlineEntry=!readOnly&&!isVenueLan()&&hasDayPermission(user,'inspections','view');
 const market=useMarketStatus(onlineEntry);
 const pickupOn=onlineEntry&&!market.loading&&!market.failed&&market.data?.enabled===true&&market.data.sandbox===true&&market.data.eventPickupProof===true;
 const sandboxDesk=useEventPickupContext(pickupOn);
 const commercial=onlineEntry&&user.role==='ADMIN'&&!market.loading&&!market.failed&&market.data?.stockOperations===true&&market.data.sandbox!==true;
 const commercialDesk=usePublicResource<PickupContext>(commercial?commercialOrdersPath+'/pickup/context?stageId='+encodeURIComponent(stageId):'');
 const desk=commercial?commercialDesk:sandboxDesk;
 const scope=commercial?(commercialDesk.data?.stageId===stageId&&typeof commercialDesk.data?.warehouseId==='string'&&commercialDesk.data.warehouseId?commercialDesk.data:undefined):pickupOn&&!sandboxDesk.denied&&sandboxDesk.data?.stageId===stageId?sandboxDesk.data:undefined;
 const canRegister=hasDayPermission(user,'registrations','create');
 const seq=useRef(0),[visit,setVisit]=useState<VenueVisit|null>(null);
 const [walkInIdentity,setWalkInIdentity]=useState('');
 const clearVisit=()=>{seq.current++;setVisit(null);setWalkInIdentity('')};
 const acceptCode=(code:VenueEntryCode)=>{
  if(!scope||desk.failed||desk.loading)return;
  const scopedCode=commercial?{sportsToken:code.sportsToken,commercialProof:code.commercialProof}:{sportsToken:code.sportsToken,proof:code.proof};
  if(!scopedCode.sportsToken&&!scopedCode.proof&&!scopedCode.commercialProof)return false;
  setVisit({id:++seq.current,code:scopedCode});closeScanner();return true;
 };
 useEffect(()=>{const clear=()=>{clearVisit();setScanOpen(false)};
  window.addEventListener('usd:auth-context-changed',clear);return()=>window.removeEventListener('usd:auth-context-changed',clear);
 },[]);
 useEffect(()=>{if(!scope)setVisit(null)},[scope?.stageId,scope?.warehouseId]);

 const changeStage=(next:string)=>{
  clearVisit();
  const params=new URLSearchParams(location.search);
  if(params.has('registrationId')){
   params.delete('registrationId');params.delete('judgingDirection');params.delete('judgingReturn');
   history.replaceState({},'',location.pathname+'?'+params.toString());
  }
  setStageId(next);
 };
 const[period,setPeriod]=useViewState<'UPCOMING'|'PAST'>('inspections:period','UPCOMING');
 const[season,setSeason]=useViewState('inspections:season','ALL');
 const visibleStages=stages.filter(s=>matchesSeason(s,season)&&(period==='PAST'?isPastStage(s):!isPastStage(s)));
 useEffect(()=>{loadOperationalStages<any>().then(s=>{setStages(s);const active=s.find(x=>x.venueActive);const requested=s.find(x=>x.id===new URLSearchParams(location.search).get('stageId'))??active??s.find(x=>x.id===initialStageId);const requestedPeriod=requested?(isPastStage(requested)?'PAST':'UPCOMING'):period;setPeriod(requestedPeriod);if(requested&&!matchesSeason(requested,season))setSeason(stageYear(requested));const visible=s.filter((x:any)=>matchesSeason(x,season)&&(requestedPeriod==='PAST'?isPastStage(x):!isPastStage(x)));setStageId(requested?.id??visible[0]?.id??'')}).catch(e=>setStageError(e instanceof Error?e.message:'Не удалось загрузить этапы')).finally(()=>setLoadingStages(false))},[]);
 useEffect(()=>{if(loadingStages)return;const params=new URLSearchParams(location.search);if(stageId)params.set('stageId',stageId);else params.delete('stageId');history.replaceState({},'',location.pathname+'?'+params.toString())},[stageId,loadingStages]);
 const closeScanner=()=>{setScanOpen(false);const params=new URLSearchParams(location.search);params.delete('scan');params.delete('usdId');history.replaceState({},'',location.pathname+(params.toString()?'?'+params.toString():''))};
 const stageControls=(extra?:React.ReactNode)=><EventOperationsStagePicker viewKey="inspections" stageId={stageId} stageName={selectedStage?.name}>
  <div className="toolbar stage-picker"><label>Этап<select value={stageId} onChange={e=>changeStage(e.target.value)} disabled={loadingStages}><option value="">Выберите этап</option>{visibleStages.map(s=><option key={s.id} value={s.id}>#{s.stageNumber} · {s.name} · {s.city||'—'}</option>)}</select></label>
   <label>Сезон<select aria-label="Сезон инспекций" value={season} onChange={e=>{const next=e.target.value;setSeason(next);const candidates=stages.filter(s=>matchesSeason(s,next)&&(period==='PAST'?isPastStage(s):!isPastStage(s)));changeStage(candidates[0]?.id??'')}}><option value="ALL">Все сезоны</option>{seasonYears(stages).map(year=><option key={year} value={year}>{year}</option>)}</select></label><label>Период<select value={period} onChange={e=>{const next=e.target.value as 'UPCOMING'|'PAST';setPeriod(next);const nextStages=stages.filter(s=>matchesSeason(s,season)&&(next==='PAST'?isPastStage(s):!isPastStage(s)));changeStage(nextStages[0]?.id??'')}}><option value="UPCOMING">Будущие этапы</option><option value="PAST">Прошедшие этапы</option></select></label>

  </div>
  {extra}</EventOperationsStagePicker>;
 return <PageFrame className="event-ops-page" title="Инспекция въезда" subtitle="Допуск участников этапа" showHelp={false}>
  {stageError&&<p className="form-error" role="alert">{stageError}</p>}
  {scanOpen&&isVenueLan()&&loadingStages?<LoadingPage small/>:scanOpen ? <InspectionQrScanner onUnregistered={!readOnly&&canRegister?id=>{closeScanner();setWalkInIdentity(id)}:undefined} onVenueCode={scope&&!desk.loading&&!desk.failed?acceptCode:undefined} stageId={!isVenueLan()&&new URLSearchParams(location.search).has('usdId')?'':stageId} initialUsdId={new URLSearchParams(location.search).get('usdId')??''} onClose={closeScanner} onScan={(nextStageId,registrationId)=>{setScanOpen(false);go('/admin/inspections?stageId='+encodeURIComponent(nextStageId)+'&registrationId='+encodeURIComponent(registrationId))}}/> : visit&&scope?<VenueEntryPanel key={visit.id} visit={visit} scope={scope} scopeBlocked={desk.failed||desk.loading}
   commercialOperatorId={commercial?user.id:undefined}
   onConsume={id=>setVisit(prev=>prev?.id===id&&(prev.code.proof||prev.code.commercialProof)?{...prev,code:{sportsToken:prev.code.sportsToken}}:prev)}
   onClose={clearVisit} onScan={()=>{clearVisit();setScanOpen(true)}} onRecheck={desk.retry} canRegister={canRegister&&!readOnly} canReadGarage={hasDayPermission(user,'participants','view')}
   renderRegistration={(participantId,done,back,additional)=><InspectionRegistrationModal additional={additional} stageId={stageId} actorId={user.id} initialParticipantId={participantId}
    onClose={back} onSaved={async id=>{if(id)done(id)}} SearchableSelect={SearchableSelect} displayCarName={displayCarName} LoadingPage={LoadingPage} enumLabel={enumLabel}/>}
   renderInspection={(id,back)=><EntryInspection key={stageId+':'+id} visitorRegistrationId={id} onVisitorBack={back} stageControls={stageControls} stageId={stageId} stageName={selectedStage?.name}
    onScanQr={()=>setScanOpen(true)} go={go} user={user} readOnly={readOnly} Empty={Empty} LoadingPage={LoadingPage} SearchableSelect={SearchableSelect} displayCarName={displayCarName} enumLabel={enumLabel}/>}
   />:walkInIdentity&&canRegister&&!readOnly?<InspectionRegistrationModal key={walkInIdentity} initialParticipantId={walkInIdentity} stageId={stageId} actorId={user.id}
    onClose={clearVisit} onSaved={async id=>{if(id){clearVisit();go('/admin/inspections?stageId='+encodeURIComponent(stageId)+'&registrationId='+encodeURIComponent(id))}}}
    SearchableSelect={SearchableSelect} displayCarName={displayCarName} LoadingPage={LoadingPage} enumLabel={enumLabel}/>:<>
  {!stageId&&stageControls()}
  {loadingStages?<LoadingPage small/>:stageId?<EntryInspection stageControls={stageControls} key={stageId} stageId={stageId} stageName={selectedStage?.name} onScanQr={()=>setScanOpen(true)} commercialScan={commercial&&Boolean(scope)&&!desk.failed&&!desk.loading} onVenuePickup={!commercial&&scope&&!desk.failed&&!desk.loading?()=>setScanOpen(true):undefined} go={go} user={user} readOnly={readOnly} Empty={Empty} LoadingPage={LoadingPage} SearchableSelect={SearchableSelect} displayCarName={displayCarName} enumLabel={enumLabel}/>:<div className="panel"><Empty text="Выберите этап"/><button type="button" className="secondary-button compact" onClick={()=>setScanOpen(true)}><ScanQrCode size={15}/>Сканировать QR</button></div>}
  </>}
 </PageFrame>
}
function EntryInspection({visitorRegistrationId,onVisitorBack,onVenuePickup,commercialScan,stageControls,stageId,stageName,onScanQr,go,user,readOnly,Empty,LoadingPage,SearchableSelect,displayCarName,enumLabel}:{visitorRegistrationId?:string;onVisitorBack?:()=>void;onVenuePickup?:()=>void;commercialScan?:boolean;stageControls:(extra?:React.ReactNode)=>React.ReactNode;stageId:string;stageName?:string;onScanQr:()=>void;go:(path:string)=>void;user:User;readOnly:boolean;Empty:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;SearchableSelect:React.ComponentType<any>;displayCarName:(car:any,fallback?:string)=>string;enumLabel:(v:any)=>string}){
 const initialRegistrationId=visitorRegistrationId??(()=>{try{return new URLSearchParams(location.search).get('registrationId')??''}catch{return ''}})();
 const[rows,setRows]=useState<any[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[search,setSearch]=useViewState('inspections:'+stageId+':search',''),[filter,setFilter]=useViewState<'ALL'|'PASSED'|'FAILED'|'PENDING'|'NOT_PASSED'>('inspections:'+stageId+':status','ALL'),[registerOpen,setRegisterOpen]=useState(()=>!initialRegistrationId&&canOpenWalkInRegistration(location.search,readOnly)),[selectedRegistrationId,setSelectedRegistrationId]=useState(initialRegistrationId),[initialSelectionHandled,setInitialSelectionHandled]=useState(false),[confirmPassAll,setConfirmPassAll]=useState(false),[confirmFailAll,setConfirmFailAll]=useState(false),[failAllReason,setFailAllReason]=useState('');
  const expandInspectionRows=(items:any[])=>items.map((registration:any)=>({
    ...registration,
    id:registration.id,
    registrationId:registration.id,
    registrations:[registration],
    classes:[...(registration.classes??[])],
    numbers:[...(registration.numbers??[])].sort((a:any,b:any)=>Number(a.number)-Number(b.number)),
    cars:registration.car?[registration.car]:[],
    inspection:registration.inspection??registration.stageInspection??null,
    isClassInspection:false,
  }));
  const load=()=>{if(!rows.length)setLoading(true);setError('');return apiGet('/registrations?stageId='+encodeURIComponent(stageId)+'&status=ACTIVE').then(r=>{const items=listData(r);const expanded=expandInspectionRows(items);setRows(expanded);if(initialRegistrationId&&!initialSelectionHandled){const match=expanded.find((x:any)=>x.id===initialRegistrationId||x.registrationId===initialRegistrationId||x.registrations?.some((reg:any)=>reg.id===initialRegistrationId));if(match){setSelectedRegistrationId(match.id);setInitialSelectionHandled(true)}}return expanded}).catch(e=>{setError(e instanceof Error?e.message:'Ошибка загрузки регистраций');return []}).finally(()=>setLoading(false))};
 useEffect(()=>{void load()},[stageId]);
 const {passed,failed,pending}=summarizeInspections(rows);const inspectedCount=passed+failed;
 const selectedFilter=filter==='NOT_PASSED'?'FAILED':filter;
 const filtered=filterInspections(rows,selectedFilter,search);
 const incremental=useIncrementalRows('inspections:'+stageId,filtered,[search,selectedFilter].join('\0'));

 const bulkGuard=useRef(false),bulkAttempt=useRef<BulkInspectionAttempt|null>(null);
 const [bulkCheckNeeded,setBulkCheckNeeded]=useState(false),[bulkNotice,setBulkNotice]=useState('');
 const checkBulk=async()=>{
  const attempt=bulkAttempt.current;if(!attempt)return;
  try{
   const response=await apiGet('/registrations?stageId='+encodeURIComponent(attempt.stageId)+'&status=ACTIVE');
   const items=recoveryRows(response);
   const counts=summarizeBulkInspectionReadback(items,attempt,user.id);
   if(!items||!counts)throw new Error('Список инспекций недоступен');
   setRows(expandInspectionRows(items));bulkAttempt.current=null;setBulkCheckNeeded(false);setError('');
   setBulkNotice(`Сверили исходный список: подтверждено ${counts.confirmed} из ${attempt.ids.length}, ожидают ${counts.pending}, другая отметка ${counts.different}, недоступно ${counts.unavailable}. Повторной отправки не было.`+
    (counts.pending?' Перед новой массовой отметкой проверьте актуальную очередь: в ней могут быть новые участники.':''));
  }catch{setError('Не удалось сверить массовую инспекцию. Кнопка сверки только обновляет список и не повторяет запись.')}
 };
 const recheckBulk=async()=>{
  if(!bulkAttempt.current||bulkGuard.current)return;
  bulkGuard.current=true;setLoading(true);
  try{await checkBulk()}finally{bulkGuard.current=false;setLoading(false)}
 };
 const submitBulk=async(status:'PASSED'|'FAILED')=>{
  if(readOnly||loading||bulkGuard.current||bulkAttempt.current)return;
  const ids=rows.filter(isPendingInspection).map(row=>String(row.id));
  const notes=status==='FAILED'?failAllReason.trim():'';
  if(!ids.length)return;
  if(status==='FAILED'&&!notes){setError('Укажите причину для массового отказа');return}
  bulkGuard.current=true;setLoading(true);setError('');setBulkNotice('');
  setConfirmPassAll(false);setConfirmFailAll(false);
  try{
   const result=await apiPost<{success:boolean;processed:number}>('/inspections/stage/'+encodeURIComponent(stageId)+(status==='PASSED'?'/pass-pending':'/fail-pending'),notes?{notes}:{});
   if(result?.success!==true||!Number.isInteger(result.processed)||result.processed<0)throw new Error('Сервер не подтвердил массовую инспекцию');
   setFailAllReason('');await load();setBulkNotice(`Сервер обработал регистраций: ${result.processed}.`);
  }catch(e){
   if(needsWriteReadback(e)){
    bulkAttempt.current={stageId,ids,status,notes};setBulkCheckNeeded(true);setFailAllReason('');
    await checkBulk();
   }else setError(e instanceof Error?e.message:'Не удалось массово завершить инспекции');
  }finally{bulkGuard.current=false;setLoading(false)}
 };
 const selectedRegistration=rows.find(r=>r.id===selectedRegistrationId);const backToInspectionList=()=>{if(onVisitorBack){onVisitorBack();return}setSelectedRegistrationId('');const params=new URLSearchParams(location.search);params.delete('registrationId');params.delete('judgingDirection');params.delete('judgingReturn');history.replaceState({},'',location.pathname+(params.toString()?'?'+params.toString():''))};
 const closeWalkInRegistration=()=>{setRegisterOpen(false);const params=new URLSearchParams(location.search);if(params.has('register')){params.delete('register');history.replaceState({},'',location.pathname+(params.toString()?'?'+params.toString():''))}};
 useEditorScroll('inspections:'+stageId,Boolean(registerOpen||selectedRegistration),!loading);
 const openInspection=(id:string)=>{setSelectedRegistrationId(id);const params=new URLSearchParams(location.search);params.delete('judgingDirection');params.delete('judgingReturn');params.set('registrationId',id);history.replaceState({},'',location.pathname+'?'+params.toString())};
 if(visitorRegistrationId&&!selectedRegistration)return loading?<LoadingPage small/>:<div><p role="status">{error||'Регистрация больше не доступна на выбранном этапе.'}</p><button type="button" className="secondary-button" onClick={onVisitorBack}>К приёму на этапе</button></div>;
 return registerOpen&&!readOnly&&hasDayPermission(user,'registrations','create') ? <InspectionRegistrationModal stageId={stageId} actorId={user.id} onClose={closeWalkInRegistration} onSaved={async(registrationId:string)=>{closeWalkInRegistration();const updated=await load();if(registrationId&&updated.some((item:any)=>item.id===registrationId)){setSelectedRegistrationId(registrationId);const params=new URLSearchParams(location.search);params.set('registrationId',registrationId);history.replaceState({},'',location.pathname+'?'+params.toString())}}} SearchableSelect={SearchableSelect} displayCarName={displayCarName} LoadingPage={LoadingPage} enumLabel={enumLabel}/> : selectedRegistration ? <><EventOperationsNavigation current="inspections" stageId={stageId} stageName={stageName} registrationId={selectedRegistration.id} participantNumber={selectedRegistration.participantNumber} showListJump={false} compact go={go}/><InspectionDetailPage key={selectedRegistration.id} registration={selectedRegistration} stageName={stageName} user={user} readOnly={readOnly} onBack={backToInspectionList} onSaved={async()=>{await load()}} displayCarName={displayCarName} go={go}/></> : <>
    <EventOperationsNavigation current="inspections" stageId={stageId} stageName={stageName} compact go={go}/>
    <div className="inspection-search-panel">
     <div className="event-ops-primary-row">
   <div className="search-box" role="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} aria-label="Поиск участников инспекции" type="search" placeholder="Номер, ФИО или госномер" title="Номер целиком: 1, 001 или №001; также ФИО, автомобиль и класс"/>{search&&<button className="event-ops-clear" type="button" onClick={()=>setSearch("")} aria-label="Очистить поиск"><span className="event-ops-clear-label">Очистить</span><span className="event-ops-clear-mark" aria-hidden="true">×</span></button>}</div>
     <EventOperationsPrimaryActions onCreate={()=>setRegisterOpen(true)} onScan={onScanQr} scanLabel={commercialScan?'Сканировать USD ID':undefined} createDisabled={readOnly||loading||!hasDayPermission(user,'registrations','create')} scanDisabled={loading}/>
   {onVenuePickup&&<button type="button" className="secondary-button venue-entry-open" onClick={onVenuePickup}>Выдача на этапе</button>}
     </div>
     <p className="event-ops-filter-count" role="status">Найдено {filtered.length} из {rows.length}{selectedFilter!=='ALL'&&' · Фильтр: '+(selectedFilter==='PASSED'?'прошли':selectedFilter==='FAILED'?'не прошли':'ожидают')}</p>
     {search.trim()&&<InspectionSearchResults rows={incremental.rows} total={filtered.length} loading={loading} onOpen={openInspection} onReset={()=>{setSearch('');setFilter('ALL')}} displayCarName={displayCarName}/>}
     {search.trim()&&<AdminLoadMore label="Инспекции" total={filtered.length} shown={incremental.rows.length} onMore={incremental.showMore} busy={loading}/>}
    </div>
    <div className="event-ops-secondary-controls">
    {stageControls(<label className="event-ops-extra-filter">Статус инспекции<select className="filter-select" aria-label="Фильтр статуса инспекций" value={selectedFilter} onChange={e=>setFilter(e.target.value as any)}><option value="ALL">Все</option><option value="PENDING">Ожидают</option><option value="PASSED">Прошли</option><option value="FAILED">Не прошли</option></select></label>)}
    <EventOperationsActions viewKey="inspections">
    <div className="inspection-toolbar event-ops-toolbar"><button type="button" className="secondary-button compact" onClick={()=>go('/admin/registrations?stageId='+encodeURIComponent(stageId))}><Users size={15}/>Регистрации этапа</button>


   <button className="secondary-button compact" disabled={loading} onClick={()=>void load()}><RefreshCw size={15}/>Обновить</button><button className="secondary-button compact event-ops-export" disabled={loading||pending>0||passed===0} title={pending>0?"Сначала завершите инспекции всех ожидающих участников":passed===0?"Нет участников с допуском":"Показать итоговый список допущенных на экране"} onClick={()=>setFilter("PASSED")}><ClipboardCheck size={15}/>Итоговый список допущенных ({passed})</button>
   {!readOnly&&!bulkCheckNeeded&&pending>0&&(confirmPassAll?<span className="inline-confirm-actions"><span>Отметить все ожидающие как прошедшие?</span><button className="primary-button compact" disabled={loading} onClick={()=>void submitBulk('PASSED')}>Подтвердить</button><button className="secondary-button compact" disabled={loading} onClick={()=>setConfirmPassAll(false)}>Отмена</button></span>:<button className="primary-button compact" onClick={()=>{setConfirmFailAll(false);setFailAllReason('');setConfirmPassAll(true)}}><Check size={14}/>Прошли все ({pending})</button>)}
   {!readOnly&&!bulkCheckNeeded&&pending>0&&(confirmFailAll?<div className="inspection-bulk-fail"><label>Причина для всех ожидающих инспекций<textarea rows={2} value={failAllReason} onChange={e=>setFailAllReason(e.target.value)} placeholder="Общая причина отказа" required/></label><button className="danger-button compact" disabled={loading||!failAllReason.trim()} onClick={()=>void submitBulk('FAILED')}>Подтвердить отказ</button><button className="secondary-button compact" disabled={loading} onClick={()=>{setConfirmFailAll(false);setFailAllReason("")}}>Отмена</button></div>:<button className="danger-button compact" onClick={()=>{setConfirmPassAll(false);setConfirmFailAll(true)}}><X size={14}/>Не прошли все ({pending})</button>)}
   <button type="button" className="secondary-button compact" onClick={()=>go('/admin/event-day?stageId='+encodeURIComponent(stageId))}>Участники и допуски</button>
  </div>
    </EventOperationsActions>
  <EventOperationsSummary viewKey="inspections" summary={`Сводка: ${rows.length} участников · ${passed} прошли · ${pending} ожидают`}><div className="inspection-summary event-ops-inspection-metrics" role="group" aria-label="Фильтр инспекций по статусу">
   <button className="inspection-stat" aria-pressed={selectedFilter==='ALL'} onClick={()=>setFilter('ALL')}><strong>{rows.length}</strong><span>зарегистрировано</span></button>
   <button className="inspection-stat good" aria-pressed={selectedFilter==='PASSED'} onClick={()=>setFilter('PASSED')}><strong>{passed}</strong><span>прошли</span></button>
   <button className="inspection-stat bad" aria-pressed={selectedFilter==='FAILED'} onClick={()=>setFilter('FAILED')}><strong>{failed}</strong><span>не прошли</span></button>
   <button className="inspection-stat pending" aria-pressed={selectedFilter==='PENDING'} onClick={()=>setFilter('PENDING')}><strong>{pending}</strong><span>ожидают</span></button>
  </div>
  <div className="event-ops-inspection-progress" aria-label="Готовность допуска"><div><strong>Проверено {inspectedCount} из {rows.length}</strong><span>{pending>0?`Осталось проверить: ${pending}. Итоговый список доступен после завершения инспекции.`:passed>0?"Проверка завершена. Итоговый список допущенных доступен ниже.":"Ожидаем участников или результаты инспекции."}</span></div><progress value={inspectedCount} max={Math.max(1,rows.length)} aria-label="Доля проверенных участников"/></div></EventOperationsSummary>
    </div>
  {readOnly&&<div className="notice"><ClipboardCheck size={16}/><span>Этап завершён. Инспекции доступны только для просмотра — изменения отключены.</span></div>}
  {error&&<div className="notice"><AlertTriangle size={18}/><span>{error}</span></div>}
  {bulkNotice&&<p className="notice" role="status">{bulkNotice}</p>}
  {bulkCheckNeeded&&<button type="button" className="secondary-button compact" disabled={loading} onClick={()=>void recheckBulk()}><RefreshCw size={15}/>Сверить массовую инспекцию</button>}


  {!search.trim()&&<div id="event-ops-records" className="panel table-wrap event-ops-results" aria-busy={loading}>
   {loading?<LoadingPage small/>:filtered.length?<table className="data-table event-ops-compact-table" aria-label="Очередь инспекции выбранного этапа"><thead><tr><th>№</th><th>Участник</th><th>Автомобиль</th><th>Классы</th><th>Инспекция</th><th>Действие</th></tr></thead><tbody>{incremental.rows.map(r=><InspectionRow key={r.id} registration={r} readOnly={readOnly} displayCarName={displayCarName} onOpen={()=>openInspection(r.id)}/>)}</tbody></table>:<Empty text={rows.length?'В выбранной очереди ничего не найдено. Измените фильтр или поиск':'На выбранный этап нет активных регистраций'}/>}
  </div>}
  {!search.trim()&&<AdminLoadMore label="Инспекции" total={filtered.length} shown={incremental.rows.length} onMore={incremental.showMore} busy={loading}/>}
 </>;
}

function InspectionRegistrationModal({initialParticipantId,additional,stageId,actorId,onClose,onSaved,SearchableSelect,displayCarName,LoadingPage,enumLabel}:{initialParticipantId?:string;additional?:AdditionalCarVisit;stageId:string;actorId:string;onClose:()=>void;onSaved:(registrationId:string)=>Promise<void>;SearchableSelect:React.ComponentType<any>;displayCarName:(car:any,fallback?:string)=>string;LoadingPage:React.ComponentType<any>;enumLabel:(v:any)=>string}){
 const {makes,modelsFor,brandAliasesFor,modelAliasesFor,loaded:directoryLoaded,error:directoryError}=useVehicleDirectory();
 const[participants,setParticipants]=useState<any[]>([]),[cars,setCars]=useState<any[]>([]),[stageClasses,setStageClasses]=useState<any[]>([]);
 const[profileQuery,setProfileQuery]=useState('');
 const[intakeFields,setIntakeFields]=useState<IntakeFields|null>(null);
 const[showNewProfile,setShowNewProfile]=useState(false),[creatingProfile,setCreatingProfile]=useState(false),[showNewCar,setShowNewCar]=useState(false),[creatingCar,setCreatingCar]=useState(false);
 const[newLastName,setNewLastName]=useState(''),[newFirstName,setNewFirstName]=useState(''),[newMiddleName,setNewMiddleName]=useState('');
 const[newBrand,setNewBrand]=useState(''),[newModel,setNewModel]=useState(''),[newCountry,setNewCountry]=useState('RU'),[newPlate,setNewPlate]=useState('');
 const brandOptions=makes.map(make=>({id:make,label:make}));
 const modelOptions=modelsFor(newBrand).map(model=>({id:model,label:model}));
 const carSelectionValid=directoryLoaded&&makes.includes(newBrand)&&modelsFor(newBrand).includes(newModel);
 const mutationGuard=useRef(false),pendingRegistration=useRef<(OnSiteAttempt&{message?:string;feeQuoteDigest?:string})|null>(null);
 const pendingCreatedCarId=useRef('');
 const pendingCreatedCar=useRef<{id:string;brand:string;model:string;registrationNumber:string;configurations:any[];advance:boolean}|null>(null);
 const[participantId,setParticipantId]=useState(initialParticipantId??''),[carId,setCarId]=useState(''),[configurationVersionId,setConfigurationVersionId]=useState(''),[classIds,setClassIds]=useState<string[]>([]);
 const entryFee=useOnSiteEntryFee({stageId,participantId,carId,classIds});
 const[deferredEquipment,setDeferredEquipment]=useState<string[]>([]);
 useEffect(()=>setDeferredEquipment([]),[participantId,carId,configurationVersionId]);
 const[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const[profileError,setProfileError]=useState(''),[carError,setCarError]=useState(''),[leaveConfirm,setLeaveConfirm]=useState(false);
 const [walkInStep,setWalkInStep]=useState<0|1|2>(0),[createdRegistrationId,setCreatedRegistrationId]=useState('');
 const walkInTitleRef=useRef<HTMLHeadingElement>(null);
 const dirty=!createdRegistrationId&&Boolean(newLastName||newFirstName||newMiddleName||newBrand||newModel||newPlate||participantId||classIds.length);
 useEffect(()=>{if(!dirty)return;const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect)},[dirty]);
 useEffect(()=>{if(!loading)walkInTitleRef.current?.focus()},[walkInStep]);const[legalReady,setLegalReady]=useState(false),[legalVersion,setLegalVersion]=useState<string|null>(null),[rulesAccepted,setRulesAccepted]=useState(false),[privacyConsent,setPrivacyConsent]=useState(false),[termsAccepted,setTermsAccepted]=useState(false),[protocolConsent,setProtocolConsent]=useState(false);
 useEffect(()=>{apiGet<any>('/site-settings/public').then(r=>{const legal=r?.settings?.legal??{};const ready=legal.legalApproved===true&&Boolean(String(legal.legalVersion??'').trim())&&Boolean(String(legal.ipName??'').trim())&&Boolean(String(legal.privacyText??'').trim())&&Boolean(String(legal.consentText??'').trim())&&Boolean(String(legal.termsText??'').trim());const protocol=legal.documents?.officialProtocolConsent;const protocolReady=typeof protocol?.targetId==='string'&&protocol.targetId.startsWith('legal-document-officialProtocolConsent-')&&Boolean(String(protocol.url??'').trim());setLegalReady(ready&&protocolReady);setLegalVersion(ready&&protocolReady?String(legal.legalVersion??''):null)}).catch(()=>setLegalReady(false))},[]);
 useEffect(()=>{let cancelled=false;(async()=>{setLoading(true);setError('');try{const[p,sc]=await Promise.all([additional?Promise.resolve([additional.identity]):apiGet<any>('/participants/lookup'),apiGet<any>('/stages/'+encodeURIComponent(stageId)+'/classes')]);if(cancelled)return;setParticipants(listData(p));setStageClasses(listData(sc))}catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Не удалось загрузить справочники')}finally{if(!cancelled)setLoading(false)}})();return()=>{cancelled=true}},[stageId,additional]);
 const normalizedProfileQuery=profileQuery.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
 const matchingProfiles=useMemo(()=>searchWalkInProfiles(participants,normalizedProfileQuery),[participants,normalizedProfileQuery]);
 const selectedParticipant=participants.find(p=>p.id===participantId);
 const visibleProfiles=normalizedProfileQuery&&!selectedParticipant?matchingProfiles.slice(0,30):[];
 const selectParticipant=(id:string,createdFromDraft=false)=>{
  if(initialParticipantId&&id!==initialParticipantId)return;
  if((creatingProfile||creatingCar||saving)&&!createdFromDraft)return;
  const consents=walkInConsentAfterSelection({privacyConsent,termsAccepted,rulesAccepted,protocolConsent},participantId,id,createdFromDraft);
  setPrivacyConsent(consents.privacyConsent);setTermsAccepted(consents.termsAccepted);setRulesAccepted(consents.rulesAccepted);setProtocolConsent(consents.protocolConsent);
  if(id!==participantId){setParticipantId(id);setClassIds([]);if(!createdFromDraft&&intakeFields&&(!id||!matchingIntakeProfiles(participants,intakeFields).some(p=>p.id===id))){setIntakeFields(null);setNewBrand('');setNewModel('');setNewPlate('')}}
  setShowNewProfile(false);setShowNewCar(false);setError('');setProfileError('');setCarError('');
 };
 const resetIntakeConsents=()=>{setPrivacyConsent(false);setTermsAccepted(false);setRulesAccepted(false);setProtocolConsent(false)};
 const applyIntake=(fields:IntakeFields)=>{
  if(creatingProfile||creatingCar||saving||selectedParticipant)return;
  setIntakeFields(fields);setProfileError('');setCarError('');
  // Every new dictated draft needs its own explicit legal confirmations.
  resetIntakeConsents();
  // Applying a new phrase replaces the previous draft, including unresolved fields.
  setNewLastName(fields.lastName);setNewFirstName(fields.firstName);setNewMiddleName(fields.middleName);
  setNewBrand(fields.brand);setNewModel(fields.model);setNewPlate(fields.plate);
  setNewCountry('RU');
  const matches=matchingIntakeProfiles(participants,fields);
  setProfileQuery([fields.lastName,fields.firstName].filter(Boolean).join(' '));
  setShowNewProfile(!matches.length);
 };
 const correctIntake=(patch:Partial<IntakeFields>)=>{
  if(creatingProfile||creatingCar||saving||selectedParticipant||!showNewProfile)return;
  const next={lastName:newLastName,firstName:newFirstName,middleName:newMiddleName,brand:newBrand,model:newModel,plate:newPlate,...patch};
  if(patch.lastName!==undefined||patch.firstName!==undefined||patch.middleName!==undefined){
   resetIntakeConsents();setNewLastName(next.lastName);setNewFirstName(next.firstName);setNewMiddleName(next.middleName);
   setProfileQuery([next.lastName,next.firstName].filter(Boolean).join(' '));
   setShowNewProfile(!matchingIntakeProfiles(participants,next).length);
  }
  if(patch.brand!==undefined||patch.model!==undefined){setNewBrand(next.brand);setNewModel(next.model);setRulesAccepted(false)}
  if(patch.plate!==undefined){setNewCountry('RU');setNewPlate(next.plate)}
  setIntakeFields(next);setProfileError('');setCarError('');
 };
 const intakeMatches=intakeFields?matchingIntakeProfiles(participants,intakeFields):[];
 const selectedIntake=Boolean(selectedParticipant&&intakeMatches.some(p=>p.id===selectedParticipant.id));
 const matchingIntakeCars=selectedIntake&&intakeFields?.plate?cars.filter(c=>(c.registrationCountry??'RU')==='RU'&&isValidPlate('RU',c.registrationNumber??'')&&formatPlateInput('RU',c.registrationNumber)===intakeFields.plate):[];
 const createNewProfile=async()=>{

  if(creatingProfile||mutationGuard.current)return;
  if(!legalReady||!privacyConsent||!termsAccepted){setProfileError('Перед созданием профиля подтвердите согласия участника и проверьте юридические документы ниже');return}
  if(!newLastName.trim()||!newFirstName.trim()||!newBrand.trim()||!newModel.trim()||!newPlate.trim()){setProfileError('Введите фамилию, имя, марку, модель и госномер автомобиля');return}
  if(!carSelectionValid){setProfileError('Выберите марку и модель из справочника автомобилей');return}
  if(!isValidPlate(newCountry,newPlate)){setProfileError('Проверьте формат и регион государственного номера');return}
  mutationGuard.current=true;setCreatingProfile(true);setProfileError('');
  try{
   const created=await apiPost<{participantId:string;carId:string}>('/registrations/on-site/profile',{
    lastName:newLastName.trim(),firstName:newFirstName.trim(),middleName:newMiddleName.trim(),
    brand:newBrand.trim(),model:newModel.trim(),registrationCountry:newCountry,registrationNumber:newPlate.trim(),
    privacyConsent,termsAccepted,
   });
   const participant={id:created.participantId,lastName:newLastName.trim(),firstName:newFirstName.trim(),middleName:newMiddleName.trim()};
   pendingCreatedCarId.current=created.carId;
   pendingCreatedCar.current={id:created.carId,brand:newBrand.trim(),model:newModel.trim(),registrationNumber:newPlate.trim(),configurations:[],advance:legalReady&&privacyConsent&&termsAccepted&&rulesAccepted&&protocolConsent};
   setParticipants(items=>[...items,participant]);setProfileQuery([participant.lastName,participant.firstName].join(' '));
   selectParticipant(created.participantId,true);
  }catch(e){setProfileError(e instanceof Error?e.message:'Не удалось создать профиль на въезде')}
  finally{mutationGuard.current=false;setCreatingProfile(false)}
 };
 const createNewCar=async()=>{

  if(additional||creatingCar||!participantId||mutationGuard.current)return;
  if(!legalReady||!privacyConsent||!termsAccepted){setCarError('Подтвердите согласия участника перед добавлением автомобиля');return}
  if(!newBrand.trim()||!newModel.trim()||!newPlate.trim()){setCarError('Введите марку, модель и госномер');return}
  if(!carSelectionValid){setCarError('Выберите марку и модель из справочника автомобилей');return}
  if(!isValidPlate(newCountry,newPlate)){setCarError('Проверьте формат и регион государственного номера');return}
  mutationGuard.current=true;setCreatingCar(true);setCarError('');
  try{
   const created=await apiPost<{participantId:string;carId:string}>('/registrations/on-site/car',{
    participantId,brand:newBrand.trim(),model:newModel.trim(),
    registrationCountry:newCountry,registrationNumber:newPlate.trim(),privacyConsent,termsAccepted,
   });
   // Persisted successfully: show the car immediately even if the follow-up
   // lookup is temporarily unavailable. Never suggest creating it again.
   const createdCar={id:created.carId,brand:newBrand.trim(),model:newModel.trim(),registrationNumber:newPlate.trim(),configurations:[]};
   setCars(items=>[...items.filter((item:any)=>item.id!==created.carId),createdCar]);
   setCarId(created.carId);setShowNewCar(false);
   try{
    const data=await apiGet<any>('/participants/'+encodeURIComponent(participantId)+'/cars');
    const items=listData(data);if(items.some((item:any)=>item.id===created.carId))setCars(items);
   }catch{setError('Автомобиль сохранён. Повторный запрос списка недоступен — продолжайте регистрацию с выбранной машиной.')}

  }catch(e){setCarError(e instanceof Error?e.message:'Не удалось добавить автомобиль')}
  finally{mutationGuard.current=false;setCreatingCar(false)}
 };
 const selectedCar=cars.find(c=>c.id===carId);
 const configurations=walkInConfigurationOptions(selectedCar?.configurations??[]);
 useEffect(()=>{
  if(!participantId){setCars([]);setCarId('');setConfigurationVersionId('');return}
  let cancelled=false;
  const created=pendingCreatedCarId.current&&pendingCreatedCar.current?.id===pendingCreatedCarId.current?pendingCreatedCar.current:null;
  pendingCreatedCarId.current='';pendingCreatedCar.current=null;
  // The successful creation response already confirms the car ID. A slow,
  // failed or stale lookup cannot discard it or require another creation.
  setCars(created?[created]:[]);setCarId(created?.id??'');setConfigurationVersionId('');
  if(created?.advance)setWalkInStep(1);
  apiGet<any>('/participants/'+encodeURIComponent(participantId)+'/cars').then(r=>{
   if(cancelled)return;
   const items=listData(r).filter((car:any)=>!additional||additional.carIds.includes(car.id));
   if(additional&&!items.length)setCarError('Доступного автомобиля больше нет. Вернитесь к приёму и обновите список.');
   setCars(created&&!items.some((car:any)=>car.id===created.id)?[...items,created]:items);
  }).catch(e=>{
   if(cancelled)return;

   if(created){setError('Профиль и автомобиль сохранены. Список автомобилей временно недоступен — можно продолжить регистрацию.')}
   else setError(e instanceof Error?e.message:'Не удалось загрузить автомобили участника');
  });
  return()=>{cancelled=true};
 },[participantId,additional]);
 useEffect(()=>{const options=walkInConfigurationOptions(selectedCar?.configurations??[]);setConfigurationVersionId(current=>retainWalkInConfiguration(options,current))},[selectedCar]);



 const classGroups=Object.values(stageClasses.filter((x:any)=>x.isActive!==false).reduce((acc:Record<string,{name:string;items:any[]}>,item:any)=>{const name=item.class?.direction?.name||'Без направления';if(!acc[name])acc[name]={name,items:[]};acc[name].items.push(item);return acc},{}));
 const readinessByClass=new Map(stageClasses.map(option=>[String(option.classId??option.class?.id),walkInEquipmentReadiness(selectedCar?.configurations??[],configurationVersionId,option.registrationEquipmentZone)]));
 const missingEquipment=classIds.filter(id=>readinessByClass.get(id)?.state==='missing');
 const deferredEquipmentClassIds=missingEquipment.filter(id=>deferredEquipment.includes(id));
 const equipmentConflict=missingEquipment.length!==deferredEquipmentClassIds.length;
 const toggleClass=(id:string)=>{const next=chooseWalkInClass(classIds,id,stageClasses);if(!next.includes(id)&&!classIds.includes(id)){setError('На основном номере не более 5 классов; для BassRace выделяются новые номера.');return}setError('');setClassIds(next);setDeferredEquipment(previous=>previous.filter(value=>next.includes(value)))};
 const walkInReady=walkInStepProgress({participantId,carId,classIds,equipmentConflict,primaryClassCount:primaryNumberClassCount(classIds,stageClasses),legalReady,privacyConsent,termsAccepted,rulesAccepted,protocolConsent});
 const walkInSteps=['Участник и автомобиль','Классы','Подтверждение регистрации'] as const;
 const goWalkInStep=(value:0|1|2)=>{setWalkInStep(value);setError('')};
 const nextWalkInStep=()=>goWalkInStep(walkInNextStep(walkInStep,walkInReady));
 const reconcileRegistration=async()=>{
  const scope=pendingRegistration.current;if(!scope)return;
  try{
   const response=await apiGet('/registrations?stageId='+encodeURIComponent(scope.stageId)+'&status=ACTIVE');
   const check=matchSavedOnSiteRegistration(recoveryRows(response),scope,actorId);
   if(check.state==='unknown')throw new Error('Сервер не вернул список этапа');
   pendingRegistration.current=null;
   if(check.state==='confirmed'){
    setCreatedRegistrationId(check.registration!.id);
    setError(scope.feeQuoteDigest&&check.registration?.entryFee?.quoteDigest!==scope.feeQuoteDigest?'Регистрация найдена и сохранена. Проверьте стоимость по актуальному начислению на инспекции; повторная отправка не нужна.':'Сервер подтвердил вашу регистрацию, состав классов и номер. Повторная отправка не нужна.');
   }else if(check.state==='different'){
    if(check.registration?.id)setCreatedRegistrationId(check.registration.id);
    setError('На этот автомобиль уже есть другая активная регистрация. Откройте её и сверьте участника и классы. Ничего не изменено.');
   }else setError((scope.message?scope.message+'. ':'')+'Список обновлён: активная регистрация не найдена. Проверьте данные и повторите сохранение вручную.');
  }catch{setError((scope.message?scope.message+'. ':'')+'Не удалось сверить регистрацию с сервером. При следующем нажатии USD проверит список, а не отправит повторную запись.')}
 };
 const submit=async()=>{
  if(mutationGuard.current||saving||creatingProfile||creatingCar)return;
  if(createdRegistrationId){
   mutationGuard.current=true;setSaving(true);setError('');
   try{await onSaved(createdRegistrationId)}catch{setError('Регистрация уже сохранена. Не создавайте её повторно — попробуйте открыть сохранённую запись ещё раз.')}finally{mutationGuard.current=false;setSaving(false)}
   return;
  }
  if(pendingRegistration.current){
   mutationGuard.current=true;setSaving(true);try{await reconcileRegistration()}finally{mutationGuard.current=false;setSaving(false)}
   return;
  }
  if(!canSubmitWalkIn(walkInStep,walkInReady))return;
  if(additional&&(!additional.carIds.includes(carId)||!selectedCar||participantId!==additional.identity.id)){setError('Автомобиль больше недоступен. Вернитесь к приёму и обновите список.');return}
  if(!participantId||!carId||!classIds.length){setError('Выберите участника, автомобиль и классы');return}
  if(classIds.length>MAX_REGISTRATION_CLASSES||primaryNumberClassCount(classIds,stageClasses)>MAX_PRIMARY_NUMBER_CLASSES){setError('На основном номере не более 5 классов. В BassRace дополнительные классы получают новые номера.');return}
  if(!legalReady){setError('Регистрация временно недоступна: юридические документы не утверждены организатором');return}
  if(!rulesAccepted||!privacyConsent||!termsAccepted||!protocolConsent){setError('Подтвердите все обязательные согласия участника');return}
  if(entryFee.fields===null){setError('Подтвердите актуальную стоимость участия перед регистрацией');return}
  mutationGuard.current=true;pendingRegistration.current={stageId,participantId,carId,classIds:[...classIds],configurationVersionId:configurationVersionId||undefined,deferredEquipmentClassIds,...entryFee.fields};setSaving(true);setError('');
  try{
   const created=await apiPost<{id:string}>('/registrations',{stageId,participantId,carId,...(configurationVersionId?{configurationVersionId}:{}),...(deferredEquipmentClassIds.length?{deferredEquipmentClassIds}:{}),classIds,source:'ON_SITE',rulesAccepted,privacyConsent,termsAccepted,protocolConsent,...entryFee.fields});
   if(!created?.id)throw new Error('Сервер не подтвердил идентификатор регистрации. Проверьте список перед повторной отправкой.');
   pendingRegistration.current=null;setCreatedRegistrationId(created.id);
   try{await onSaved(created.id)}catch{setError('Регистрация создана и сохранена. Открытие карточки временно недоступно — повторная отправка не требуется.')}
  }catch(e){
   const message=onsiteQuoteConflictMessage(e)||(e instanceof Error?e.message:'Не удалось подтвердить запись');
   if((e as {status?:number}|null)?.status===409)entryFee.retry();
   if(!needsWriteReadback(e)){pendingRegistration.current=null;setError(message)}
   else {if(pendingRegistration.current)pendingRegistration.current.message=message;await reconcileRegistration()}
  }
  finally{mutationGuard.current=false;setSaving(false)}
 };

 const consentPanel=<>{!legalReady&&<div className="form-error"><AlertTriangle size={16}/>Юридические документы не утверждены. Регистрация на месте временно недоступна.</div>}{legalReady&&<div className="consent-stack"><strong>Подтверждение участника</strong><label className="consent-option"><input type="checkbox" checked={privacyConsent} disabled={creatingProfile||creatingCar||saving} onChange={e=>setPrivacyConsent(e.target.checked)} required/><span>Подтверждаю, что участник дал согласие на обработку персональных данных и ознакомлен с <a href="/privacy" target="_blank" rel="noreferrer">политикой</a> и <a href="/consent" target="_blank" rel="noreferrer">текстом согласия</a>.</span></label><label className="consent-option"><input type="checkbox" checked={termsAccepted} disabled={creatingProfile||creatingCar||saving} onChange={e=>setTermsAccepted(e.target.checked)} required/><span>Подтверждаю, что участник принял <a href="/terms" target="_blank" rel="noreferrer">пользовательское соглашение</a>.</span></label><label className="consent-option"><input type="checkbox" checked={rulesAccepted} disabled={creatingProfile||creatingCar||saving} onChange={e=>setRulesAccepted(e.target.checked)} required/><span>Подтверждаю, что участник ознакомлен с <a href="/rules" target="_blank" rel="noreferrer">регламентом USD</a> и правилами выбранных классов.</span></label><label className="consent-option"><input type="checkbox" checked={protocolConsent} disabled={creatingProfile||creatingCar||saving} onChange={e=>setProtocolConsent(e.target.checked)} required/><span>Подтверждаю, что участник ознакомился с <a href="/documents/officialProtocolConsent" target="_blank" rel="noopener noreferrer">отдельным документом о публикации протоколов</a> и разрешил публикацию своих ФИО, класса, места и официального результата в протоколах USD. Это не является согласием на фото или рекламу. Согласие получено от участника либо его законного представителя; если документ оформлен на бумаге, подписанный оригинал передан организатору для хранения. При несовершеннолетии необходимо проверить полномочия представителя.</span></label><small className="muted">Версия юридических документов: {legalVersion}</small></div>}</>;

 return <section className="panel resource-editor-page"><div className="resource-editor-heading"><div><span className="eyebrow">ВЪЕЗДНАЯ ИНСПЕКЦИЯ · РЕГИСТРАЦИЯ</span><h2>{additional?'Регистрация другого автомобиля':'Регистрация участника на этап'}</h2><p>{additional?'Выберите автомобиль участника для этого этапа.':'Найдите участника или создайте профиль прямо на въезде. Конфигурацию оборудования можно дополнить позже.'}</p></div><button type="button" className="secondary-button" disabled={saving||creatingProfile||creatingCar} onClick={()=>{if(dirty)setLeaveConfirm(true);else onClose()}}><ChevronLeft size={16}/>Назад к инспекциям</button></div>
  {leaveConfirm&&<div className="walk-in-leave-confirm" role="group" aria-label="Выход из регистрации"><strong>Выйти из незавершённой регистрации?</strong><p>Несохранённые поля будут потеряны. Уже созданный профиль и автомобиль останутся в базе.</p><div><button type="button" className="primary-button compact" onClick={()=>setLeaveConfirm(false)}>Продолжить регистрацию</button><button type="button" className="secondary-button compact" onClick={onClose}>Выйти</button></div></div>}
  {loading?<LoadingPage small/>:initialParticipantId&&!selectedParticipant?<p className="form-error" role="alert">Найденный профиль недоступен для регистрации. Вернитесь к приёму и проверьте USD ID.</p>:<div className="form modal-form walk-in-journey">
   <nav className="form-wizard-nav" aria-label="Шаги регистрации на месте">{walkInSteps.map((name,index)=><button key={name} type="button" className={walkInStep===index?'is-active':''} aria-label={`Шаг ${index+1}: ${name}. ${index<2?(walkInReady[index]?'Заполнено':'Требует заполнения'):(walkInReady[2]?'Готово':'Проверьте согласия')}`} aria-current={walkInStep===index?'step':undefined} disabled={saving||creatingProfile||creatingCar||(index>0&&!walkInReady.slice(0,index).every(Boolean))} onClick={()=>goWalkInStep(index as 0|1|2)}><span>{index+1}</span><strong className="form-wizard-step-full">{name}</strong><strong className="form-wizard-step-short" aria-hidden="true">{['Участник','Классы','Проверка'][index]}</strong><small>{index<2?(walkInReady[index]?'Заполнено':'Требует заполнения'):(walkInReady[2]?'Готово':'Проверьте согласия')}</small></button>)}</nav>
   <div className="form-wizard-progress" role="status" aria-live="polite">Шаг {walkInStep+1} из 3 · {walkInSteps[walkInStep]}</div>
   <h3 className="form-wizard-title" tabIndex={-1} ref={walkInTitleRef}>{walkInSteps[walkInStep]}</h3>

   {directoryError&&<div className="form-error" role="alert">Справочник автомобилей недоступен: {directoryError}. Проверьте соединение и обновите страницу.</div>}
   <div id="walk-in-identity" className="form-wizard-panel" hidden={walkInStep!==0}>
   {walkInStep===0&&!selectedParticipant&&<QuickIntake catalog={{makes,modelsFor,brandAliasesFor,modelAliasesFor}} disabled={creatingProfile||creatingCar||saving} onApply={applyIntake} onCorrect={correctIntake} draft={showNewProfile?{lastName:newLastName,firstName:newFirstName,middleName:newMiddleName,brand:newBrand,model:newModel,plate:newPlate}:undefined}/>}
   {additional?<div className="registration-profile-selected" role="status"><Check size={18}/><span>Участник: <strong>{[additional.identity.lastName,additional.identity.firstName,additional.identity.middleName].filter(Boolean).join(' ')}</strong></span></div>:<section className="registration-profile-picker" aria-labelledby="registration-profile-title">
    <div className="registration-profile-picker-heading"><div><h3 id="registration-profile-title">Найти участника</h3><p>Проверьте совпадения перед созданием профиля.</p></div><span>{participants.length} в базе</span></div>
    {!selectedParticipant&&intakeMatches.length>0&&<p className="quick-intake-match" role="status">Найдено совпадений по фамилии и имени: {intakeMatches.length}. Проверьте профиль и выберите нужного участника. Новый профиль автоматически не создаётся.</p>}
    <label className="registration-profile-search">Поиск по ФИО, команде или телефону<input type="search" autoComplete="off" value={profileQuery} onChange={e=>{setProfileQuery(e.target.value);setIntakeFields(null)}} placeholder="Начните вводить фамилию или имя…"/></label>
    {selectedParticipant&&<div className="registration-profile-selected" role="status"><Check size={18}/><span>Выбран: <strong>{[selectedParticipant.lastName,selectedParticipant.firstName,selectedParticipant.middleName].filter(Boolean).join(' ')}</strong></span>{!initialParticipantId&&<button type="button" className="secondary-button compact" disabled={creatingProfile||creatingCar||saving} onClick={()=>selectParticipant('')}>Изменить</button>}</div>}
    <div className="registration-profile-results" role="group" aria-label="Найденные профили">
     {visibleProfiles.map(p=><button type="button" key={p.id} className={'registration-profile-choice'+(participantId===p.id?' is-selected':'')} aria-pressed={participantId===p.id} disabled={creatingProfile||creatingCar||saving} onClick={()=>selectParticipant(p.id)}><span className="registration-profile-avatar" aria-hidden="true">{String(p.lastName||p.firstName||'У').slice(0,1).toLocaleUpperCase('ru')}</span><span className="registration-profile-identity"><strong>{[p.lastName,p.firstName,p.middleName].filter(Boolean).join(' ')||'Участник USD'}</strong><small>{[p.city,p.team].filter(Boolean).join(' · ')||'Профиль участника'}</small></span><span className="registration-profile-choice-status">{participantId===p.id?'Выбран':'Выбрать'}</span></button>)}
     {!normalizedProfileQuery&&<p className="registration-profile-empty">Введите ФИО, команду или телефон, чтобы найти участника.</p>}
     {normalizedProfileQuery&&!matchingProfiles.length&&<p className="registration-profile-empty">Совпадений нет. Проверьте ФИО или создайте нового участника здесь.</p>}
    </div>
    {!selectedParticipant&&<div className="event-ops-newcomer"><p>Участника нет в базе? Создайте профиль и автомобиль, не покидая регистрацию.</p><button type="button" className="secondary-button compact" disabled={creatingProfile||creatingCar||saving} onClick={()=>{setShowNewProfile(v=>!v);setProfileError('')}} aria-expanded={showNewProfile}><Plus size={16}/>{showNewProfile?'Скрыть форму новичка':'Новый участник на въезде'}</button></div>}
    {showNewProfile&&!selectedParticipant&&<section className="event-ops-newcomer-form" aria-label="Создание нового участника на въезде">
     <div className="event-ops-newcomer-fields">
      <label>Фамилия<input autoComplete="family-name" value={newLastName} onChange={e=>{setNewLastName(e.target.value);resetIntakeConsents()}} maxLength={120} required/></label>
      <label>Имя<input list="usd-walk-in-first-names" autoComplete="given-name" value={newFirstName} onChange={e=>{setNewFirstName(e.target.value);resetIntakeConsents()}} maxLength={120} required/></label>
      <label>Отчество (необязательно)<input list="usd-walk-in-patronymics" value={newMiddleName} onChange={e=>{setNewMiddleName(e.target.value);resetIntakeConsents()}} maxLength={120}/></label>
      <label>Марка автомобиля<SearchableSelect value={newBrand} options={brandOptions} onChange={(value:string)=>{setNewBrand(value);setNewModel('')}} placeholder={directoryLoaded?'Начните вводить марку…':'Загружаем справочник…'} ariaLabel="Марка автомобиля" required/></label>
      <label>Модель автомобиля<SearchableSelect value={newModel} options={modelOptions} onChange={(value:string)=>setNewModel(value)} placeholder={newBrand?'Начните вводить модель…':'Сначала выберите марку'} ariaLabel="Модель автомобиля" required/></label>
      <label>Страна регистрации<select value={newCountry} onChange={e=>{setNewCountry(e.target.value);setNewPlate('')}}><option value="RU">Россия</option><option value="BY">Беларусь</option><option value="KZ">Казахстан</option><option value="UA">Украина</option><option value="GE">Грузия</option><option value="OTHER" disabled>Другие страны — добавьте авто через профиль</option></select></label>
      <label>Госномер<input value={newPlate} onChange={e=>setNewPlate(formatPlateInput(newCountry,e.target.value))} placeholder="А001УР01" maxLength={newCountry==='RU'?9:16} autoCapitalize="characters" inputMode="text" required/></label>
     </div>
     <datalist id="usd-walk-in-first-names">{['Александр','Алексей','Анатолий','Андрей','Антон','Артём','Борис','Вадим','Валерий','Василий','Виктор','Виталий','Владимир','Владислав','Вячеслав','Георгий','Григорий','Даниил','Денис','Дмитрий','Евгений','Егор','Иван','Игорь','Илья','Кирилл','Константин','Максим','Михаил','Никита','Николай','Олег','Павел','Пётр','Роман','Руслан','Сергей','Станислав','Тимофей','Фёдор','Юрий','Ярослав','Анна','Анастасия','Валерия','Виктория','Дарья','Екатерина','Елена','Ирина','Кристина','Марина','Мария','Наталья','Ольга','Светлана','Татьяна','Юлия'].map(name=><option key={name} value={name}/>)}</datalist>
     <datalist id="usd-walk-in-patronymics">{['Александрович','Александровна','Алексеевич','Алексеевна','Андреевич','Андреевна','Викторович','Викторовна','Владимирович','Владимировна','Дмитриевич','Дмитриевна','Евгеньевич','Евгеньевна','Иванович','Ивановна','Игоревич','Игоревна','Михайлович','Михайловна','Николаевич','Николаевна','Олегович','Олеговна','Павлович','Павловна','Петрович','Петровна','Сергеевич','Сергеевна','Юрьевич','Юрьевна'].map(name=><option key={name} value={name}/>)}</datalist>
     <p className="field-help">Проверьте данные и получите согласия участника. После сохранения выберите классы.</p>
     {consentPanel}
     <button type="button" className="primary-button" disabled={creatingProfile||!legalReady||!privacyConsent||!termsAccepted||!newLastName.trim()||!newFirstName.trim()||!carSelectionValid||!newPlate.trim()} onClick={()=>void createNewProfile()}>{creatingProfile?'Сохраняем профиль…':'Создать профиль и автомобиль'}</button>
     <ActionError message={profileError}/>
    </section>}
   </section>}
   {additional&&<ActionError message={carError}/>}
   {selectedParticipant&&<label>Автомобиль<SearchableSelect value={carId} options={cars.map(c=>({id:c.id,label:[c.brand,c.model,c.registrationNumber].filter(Boolean).join(' · ')}))} onChange={(v:string)=>{if(!additional||additional.carIds.includes(v))setCarId(v)}} required/></label>}
   {selectedIntake&&intakeFields?.plate&&matchingIntakeCars.length>0&&<div className="quick-intake-car-suggestion"><span>Автомобиль с продиктованным номером:</span>{matchingIntakeCars.map(c=><button type="button" className="secondary-button compact" key={c.id} onClick={()=>{setCarId(c.id);setShowNewCar(false)}}>{[c.brand,c.model,c.registrationNumber].filter(Boolean).join(' · ')}</button>)}</div>}
   {!additional&&selectedParticipant&&<div className="event-ops-newcomer"><p>Автомобиля нет в списке? Можно добавить новую машину существующему участнику, не создавая второй профиль.</p><button type="button" className="secondary-button compact" onClick={()=>{setShowNewCar(v=>!v);setCarError('')}} aria-expanded={showNewCar}><Plus size={16}/>{showNewCar?'Скрыть добавление автомобиля':'Добавить автомобиль на въезде'}</button></div>}
   {!additional&&showNewCar&&selectedParticipant&&<section className="event-ops-newcomer-form" aria-label="Новый автомобиль существующего участника"><div className="event-ops-newcomer-fields">
    <label>Марка<SearchableSelect value={newBrand} options={brandOptions} onChange={(value:string)=>{setNewBrand(value);setNewModel('')}} placeholder={directoryLoaded?'Начните вводить марку…':'Загружаем справочник…'} ariaLabel="Марка автомобиля" required/></label>
    <label>Модель<SearchableSelect value={newModel} options={modelOptions} onChange={(value:string)=>setNewModel(value)} placeholder={newBrand?'Начните вводить модель…':'Сначала выберите марку'} ariaLabel="Модель автомобиля" required/></label>
    <label>Страна<select value={newCountry} onChange={e=>{setNewCountry(e.target.value);setNewPlate('')}}><option value="RU">Россия</option><option value="BY">Беларусь</option><option value="KZ">Казахстан</option><option value="UA">Украина</option><option value="GE">Грузия</option></select></label>
    <label>Госномер<input value={newPlate} onChange={e=>setNewPlate(formatPlateInput(newCountry,e.target.value))} placeholder="А001УР01" maxLength={newCountry==='RU'?9:16} autoCapitalize="characters" inputMode="text" required/></label>
   </div><p className="field-help">Убедитесь, что выбрали правильный исторический или существующий профиль. Согласия участника подтверждаются ниже.</p><button type="button" className="primary-button" disabled={creatingCar||!legalReady||!privacyConsent||!termsAccepted||!carSelectionValid||!newPlate.trim()} onClick={()=>void createNewCar()}>{creatingCar?'Сохраняем автомобиль…':'Добавить автомобиль и продолжить'}</button><ActionError message={carError}/></section>}
   {carId&&configurations.length>0&&<label>Конфигурация оборудования (можно заполнить позже)<select value={configurationVersionId} onChange={e=>setConfigurationVersionId(e.target.value)} disabled={!carId}><option value="">Пока не заполнена — создать черновик на этапе</option>{configurations.map((cfg:any)=><option key={cfg.id} value={cfg.id}>{cfg.label}</option>)}</select></label>}
   {!configurationVersionId&&carId&&<div className="notice" role="status"><Info size={16}/><span>Участник получит номер и попадёт на инспекцию. Точные характеристики аудиосистемы пока не подтверждены, их нужно заполнить позже.</span></div>}
   {(!showNewProfile||selectedParticipant)&&consentPanel}

   </div>
   <div id="walk-in-classes" className="form-wizard-panel" hidden={walkInStep!==1}>
   <div className="walk-in-identity-summary"><strong>{selectedParticipant?[selectedParticipant.lastName,selectedParticipant.firstName,selectedParticipant.middleName].filter(Boolean).join(' '):'Участник'}</strong><span>{selectedCar?[selectedCar.brand,selectedCar.model,selectedCar.registrationNumber].filter(Boolean).join(' · '):''}</span><small>Номер назначится автоматически при сохранении.</small></div>
   {configurationVersionId&&<div className="field-help"><strong>{configurations.find(option=>option.id===configurationVersionId)?.label}</strong> · <button type="button" className="secondary-button compact" onClick={()=>goWalkInStep(0)}>Изменить конфигурацию</button></div>}
   {equipmentConflict&&<p role="alert" className="form-error">Для выбранного направления не заполнено оборудование. Выберите другую версию или явно отметьте, что участник заполнит оборудование позже.</p>}
   <div className="config-section"><div className="config-section-head"><div className="config-section-title"><div><strong>Классы этапа</strong><small>Один класс в каждом направлении; в BassRace можно выбрать несколько</small></div></div></div><p className="field-help" role="status">Всего классов: {classIds.length}. На основном номере: {primaryNumberClassCount(classIds,stageClasses)} из {MAX_PRIMARY_NUMBER_CLASSES}. BassRace можно выбрать во всех доступных классах — для дополнительных выдаются отдельные номера.</p><div className="stage-class-modal-list">{classGroups.map((group:any)=><section key={group.name} className="registration-admin-class-group"><strong>{group.name}</strong>{group.items.map((x:any)=>{const id=x.classId??x.class?.id;const checked=classIds.includes(id);const readiness=readinessByClass.get(id);const disabled=!checked&&!chooseWalkInClass(classIds,id,stageClasses).includes(id);const name=x.class?.name||x.name;return <Fragment key={id}>
     <label className={'checkbox-row walk-in-class-choice'+(checked?' is-selected':'')}><input type="checkbox" checked={checked} disabled={disabled} onChange={()=>toggleClass(id)}/><span><b>{name}</b><small>{[enumLabel(x.class?.unit||x.unit||'DB'),readiness?.label].filter(Boolean).join(' · ')}</small></span></label>
     {checked&&readiness?.state==='missing'&&<label className="checkbox-row walk-in-equipment-deferral"><input type="checkbox" aria-label={'Оборудование для '+name+' заполнить позже'} checked={deferredEquipment.includes(id)} onChange={event=>{const checked=event.currentTarget.checked;setDeferredEquipment(previous=>checked?[...previous,id]:previous.filter(value=>value!==id))}}/><span>Участник заполнит оборудование позже</span></label>}
    </Fragment>})}</section>)}</div></div>

   </div>
   <div id="walk-in-review" className="form-wizard-panel" hidden={walkInStep!==2}>
    <div className="form-wizard-review" aria-label="Проверка регистрации"><h4>Проверьте регистрацию до выдачи номера</h4><dl>
     <div><dt>Участник</dt><dd>{selectedParticipant?[selectedParticipant.lastName,selectedParticipant.firstName,selectedParticipant.middleName].filter(Boolean).join(' '):'Не выбран'}</dd></div>
     <div><dt>Автомобиль</dt><dd>{selectedCar?[selectedCar.brand,selectedCar.model,selectedCar.registrationNumber].filter(Boolean).join(' · '):'Не выбран'}</dd></div>
     <div><dt>Конфигурация</dt><dd>{configurationVersionId?(configurations.find(option=>option.id===configurationVersionId)?.label??'Выбрана версия'):'Участник укажет в личном кабинете'}</dd></div>
     <div><dt>Классов</dt><dd>{classIds.length}. На основном номере: {primaryNumberClassCount(classIds,stageClasses)} из {MAX_PRIMARY_NUMBER_CLASSES}.</dd></div>
    </dl><div className="form-wizard-class-summary">{classGroups.map(group=><section key={group.name}><strong>{group.name}</strong><ul>{group.items.filter(item=>classIds.includes(item.classId??item.class?.id)).map(item=><li key={item.classId??item.class?.id}>{item.class?.name??item.name}{deferredEquipmentClassIds.includes(item.classId??item.class?.id)&&' · оборудование заполнит позже'}</li>)}</ul></section>).filter(Boolean)}</div>
    <p role="status">{walkInReady[2]?'Все обязательные согласия подтверждены. После сохранения участник получит регистрационный номер.':'Не подтверждены все обязательные согласия. Вернитесь к первому шагу.'}</p></div>
   </div>
   {walkInStep>0&&!createdRegistrationId&&!pendingRegistration.current&&<OnSiteEntryFeeQuote fee={entryFee} disabled={saving}/>}
   <div className="form-wizard-actions">
    <ActionError message={error}/>
    {walkInStep>0&&<button type="button" className="secondary-button" disabled={saving} onClick={()=>goWalkInStep((walkInStep-1) as 0|1)}>Назад</button>}
    {walkInStep===1&&<button type="button" className="primary-button walk-in-fast-save" disabled={saving||loading||(!createdRegistrationId&&!pendingRegistration.current&&(!canSubmitWalkIn(walkInStep,walkInReady)||entryFee.fields===null))} onClick={()=>void submit()}>{saving?'Обрабатываем…':createdRegistrationId?'Открыть сохранённую регистрацию':pendingRegistration.current?'Проверить регистрацию':'Зарегистрировать и к инспекции'}</button>}
    {walkInStep<2?<button type="button" className={walkInStep===1?'secondary-button':'primary-button'} disabled={!walkInReady[walkInStep]||saving||creatingProfile||creatingCar} onClick={nextWalkInStep}><ChevronRight size={16}/>Продолжить</button>:<button type="button" className="primary-button save-button" disabled={saving||loading||(!createdRegistrationId&&!pendingRegistration.current&&(!walkInReady.every(Boolean)||entryFee.fields===null))} onClick={()=>void submit()}>{saving?<><Loader2 className="spin" size={16}/>Обрабатываем…</>:createdRegistrationId?'Открыть сохранённую регистрацию':pendingRegistration.current?'Проверить регистрацию':<><Check size={16}/>Подтвердить и зарегистрировать</>}</button>}
   </div>
  </div>}
 </section>
}

export default InspectionsPage;
