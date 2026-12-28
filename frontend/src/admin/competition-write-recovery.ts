/** A read-back confirms a stored state, never issues another write. */
type Row=Record<string,any>;
export type RecoveryState='confirmed'|'different'|'missing'|'unknown';
export type MeasurementAttempt={registrationId:string;registrationClassId:string;value:unknown;notes?:unknown;place?:unknown};
export type InspectionAttempt={status:'PASSED'|'FAILED';notes?:unknown};
export type OnSiteAttempt={stageId:string;participantId:string;carId:string;classIds:string[];configurationVersionId?:string;deferredEquipmentClassIds?:string[]};
const cleanNote=(value:unknown)=>typeof value==='string'?value.trim():'';
function decimal(value:unknown){
 const normalized=String(value??'').trim().replace(',','.');
 return /^\d+(?:\.\d{1,3})?$/.test(normalized)?Number(normalized):NaN;
}

export function needsWriteReadback(error:unknown):boolean{
 const status=(error as {status?:unknown}|null)?.status;
 return typeof status!=='number'||status===0||status===408||status===409||status>=500;
}

export function matchSavedMeasurement(rows:unknown,attempt:MeasurementAttempt,actor:string):RecoveryState{
 if(!Array.isArray(rows)||!actor||!attempt.registrationId||!attempt.registrationClassId)return 'unknown';
 const sameClass=rows.filter(row=>(row?.registrationId??row?.registration?.id)===attempt.registrationId&&
  (row?.registrationClassId??row?.registrationClass?.id)===attempt.registrationClassId);
 if(!sameClass.length)return 'missing';
 const row=sameClass[0];
 const placeExpected=attempt.place!==undefined&&attempt.place!==null&&attempt.place!=='';
 return sameClass.length===1&&row.id&&row.isHistorical!==true&&row.createdByUserId===actor&&
  decimal(row.value)===decimal(attempt.value)&&cleanNote(row.notes)===cleanNote(attempt.notes)&&
  (!placeExpected||Number(row.place)===Number(attempt.place))?'confirmed':'different';
}

export function isMeasurementReceipt(value:unknown,attempt:MeasurementAttempt,actor:string):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value)||typeof (value as Row).id!=='string')return false;
 return matchSavedMeasurement([value],attempt,actor)==='confirmed';
}

export function measurementPostProcessingWarnings(value:unknown):string[]{
 if(!value||typeof value!=='object')return [];
 const receipt=value as {postProcessingPending?:unknown;postProcessingWarnings?:unknown};
 const warnings=Array.isArray(receipt.postProcessingWarnings)?receipt.postProcessingWarnings.filter((warning):warning is string=>typeof warning==='string'&&Boolean(warning.trim())):[];
 return warnings.length?[...new Set(warnings)]:receipt.postProcessingPending===true?['Пересчёт результатов ожидает завершения. Повторно вводить замер не нужно.']:[];
}

export function matchSavedInspection(row:Row|null|undefined,attempt:InspectionAttempt,actor:string):RecoveryState{
 if(!row)return 'missing';
 return actor&&row.id&&(row.checkedByUserId??row.createdByUserId)===actor&&row.status===attempt.status&&
  cleanNote(row.notes)===cleanNote(attempt.notes)?'confirmed':'different';
}

export function matchSavedOnSiteRegistration(rows:unknown,attempt:OnSiteAttempt,actor:string):
 {state:RecoveryState;registration?:Row}{
 if(!Array.isArray(rows)||!actor||!attempt.classIds.length)return {state:'unknown'};
 const matches=rows.filter(row=>row?.stageId===attempt.stageId&&row.carId===attempt.carId&&row.status==='ACTIVE');
 if(!matches.length)return {state:'missing'};
 const row=matches[0];
 const classIds=Array.isArray(row.classes)?row.classes.map((item:Row)=>item.classId).sort():[];
 const expected=[...attempt.classIds].sort();
 const savedDeferral=row.configurationSnapshot?.deferredEquipmentClassIds;
 const deferred=Array.isArray(savedDeferral)?[...savedDeferral].sort():[];
 const intended=attempt.deferredEquipmentClassIds? [...attempt.deferredEquipmentClassIds].sort():null;
 const exactDeferral=intended===null||(deferred.length===intended.length&&deferred.every((id,index)=>id===intended[index]));
 const exact=matches.length===1&&row.id&&row.participantId===attempt.participantId&&row.source==='ON_SITE'&&
  row.consentCapturedByUserId===actor&&(!attempt.configurationVersionId||row.configurationVersionId===attempt.configurationVersionId)&&
  exactDeferral&&classIds.length===expected.length&&classIds.every((id:string,index:number)=>id===expected[index]);
 return exact?{state:'confirmed',registration:row}:{state:'different',registration:matches.length===1?row:undefined};
}

