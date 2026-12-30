import {createHash} from 'node:crypto';
import {isDate,isProxy} from 'node:util/types';
import {readRegionalGrantDraft,validateRegionalGrantDraft} from './regional-grant-draft-policy';

/** Dormant transaction design, not an authority resolver, DB adapter or route.
 * Evidence below is a trusted internal DB projection, NEVER a request payload.
 * There is intentionally no persistence method or positive write authorization:
 * the existing legacy role mutation lock protocol has not been made compatible.
 * A HOLD is a prospective row plan, NOT an applied operation/receipt. */
// Copy only own enumerable data descriptors; never run caller getters, inherited
// fields, or proxy traps (including revoked proxies). Null-prototype copies
// prevent accidental fallback through Object.prototype during later validation.
function record(value:unknown):Record<string,unknown>|null{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value))return null;
 const prototype=Object.getPrototypeOf(value);if(prototype!==Object.prototype&&prototype!==null)return null;
 const output:Record<string,unknown>=Object.create(null);
 for(const key of Reflect.ownKeys(value)){
  if(typeof key!=='string')return null;const desc=Object.getOwnPropertyDescriptor(value,key);
  if(!desc?.enumerable||!Object.hasOwn(desc,'value'))return null;output[key]=desc.value;
 }
 return output;
}
function exact(value:unknown,keys:readonly string[]):Record<string,unknown>|null{
 const copy=record(value);return copy&&Object.keys(copy).length===keys.length&&keys.every(k=>Object.hasOwn(copy,k))?copy:null;
}
function emptyRecord():Record<string,unknown>{return Object.create(null);}
// Raw role JSON must be a dense array of own primitive values. No custom
// iterator, getter, prototype, extra key, or array subclass is passed to the
// old policy, whose array iteration assumes ordinary JSON from the DB.
function permissionSnapshot(raw:unknown):Record<string,string[]>|null{
 const copy=record(raw);if(!copy)return null;const entries:Array<[string,string[]]>=[];
 for(const [key,value] of Object.entries(copy)){
  if(!value||typeof value!=='object'||isProxy(value)||!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype)return null;
  const length=Object.getOwnPropertyDescriptor(value,'length')?.value;
  if(typeof length!=='number'||!Number.isInteger(length)||length<1||length>4||Reflect.ownKeys(value).length!==length+1)return null;
  const values:string[]=[];
  for(let i=0;i<length;i++){const desc=Object.getOwnPropertyDescriptor(value,String(i));if(!desc?.enumerable||!Object.hasOwn(desc,'value')||typeof desc.value!=='string')return null;values.push(desc.value);}
  entries.push([key,values]);
 }
 return Object.fromEntries(entries);
}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&v!=='RU';
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const nativeDateTime=Object.getOwnPropertyDescriptor(Date.prototype,'getTime')!.value as (this:Date)=>number;
const nativeDateIso=Object.getOwnPropertyDescriptor(Date.prototype,'toISOString')!.value as (this:Date)=>string;
function dateClone(value:unknown):Date|null{
 if(!value||typeof value!=='object'||isProxy(value)||!isDate(value))return null;
 const ms=nativeDateTime.call(value);return Number.isFinite(ms)?new Date(ms):null;
}
function instant(value:unknown):string|null{
 const date=dateClone(value),s=date?nativeDateIso.call(date):value;
 return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&s.slice(0,4)!=='0000'&&Number.isFinite(Date.parse(s))&&nativeDateIso.call(new Date(s))===s?s:null;
}
function actorInstant(raw:unknown,actorId:unknown,context:unknown):string|null{
 const actor=record(raw);
 if(context!=='CENTRAL'||!id(actorId)||!actor||actor.id!==actorId||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||actor.isActive!==true||!dateClone(actor.emailVerifiedAt))return null;
 return instant(actor.emailVerifiedAt);
}
function safeCreateInput(raw:unknown){
 const input=exact(raw,['operationId','targetUserId','roleId','expectedRoleUpdatedAt','scope']);if(!input)return null;
 const scope=record(input.scope);if(!scope)return null;input.scope=scope;
 return readRegionalGrantDraft(input);
}
// The previous policy is assumed to consume trusted ordinary DB JSON. Ensure
// no original object, array or Date projection can reach it. Only known
// scalar fields from descriptor copies and fresh canonical containers pass.
function scalar(value:unknown){return value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'?value:undefined;}
function fields(raw:unknown,names:readonly string[]):Record<string,unknown>|null{
 const r=record(raw);if(!r)return null;const out=emptyRecord();for(const name of names)out[name]=scalar(r[name]);return out;
}
function safeCreateProof(e:Record<string,unknown>,actorId:string,verifiedAt:string){
 const target=fields(e.targetUser,['id','role','sportAuthorityMode','customRoleId','isActive']);if(target)target.emailVerifiedAt=dateClone(record(e.targetUser)?.emailVerifiedAt);
 const series=fields(e.series,['code','kind','countryCode','isEnabled']);if(series){const country=record(e.series)?.country;series.country=country===null?null:fields(country,['code','isEnabled'])??undefined;}
 const stage=fields(e.stage,['id','status','isDeleted','registrationOpen']);if(stage)stage.season=fields(record(e.stage)?.season,['id','status','seriesCode']);
 const role=fields(e.role,['id','isSystem','globalUserCount']);if(role){const original=record(e.role);role.updatedAt=dateClone(original?.updatedAt);role.permissions=permissionSnapshot(original?.permissions);}
 return {actor:{id:actorId,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date(verifiedAt)},targetUser:target,series,stage:e.stage===null?null:stage??undefined,role};
}
type Kind='CREATE'|'WITHDRAW';
type ScopeKind='SERIES'|'STAGE';
type Status='DRAFT'|'WITHDRAWN';
type HeaderIdentity={id:string;targetUserId:string;scopeKind:ScopeKind;seriesCode:string;stageId:string|null;seasonId:string|null;roleId:string;roleUpdatedAt:string;rolePermissionDigest:string;createdByActorId:string;createdByVerifiedAt:string};
type HeaderPlan=HeaderIdentity&{seriesKind:'NATIONAL'|'INTERNATIONAL';countryCode:string|null;rolePermissionsSnapshot:Record<string,string[]>;desiredOperations:readonly string[];policyVersion:1;targetRole:'PARTICIPANT';targetAuthorityMode:'LEGACY_RU';targetVerifiedAt:string;createdByRole:'ADMIN';createdByAuthorityMode:'LEGACY_RU'};
type OperationPlan={id:string;draftId:string;kind:Kind;actorId:string;actorRole:'ADMIN';actorAuthorityMode:'LEGACY_RU';actorVerifiedAt:string;requestDigest:string;expectedRevision:0|1;resultRevision:1|2;resultStatus:Status};
type StatePlan={draftId:string;status:Status;revision:1|2;currentOperationId:string;liveTargetUserId:string|null;liveRoleId:string|null;liveSeriesCode:string|null;liveStageId:string|null};
const noWrites=()=>({effectivePermissions:[] as readonly never[],writes:[] as readonly never[]});
const deny=(code:string)=>({status:'DENIED' as const,code,...noWrites()});
const hold={status:'HOLD' as const,blocker:'DRAFT_LOCK_PROTOCOL_UNVERIFIED' as const};
function headerIdentity(value:unknown):HeaderIdentity|null{
 const raw=record(value);if(!raw||!uuid(raw.id)||!id(raw.targetUserId)||!series(raw.seriesCode)||!id(raw.roleId)||!digest(raw.rolePermissionDigest)||!id(raw.createdByActorId)||raw.targetUserId===raw.createdByActorId||!instant(raw.roleUpdatedAt)||!instant(raw.createdByVerifiedAt))return null;
 const scopeKind=raw.scopeKind,stageId=raw.stageId,seasonId=raw.seasonId;
 if(scopeKind==='SERIES'?(stageId!==null||seasonId!==null):scopeKind==='STAGE'?(!id(stageId)||!id(seasonId)):true)return null;
 return {id:raw.id,targetUserId:raw.targetUserId,scopeKind:scopeKind as ScopeKind,seriesCode:raw.seriesCode,stageId:stageId as string|null,seasonId:seasonId as string|null,roleId:raw.roleId,roleUpdatedAt:instant(raw.roleUpdatedAt)!,rolePermissionDigest:raw.rolePermissionDigest,createdByActorId:raw.createdByActorId,createdByVerifiedAt:instant(raw.createdByVerifiedAt)!};
}
/** V1 SQL digest from the existing migration candidate; no arbitrary JSON. */
export function regionalDraftRequestDigest(kind:Kind,operationId:string,actorId:string,expectedRevision:0|1,value:HeaderIdentity):string{
 const h=headerIdentity(value);if(!h||!uuid(operationId)||!id(actorId)||!(kind==='CREATE'&&expectedRevision===0||kind==='WITHDRAW'&&expectedRevision===1))throw new TypeError('Invalid regional draft digest fields');
 return createHash('sha256').update(JSON.stringify(['regional-grant-draft-operation',1,kind,operationId,actorId,h.id,expectedRevision,h.targetUserId,h.scopeKind,h.seriesCode,h.stageId,h.seasonId,h.roleId,h.roleUpdatedAt,h.rolePermissionDigest])).digest('hex');
}
function operationPlan(kind:Kind,operationId:string,actorId:string,verifiedAt:string,h:HeaderIdentity):OperationPlan{
 const expectedRevision=kind==='CREATE'?0:1;
 return {id:operationId,draftId:h.id,kind,actorId,actorRole:'ADMIN',actorAuthorityMode:'LEGACY_RU',actorVerifiedAt:verifiedAt,requestDigest:regionalDraftRequestDigest(kind,operationId,actorId,expectedRevision,h),expectedRevision,resultRevision:kind==='CREATE'?1:2,resultStatus:kind==='CREATE'?'DRAFT':'WITHDRAWN'};
}
function readReceipt(value:unknown,kind:Kind,operationId:string,actorId:string,h:HeaderIdentity){
 const raw=record(value);if(!raw||!instant(raw.actorVerifiedAt)||!instant(raw.createdAt))return null;
 // Compare the entire immutable receipt projection; do not compare historical
 // verified-at to today's timestamp (the same still-eligible account may be
 // re-verified). CREATE irrevocably matches its historical creator snapshot.
 const expected=operationPlan(kind,operationId,actorId,instant(raw.actorVerifiedAt)!,h);
 if(kind==='CREATE'&&(operationId!==h.id||actorId!==h.createdByActorId||expected.actorVerifiedAt!==h.createdByVerifiedAt))return null;
 for(const [key,value] of Object.entries(expected)){
  const actual=key==='actorVerifiedAt'?instant(raw[key]):raw[key];if(actual!==value)return null;
 }
 return {operationId,draftId:h.id,kind,revision:expected.resultRevision,status:expected.resultStatus,createdAt:instant(raw.createdAt)!};
}
function createState(h:HeaderIdentity):StatePlan{return {draftId:h.id,status:'DRAFT',revision:1,currentOperationId:h.id,liveTargetUserId:h.targetUserId,liveRoleId:h.roleId,liveSeriesCode:h.seriesCode,liveStageId:h.stageId};}
function withdrawnState(h:HeaderIdentity,operationId:string):StatePlan{return {draftId:h.id,status:'WITHDRAWN',revision:2,currentOperationId:operationId,liveTargetUserId:null,liveRoleId:null,liveSeriesCode:null,liveStageId:null};}
function sameState(raw:unknown,expected:StatePlan):boolean{const r=record(raw);return !!r&&Object.entries(expected).every(([k,v])=>r[k]===v);}

/** Input is existing exact CREATE shape. Evidence operation/header/state must
 * explicitly encode absence as null, never undefined or a failed lookup.
 * For a new operation duplicateActiveTuple must explicitly be false. Only
 * stored receipt replay is read-only and can succeed after old eligibility
 * has become stale. There is NO executable route to this planner. */
export function planRegionalDraftCreate(actorId:unknown,context:unknown,raw:unknown,evidence:unknown){
 const e=record(evidence)??emptyRecord();const verifiedAt=actorInstant(e.actor,actorId,context);
 if(!verifiedAt||!id(actorId))return deny('DRAFT_ADMIN_REQUIRED');
 const input=safeCreateInput(raw);if(!input||!instant(input.expectedRoleUpdatedAt)||input.targetUserId===actorId)return deny('DRAFT_INPUT_INVALID');
 if(e.operation!==null){
  const h=headerIdentity(e.header),code=input.scope.kind==='SERIES'?input.scope.seriesCode:input.scope.expectedSeriesCode;
  if(!h||h.id!==input.operationId||h.targetUserId!==input.targetUserId||h.roleId!==input.roleId||h.roleUpdatedAt!==input.expectedRoleUpdatedAt||h.scopeKind!==input.scope.kind||h.seriesCode!==code||h.stageId!==(input.scope.kind==='STAGE'?input.scope.stageId:null))return deny('DRAFT_OPERATION_CONFLICT');
  const receipt=readReceipt(e.operation,'CREATE',input.operationId,actorId,h);
  return receipt?{status:'REPLAY' as const,receipt,...noWrites()}:deny('DRAFT_OPERATION_CONFLICT');
 }
 if(e.header!==null||e.state!==null||e.duplicateActiveTuple!==false)return deny('DRAFT_STORAGE_PRECONDITION_UNPROVED');
 const proof=safeCreateProof(e,actorId,verifiedAt);const decision=validateRegionalGrantDraft(actorId,input,proof,context);
 if(decision.status!=='DRAFT_VALID')return deny(decision.code);
 const user=proof.targetUser??emptyRecord(),role=proof.role??emptyRecord(),seriesRow=proof.series??emptyRecord();
 const targetVerifiedAt=instant(user.emailVerifiedAt),kind=seriesRow.kind,countryCode=seriesRow.countryCode;
 const rolePermissionsSnapshot=permissionSnapshot(role.permissions);
 if(!targetVerifiedAt||!(kind==='NATIONAL'&&typeof countryCode==='string'&&/^[A-Z]{2}$/.test(countryCode)||kind==='INTERNATIONAL'&&countryCode===null)||!rolePermissionsSnapshot)return deny('DRAFT_EVIDENCE_INCONSISTENT');
 const season=record(proof.stage?.season)??emptyRecord(),seasonId=input.scope.kind==='STAGE'?season.id:null;
 if(input.scope.kind==='STAGE'&&!id(seasonId))return deny('DRAFT_EVIDENCE_INCONSISTENT');
 if(Buffer.byteLength(JSON.stringify(rolePermissionsSnapshot),'utf8')>8192)return deny('DRAFT_EVIDENCE_INCONSISTENT');
 const header:HeaderPlan={id:input.operationId,targetUserId:input.targetUserId,scopeKind:input.scope.kind,seriesCode:decision.target.seriesCode,seriesKind:kind,countryCode,stageId:input.scope.kind==='STAGE'?input.scope.stageId:null,seasonId:seasonId as string|null,roleId:input.roleId,roleUpdatedAt:input.expectedRoleUpdatedAt,rolePermissionsSnapshot,rolePermissionDigest:decision.rolePermissionDigest,desiredOperations:[...decision.desiredOperations],policyVersion:1,targetRole:'PARTICIPANT',targetAuthorityMode:'LEGACY_RU',targetVerifiedAt,createdByActorId:actorId,createdByRole:'ADMIN',createdByAuthorityMode:'LEGACY_RU',createdByVerifiedAt:verifiedAt};
 return {...hold,kind:'CREATE' as const,header,operation:operationPlan('CREATE',header.id,actorId,verifiedAt,header),state:createState(header),...noWrites()};
}
/** Terminal withdrawal only. Original receipt and exact active references
 * must be present for a fresh plan, but current target/role/series are NOT
 * required to remain eligible. The live references would only be cleared in
 * the same future transaction as the append-only withdrawal receipt. */
export function planRegionalDraftWithdraw(actorId:unknown,context:unknown,value:unknown,evidence:unknown){
 const e=record(evidence)??emptyRecord();const verifiedAt=actorInstant(e.actor,actorId,context);
 if(!verifiedAt||!id(actorId))return deny('DRAFT_ADMIN_REQUIRED');
 const raw=exact(value,['operationId','draftId','expectedRevision']);if(!raw||!uuid(raw.operationId)||!uuid(raw.draftId)||raw.operationId===raw.draftId||raw.expectedRevision!==1)return deny('DRAFT_INPUT_INVALID');
 const h=headerIdentity(e.header);
 if(e.operation!==null){
  if(!h||h.id!==raw.draftId)return deny('DRAFT_OPERATION_CONFLICT');
  const receipt=readReceipt(e.operation,'WITHDRAW',raw.operationId,actorId,h);
  return receipt?{status:'REPLAY' as const,receipt,...noWrites()}:deny('DRAFT_OPERATION_CONFLICT');
 }
 if(!h||h.id!==raw.draftId||!readReceipt(e.createOperation,'CREATE',h.id,h.createdByActorId,h)||!sameState(e.state,createState(h)))return deny('DRAFT_STALE_STATE');
 return {...hold,kind:'WITHDRAW' as const,operation:operationPlan('WITHDRAW',raw.operationId,actorId,verifiedAt,h),state:withdrawnState(h,raw.operationId),...noWrites()};
}
