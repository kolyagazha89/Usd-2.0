import {judgeInspectionCapability} from './inspection-authority-model.ts';
export const inspectionBase='/competition-contexts/regional-staff/judge/vehicle-inspections';
export const inspectionCapabilityPath='/competition-contexts/regional-staff/judge/inspection-create-capability';
export type JudgeScope={countryCode:string;seriesCode:string;stageId:string};
export type InspectionResult='PASSED'|'FAILED';
type Inspection={id:string;status:InspectionResult;checkedAt:string};
export type InspectionTarget={registrationId:string;stageId:string;canCreate:boolean;blocker:string|null;matchedNumber:number|null;participantNumber:number|null;car:{brand:string;model:string}|null;inspection:Inspection|null};
export type InspectionInput={operationId:string;registrationId:string;status:InspectionResult;notes:string|null};
export type InspectionReceipt={registrationId:string;stageId:string;inspectionId:string;status:InspectionResult;checkedAt:string;replayed:boolean};
export type OperationReceipt={status:'NOT_FOUND'}|{status:'COMMITTED';inspection:InspectionReceipt};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const decision=(v:unknown):v is InspectionResult=>v==='PASSED'||v==='FAILED';
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const label=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=2147483647;
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const guard=['globalAuthority','resultWriteAuthorized'] as const;
const receiptGuard=(v:Record<string,unknown>)=>v.capability===judgeInspectionCapability&&guard.every(k=>v[k]===false);
export function parseInspectionCapability(raw:unknown,scope:JudgeScope){
 return object(raw)&&exact(raw,['capability','role','countryCode','seriesCode','stageId','inspectionCreateCapability','requiresExactTarget',...guard])&&receiptGuard(raw)&&raw.role==='JUDGE'&&raw.inspectionCreateCapability===true&&raw.requiresExactTarget===true&&raw.countryCode===scope.countryCode&&raw.seriesCode===scope.seriesCode&&raw.stageId===scope.stageId&&id(scope.stageId)&&scope.countryCode!=='RU'&&scope.seriesCode!=='RU'&&scope.seriesCode!=='INT';
}
export function normalizeSticker(value:string):number|null{
 if(!/^[1-9]\d{0,6}$/.test(value.trim()))return null;const n=Number(value.trim());return n<=1000000?n:null;
}
export function stickerLookupPath(number:number){return normalizeSticker(String(number))===number?inspectionBase+'/number/'+number:null}
export function parseInspectionTarget(raw:unknown,scope:JudgeScope,number:number,allowCountry=false):InspectionTarget|null{
 if(!object(raw)||!exact(raw,['capability','stageId','registrationId','snapshotOnly',...guard,'canCreate','blocker','matchedNumber','participantNumber','car','inspection'])||!receiptGuard(raw)||raw.snapshotOnly!==true||raw.stageId!==scope.stageId||!id(raw.registrationId)||typeof raw.canCreate!=='boolean'||(raw.blocker!==null&&(typeof raw.blocker!=='string'||!/^REGIONAL_JUDGE_[A-Z_]{1,100}$/.test(raw.blocker)&&!(allowCountry&&['COUNTRY_JUDGE_FEE_ASSESSMENT_REQUIRED','COUNTRY_JUDGE_FEE_NOT_SETTLED','COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED'].includes(raw.blocker))))||raw.canCreate!==(raw.blocker===null))return null;
 const bare=raw.matchedNumber===null&&raw.participantNumber===null&&raw.car===null&&raw.inspection===null;
 if(bare){if(raw.canCreate)return null;return {registrationId:raw.registrationId,stageId:scope.stageId,canCreate:false,blocker:raw.blocker as string,matchedNumber:null,participantNumber:null,car:null,inspection:null}}
 if(raw.matchedNumber!==number||!positive(raw.participantNumber)||!object(raw.car)||!exact(raw.car,['brand','model'])||!label(raw.car.brand)||!label(raw.car.model))return null;
 let inspection:Inspection|null=null;
 if(raw.inspection!==null){
  if(raw.canCreate||!object(raw.inspection)||!exact(raw.inspection,['id','status','checkedAt'])||!id(raw.inspection.id)||!decision(raw.inspection.status)||!timestamp(raw.inspection.checkedAt))return null;
  inspection={id:raw.inspection.id,status:raw.inspection.status,checkedAt:raw.inspection.checkedAt};
 }
 return {registrationId:raw.registrationId,stageId:scope.stageId,canCreate:raw.canCreate,blocker:raw.blocker as string|null,matchedNumber:number,participantNumber:raw.participantNumber,car:{brand:raw.car.brand,model:raw.car.model},inspection};
}
export function inspectionCreateBody(target:InspectionTarget|null,status:unknown,notes:string,operationId:string):InspectionInput|null{
 if(!target?.canCreate||!target.car||target.inspection||target.matchedNumber===null||!id(target.registrationId)||!decision(status)||!uuid(operationId)||notes.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cf}]/u.test(notes))return null;
 const normalized=notes.trim()||null;if(status==='FAILED'&&!normalized)return null;
 return {operationId,registrationId:target.registrationId,status,notes:normalized};
}
export function validInspectionNotes(status:InspectionResult|'',notes:string){return decision(status)&&notes.length<=2000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cf}]/u.test(notes)&&(status!=='FAILED'||notes.trim().length>0)}
export function parseInspectionReceipt(raw:unknown,input:InspectionInput,scope:JudgeScope,replayed:boolean):InspectionReceipt|null{
 if(!object(raw)||!exact(raw,['capability','registrationId','stageId','inspectionId','status','checkedAt','replayed','externalNotificationDelivered',...guard])||!receiptGuard(raw)||raw.externalNotificationDelivered!==false||raw.registrationId!==input.registrationId||raw.stageId!==scope.stageId||!id(raw.inspectionId)||raw.status!==input.status||!timestamp(raw.checkedAt)||raw.replayed!==replayed)return null;
 return {registrationId:input.registrationId,stageId:scope.stageId,inspectionId:raw.inspectionId,status:input.status,checkedAt:raw.checkedAt,replayed};
}
export function parseInspectionOperation(raw:unknown,input:InspectionInput,scope:JudgeScope):OperationReceipt|null{
 if(!object(raw)||raw.capability!==judgeInspectionCapability||raw.operationId!==input.operationId)return null;
 if(raw.status==='NOT_FOUND'&&exact(raw,['status','operationId','capability']))return {status:'NOT_FOUND'};
 if(raw.status!=='COMMITTED'||!exact(raw,['status','operationId','capability','inspection']))return null;
 const receipt=parseInspectionReceipt(raw.inspection,input,scope,true);return receipt?{status:'COMMITTED',inspection:receipt}:null;
}
export const inspectionResultLabel=(status:InspectionResult)=>status==='PASSED'?'Допущен':'Не допущен';
export function inspectionBlockerMessage(blocker:string|null){
 switch(blocker){
  case 'COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED':return 'Не подтверждена история оформления регистрации. Обратитесь к организатору.';
  case 'COUNTRY_JUDGE_FEE_ASSESSMENT_REQUIRED':return 'Расчёт взноса не подтверждён. Обратитесь к организатору.';
  case 'COUNTRY_JUDGE_FEE_NOT_SETTLED':return 'Факт полной оплаты взноса на месте не подтверждён. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_FEE_STAGE_UNSUPPORTED':return 'Для этого этапа предусмотрены взносы. Создание инспекции в этом разделе недоступно.';
  case 'REGIONAL_JUDGE_CONSENT_REQUIRED':return 'Не подтверждены необходимые согласия или документы. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_SANCTION_ACTIVE':return 'Действует ограничение участия. Обратитесь к организатору.';
  case 'REGIONAL_JUDGE_INSPECTION_ALREADY_EXISTS':return 'Инспекция или связанные данные уже существуют. Повторная запись запрещена.';
  case 'REGIONAL_JUDGE_STAGE_ALREADY_PUBLISHED':return 'Результаты этапа уже опубликованы. Новая инспекция недоступна.';
  default:return 'Состояние регистрации не позволяет создать инспекцию. Обратитесь к организатору.';
 }
}
