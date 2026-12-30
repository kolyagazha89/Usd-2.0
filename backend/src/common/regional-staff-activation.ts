import {createHash} from 'node:crypto';
import {isDate,isProxy} from 'node:util/types';
import {draftCountryCode} from '../competition-contexts/draft-catalog-validation';
import {isRegionalStaffRole,regionalStaffRolePolicySnapshot,type RegionalStaffRole} from './regional-staff-role-templates';

/**
 * DORMANT regional staff activation/deactivation contract. No caller/route,
 * mutation, authority grant, migration, or effective authorization. All
 * evidence is a future trusted central transaction/verified-release
 * projection, NEVER a client submission. Shape/digest checks alone cannot
 * authenticate release evidence or make a transition safe.
 */
type Assignment={targetUserId:string;role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null;revision:string};
type Kind='ACTIVATE'|'DEACTIVATE';
type LifecycleInput={kind:Kind;operationId:string;activationId:string;assignment:Assignment;expectedPolicyDigest:string;expectedActivationReceiptDigest:string|null;expectedReleaseEvidenceDigest:string|null};
type ReceiptPlan={kind:Kind;operationId:string;activationId:string;actorId:string;actorRole:'ADMIN';actorAuthorityMode:'LEGACY_RU';actorVerifiedAt:string;assignment:Assignment;policyDigest:string;previousActivationReceiptDigest:string|null;releaseEvidenceDigest:string|null;releaseSha:string|null;requestDigest:string;resultStatus:'ACTIVE'|'DEACTIVATED'};
type ReceiptBody=ReceiptPlan&{createdAt:string;sessionRevocationDigest:string;verifiedWriteDigest:string};
type Receipt=ReceiptBody&{receiptDigest:string};
type State={activationId:string;status:'ACTIVE'|'DEACTIVATED';currentReceiptDigest:string};
type Rule=ReturnType<typeof regionalStaffRolePolicySnapshot>[number];
type RouteEvidence=Rule&{evidenceDigest:string};

const record=(value:unknown):Record<string,unknown>|null=>{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;
 const descriptors=Object.getOwnPropertyDescriptors(value);
 const out:Record<string,unknown>=Object.create(null);
 for(const key of Reflect.ownKeys(descriptors)){
  if(typeof key!=='string')return null;
  const desc=Object.getOwnPropertyDescriptor(value,key);
  if(!desc?.enumerable||!Object.hasOwn(desc,'value'))return null;
  out[key]=desc.value;
 }
 return out;
};
function exact(value:unknown,keys:readonly string[]){const r=record(value);return r&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k))?r:null;}
function denseArray(value:unknown,max:number):unknown[]|null{
 if(!value||typeof value!=='object'||isProxy(value)||!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype)return null;
 const len=Object.getOwnPropertyDescriptor(value,'length')?.value;
 if(!Number.isSafeInteger(len)||len<0||len>max||Reflect.ownKeys(value).length!==len+1)return null;
 const result:unknown[]=[];
 for(let i=0;i<len;i++){const desc=Object.getOwnPropertyDescriptor(value,String(i));if(!desc?.enumerable||!Object.hasOwn(desc,'value'))return null;result.push(desc.value);}
 return result;
}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const country=(v:unknown):v is string=>{try{return typeof v==='string'&&draftCountryCode(v)===v;}catch{return false;}};
const series=(v:unknown):v is string=>typeof v==='string'&&v!=='INT'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const hash=(tuple:unknown[])=>createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
const getTime=Date.prototype.getTime,toIso=Date.prototype.toISOString;
function dbInstant(value:unknown):string|null{
 if(!value||typeof value!=='object'||isProxy(value)||!isDate(value))return null;
 const ms=getTime.call(value);if(!Number.isFinite(ms))return null;const iso=toIso.call(new Date(ms));return canonicalInstant(iso)?iso:null;
}
function canonicalInstant(v:unknown):v is string{
 return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&v.slice(0,4)!=='0000'&&Number.isFinite(Date.parse(v))&&toIso.call(new Date(v))===v;
}
const assignmentKeys=['targetUserId','role','countryCode','seriesCode','stageId','revision'] as const;
function readAssignment(value:unknown):Assignment|null{
 const a=exact(value,assignmentKeys);
 if(!a||!id(a.targetUserId)||!isRegionalStaffRole(a.role)||!country(a.countryCode)||!series(a.seriesCode)||(a.seriesCode==='RU')!==(a.countryCode==='RU')||!uuid(a.revision)||(a.stageId!==null&&(!id(a.stageId)||a.role!=='JUDGE')))return null;
 return {targetUserId:a.targetUserId,role:a.role,countryCode:a.countryCode,seriesCode:a.seriesCode,stageId:a.stageId as string|null,revision:a.revision};
}
const assignmentTuple=(a:Assignment)=>[a.targetUserId,a.role,a.countryCode,a.seriesCode,a.stageId,a.revision];
const sameAssignment=(a:Assignment,b:Assignment)=>assignmentTuple(a).every((v,i)=>v===assignmentTuple(b)[i]);
function plannedRules(role:RegionalStaffRole,stageId:string|null){
 return regionalStaffRolePolicySnapshot(role).filter(row=>stageId===null||row.target!=='series');
}
/** Policy digest binds the exact closed operation/target-kind matrix and
 * its stage/country envelope; assignment identity is bound separately. */
