import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model';
export const measurementCapability='NATIONAL_STAGE_PRIVATE_MEASUREMENT_CAPTURE_V1';
export const measurementUiEnabled=(gate:unknown,venue:boolean)=>gate==='private-pending-measurement-v1'&&!venue;
export type MeasurementKind='ACTIVE_MEASUREMENT_CAPTURE'|'REVOKED_MEASUREMENT_CAPTURE';
type Scope={countryCode:string;seriesCode:string;stageId:string;draftRevision:string;inspectionOperationId:string;inspectionReceiptDigest:string;policyDigest:string;activationReleaseSha:string};
type Receipt=Scope&{status:MeasurementKind;userId:string;operationId:string;generation:1|2;previousOperationId:string|null;previousReceiptDigest:string|null;receiptDigest:string;createdAt:string;revokedSessionCount:number;replayed:boolean};
export type MeasurementAuthority={status:'NONE';preparation:Scope|null;releaseEnabled:boolean;source:'GET'}|(Receipt&{preparation:null;releaseEnabled:boolean|null;source:'GET'|'POST'});
export type MeasurementInput={kind:MeasurementKind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;inspectionOperationId:string;inspectionReceiptDigest:string;policyDigest:string};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const keys=(v:Record<string,unknown>,expected:readonly string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const scopeKeys=['countryCode','seriesCode','stageId','draftRevision','inspectionOperationId','inspectionReceiptDigest','policyDigest','activationReleaseSha'] as const;
const guards=['resultWriteAuthorized','recordWriteAuthorized','rankingAuthorized','publicationAuthorized','globalAuthority','externalNotificationDelivered'] as const;
const fixedKeys=['capability','pendingMeasurementOnly',...guards] as const;
function readScope(row:unknown):Scope|null{
 if(!object(row)||typeof row.countryCode!=='string'||!/^[A-Z]{2}$/.test(row.countryCode)||row.countryCode==='RU'||typeof row.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode)||['RU','INT'].includes(row.seriesCode)||!id(row.stageId)||!uuid(row.draftRevision)||!uuid(row.inspectionOperationId)||!digest(row.inspectionReceiptDigest)||!digest(row.policyDigest)||typeof row.activationReleaseSha!=='string'||!/^[a-f0-9]{40}$/.test(row.activationReleaseSha))return null;
 return {countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,draftRevision:row.draftRevision,inspectionOperationId:row.inspectionOperationId,inspectionReceiptDigest:row.inspectionReceiptDigest,policyDigest:row.policyDigest,activationReleaseSha:row.activationReleaseSha};
}
export function parseMeasurementAuthority(raw:unknown,source:'GET'|'POST',targetUserId:string):MeasurementAuthority|null{
 if(!id(targetUserId)||!object(raw)||raw.capability!==measurementCapability||raw.pendingMeasurementOnly!==true||!guards.every(k=>raw[k]===false))return null;
 if(raw.status==='NONE'){
  if(source!=='GET'||typeof raw.releaseEnabled!=='boolean'||!keys(raw,['status','releaseEnabled','preparation',...fixedKeys]))return null;
  const preparation=raw.preparation===null?null:readScope(raw.preparation);
  if(raw.preparation!==null&&(!preparation||!object(raw.preparation)||!keys(raw.preparation,scopeKeys)||!raw.releaseEnabled))return null;
  return {status:'NONE',preparation,releaseEnabled:raw.releaseEnabled,source};
 }
 if(raw.status!=='ACTIVE_MEASUREMENT_CAPTURE'&&raw.status!=='REVOKED_MEASUREMENT_CAPTURE')return null;
 const fields=['status','userId','operationId','generation','previousOperationId','previousReceiptDigest',...scopeKeys,'receiptDigest','createdAt','revokedSessionCount','replayed',...fixedKeys];
 if(!keys(raw,source==='GET'?[...fields,'releaseEnabled','preparation']:fields)||(source==='GET'&&(raw.preparation!==null||typeof raw.releaseEnabled!=='boolean'))||raw.userId!==targetUserId)return null;
 const scope=readScope(raw),active=raw.status==='ACTIVE_MEASUREMENT_CAPTURE';
 if(!scope||!uuid(raw.operationId)||raw.generation!==(active?1:2)||(active?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId))||!digest(raw.receiptDigest)||!timestamp(raw.createdAt)||typeof raw.revokedSessionCount!=='number'||!Number.isSafeInteger(raw.revokedSessionCount)||raw.revokedSessionCount<0||typeof raw.replayed!=='boolean'||source==='GET'&&raw.replayed!==false)return null;
 return {...scope,status:raw.status,userId:targetUserId,operationId:raw.operationId,generation:raw.generation as 1|2,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,receiptDigest:raw.receiptDigest,createdAt:raw.createdAt,revokedSessionCount:raw.revokedSessionCount,replayed:raw.replayed,preparation:null,releaseEnabled:source==='GET'?raw.releaseEnabled as boolean:null,source};
}
export function measurementPreparationMatches(scope:Scope,assignment:RegionalStaffAssignment|null){return assignment?.role==='JUDGE'&&scope.countryCode===assignment.countryCode&&scope.seriesCode===assignment.seriesCode&&scope.stageId===assignment.stageId&&scope.draftRevision===assignment.revision;}
export function measurementActionAvailable(proof:MeasurementAuthority|null,assignment:RegionalStaffAssignment|null,kind:MeasurementKind,newGrantEnabled:boolean){
 if(!proof||proof.source!=='GET')return false;
 if(kind==='REVOKED_MEASUREMENT_CAPTURE')return proof.status==='ACTIVE_MEASUREMENT_CAPTURE';
 return newGrantEnabled&&proof.status==='NONE'&&proof.releaseEnabled&&!!proof.preparation&&measurementPreparationMatches(proof.preparation,assignment);
}
export function measurementAuthorityBody(proof:MeasurementAuthority|null,assignment:RegionalStaffAssignment|null,kind:MeasurementKind,operationId:string,newGrantEnabled:boolean):MeasurementInput|null{
 if(!proof||!measurementActionAvailable(proof,assignment,kind,newGrantEnabled)||!uuid(operationId)||(proof.status!=='NONE'&&proof.operationId===operationId))return null;
 const s=proof.status==='NONE'?proof.preparation:proof;if(!s)return null;
 return {kind,operationId,expectedGeneration:proof.status==='NONE'?0:1,previousOperationId:proof.status==='NONE'?null:proof.operationId,previousReceiptDigest:proof.status==='NONE'?null:proof.receiptDigest,inspectionOperationId:s.inspectionOperationId,inspectionReceiptDigest:s.inspectionReceiptDigest,policyDigest:s.policyDigest};
}
export function confirmsMeasurementAuthority(proof:MeasurementAuthority|null,input:MeasurementInput|null,prior:MeasurementAuthority|null){
 if(!proof||!input||!prior||proof.status==='NONE'||proof.status!==input.kind||proof.replayed||proof.operationId!==input.operationId||proof.generation!==input.expectedGeneration+1||proof.previousOperationId!==input.previousOperationId||proof.previousReceiptDigest!==input.previousReceiptDigest)return false;
 const s=prior.status==='NONE'?prior.preparation:prior;return !!s&&scopeKeys.every(k=>proof[k]===s[k])&&(prior.status==='NONE'||prior.userId===proof.userId);
}