/** An unexpected payload is not an authoritative empty protocol. */
export function recoveryRows(value:unknown):Row[]|null{
 if(Array.isArray(value))return value;
 if(value&&typeof value==='object'){
  const source=value as Row;
  for(const key of ['items','data','results'])if(Array.isArray(source[key]))return source[key];
 }
 return null;
}

/** In the participant's own authenticated list, only the exact submitted setup is a pass. */
export function matchSavedParticipantRegistration(rows:unknown,attempt:OnSiteAttempt):
 {state:RecoveryState;registration?:Row}{
 if(!Array.isArray(rows)||!attempt.participantId||!attempt.configurationVersionId||!attempt.classIds.length)return {state:'unknown'};
 const matches=rows.filter(row=>row?.stageId===attempt.stageId&&row.carId===attempt.carId&&row.status==='ACTIVE');
 if(!matches.length)return {state:'missing'};
 const row=matches[0];
 const classIds=Array.isArray(row.classes)?row.classes.map((item:Row)=>item.classId??item.class?.id).sort():[];
 const expected=[...attempt.classIds].sort();
 const exact=matches.length===1&&row.id&&row.source==='PRE_REGISTRATION'&&row.participantId===attempt.participantId&&
  row.configurationVersionId===attempt.configurationVersionId&&classIds.length===expected.length&&
  classIds.every((id:string,index:number)=>id===expected[index]);
 return exact?{state:'confirmed',registration:row}:{state:'different'};
}

export type BulkInspectionAttempt=InspectionAttempt&{stageId:string;ids:string[]};

/** Compare only the cohort visible at confirmation; late arrivals are not evidence. */
export function summarizeBulkInspectionReadback(value:unknown,attempt:BulkInspectionAttempt,actor:string){
 const rows=recoveryRows(value);
 if(!rows||!actor||!attempt.ids.length)return null;
 const roster=new Map<string,Row[]>();
 for(const row of rows){
  if(row?.stageId!==attempt.stageId||row.status!=='ACTIVE'||typeof row.id!=='string')continue;
  const previous=roster.get(row.id);
  if(previous)previous.push(row);else roster.set(row.id,[row]);
 }
 const counts={confirmed:0,pending:0,different:0,unavailable:0};
 for(const id of new Set(attempt.ids)){
  const matches=roster.get(id);
  if(matches?.length!==1){counts.unavailable++;continue}
  const row=matches[0];
  const result=matchSavedInspection(row.inspection??row.stageInspection,attempt,actor);
  if(result==='missing')counts.pending++;
  else if(result==='confirmed')counts.confirmed++;
  else counts.different++;
 }
 return counts;
}

export type ClassUpdateAttempt={registrationId:string;stageId:string;original:string[];requested:string[]};

export function compareRegistrationClasses(row:Row|null|undefined,attempt:ClassUpdateAttempt){
 if(!row||row.id!==attempt.registrationId||row.stageId!==attempt.stageId||row.status!=='ACTIVE'||
  !Array.isArray(row.classes)||!row.classes.length)return 'unknown';
 const classes=row.classes.map((item:Row)=>item?.classId??item?.class?.id);
 if(classes.some(id=>typeof id!=='string'||!id)||new Set(classes).size!==classes.length)return 'unknown';
 const equal=(ids:string[])=>classes.length===ids.length&&ids.every(id=>classes.includes(id));
 return equal(attempt.requested)?'confirmed':equal(attempt.original)?'unchanged':'different';
}
