import {createHash} from 'node:crypto';
import type {SportAuthorityOperation} from './sport-authority';

/** Pure desired-policy validation only. Never insert into the effective grant
 * tables or alter the User mode from this module. The eventual draft service
 * must load actual DB rows in one authorized snapshot, and activation must be
 * a separate reviewed lifecycle with its own operation/readiness evidence. */
export type RegionalDraftScope={kind:'SERIES';seriesCode:string}|{kind:'STAGE';stageId:string;expectedSeriesCode:string};
export type RegionalGrantDraftInput={operationId:string;targetUserId:string;roleId:string;expectedRoleUpdatedAt:string;scope:RegionalDraftScope};
type Permission='view'|'create'|'update'|'delete';
type Rule={target:'series'|'stage';requirements:readonly [string,Permission][]};
const rule=(target:Rule['target'],module:string,permission:Permission):Rule=>({target,requirements:[[module,permission]]});
// Closed desired operation list, reviewed against sport-authority.ts. No
// ADMIN-only result correction/deletion/import or record assignment, no site,
// user/admin, finance, commercial, global participant or sanction mutation.
const desiredRules={
 'seasons.view':rule('series','seasons','view'),
 'seasons.create':rule('series','seasons','create'),
 'seasons.update':rule('series','seasons','update'),
 'stages.list':rule('series','stages','view'),
 'stages.view':rule('stage','stages','view'),
 'stages.create':rule('series','stages','create'),
 'stages.update':rule('stage','stages','update'),
 'stages.delete':rule('stage','stages','delete'), // soft cancellation only
 'registrations.view':rule('stage','registrations','view'),
 'registrations.create':rule('stage','registrations','create'),
 'registrations.update':rule('stage','registrations','update'),
 'registrations.cancel':rule('stage','registrations','delete'),
 'registrations.availableCars':{target:'stage',requirements:[['registrations','create'],['inspections','view'],['participants','view']]},
 'inspections.view':rule('stage','inspections','view'),
 'inspections.create':rule('stage','inspections','create'),
 'inspections.update':rule('stage','inspections','update'),
 'inspections.delete':rule('stage','inspections','delete'),
 'results.view':rule('stage','results','view'),
 'results.create':rule('stage','results','create'),
 'records.view':rule('series','records','view'),
 'statistics.stageView':rule('stage','statistics','view'),
 'statistics.seriesView':rule('series','statistics','view'),
 'disqualifications.stageView':rule('stage','disqualifications','view'),
} as const satisfies Partial<Record<SportAuthorityOperation,Rule>>;
const actionSet=new Set<string>(['view','create','update','delete']);
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v:Record<string,unknown>,key:string)=>Object.prototype.hasOwnProperty.call(v,key)?v[key]:undefined;
const dataKeys=(v:Record<string,unknown>)=>Reflect.ownKeys(v).every(key=>typeof key==='string'&&Object.getOwnPropertyDescriptor(v,key)?.enumerable===true&&Object.prototype.hasOwnProperty.call(Object.getOwnPropertyDescriptor(v,key),'value'));
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>plain(v)&&dataKeys(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validSeries=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const validCountry=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v);
const validUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const verified=(v:unknown):v is Date=>v instanceof Date&&Number.isFinite(v.getTime());
const canonicalInstant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function readRegionalGrantDraft(raw:unknown):RegionalGrantDraftInput|null{
 if(!exact(raw,['operationId','targetUserId','roleId','expectedRoleUpdatedAt','scope'])||!validUuid(raw.operationId)||!validId(raw.targetUserId)||!validId(raw.roleId)||!canonicalInstant(raw.expectedRoleUpdatedAt))return null;
 const scope=raw.scope;let normalized:RegionalDraftScope;
 if(exact(scope,['kind','seriesCode'])&&scope.kind==='SERIES'&&validSeries(scope.seriesCode))normalized={kind:'SERIES',seriesCode:scope.seriesCode};
 else if(exact(scope,['kind','stageId','expectedSeriesCode'])&&scope.kind==='STAGE'&&validId(scope.stageId)&&validSeries(scope.expectedSeriesCode))normalized={kind:'STAGE',stageId:scope.stageId,expectedSeriesCode:scope.expectedSeriesCode};
 else return null;
 return {operationId:raw.operationId,targetUserId:raw.targetUserId,roleId:raw.roleId,expectedRoleUpdatedAt:raw.expectedRoleUpdatedAt,scope:normalized};
}
function desiredPermissions(raw:unknown,kind:RegionalDraftScope['kind']){
 if(!plain(raw)||!dataKeys(raw))return null;
 const pairs=new Set<string>();
 for(const [module,actions] of Object.entries(raw)){
  if(!Array.isArray(actions)||!actions.length)return null;
  for(const action of actions){
   if(typeof action!=='string'||!actionSet.has(action))return null;
   const pair=module+'.'+action;if(pairs.has(pair))return null;pairs.add(pair);
  }
 }
 if(!pairs.size)return null;
 const operations:SportAuthorityOperation[]=[],consumed=new Set<string>();
 for(const [operation,entry] of Object.entries(desiredRules) as [SportAuthorityOperation,Rule][]){
  if(kind==='STAGE'&&entry.target!=='stage')continue;
  const required=entry.requirements.map(([module,action])=>module+'.'+action);
  if(required.every(pair=>pairs.has(pair))){operations.push(operation);required.forEach(pair=>consumed.add(pair));}
 }
 // No silently discarded permission, especially participants.view without the
 // complete gate bundle. A draft can only request explicitly reviewed operations.
 if(!operations.length||[...pairs].some(pair=>!consumed.has(pair)))return null;
 return {operations:operations.sort(),pairs:[...pairs].sort()};
}
type Denial='DRAFT_INPUT_INVALID'|'DRAFT_ADMIN_REQUIRED'|'DRAFT_TARGET_NOT_DORMANT'|'DRAFT_SERIES_UNAVAILABLE'|'DRAFT_STAGE_UNAVAILABLE'|'DRAFT_ROLE_UNAVAILABLE'|'DRAFT_ROLE_PERMISSIONS_INVALID';
const deny=(code:Denial)=>({status:'DENIED' as const,code});
/** Context must be supplied explicitly from the trusted execution boundary.
 * Missing/unknown context is denied, even for an administrator. A positive
 * decision carries only desired, dormant operations, never effective grants. */