export function regionalStaffPolicyDigest(role:RegionalStaffRole,stageId:string|null):string{
 if(!isRegionalStaffRole(role)||stageId!==null&&(!id(stageId)||role!=='JUDGE'))throw new TypeError('Invalid regional staff policy scope');
 return hash(['regional-staff-policy',1,role,stageId===null?'COUNTRY':'STAGE',plannedRules(role,stageId).map(row=>[row.operation,row.target])]);
}
function readInput(value:unknown):LifecycleInput|null{
 const r=exact(value,['kind','operationId','activationId','assignment','expectedPolicyDigest','expectedActivationReceiptDigest','expectedReleaseEvidenceDigest']);
 if(!r||(r.kind!=='ACTIVATE'&&r.kind!=='DEACTIVATE')||!uuid(r.operationId)||!uuid(r.activationId)||!digest(r.expectedPolicyDigest)||(r.expectedReleaseEvidenceDigest!==null&&!digest(r.expectedReleaseEvidenceDigest)))return null;
 const a=readAssignment(r.assignment);
 if(!a)return null;
 // Activation can only refer to the current installed template. Deactivation
 // uses the historical policy digest rather than repricing old authority.
 if(r.kind==='ACTIVATE'?(r.operationId!==r.activationId||r.expectedActivationReceiptDigest!==null):(r.operationId===r.activationId||!digest(r.expectedActivationReceiptDigest)||r.expectedReleaseEvidenceDigest!==null))return null;
 return {kind:r.kind,operationId:r.operationId,activationId:r.activationId,assignment:a,expectedPolicyDigest:r.expectedPolicyDigest,expectedActivationReceiptDigest:r.expectedActivationReceiptDigest as string|null,expectedReleaseEvidenceDigest:r.expectedReleaseEvidenceDigest as string|null};
}
export function regionalStaffLifecycleRequestDigest(actorId:string,value:unknown):string{
 const r=readInput(value);if(!id(actorId)||!r||r.assignment.targetUserId===actorId)throw new TypeError('Invalid regional staff request digest fields');
 return hash(['regional-staff-lifecycle-request',1,actorId,r.kind,r.operationId,r.activationId,assignmentTuple(r.assignment),r.expectedPolicyDigest,r.expectedActivationReceiptDigest,r.expectedReleaseEvidenceDigest]);
}
const receiptKeys=['kind','operationId','activationId','actorId','actorRole','actorAuthorityMode','actorVerifiedAt','assignment','policyDigest','previousActivationReceiptDigest','releaseEvidenceDigest','releaseSha','requestDigest','resultStatus','createdAt','sessionRevocationDigest','verifiedWriteDigest'] as const;
function receiptBody(value:unknown):ReceiptBody|null{
 const r=exact(value,receiptKeys);
 if(!r||!id(r.actorId)||r.actorRole!=='ADMIN'||r.actorAuthorityMode!=='LEGACY_RU'||!digest(r.sessionRevocationDigest)||!digest(r.verifiedWriteDigest)||!canonicalInstant(r.actorVerifiedAt)||!canonicalInstant(r.createdAt)||r.actorVerifiedAt>r.createdAt||!digest(r.requestDigest))return null;
 const input=readInput({kind:r.kind,operationId:r.operationId,activationId:r.activationId,assignment:r.assignment,expectedPolicyDigest:r.policyDigest,expectedActivationReceiptDigest:r.previousActivationReceiptDigest,expectedReleaseEvidenceDigest:r.releaseEvidenceDigest});
 if(!input||(input.kind==='ACTIVATE'?(!digest(r.releaseEvidenceDigest)||typeof r.releaseSha!=='string'||! /^[a-f0-9]{40}$/.test(r.releaseSha)):r.releaseSha!==null)||input.assignment.targetUserId===r.actorId||r.requestDigest!==regionalStaffLifecycleRequestDigest(r.actorId,input)||r.resultStatus!==(input.kind==='ACTIVATE'?'ACTIVE':'DEACTIVATED'))return null;
 return {kind:input.kind,operationId:input.operationId,activationId:input.activationId,actorId:r.actorId,actorRole:'ADMIN',actorAuthorityMode:'LEGACY_RU',actorVerifiedAt:r.actorVerifiedAt,assignment:input.assignment,policyDigest:input.expectedPolicyDigest,previousActivationReceiptDigest:input.expectedActivationReceiptDigest,releaseEvidenceDigest:input.expectedReleaseEvidenceDigest,releaseSha:r.releaseSha as string|null,requestDigest:r.requestDigest,resultStatus:r.resultStatus as 'ACTIVE'|'DEACTIVATED',createdAt:r.createdAt,sessionRevocationDigest:r.sessionRevocationDigest,verifiedWriteDigest:r.verifiedWriteDigest};
}
export function regionalStaffLifecycleReceiptDigest(value:unknown):string{
 const r=receiptBody(value);if(!r)throw new TypeError('Invalid regional staff receipt');
 return hash(['regional-staff-lifecycle-receipt',1,r.kind,r.operationId,r.activationId,r.actorId,r.actorRole,r.actorAuthorityMode,r.actorVerifiedAt,assignmentTuple(r.assignment),r.policyDigest,r.previousActivationReceiptDigest,r.releaseEvidenceDigest,r.releaseSha,r.requestDigest,r.resultStatus,r.createdAt,r.sessionRevocationDigest,r.verifiedWriteDigest]);
}
function readReceipt(value:unknown):Receipt|null{
 const r=exact(value,[...receiptKeys,'receiptDigest']);if(!r||!digest(r.receiptDigest))return null;
 const body=receiptBody(Object.fromEntries(receiptKeys.map(key=>[key,r[key]])));if(!body||regionalStaffLifecycleReceiptDigest(body)!==r.receiptDigest)return null;
 return {...body,receiptDigest:r.receiptDigest};
}
function readState(value:unknown):State|null{
 const r=exact(value,['activationId','status','currentReceiptDigest']);if(!r||!uuid(r.activationId)||!digest(r.currentReceiptDigest)||(r.status!=='ACTIVE'&&r.status!=='DEACTIVATED'))return null;
 return {activationId:r.activationId,status:r.status,currentReceiptDigest:r.currentReceiptDigest};
}
function stateMatches(state:State|null,receipt:Receipt){return state?.activationId===receipt.activationId&&state.status===receipt.resultStatus&&state.currentReceiptDigest===receipt.receiptDigest;}
const checksKeys=['sdk','lan','rollback','sessionDrain','scopeIsolation','privacyErasure','auditRetention','transactionalLocks'] as const;
type Checks=Record<typeof checksKeys[number],string>;
type ReadinessBody={releaseSha:string;policyDigest:string;assignment:Assignment;routeCoverage:RouteEvidence[];checks:Checks};
const readinessKeys=['releaseSha','policyDigest','assignment','routeCoverage','checks'] as const;
function readReadinessBody(value:unknown):ReadinessBody|null{
 const r=exact(value,readinessKeys);
 if(!r||typeof r.releaseSha!=='string'||!/^[a-f0-9]{40}$/.test(r.releaseSha)||!digest(r.policyDigest))return null;
 const a=readAssignment(r.assignment),rows=denseArray(r.routeCoverage,64),checks=exact(r.checks,checksKeys);
 if(!a||!rows||!checks||!checksKeys.every(k=>digest(checks[k])))return null;
 const routeCoverage:RouteEvidence[]=[];
 for(const raw of rows){
  const row=exact(raw,['operation','target','evidenceDigest']);
  if(!row||typeof row.operation!=='string'||!/^[A-Za-z][A-Za-z.]{1,63}$/.test(row.operation)||!digest(row.evidenceDigest)||(row.target!=='series'&&row.target!=='stage'&&row.target!=='stageDraft'))return null;
  routeCoverage.push({operation:row.operation,target:row.target,evidenceDigest:row.evidenceDigest});
 }
 const sorted=routeCoverage.sort((x,y)=>x.operation<y.operation?-1:x.operation>y.operation?1:0);
 if(new Set(sorted.map(row=>row.operation)).size!==sorted.length)return null;
 return {releaseSha:r.releaseSha,policyDigest:r.policyDigest,assignment:a,routeCoverage:sorted,checks:Object.fromEntries(checksKeys.map(key=>[key,checks[key]])) as Checks};
}
export function regionalStaffReadinessDigest(value:unknown):string{
 const r=readReadinessBody(value);if(!r)throw new TypeError('Invalid regional staff readiness bundle');
 return hash(['regional-staff-release-evidence',1,r.releaseSha,r.policyDigest,assignmentTuple(r.assignment),r.routeCoverage.map(row=>[row.operation,row.target,row.evidenceDigest]),checksKeys.map(key=>[key,r.checks[key]])]);
}
function readinessMatches(value:unknown,input:LifecycleInput){
 const r=exact(value,[...readinessKeys,'bundleDigest']);if(!r||!digest(r.bundleDigest))return false;
 const body=readReadinessBody(Object.fromEntries(readinessKeys.map(k=>[k,r[k]])));
 if(!body||regionalStaffReadinessDigest(body)!==r.bundleDigest||body.policyDigest!==input.expectedPolicyDigest||!sameAssignment(body.assignment,input.assignment))return false;
 const expected=plannedRules(input.assignment.role,input.assignment.stageId);
 return r.bundleDigest===input.expectedReleaseEvidenceDigest&&expected.length===body.routeCoverage.length&&expected.every((row,i)=>row.operation===body.routeCoverage[i].operation&&row.target===body.routeCoverage[i].target)?{releaseSha:body.releaseSha,bundleDigest:r.bundleDigest}:false;
}
function actorEvidence(raw:unknown,actorId:unknown,context:unknown):string|null{
 const a=record(raw);
 if(context!=='CENTRAL'||!id(actorId)||!a||a.id!==actorId||a.role!=='ADMIN'||a.sportAuthorityMode!=='LEGACY_RU'||a.isActive!==true)return null;
 return dbInstant(a.emailVerifiedAt);
}
function registryBlockers(raw:unknown,a:Assignment):string[]|null{
 const registry=exact(raw,['country','series','stage']),c=record(registry?.country),s=record(registry?.series);
 if(!registry||!c||!s||c.code!==a.countryCode||s.code!==a.seriesCode||s.kind!=='NATIONAL'||s.countryCode!==a.countryCode||typeof c.isEnabled!=='boolean'||typeof s.isEnabled!=='boolean')return null;
 const blockers:string[]=[];
 if(!c.isEnabled||!s.isEnabled)blockers.push('COUNTRY_OR_SERIES_DISABLED');
 if(a.stageId===null){if(registry.stage!==null)return null;}
 else{
  const stage=record(registry.stage),season=record(stage?.season);
  if(!stage||!season||stage.id!==a.stageId||!id(season.id)||(season.seriesCode===null?'RU':season.seriesCode)!==a.seriesCode||
     typeof stage.isDeleted!=='boolean'||!['DRAFT','PUBLISHED','COMPLETED','CANCELLED'].some(status=>stage.status===status))return null;
  // Draft/completed stage judge activation policy is not established.
  if(stage.isDeleted||stage.status!=='PUBLISHED')blockers.push('STAGE_ACTIVE_JUDGING_POLICY_UNPROVED');
 }
 return blockers;
}
function inventoryMatches(value:unknown,expected:'EMPTY'|'MANAGED',input:LifecycleInput){
 const g=exact(value,['seriesCount','stageCount','managedActivationId','managedPolicyDigest','managedAssignment']);
 if(!g)return false;
 if(expected==='EMPTY')return g.seriesCount===0&&g.stageCount===0&&g.managedActivationId===null&&g.managedPolicyDigest===null&&g.managedAssignment===null;
 const actual=readAssignment(g.managedAssignment);
 return !!actual&&sameAssignment(actual,input.assignment)&&g.seriesCount===(input.assignment.stageId===null?1:0)&&g.stageCount===(input.assignment.stageId===null?0:1)&&g.managedActivationId===input.activationId&&g.managedPolicyDigest===input.expectedPolicyDigest;
}
const noAuthority=()=>({activationAuthorized:false as const,effectivePermissions:[] as readonly never[],writes:[] as readonly never[]});
const deny=(code:string)=>({status:'DENIED' as const,code,...noAuthority()});
const evidenceKeys=['actor','target','draft','registry','state','operation','activationReceipt','grantInventory','readiness'] as const;
const obligationsCommon=['FRESH_CENTRAL_ADMIN_AND_TARGET_UNDER_SORTED_AUTHORITY_LOCKS','RECHECK_CANONICAL_DATABASE_SCOPE_IN_TRANSACTION','REVOKE_ALL_TARGET_REFRESH_SESSION_FAMILIES','RECHECK_SESSION_ISSUANCE_AND_INFLIGHT_REQUESTS_IN_TRANSACTION','ATOMIC_COMPARE_AND_SWAP_AND_AUDIT_RECEIPT','EXACT_MANAGED_GRANT_NO_OTHER_AUTHORITY'] as const;
function commonPlan(input:LifecycleInput,actorId:string,verifiedAt:string,releaseSha:string|null):ReceiptPlan{
 return {kind:input.kind,operationId:input.operationId,activationId:input.activationId,actorId,actorRole:'ADMIN',actorAuthorityMode:'LEGACY_RU',actorVerifiedAt:verifiedAt,assignment:input.assignment,policyDigest:input.expectedPolicyDigest,previousActivationReceiptDigest:input.expectedActivationReceiptDigest,releaseEvidenceDigest:input.expectedReleaseEvidenceDigest,releaseSha,requestDigest:regionalStaffLifecycleRequestDigest(actorId,input),resultStatus:input.kind==='ACTIVATE'?'ACTIVE':'DEACTIVATED'};
}
function matchingActivation(value:unknown,input:LifecycleInput){
 const receipt=readReceipt(value);
 if(!receipt||receipt.kind!=='ACTIVATE'||receipt.activationId!==input.activationId||!sameAssignment(receipt.assignment,input.assignment)||receipt.policyDigest!==input.expectedPolicyDigest)return null;
 return receipt;
}

