/** Pure regional authority foundation. Not a route guard and not enabled yet.
 * Callers must load the fresh actor/grants/role JSON from the database, and
 * resolve the target from the actual stage/season/registration/result relation
 * inside the operation's authoritative read or write transaction. Never accept
 * scope or operation from an unverified request body, URL or JWT claim. */
export type SportSeriesCode = 'RU'|'KZ'|'INT';
export type SportAuthorityMode = 'LEGACY_RU'|'SCOPED';
export type CanonicalSportTarget = {seriesCode:SportSeriesCode;stageId?:string};

type PermissionAction='view'|'create'|'update'|'delete';
type Requirement={module:string;action:PermissionAction};
type Rule={target:'series'|'stage';requirements:readonly Requirement[];adminOnly?:true};
const rule=(target:Rule['target'],module:string,action:PermissionAction,adminOnly?:true):Rule=>({target,requirements:[{module,action}],...(adminOnly?{adminOnly}:{})});

// Closed semantic operation catalogue. New routes are denied until explicitly
// reviewed. Similar HTTP verbs are not interchangeable (e.g. result creation
// and BassRace bulk import). Global identity/admin/finance are not in this map.
const rules={
  'seasons.view':rule('series','seasons','view'),
  'seasons.create':rule('series','seasons','create'),
  'seasons.update':rule('series','seasons','update'),
  'stages.list':rule('series','stages','view'),
  'stages.view':rule('stage','stages','view'),
  'stages.create':rule('series','stages','create'),
  'stages.update':rule('stage','stages','update'),
  // Stage deletion is an audited soft cancellation, not permanent deletion.
  'stages.delete':rule('stage','stages','delete'),
  'registrations.view':rule('stage','registrations','view'),
  'registrations.create':rule('stage','registrations','create'),
  'registrations.update':rule('stage','registrations','update'),
  'registrations.cancel':rule('stage','registrations','delete'),
  // Gate continuation is explicitly stage-bound, never a global garage lookup.
  'registrations.availableCars':{target:'stage',requirements:[{module:'registrations',action:'create'},{module:'inspections',action:'view'},{module:'participants',action:'view'}]},
  'inspections.view':rule('stage','inspections','view'),
  'inspections.create':rule('stage','inspections','create'),
  'inspections.update':rule('stage','inspections','update'),
  'inspections.delete':rule('stage','inspections','delete'),
  'results.view':rule('stage','results','view'),
  'results.create':rule('stage','results','create'),
  // Existing ADMIN-only sporting mutations cannot be delegated by role JSON.
  'results.update':rule('stage','results','update',true),
  'results.delete':rule('stage','results','delete',true),
  'results.importBassRace':rule('stage','results','create',true),
  'records.view':rule('series','records','view'),
  'records.assign':rule('series','records','update',true),
  'statistics.stageView':rule('stage','statistics','view'),
  'statistics.seriesView':rule('series','statistics','view'),
  // No FORMAT/SEASON sanction mutations are delegated by this foundation.
  'disqualifications.stageView':rule('stage','disqualifications','view'),
} as const satisfies Record<string,Rule>;
export type SportAuthorityOperation=keyof typeof rules;

/** A role relation must identify the exact role referenced by the fresh grant. */
export type SportAuthorityRole={id:string;permissions:unknown};
export type SportSeriesGrant={userId:string;seriesCode:string;roleId:string;role:SportAuthorityRole};
export type SportStageGrant={userId:string;stageId:string;roleId:string;role:SportAuthorityRole;stage:{id:string;season:{seriesCode:string|null}}};
export type SportAuthorityActor={
  id:string;role:'ADMIN'|'PARTICIPANT';sportAuthorityMode:SportAuthorityMode;
  isActive:boolean;emailVerifiedAt:Date|string|null;
  customRoleId?:string|null;customRole?:SportAuthorityRole|null;
  seriesRoleGrants?:readonly SportSeriesGrant[];stageRoleGrants?:readonly SportStageGrant[];
};

function object(value:unknown):value is Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const prototype=Object.getPrototypeOf(value);
  return prototype===Object.prototype||prototype===null;
}
function own(value:Record<string,unknown>,key:string):unknown {
  return Object.prototype.hasOwnProperty.call(value,key)?value[key]:undefined;
}
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const validSeries=(value:unknown):value is SportSeriesCode=>value==='RU'||value==='KZ'||value==='INT';
/** Only use this after loading the existing season row. Null is proven legacy
 * RU; undefined (missing projection), empty or unknown values fail closed. */
