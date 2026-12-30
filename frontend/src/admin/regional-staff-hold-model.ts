import type {RegionalStaffAssignment,RegionalStaffRole} from './regional-staff-draft-model';
export type HoldKind='PREPARED_HOLD'|'CANCELLED_HOLD';
export type HoldScope={role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null;draftRevision:string;policyDigest:string};
type HoldReceipt=HoldScope&{status:HoldKind|'STALE_HOLD';operationId:string;userId:string;generation:number;previousOperationId:string|null;previousReceiptDigest:string|null;receiptDigest:string;createdAt:string;observedSessionCount:number;observedFamilyCount:number;sessionObservationDigest:string;replayed:boolean};
export type HoldProjection={status:'NONE';preparationCandidate:HoldScope|null}|(HoldReceipt&{preparationCandidate:HoldScope|null});
export type HoldInput=HoldScope&{kind:HoldKind;operationId:string;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const guard=['activationAuthorized','readAuthorized','writeAuthorized','sessionRevocationPerformed'] as const;
const scopeKeys=['role','countryCode','seriesCode','stageId','draftRevision','policyDigest'] as const;
const sameKeys=(x:Record<string,unknown>,keys:readonly string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function readScope(row:unknown):HoldScope|null{
 if(!object(row)||(row.role!=='PARTNER'&&row.role!=='JUDGE')||typeof row.countryCode!=='string'||!/^[A-Z]{2}$/.test(row.countryCode)||typeof row.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode)||row.seriesCode==='INT'||(row.countryCode==='RU')!==(row.seriesCode==='RU')||
 (row.stageId!==null&&(!id(row.stageId)||row.role!=='JUDGE'))||!uuid(row.draftRevision)||!digest(row.policyDigest))return null;
 return {role:row.role,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId as string|null,draftRevision:row.draftRevision,policyDigest:row.policyDigest};
}
export function parseHoldProjection(raw:unknown,userId:string):HoldProjection|null{
 if(!id(userId)||!object(raw)||!guard.every(k=>raw[k]===false)||!Object.hasOwn(raw,'preparationCandidate'))return null;
 const candidate=raw.preparationCandidate===null?null:readScope(raw.preparationCandidate);
 if(raw.preparationCandidate!==null&&(!candidate||!object(raw.preparationCandidate)||!sameKeys(raw.preparationCandidate,scopeKeys)))return null;
 if(raw.status==='NONE')return sameKeys(raw,['status','preparationCandidate',...guard])?{status:'NONE',preparationCandidate:candidate}:null;
 if(raw.status!=='PREPARED_HOLD'&&raw.status!=='STALE_HOLD'&&raw.status!=='CANCELLED_HOLD')return null;
 if(!sameKeys(raw,['status','preparationCandidate','operationId','userId','generation','previousOperationId','previousReceiptDigest',...scopeKeys,'receiptDigest','createdAt','observedSessionCount','observedFamilyCount','sessionObservationDigest','replayed','blocker',...guard]))return null;
 const scope=readScope(raw);
 if(!scope||raw.userId!==userId||!uuid(raw.operationId)||!integer(raw.generation,1,2147483647)||
 (raw.generation===1?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null||raw.status==='CANCELLED_HOLD'):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId))||
 !digest(raw.receiptDigest)||!timestamp(raw.createdAt)||!integer(raw.observedSessionCount,0,1000)||!integer(raw.observedFamilyCount,0,raw.observedSessionCount)||!digest(raw.sessionObservationDigest)||typeof raw.replayed!=='boolean'||raw.blocker!=='EFFECTIVE_ACTIVATION_NOT_INSTALLED'||(raw.status!=='CANCELLED_HOLD'&&candidate!==null))return null;
 return {...scope,status:raw.status,operationId:raw.operationId,userId,generation:raw.generation,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,receiptDigest:raw.receiptDigest,createdAt:raw.createdAt,observedSessionCount:raw.observedSessionCount,observedFamilyCount:raw.observedFamilyCount,sessionObservationDigest:raw.sessionObservationDigest,replayed:raw.replayed,preparationCandidate:candidate};
}
export function matchesHoldScope(scope:HoldScope,assignment:RegionalStaffAssignment|null){
 return assignment!==null&&scope.role===assignment.role&&scope.countryCode===assignment.countryCode&&scope.seriesCode===assignment.seriesCode&&scope.stageId===assignment.stageId&&scope.draftRevision===assignment.revision;
}
export function holdActionAvailable(projection:HoldProjection|null,assignment:RegionalStaffAssignment|null,kind:HoldKind){
 if(!projection||(projection.status!=='NONE'&&projection.generation>=2147483647))return false;
 if(kind==='CANCELLED_HOLD')return projection.status==='PREPARED_HOLD'||projection.status==='STALE_HOLD';
 return (projection.status==='NONE'||projection.status==='CANCELLED_HOLD')&&!!projection.preparationCandidate&&matchesHoldScope(projection.preparationCandidate,assignment);
}
export function holdRequest(projection:HoldProjection|null,assignment:RegionalStaffAssignment|null,kind:HoldKind,operationId:string):HoldInput|null{
 if(!projection||!uuid(operationId)||(projection.status!=='NONE'&&(projection.generation>=2147483647||projection.operationId===operationId)))return null;
 let scope:HoldScope|null=null;
 if(kind==='PREPARED_HOLD'&&(projection.status==='NONE'||projection.status==='CANCELLED_HOLD')&&projection.preparationCandidate&&matchesHoldScope(projection.preparationCandidate,assignment))scope=projection.preparationCandidate;
 if(kind==='CANCELLED_HOLD'&&(projection.status==='PREPARED_HOLD'||projection.status==='STALE_HOLD'))scope=projection;
 if(!scope)return null;
 return {kind,operationId,expectedGeneration:projection.status==='NONE'?0:projection.generation,previousOperationId:projection.status==='NONE'?null:projection.operationId,previousReceiptDigest:projection.status==='NONE'?null:projection.receiptDigest,role:scope.role,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,draftRevision:scope.draftRevision,policyDigest:scope.policyDigest};
}
export function confirmsHoldWrite(projection:HoldProjection|null,input:HoldInput|null){
 return !!projection&&!!input&&projection.status===input.kind&&projection.operationId===input.operationId&&projection.generation===input.expectedGeneration+1&&projection.previousOperationId===input.previousOperationId&&projection.previousReceiptDigest===input.previousReceiptDigest&&projection.replayed===false&&scopeKeys.every(k=>projection[k]===input[k])&&projection.preparationCandidate===null;
}
/** A GET confirms the current exact receipt, even if a preparation already
 * became stale. A later receipt or changed scope can never confirm a prior POST. */
export function confirmsHoldReadback(projection:HoldProjection|null,input:HoldInput|null){
 return !!projection&&!!input&&projection.status!=='NONE'&&(projection.status===input.kind||(input.kind==='PREPARED_HOLD'&&projection.status==='STALE_HOLD'))&&projection.operationId===input.operationId&&projection.generation===input.expectedGeneration+1&&projection.previousOperationId===input.previousOperationId&&projection.previousReceiptDigest===input.previousReceiptDigest&&projection.replayed===false&&scopeKeys.every(k=>projection[k]===input[k]);
}
export function isHoldUnavailable(error:unknown){
 if(!object(error))return false;
 return error.status===404||error.status===503&&object(error.responseBody)&&error.responseBody.code==='REGIONAL_STAFF_DURABLE_HOLD_DISABLED';
}
