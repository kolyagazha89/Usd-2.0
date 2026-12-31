import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model.ts';
import {partnerStageCapability} from './partner-national-stage-model.ts';
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export type NationalAuthorityKind='ACTIVE_COUNTRY_ADMIN'|'REVOKED_COUNTRY_ADMIN';
type Preparation={countryCode:string;seriesCode:string;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
const prepKeys=['countryCode','seriesCode','calendarOperationId','calendarReceiptDigest','draftRevision','policyDigest'] as const;
const flagKeys=['capability','stageCreationAuthorized','publishAuthorized','financialAuthority','globalAuthority'] as const;
type Current='ELIGIBLE'|'STALE'|'REVOKED'|'DISABLED'|'NOT_EVALUATED';
type Receipt=Preparation&{status:NationalAuthorityKind;userId:string;operationId:string;generation:number;previousOperationId:string|null;previousReceiptDigest:string|null;activationReleaseSha:string;receiptDigest:string;revokedSessionCount:number;replayed:boolean;releaseEnabled:boolean;preparation:Preparation|null;currentAuthority:Current;source:'GET'|'POST'};
export type NationalStageAuthority={status:'NONE';userId:string;releaseEnabled:boolean;preparation:Preparation|null;currentAuthority:'NOT_EVALUATED';source:'GET'}|Receipt;
export type NationalAuthorityCommand={kind:NationalAuthorityKind;operationId:string;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
function parsePreparation(v:unknown):Preparation|null{
 if(!obj(v)||typeof v.countryCode!=='string'||!/^[A-Z]{2}$/.test(v.countryCode)||v.countryCode==='RU'||typeof v.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(v.seriesCode)||v.seriesCode==='RU'||v.seriesCode==='INT'||!uuid(v.calendarOperationId)||!digest(v.calendarReceiptDigest)||!uuid(v.draftRevision)||!digest(v.policyDigest))return null;
 return {countryCode:v.countryCode,seriesCode:v.seriesCode,calendarOperationId:v.calendarOperationId,calendarReceiptDigest:v.calendarReceiptDigest,draftRevision:v.draftRevision,policyDigest:v.policyDigest};
}
export function parseNationalStageAuthority(raw:unknown,userId:string,source:'GET'|'POST'):NationalStageAuthority|null{
 if(!obj(raw)||!id(userId)||raw.userId!==userId||raw.capability!==partnerStageCapability||raw.publishAuthorized!==false||raw.financialAuthority!==false||raw.globalAuthority!==false||typeof raw.stageCreationAuthorized!=='boolean'||typeof raw.releaseEnabled!=='boolean')return null;
 const preparation=raw.preparation===null?null:parsePreparation(raw.preparation);
 if(raw.preparation!==null&&(!preparation||!obj(raw.preparation)||!exact(raw.preparation,prepKeys)||!raw.releaseEnabled||source!=='GET'))return null;
 if(raw.status==='NONE'){
  return source==='GET'&&exact(raw,['status','userId','releaseEnabled','preparation','currentAuthority',...flagKeys])&&raw.currentAuthority==='NOT_EVALUATED'&&raw.stageCreationAuthorized===false?{status:'NONE',userId,releaseEnabled:raw.releaseEnabled,preparation,currentAuthority:'NOT_EVALUATED',source}:null;
 }
 if(raw.status!=='ACTIVE_COUNTRY_ADMIN'&&raw.status!=='REVOKED_COUNTRY_ADMIN')return null;
 const keys=['status','userId','operationId','generation','previousOperationId','previousReceiptDigest',...prepKeys,'activationReleaseSha','receiptDigest','revokedSessionCount','replayed','releaseEnabled','preparation','currentAuthority',...flagKeys];
 if(!exact(raw,keys))return null;
 const p=parsePreparation(raw),active=raw.status==='ACTIVE_COUNTRY_ADMIN';
 if(!p||!uuid(raw.operationId)||!int(raw.generation,1,256)||((raw.generation%2===1)!==active)||!sha(raw.activationReleaseSha)||!digest(raw.receiptDigest)||!int(raw.revokedSessionCount,0,Number.MAX_SAFE_INTEGER)||typeof raw.replayed!=='boolean'||source==='GET'&&raw.replayed!==false||
 (raw.generation===1?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId)))return null;
 const current=raw.currentAuthority;
 if(source==='POST'){if(current!=='NOT_EVALUATED'||raw.stageCreationAuthorized||preparation!==null)return null;}
 else if(active){if(preparation!==null||(raw.releaseEnabled?(current!=='ELIGIBLE'&&current!=='STALE'):current!=='DISABLED')||raw.stageCreationAuthorized!==(current==='ELIGIBLE'))return null;}
 else if(current!=='REVOKED'||raw.stageCreationAuthorized)return null;
 return {...p,status:raw.status,userId,operationId:raw.operationId,generation:raw.generation,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,activationReleaseSha:raw.activationReleaseSha,receiptDigest:raw.receiptDigest,revokedSessionCount:raw.revokedSessionCount,replayed:raw.replayed,releaseEnabled:raw.releaseEnabled,preparation,currentAuthority:current as Current,source};
}
function matchesAssignment(preparation:Preparation|null,assignment:RegionalStaffAssignment|null){return !!preparation&&!!assignment&&assignment.role==='PARTNER'&&assignment.stageId===null&&assignment.countryCode===preparation.countryCode&&assignment.seriesCode===preparation.seriesCode&&assignment.revision===preparation.draftRevision;}
export function authorityActionAvailable(data:NationalStageAuthority|null,assignment:RegionalStaffAssignment|null,kind:NationalAuthorityKind,enabled:boolean){
 if(!data||data.source!=='GET')return false;
 if(kind==='ACTIVE_COUNTRY_ADMIN')return enabled&&(data.status==='NONE'||data.status==='REVOKED_COUNTRY_ADMIN'&&data.generation<255)&&data.releaseEnabled&&matchesAssignment(data.preparation,assignment);
 return data.status==='ACTIVE_COUNTRY_ADMIN'&&data.generation<256;
}
export function nationalAuthorityCommand(data:NationalStageAuthority|null,assignment:RegionalStaffAssignment|null,kind:NationalAuthorityKind,operationId:string,enabled:boolean):NationalAuthorityCommand|null{
 if(!data||!uuid(operationId)||!authorityActionAvailable(data,assignment,kind,enabled)||data.status!=='NONE'&&operationId===data.operationId)return null;
 const prep=kind==='ACTIVE_COUNTRY_ADMIN'?data.preparation:data.status==='NONE'?null:data;if(!prep)return null;
 return {kind,operationId,expectedGeneration:data.status==='NONE'?0:data.generation,previousOperationId:data.status==='NONE'?null:data.operationId,previousReceiptDigest:data.status==='NONE'?null:data.receiptDigest,calendarOperationId:prep.calendarOperationId,calendarReceiptDigest:prep.calendarReceiptDigest,draftRevision:prep.draftRevision,policyDigest:prep.policyDigest};
}
const samePreparation=(a:Preparation,b:Preparation)=>prepKeys.every(k=>a[k]===b[k]);
export function confirmsAuthorityCommand(next:NationalStageAuthority|null,command:NationalAuthorityCommand,prior:NationalStageAuthority){
 if(!next||next.status!==command.kind||next.operationId!==command.operationId||next.replayed||next.generation!==command.expectedGeneration+1||next.previousOperationId!==command.previousOperationId||next.previousReceiptDigest!==command.previousReceiptDigest)return false;
 const preparation=command.kind==='ACTIVE_COUNTRY_ADMIN'?prior.preparation:prior.status==='NONE'?null:prior;
 return !!preparation&&samePreparation(next,preparation)&&next.calendarOperationId===command.calendarOperationId&&next.calendarReceiptDigest===command.calendarReceiptDigest&&next.draftRevision===command.draftRevision&&next.policyDigest===command.policyDigest;
}
export function confirmsAuthorityHistory(known:Receipt|null,next:NationalStageAuthority){
 if(!known)return true;if(next.status==='NONE'||next.generation<known.generation)return false;
 if(next.generation===known.generation)return next.status===known.status&&next.operationId===known.operationId&&next.receiptDigest===known.receiptDigest&&next.previousOperationId===known.previousOperationId&&next.previousReceiptDigest===known.previousReceiptDigest&&next.activationReleaseSha===known.activationReleaseSha&&samePreparation(next,known);
 return next.generation===known.generation+1&&next.previousOperationId===known.operationId&&next.previousReceiptDigest===known.receiptDigest&&next.status!==known.status;
}