export function canonicalSportSeries(loaded:unknown):SportSeriesCode|null {
  return loaded===null?'RU':validSeries(loaded)?loaded:null;
}
function verified(value:unknown):boolean {
  return value instanceof Date?Number.isFinite(value.getTime()):typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
}
function readTarget(input:unknown,kind:Rule['target']):CanonicalSportTarget|null {
  if(!object(input))return null;
  const seriesCode=own(input,'seriesCode'),stageId=own(input,'stageId');
  // A service passes a normalized canonical code, never implicit/default RU.
  if(!validSeries(seriesCode))return null;
  if(kind==='stage')return validId(stageId)?{seriesCode,stageId}:null;
  return stageId===undefined?{seriesCode}:null;
}
function allows(permissions:unknown,requirements:readonly Requirement[]):boolean {
  if(!object(permissions))return false;
  return requirements.every(({module,action})=>{
    const value=own(permissions,module);
    // Match existing RolesGuard per-module semantics; no global '*', inherited
    // keys, truthy strings or wildcard action keys are recognized.
    if(Array.isArray(value))return value.includes(action)||value.includes('*');
    if(!object(value))return false;
    const permission=own(value,action);
    return permission===true||permission==='*';
  });
}
function roleAllows(role:unknown,roleId:unknown,requirements:readonly Requirement[]):boolean {
  return validId(roleId)&&object(role)&&own(role,'id')===roleId&&allows(own(role,'permissions'),requirements);
}
function seriesAllows(grant:unknown,actorId:string,target:CanonicalSportTarget,requirements:readonly Requirement[]):boolean {
  return object(grant)&&own(grant,'userId')===actorId&&own(grant,'seriesCode')===target.seriesCode
    &&roleAllows(own(grant,'role'),own(grant,'roleId'),requirements);
}
function stageAllows(grant:unknown,actorId:string,target:CanonicalSportTarget,requirements:readonly Requirement[]):boolean {
  if(!target.stageId||!object(grant)||own(grant,'userId')!==actorId||own(grant,'stageId')!==target.stageId)return false;
  const stage=own(grant,'stage');
  if(!object(stage)||own(stage,'id')!==target.stageId)return false;
  const season=own(stage,'season');
  return object(season)&&canonicalSportSeries(own(season,'seriesCode'))===target.seriesCode
    &&roleAllows(own(grant,'role'),own(grant,'roleId'),requirements);
}

/** Does one fresh actor/role/scope tuple authorize the whole sporting operation?
 * No grants are provisioned here and no country enablement is inferred. The
 * activation gate, LAN pin, anti-abuse rules, ownership, business state, and
 * explicitly authorized operation must still be enforced independently. */
export function canUseSportAuthority(actor:unknown,target:unknown,operation:unknown):boolean {
  if(!object(actor)||typeof operation!=='string'||!Object.prototype.hasOwnProperty.call(rules,operation))return false;
  const actorId=own(actor,'id'),systemRole=own(actor,'role'),mode=own(actor,'sportAuthorityMode');
  if(!validId(actorId)||own(actor,'isActive')!==true||!verified(own(actor,'emailVerifiedAt'))||
    (systemRole!=='ADMIN'&&systemRole!=='PARTICIPANT'))return false;
  const selected:Rule=rules[operation as SportAuthorityOperation];
  const canonical=readTarget(target,selected.target);
  if(!canonical)return false;
  if(mode==='LEGACY_RU'){
    if(canonical.seriesCode!=='RU')return false;
    if(systemRole==='ADMIN')return true;
    return !selected.adminOnly&&roleAllows(own(actor,'customRole'),own(actor,'customRoleId'),selected.requirements);
  }
  if(mode!=='SCOPED'||systemRole!=='PARTICIPANT'||selected.adminOnly)return false;
  // SCOPED ADMIN is an invalid row (SQL CHECK) and has no authority even if
  // encountered in malformed or stale inputs. No inherited global custom role. One matching
  // grant must cover every required action; permissions cannot be pieced
  // together from multiple roles or other stages/series.
  const seriesGrants=own(actor,'seriesRoleGrants'),stageGrants=own(actor,'stageRoleGrants');
  return (Array.isArray(seriesGrants)&&seriesGrants.some(grant=>seriesAllows(grant,actorId,canonical,selected.requirements)))
    ||(selected.target==='stage'&&Array.isArray(stageGrants)&&stageGrants.some(grant=>stageAllows(grant,actorId,canonical,selected.requirements)));
}
