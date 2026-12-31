import {measurementCapability} from './measurement-authority-model.ts';
import {normalizeSticker,type JudgeScope} from '../regional-inspection/inspection-recipient-model.ts';
export const measurementBase='/competition-contexts/regional-staff/judge/measurement-candidates';
export const measurementCapabilityPath='/competition-contexts/regional-staff/judge/measurement-capture-capability';
export type MeasurementUnit='DB'|'MPS';
export type MeasurementReceipt={status:'PENDING_MEASUREMENT';operationId:string;registrationId:string;registrationClassId:string;stageId:string;value:string;unit:MeasurementUnit;createdAt:string;receiptDigest:string;replayed:boolean};
export type MeasurementClass={registrationClassId:string;classId:string;className:string;unit:MeasurementUnit;canCapture:boolean;blockedReason:'REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED'|'REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED'|null;measurement:MeasurementReceipt|null};
export type MeasurementTarget={stageId:string;registrationId:string;matchedNumber:number;classes:MeasurementClass[]};
export type MeasurementCaptureInput={operationId:string;registrationId:string;registrationClassId:string;value:string;confirmed:true};
export type MeasurementOperation={status:'NOT_FOUND'}|{status:'COMMITTED';measurement:MeasurementReceipt};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const label=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const guards=['resultWriteAuthorized','recordWriteAuthorized','rankingAuthorized','publicationAuthorized','globalAuthority','externalNotificationDelivered'] as const;
const fixedKeys=['capability','pendingMeasurementOnly',...guards] as const;
const safe=(v:Record<string,unknown>)=>v.capability===measurementCapability&&v.pendingMeasurementOnly===true&&guards.every(k=>v[k]===false);
const unit=(v:unknown):v is MeasurementUnit=>v==='DB'||v==='MPS';
export function parseMeasurementCapability(raw:unknown,scope:JudgeScope){return object(raw)&&exact(raw,[...fixedKeys,'countryCode','seriesCode','stageId','role','measurementCaptureCapability','requiresExactTarget'])&&safe(raw)&&raw.role==='JUDGE'&&raw.measurementCaptureCapability===true&&raw.requiresExactTarget===true&&raw.countryCode===scope.countryCode&&raw.seriesCode===scope.seriesCode&&raw.stageId===scope.stageId&&id(scope.stageId)&&scope.countryCode!=='RU'&&scope.seriesCode!=='RU'&&scope.seriesCode!=='INT';}
export function measurementStickerPath(number:number){return normalizeSticker(String(number))===number?measurementBase+'/number/'+number:null;}
export function canonicalMeasurementValue(raw:unknown){if(typeof raw!=='string')return null;const normalized=raw.trim().replace(',','.');if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(normalized))return null;const [whole,fraction='']=normalized.split('.');return whole+'.'+fraction.padEnd(3,'0');}
function receipt(raw:unknown,scope:JudgeScope,registrationId:string,registrationClassId:string,expectedUnit:MeasurementUnit,replayed:boolean):MeasurementReceipt|null{
 if(!object(raw)||!exact(raw,[...fixedKeys,'status','operationId','registrationId','registrationClassId','stageId','value','unit','createdAt','receiptDigest','replayed'])||!safe(raw)||raw.status!=='PENDING_MEASUREMENT'||!uuid(raw.operationId)||raw.registrationId!==registrationId||raw.registrationClassId!==registrationClassId||raw.stageId!==scope.stageId||!unit(raw.unit)||raw.unit!==expectedUnit||typeof raw.value!=='string'||canonicalMeasurementValue(raw.value)!==raw.value||!timestamp(raw.createdAt)||!digest(raw.receiptDigest)||raw.replayed!==replayed)return null;
 return {status:'PENDING_MEASUREMENT',operationId:raw.operationId,registrationId,registrationClassId,stageId:scope.stageId,value:raw.value,unit:raw.unit,createdAt:raw.createdAt,receiptDigest:raw.receiptDigest,replayed};
}
export function parseMeasurementTarget(raw:unknown,scope:JudgeScope,number:number):MeasurementTarget|null{
 if(!object(raw)||!exact(raw,[...fixedKeys,'stageId','registrationId','matchedNumber','classes','snapshotOnly'])||!safe(raw)||raw.stageId!==scope.stageId||!id(raw.registrationId)||raw.matchedNumber!==number||normalizeSticker(String(number))!==number||raw.snapshotOnly!==true||!Array.isArray(raw.classes)||raw.classes.length>16)return null;
 const registrationId=raw.registrationId, classes:MeasurementClass[]=[];const seen=new Set<string>();
 for(const row of raw.classes){
  if(!object(row)||!exact(row,['registrationClassId','classId','className','unit','canCapture','blockedReason','measurement'])||!id(row.registrationClassId)||seen.has(row.registrationClassId)||!id(row.classId)||!label(row.className)||!unit(row.unit)||typeof row.canCapture!=='boolean'||(row.blockedReason!==null&&row.blockedReason!=='REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED'&&row.blockedReason!=='REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED')||row.canCapture!==(row.blockedReason===null))return null;
  const saved=row.measurement===null?null:receipt(row.measurement,scope,registrationId,row.registrationClassId,row.unit,true);
  if(row.measurement!==null&&(!saved||row.blockedReason!=='REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED'))return null;
  seen.add(row.registrationClassId);classes.push({registrationClassId:row.registrationClassId,classId:row.classId,className:row.className,unit:row.unit,canCapture:row.canCapture,blockedReason:row.blockedReason,measurement:saved});
 }
 return {stageId:scope.stageId,registrationId,matchedNumber:number,classes};
}
export function measurementCaptureBody(target:MeasurementTarget|null,selectedId:string,value:string,operationId:string):MeasurementCaptureInput|null{
 const selected=target?.classes.find(row=>row.registrationClassId===selectedId),canonical=canonicalMeasurementValue(value);
 if(!target||!id(target.registrationId)||!selected?.canCapture||selected.measurement||selected.blockedReason!==null||!uuid(operationId)||canonical===null)return null;
 return {operationId,registrationId:target.registrationId,registrationClassId:selected.registrationClassId,value:canonical,confirmed:true};
}
export function parseMeasurementReceipt(raw:unknown,input:MeasurementCaptureInput,scope:JudgeScope,expectedUnit:MeasurementUnit,replayed:boolean){const result=receipt(raw,scope,input.registrationId,input.registrationClassId,expectedUnit,replayed);return result&&result.operationId===input.operationId&&result.value===input.value?result:null;}
export function parseMeasurementOperation(raw:unknown,input:MeasurementCaptureInput,scope:JudgeScope,expectedUnit:MeasurementUnit):MeasurementOperation|null{
 if(!object(raw)||!safe(raw)||raw.operationId!==input.operationId)return null;
 if(raw.status==='NOT_FOUND'&&exact(raw,[...fixedKeys,'status','operationId']))return {status:'NOT_FOUND'};
 if(raw.status!=='COMMITTED'||!exact(raw,[...fixedKeys,'status','operationId','measurement']))return null;
 const saved=parseMeasurementReceipt(raw.measurement,input,scope,expectedUnit,true);return saved?{status:'COMMITTED',measurement:saved}:null;
}
export const measurementUnitLabel=(unit:MeasurementUnit)=>unit==='DB'?'дБ':'м/с';
export const measurementValueLabel=(value:string)=>value.replace('.',',');
export function measurementTargetError(code:unknown){
 switch(code){
  case 'COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED':return 'Не подтверждена история оформления регистрации. Обратитесь к организатору.';
  case 'COUNTRY_JUDGE_FEE_ASSESSMENT_REQUIRED':return 'Расчёт взноса не подтверждён. Обратитесь к организатору.';
  case 'COUNTRY_JUDGE_FEE_NOT_SETTLED':return 'Факт полной оплаты взноса на месте не подтверждён. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_FEE_STAGE_UNSUPPORTED':return 'Для этого этапа предусмотрены взносы. Черновой замер недоступен.';
  case 'REGIONAL_JUDGE_CONSENT_REQUIRED':return 'Не подтверждены необходимые согласия или документы. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_SANCTION_ACTIVE':return 'Действует ограничение участия. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_MEASUREMENT_INSPECTION_REQUIRED':return 'Не подтверждена успешная инспекция этим судьёй. Черновой замер недоступен.';
  case 'REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED':return 'Состояние класса не позволяет записать черновой замер.';
  default:return 'Условия записи не подтверждены. Проверьте наклейку или обратитесь к организатору.';
 }
}
