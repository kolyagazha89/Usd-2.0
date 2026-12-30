import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model';
export const judgeInspectionCapability='NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1';
export const judgeInspectionUiEnabled=(gate:unknown,venue:boolean)=>gate==='vehicle-inspection-create-v1'&&!venue;
export type InspectionKind='ACTIVE_INSPECTION_CREATE'|'REVOKED_INSPECTION_CREATE';
type Scope={countryCode:string;seriesCode:string;stageId:string;draftRevision:string;calendarOperationId:string;calendarReceiptDigest:string;policyDigest:string;activationReleaseSha:string};
type Receipt=Scope&{status:InspectionKind;operationId:string;generation:1|2;previousOperationId:string|null;previousReceiptDigest:string|null;receiptDigest:string;createdAt:string;revokedSessionCount:number;replayed:boolean;currentInspectionAuthority:'DISABLED'|'ELIGIBLE'|'STALE'|'REVOKED'|'NOT_EVALUATED'};
export type InspectionAuthority={status:'NONE';preparation:Scope|null;releaseEnabled:boolean;source:'GET'}|(Receipt&{preparation:null;releaseEnabled:boolean;source:'GET'|'POST'});
export type InspectionInput={kind:InspectionKind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const keys=(v:Record<string,unknown>,expected:readonly string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const scopeKeys=['countryCode','seriesCode','stageId','draftRevision','calendarOperationId','calendarReceiptDigest','policyDigest','activationReleaseSha'] as const;
const guards=['globalAuthority','resultWriteAuthorized'] as const;
function readScope(row:unknown):Scope|null{
 if(!object(row)||typeof row.countryCode!=='string'||!/^[A-Z]{2}$/.test(row.countryCode)||row.countryCode==='RU'||typeof row.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode)||['RU','INT'].includes(row.seriesCode)||!id(row.stageId)||!uuid(row.draftRevision)||!uuid(row.calendarOperationId)||!digest(row.calendarReceiptDigest)||!digest(row.policyDigest)||typeof row.activationReleaseSha!=='string'||!/^[a-f0-9]{40}$/.test(row.activationReleaseSha))return null;
 return {countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,draftRevision:row.draftRevision,calendarOperationId:row.calendarOperationId,calendarReceiptDigest:row.calendarReceiptDigest,policyDigest:row.policyDigest,activationReleaseSha:row.activationReleaseSha};
}
export function parseInspectionAuthority(raw:unknown,source:'GET'|'POST'):InspectionAuthority|null{
 if(!object(raw)||!guards.every(k=>raw[k]===false))return null;
 if(raw.status==='NONE'){
  if(source!=='GET'||typeof raw.releaseEnabled!=='boolean'||!keys(raw,['status','releaseEnabled','preparation',...guards]))return null;
  const preparation=raw.preparation===null?null:readScope(raw.preparation);
  if(raw.preparation!==null&&(!preparation||!object(raw.preparation)||!keys(raw.preparation,scopeKeys)||!raw.releaseEnabled))return null;
  return {status:'NONE',preparation,releaseEnabled:raw.releaseEnabled,source};
 }
 if(raw.status!=='ACTIVE_INSPECTION_CREATE'&&raw.status!=='REVOKED_INSPECTION_CREATE')return null;
 const fields=['status','operationId','generation','previousOperationId','previousReceiptDigest',...scopeKeys,'receiptDigest','createdAt','revokedSessionCount','replayed','capability','currentInspectionAuthority','releaseEnabled',...guards];
 if(!keys(raw,source==='GET'?[...fields,'preparation']:fields)||(source==='GET'&&raw.preparation!==null)||typeof raw.releaseEnabled!=='boolean'||raw.capability!==judgeInspectionCapability)return null;
 const scope=readScope(raw),active=raw.status==='ACTIVE_INSPECTION_CREATE';
 const evaluated=source==='POST'?raw.currentInspectionAuthority==='NOT_EVALUATED':active?(raw.releaseEnabled?(raw.currentInspectionAuthority==='ELIGIBLE'||raw.currentInspectionAuthority==='STALE'):raw.currentInspectionAuthority==='DISABLED'):raw.currentInspectionAuthority==='REVOKED';
 if(!evaluated||!scope||!uuid(raw.operationId)||raw.generation!==(active?1:2)||(active?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId))||!digest(raw.receiptDigest)||!timestamp(raw.createdAt)||typeof raw.revokedSessionCount!=='number'||!Number.isSafeInteger(raw.revokedSessionCount)||raw.revokedSessionCount<0||typeof raw.replayed!=='boolean'||source==='GET'&&raw.replayed!==false)return null;
 return {...scope,status:raw.status,operationId:raw.operationId,generation:raw.generation as 1|2,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,receiptDigest:raw.receiptDigest,createdAt:raw.createdAt,revokedSessionCount:raw.revokedSessionCount,replayed:raw.replayed,preparation:null,currentInspectionAuthority:raw.currentInspectionAuthority as Receipt['currentInspectionAuthority'],releaseEnabled:raw.releaseEnabled,source};
}
export function inspectionPreparationMatches(scope:Scope,assignment:RegionalStaffAssignment|null){return assignment?.role==='JUDGE'&&scope.countryCode===assignment.countryCode&&scope.seriesCode===assignment.seriesCode&&scope.stageId===assignment.stageId&&scope.draftRevision===assignment.revision}
export function inspectionActionAvailable(proof:InspectionAuthority|null,assignment:RegionalStaffAssignment|null,kind:InspectionKind,newGrantEnabled:boolean){
 if(!proof||proof.source!=='GET')return false;
 if(kind==='REVOKED_INSPECTION_CREATE')return proof.status==='ACTIVE_INSPECTION_CREATE';
 return newGrantEnabled&&proof.status==='NONE'&&proof.releaseEnabled&&!!proof.preparation&&inspectionPreparationMatches(proof.preparation,assignment);
}
export function inspectionAuthorityBody(proof:InspectionAuthority|null,assignment:RegionalStaffAssignment|null,kind:InspectionKind,operationId:string,newGrantEnabled:boolean):InspectionInput|null{
 if(!proof||!inspectionActionAvailable(proof,assignment,kind,newGrantEnabled)||!uuid(operationId)||(proof.status!=='NONE'&&proof.operationId===operationId))return null;
 const s=proof.status==='NONE'?proof.preparation:proof;if(!s)return null;
 return {kind,operationId,expectedGeneration:proof.status==='NONE'?0:1,previousOperationId:proof.status==='NONE'?null:proof.operationId,previousReceiptDigest:proof.status==='NONE'?null:proof.receiptDigest,calendarOperationId:s.calendarOperationId,calendarReceiptDigest:s.calendarReceiptDigest,draftRevision:s.draftRevision,policyDigest:s.policyDigest};
}
export function confirmsInspectionAuthority(proof:InspectionAuthority|null,input:InspectionInput|null,prior:InspectionAuthority|null){
 if(!proof||!input||!prior||proof.status==='NONE'||proof.status!==input.kind||proof.replayed||proof.operationId!==input.operationId||proof.generation!==input.expectedGeneration+1||proof.previousOperationId!==input.previousOperationId||proof.previousReceiptDigest!==input.previousReceiptDigest)return false;
 const s=prior.status==='NONE'?prior.preparation:prior;
 return !!s&&scopeKeys.every(k=>proof[k]===s[k]);
}
