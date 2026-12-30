import type {RegionalStaffAssignment,RegionalStaffRole} from '../admin/regional-staff-draft-model';
export const regionalCalendarPath='/participant/regional-calendar';
export const regionalCalendarReadPath='/competition-contexts/regional-staff/read/calendar';
export const regionalCalendarCapability='NATIONAL_CALENDAR_READ_ONLY_V1';
export const regionalCalendarUiEnabled=(gate:unknown,venue:boolean)=>gate==='active-readonly-v1'&&!venue;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const release=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const label=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const sameKeys=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function canProbeRegionalCalendar(user:unknown){
 return object(user)&&id(user.id)&&user.role==='PARTICIPANT'&&user.sportAuthorityMode==='SCOPED'&&user.customRoleId===null&&user.customRole==null&&user.isActive!==false&&typeof user.emailVerifiedAt==='string'&&Number.isFinite(Date.parse(user.emailVerifiedAt));
}
type Scope={role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null};
export type CalendarPreparation=Scope&{holdOperationId:string;holdReceiptDigest:string;draftRevision:string;readPolicyDigest:string};
export type CalendarAuthorityKind='ACTIVE_READ_ONLY'|'REVOKED_READ_ONLY';
type AuthorityReceipt=CalendarPreparation&{status:CalendarAuthorityKind;operationId:string;generation:1|2;previousOperationId:string|null;previousReceiptDigest:string|null;activationReleaseSha:string;receiptDigest:string;createdAt:string;revokedSessionCount:number;replayed:boolean;currentReadAuthority:'DISABLED'|'ELIGIBLE'|'STALE'|'REVOKED'|'NOT_EVALUATED'};
export type CalendarAuthority={status:'NONE';preparation:CalendarPreparation|null;releaseEnabled:boolean;source:'GET'}|(AuthorityReceipt&{preparation:null;releaseEnabled:boolean;source:'GET'|'POST'});
export type CalendarAuthorityInput={kind:CalendarAuthorityKind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;holdOperationId:string;holdReceiptDigest:string;draftRevision:string;readPolicyDigest:string};
const scopeKeys=['role','countryCode','seriesCode','stageId'] as const;
const preparationKeys=[...scopeKeys,'holdOperationId','holdReceiptDigest','draftRevision','readPolicyDigest'] as const;
const guard=['writeAuthorized','globalAuthority'] as const;
function readScope(row:unknown):Scope|null{
 if(!object(row)||(row.role!=='PARTNER'&&row.role!=='JUDGE')||typeof row.countryCode!=='string'||!/^[A-Z]{2}$/.test(row.countryCode)||typeof row.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode)||row.seriesCode==='INT'||(row.countryCode==='RU')!==(row.seriesCode==='RU')||
 (row.stageId!==null&&(!id(row.stageId)||row.role!=='JUDGE')))return null;
 return {role:row.role,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId as string|null};
}
function readPreparation(row:unknown):CalendarPreparation|null{
 const scope=readScope(row);
 if(!scope||!object(row)||!uuid(row.holdOperationId)||!digest(row.holdReceiptDigest)||!uuid(row.draftRevision)||!digest(row.readPolicyDigest))return null;
 return {...scope,holdOperationId:row.holdOperationId,holdReceiptDigest:row.holdReceiptDigest,draftRevision:row.draftRevision,readPolicyDigest:row.readPolicyDigest};
}
export function parseCalendarAuthority(raw:unknown,source:'GET'|'POST'):CalendarAuthority|null{
 if(!object(raw)||!guard.every(k=>raw[k]===false)||typeof raw.releaseEnabled!=='boolean')return null;
 if(raw.status==='NONE'){
  if(source!=='GET'||!sameKeys(raw,['status','preparation','releaseEnabled',...guard]))return null;
  const candidate=raw.preparation===null?null:readPreparation(raw.preparation);
  if(raw.preparation!==null&&(!candidate||!object(raw.preparation)||!sameKeys(raw.preparation,preparationKeys)||!raw.releaseEnabled))return null;
  return {status:'NONE',preparation:candidate,releaseEnabled:raw.releaseEnabled,source};
 }
 if(raw.status!=='ACTIVE_READ_ONLY'&&raw.status!=='REVOKED_READ_ONLY')return null;
 const keys=['status','operationId','generation','previousOperationId','previousReceiptDigest',...preparationKeys,'activationReleaseSha','receiptDigest','createdAt','revokedSessionCount','replayed','capability','releaseEnabled','currentReadAuthority',...guard];
 if(!sameKeys(raw,source==='GET'?[...keys,'preparation']:keys)||(source==='GET'&&raw.preparation!==null)||raw.capability!==regionalCalendarCapability)return null;
 const prepared=readPreparation(raw),active=raw.status==='ACTIVE_READ_ONLY',expectedStatus=source==='POST'?raw.currentReadAuthority==='NOT_EVALUATED':active?(raw.releaseEnabled?(raw.currentReadAuthority==='ELIGIBLE'||raw.currentReadAuthority==='STALE'):raw.currentReadAuthority==='DISABLED'):raw.currentReadAuthority==='REVOKED';
 if(!prepared||!uuid(raw.operationId)||raw.generation!==(active?1:2)||!expectedStatus||
 (active?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId))||
 !release(raw.activationReleaseSha)||!digest(raw.receiptDigest)||!timestamp(raw.createdAt)||!integer(raw.revokedSessionCount,0,Number.MAX_SAFE_INTEGER)||typeof raw.replayed!=='boolean'||(source==='GET'&&raw.replayed!==false))return null;
 return {...prepared,status:raw.status,operationId:raw.operationId,generation:raw.generation as 1|2,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,activationReleaseSha:raw.activationReleaseSha,receiptDigest:raw.receiptDigest,createdAt:raw.createdAt,revokedSessionCount:raw.revokedSessionCount,replayed:raw.replayed,currentReadAuthority:raw.currentReadAuthority as AuthorityReceipt['currentReadAuthority'],releaseEnabled:raw.releaseEnabled,preparation:null,source};
}
export function preparationMatchesAssignment(scope:CalendarPreparation,assignment:RegionalStaffAssignment|null){
 return assignment!==null&&scope.role===assignment.role&&scope.countryCode===assignment.countryCode&&scope.seriesCode===assignment.seriesCode&&scope.stageId===assignment.stageId&&scope.draftRevision===assignment.revision;
}
export function calendarAuthorityActionAvailable(proof:CalendarAuthority|null,assignment:RegionalStaffAssignment|null,kind:CalendarAuthorityKind,uiEnabled:boolean){
 if(!proof||proof.source!=='GET')return false;
 if(kind==='REVOKED_READ_ONLY')return proof.status==='ACTIVE_READ_ONLY';
 return uiEnabled&&proof.status==='NONE'&&proof.releaseEnabled&&!!proof.preparation&&preparationMatchesAssignment(proof.preparation,assignment);
}
export function calendarAuthorityBody(proof:CalendarAuthority|null,assignment:RegionalStaffAssignment|null,kind:CalendarAuthorityKind,operationId:string,uiEnabled:boolean):CalendarAuthorityInput|null{
 if(!proof||!calendarAuthorityActionAvailable(proof,assignment,kind,uiEnabled)||!uuid(operationId)||(proof.status!=='NONE'&&proof.operationId===operationId))return null;
 const original=proof.status==='NONE'?proof.preparation:proof;if(!original)return null;
 return {kind,operationId,expectedGeneration:proof.status==='NONE'?0:1,previousOperationId:proof.status==='NONE'?null:proof.operationId,previousReceiptDigest:proof.status==='NONE'?null:proof.receiptDigest,holdOperationId:original.holdOperationId,holdReceiptDigest:original.holdReceiptDigest,draftRevision:original.draftRevision,readPolicyDigest:original.readPolicyDigest};
}
export function confirmsCalendarAuthority(proof:CalendarAuthority|null,input:CalendarAuthorityInput|null,prior:CalendarAuthority|null){
 if(!proof||!input||!prior||proof.status==='NONE'||proof.status!==input.kind||proof.replayed||proof.operationId!==input.operationId||proof.generation!==input.expectedGeneration+1||proof.previousOperationId!==input.previousOperationId||proof.previousReceiptDigest!==input.previousReceiptDigest)return false;
 const expected=prior.status==='NONE'?prior.preparation:prior;
 return !!expected&&preparationKeys.every(k=>proof[k]===expected[k])&&proof.holdOperationId===input.holdOperationId&&proof.holdReceiptDigest===input.holdReceiptDigest&&proof.draftRevision===input.draftRevision&&proof.readPolicyDigest===input.readPolicyDigest&&(prior.status==='NONE'||proof.activationReleaseSha===prior.activationReleaseSha);
}
export type RegionalCalendarStage={id:string;seasonId:string;seasonName:string;year:number;stageNumber:number;name:string;city:string|null;date:string;status:'PUBLISHED'|'COMPLETED'};
export type RegionalCalendar=Scope&{stages:RegionalCalendarStage[]};
export function parseRegionalCalendar(raw:unknown):RegionalCalendar|null{
 if(!object(raw)||!sameKeys(raw,['capability',...scopeKeys,'readAuthorized',...guard,'stages'])||raw.capability!==regionalCalendarCapability||raw.readAuthorized!==true||!guard.every(k=>raw[k]===false)||!Array.isArray(raw.stages)||raw.stages.length>500)return null;
 const scope=readScope(raw);if(!scope)return null;
 const stages:RegionalCalendarStage[]=[],seen=new Set<string>(),numbers=new Set<string>(),seasons=new Map<string,{name:string;year:number}>();
 const keys=['id','seasonId','seasonName','year','stageNumber','name','city','date','status'];
 for(const row of raw.stages){
  if(!object(row)||!sameKeys(row,keys)||!id(row.id)||seen.has(row.id)||!id(row.seasonId)||!label(row.seasonName,250)||!integer(row.year,2000,3000)||!integer(row.stageNumber,1,2147483647)||!label(row.name,250)||(row.city!==null&&!(typeof row.city==='string'&&row.city.length<=200&&!/[\p{Cc}\p{Bidi_Control}]/u.test(row.city)))||!timestamp(row.date)||(row.status!=='PUBLISHED'&&row.status!=='COMPLETED'))return null;
  const priorSeason=seasons.get(row.seasonId),numberKey=row.seasonId+':'+row.stageNumber;
  if(numbers.has(numberKey)||(priorSeason&&(priorSeason.name!==row.seasonName||priorSeason.year!==row.year)))return null;
  numbers.add(numberKey);seasons.set(row.seasonId,{name:row.seasonName,year:row.year});seen.add(row.id);stages.push({id:row.id,seasonId:row.seasonId,seasonName:row.seasonName,year:row.year,stageNumber:row.stageNumber,name:row.name,city:row.city as string|null,date:row.date,status:row.status});
 }
 if(scope.stageId!==null&&(stages.length!==1||stages[0].id!==scope.stageId))return null;
 return {...scope,stages};
}
export function regionalCountryName(code:string){try{return new Intl.DisplayNames(['ru'],{type:'region'}).of(code)??code}catch{return code}}
export const regionalRoleName=(role:RegionalStaffRole)=>role==='PARTNER'?'Партнёр':'Судья';