/** Never emits an executable write plan. Even complete *shaped* evidence
 * cannot remove the adapter blocker. Replays state receipts only, never
 * current authority. Registry enablement is required for activation, not
 * for terminal revocation of a previously exact managed assignment. */
export function planRegionalStaffLifecycle(actorId:unknown,context:unknown,raw:unknown,proof:unknown){
 const e=exact(proof,evidenceKeys);
 const verifiedAt=actorEvidence(e?.actor,actorId,context);
 if(!e||!verifiedAt||!id(actorId))return deny('CENTRAL_ADMIN_EVIDENCE_REQUIRED');
 const input=readInput(raw);
 if(!input||input.assignment.targetUserId===actorId)return deny('REGIONAL_STAFF_INPUT_INVALID');
 const target=record(e.target);
 if(!target||target.id!==input.assignment.targetUserId)return deny('TARGET_IDENTITY_UNAVAILABLE');
 const state=readState(e.state);
 if(e.state!==null&&!state)return deny('LIFECYCLE_STATE_INVALID');
 const requestDigest=regionalStaffLifecycleRequestDigest(actorId,input);

 if(e.operation!==null){
  const receipt=readReceipt(e.operation);
  if(!receipt||receipt.operationId!==input.operationId||receipt.actorId!==actorId||receipt.requestDigest!==requestDigest||!stateMatches(state,receipt))return deny('OPERATION_RECEIPT_CONFLICT');
  // Historical receipts are not reusable after superseding lifecycle state.
  // Read only; current role, eligibility and scope must not be inferred.
  if(input.kind==='ACTIVATE'){
   const activation=matchingActivation(e.activationReceipt,input);
   if(!activation||activation.receiptDigest!==receipt.receiptDigest)return deny('ACTIVATION_RECEIPT_CONFLICT');
  }else{
   const activation=matchingActivation(e.activationReceipt,input);
   if(!activation||activation.receiptDigest!==input.expectedActivationReceiptDigest||receipt.createdAt<activation.createdAt)return deny('ACTIVATION_RECEIPT_CONFLICT');
  }
  return {status:'REPLAY' as const,receipt,currentAuthority:'NOT_EVALUATED' as const,...noAuthority()};
 }

 const blockers=['TRANSACTIONAL_ADAPTER_NOT_INSTALLED'];
 let releaseSha:string|null=null;
 if(input.kind==='ACTIVATE'){
  if(state!==null||e.activationReceipt!==null)return deny('LIFECYCLE_STATE_CONFLICT');
  if(input.expectedPolicyDigest!==regionalStaffPolicyDigest(input.assignment.role,input.assignment.stageId))return deny('POLICY_DIGEST_STALE');
  if(target.role!=='PARTICIPANT'||target.sportAuthorityMode!=='LEGACY_RU'||target.customRoleId!==null||target.isActive!==true||!dbInstant(target.emailVerifiedAt)||!inventoryMatches(e.grantInventory,'EMPTY',input))return deny('TARGET_AUTHORITY_OVERLAP_OR_INELIGIBLE');
  const draft=readAssignment(e.draft);
  if(!draft||!sameAssignment(draft,input.assignment))return deny('DRAFT_REVISION_OR_SCOPE_STALE');
  const scope=registryBlockers(e.registry,input.assignment);
  if(!scope)return deny('REGISTRY_SCOPE_INVALID');
  blockers.push(...scope);
  if(e.readiness===null){
   blockers.push('RELEASE_READINESS_UNPROVED');
  }else{
   const release=readinessMatches(e.readiness,input);if(!release)return deny('RELEASE_EVIDENCE_INVALID_OR_INCOMPLETE');
   releaseSha=release.releaseSha;
  }
 }else{
  const activation=matchingActivation(e.activationReceipt,input);
  if(!activation||activation.receiptDigest!==input.expectedActivationReceiptDigest||!stateMatches(state,activation))return deny('ACTIVATION_RECEIPT_OR_STATE_STALE');
  if(target.role!=='PARTICIPANT'||target.sportAuthorityMode!=='SCOPED'||target.customRoleId!==null||!inventoryMatches(e.grantInventory,'MANAGED',input))return deny('EXACT_MANAGED_GRANT_UNPROVED');
  // No requirement for current draft, enabled country, or full feature
  // readiness: those must never prevent revoking a known old assignment.
  // Transactional adapter and independent verified containment remain HOLD.
  blockers.push('DEACTIVATION_CONTAINMENT_UNPROVED');
 }
 return {status:'HOLD' as const,blockers,prospectiveReceipt:commonPlan(input,actorId,verifiedAt,releaseSha),
  obligations:[...obligationsCommon,...(input.kind==='ACTIVATE'?['NO_LEGACY_CUSTOM_ROLE_OR_OTHER_GRANTS','SEPARATE_APPROVED_SCOPED_ACTIVATION']:['RETAIN_SCOPED_PARTICIPANT_WITHOUT_GRANTS','TERMINAL_REVOCATION_NO_AUTOMATIC_RESTORE'])],
  ...noAuthority()};
}