export function validateRegionalGrantDraft(actorId:unknown,raw:unknown,proof:unknown,context:unknown){
 const input=readRegionalGrantDraft(raw);
 if(!input)return deny('DRAFT_INPUT_INVALID');
 const actual=plain(proof)?proof:{};
 const actor=own(actual,'actor');
 if(context!=='CENTRAL'||!validId(actorId)||!plain(actor)||own(actor,'id')!==actorId||own(actor,'role')!=='ADMIN'||own(actor,'sportAuthorityMode')!=='LEGACY_RU'||own(actor,'isActive')!==true||!verified(own(actor,'emailVerifiedAt')))return deny('DRAFT_ADMIN_REQUIRED');
 const user=own(actual,'targetUser');
 if(!plain(user)||own(user,'id')!==input.targetUserId||own(user,'role')!=='PARTICIPANT'||own(user,'sportAuthorityMode')!=='LEGACY_RU'||own(user,'customRoleId')!==null||own(user,'isActive')!==true||!verified(own(user,'emailVerifiedAt')))return deny('DRAFT_TARGET_NOT_DORMANT');
 const code=input.scope.kind==='SERIES'?input.scope.seriesCode:input.scope.expectedSeriesCode;
 const series=own(actual,'series');
 if(code==='RU'||!plain(series)||own(series,'code')!==code||own(series,'isEnabled')!==false)return deny('DRAFT_SERIES_UNAVAILABLE');
 const country=own(series,'country'),countryCode=own(series,'countryCode'),seriesKind=own(series,'kind');
 if(seriesKind==='NATIONAL'){
  if(!validCountry(countryCode)||!plain(country)||own(country,'code')!==countryCode||own(country,'isEnabled')!==false)return deny('DRAFT_SERIES_UNAVAILABLE');
 }else if(seriesKind!=='INTERNATIONAL'||countryCode!==null||country!==null)return deny('DRAFT_SERIES_UNAVAILABLE');
 const stage=own(actual,'stage');
 if(input.scope.kind==='STAGE'){
  if(!plain(stage)||own(stage,'id')!==input.scope.stageId||own(stage,'status')!=='DRAFT'||own(stage,'isDeleted')!==false||own(stage,'registrationOpen')!==false)return deny('DRAFT_STAGE_UNAVAILABLE');
  const season=own(stage,'season');
  if(!plain(season)||!validId(own(season,'id'))||own(season,'status')!=='DRAFT'||own(season,'seriesCode')!==code)return deny('DRAFT_STAGE_UNAVAILABLE');
 }else if(stage!==null)return deny('DRAFT_STAGE_UNAVAILABLE');
 const role=own(actual,'role');
 if(!plain(role)||own(role,'id')!==input.roleId||own(role,'isSystem')!==false||own(role,'globalUserCount')!==0)return deny('DRAFT_ROLE_UNAVAILABLE');
 const revision=own(role,'updatedAt');
 if(!verified(revision)||revision.toISOString()!==input.expectedRoleUpdatedAt)return deny('DRAFT_ROLE_UNAVAILABLE');
 const permissions=desiredPermissions(own(role,'permissions'),input.scope.kind);
 if(!permissions)return deny('DRAFT_ROLE_PERMISSIONS_INVALID');
 const target=input.scope.kind==='SERIES'?{kind:'SERIES' as const,seriesCode:code}:{kind:'STAGE' as const,seriesCode:code,stageId:input.scope.stageId};
 const rolePermissionDigest=createHash('sha256').update(JSON.stringify(['regional-grant-draft-role',1,input.roleId,input.expectedRoleUpdatedAt,input.scope.kind,permissions.pairs,permissions.operations])).digest('hex');
 return {status:'DRAFT_VALID' as const,operationId:input.operationId,targetUserId:input.targetUserId,roleId:input.roleId,expectedRoleUpdatedAt:input.expectedRoleUpdatedAt,target,rolePermissionDigest,desiredOperations:permissions.operations,effectivePermissions:[] as readonly never[]};
}
