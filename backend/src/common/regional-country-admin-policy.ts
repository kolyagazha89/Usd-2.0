import { isProxy } from 'node:util/types';
import { draftCountryCode } from '../competition-contexts/draft-catalog-validation';
import { isRegionalStaffRole, type RegionalStaffRole } from './regional-staff-role-templates';

/**
 * Owner-approved product policy V2. This is NOT a role grant, authentication,
 * runtime readiness or permission to update a database. The previous V1 policy
 * participates in immutable historical digests and must not be reinterpreted.
 *
 * Every runtime operation must independently:
 * - authenticate a fresh session and centrally assigned LIVE regional authority;
 * - resolve the target from actual relational data under appropriate locks;
 * - enforce business state, legal, finance, concurrency and audit requirements.
 * Never grant global ADMIN or map client-supplied country/series/host to rights.
 */
type Target = 'series' | 'season' | 'stage';
const sharedStage = {
 'stages.view':'stage',
 'registrations.view':'stage',
 'registrations.create':'stage',
 'registrations.update':'stage',
 'registrations.availableCars':'stage',
 'inspections.view':'stage',
 'inspections.create':'stage',
 'inspections.update':'stage',
 'results.view':'stage',
 'results.create':'stage',
} as const satisfies Record<string, Target>;
const judge = {
 'stages.list':'series',
 ...sharedStage,
} as const satisfies Record<string, Target>;
const partner = {
 ...judge,
 'seasons.list':'series',
 'seasons.create':'series',
 'seasons.view':'season',
 'seasons.update':'season',
 'seasons.close':'season',
 'stages.create':'season',
 'stages.update':'stage',
 'stages.publish':'stage',
 'stages.complete':'stage',
 'stages.cancel':'stage',
 'classes.view':'series',
 'classes.stageConfigure':'stage',
 'judges.list':'series',
 'judges.assign':'series',
 'judges.revoke':'series',
 'judges.assignStage':'stage',
 'judges.revokeStage':'stage',
 'registrations.cancel':'stage',
 'registrations.assignNumber':'stage',
 'inspections.correct':'stage',
 'inspections.delete':'stage',
 'results.update':'stage',
 'results.delete':'stage',
 'results.publish':'stage',
 'results.import':'stage',
 'results.importBassRace':'stage',
 'records.view':'series',
 'records.reconcile':'series',
 'titles.view':'season',
 'titles.assign':'season',
 'titles.revoke':'season',
 'statistics.seriesView':'series',
 'statistics.stageView':'stage',
 'live.view':'stage',
 'live.manage':'stage',
 'protocols.export':'stage',
 'tariffs.country.view':'series',
 'tariffs.country.update':'series',
 'tariffs.stage.view':'stage',
 'tariffs.stage.update':'stage',
 'entryFees.view':'stage',
 'entryFees.collect':'stage',
 'entryFees.reverse':'stage',
 'entryFees.refund':'stage',
 'participants.stageView':'stage',
 'notifications.seriesView':'series',
 'offline.export':'stage',
 'offline.import':'stage',
} as const satisfies Record<string, Target>;
const operations = {PARTNER:partner,JUDGE:judge} as const;

const record = (value:unknown): Record<string,unknown> | null => {
 if(!value || typeof value!=='object' || isProxy(value) || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) return null;
 const descriptors=Object.getOwnPropertyDescriptors(value);
 const out:Record<string,unknown>=Object.create(null);
 for(const key of Reflect.ownKeys(descriptors)){
  if(typeof key!=='string') return null;
  const d=descriptors[key];
  if(!d.enumerable||!Object.hasOwn(d,'value'))return null;
  out[key]=d.value;
 }
 return out;
};
const exact=(row:Record<string,unknown>,keys:readonly string[])=>Object.keys(row).length===keys.length&&keys.every(key=>Object.hasOwn(row,key));
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const countryCode=(value:unknown):value is string=>{
 try{return typeof value==='string'&&draftCountryCode(value)===value;}catch{return false;}
};
const seriesCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value)&&value!=='INT';

export function countryAdminPolicySnapshot(role:RegionalStaffRole):{version:'COUNTRY_ADMIN_V2';role:RegionalStaffRole;operations:{operation:string;target:Target}[]}{
 if(!isRegionalStaffRole(role))throw new TypeError('Invalid regional role');
 return {version:'COUNTRY_ADMIN_V2',role,operations:Object.entries(operations[role]).map(([operation,target])=>({operation,target})).sort((a,b)=>a.operation<b.operation?-1:a.operation>b.operation?1:0)};
}

/** Policy membership only. Use with exact canonical targets and a separately
 * verified, unrevoked V2 assignment. Judges with several real assignments can
 * evaluate each one independently; never merge country and stage from grants. */
export function countryAdminPolicyAllows(assignment:unknown, target:unknown, operation:unknown):boolean{
 const a=record(assignment),t=record(target);
 if(!a||!t||!exact(a,['role','countryCode','seriesCode','stageId'])||!isRegionalStaffRole(a.role)||!countryCode(a.countryCode)||!seriesCode(a.seriesCode)||(a.countryCode==='RU')!==(a.seriesCode==='RU')||typeof operation!=='string')return false;
 if(a.stageId!==null&&(!id(a.stageId)||a.role!=='JUDGE'))return false;
 if(t.kind!=='NATIONAL'||t.countryCode!==a.countryCode||t.seriesCode!==a.seriesCode)return false;
 const policy:Readonly<Record<string,Target>>=operations[a.role];
 if(!Object.hasOwn(policy,operation))return false;
 const scope=policy[operation],keys=['kind','countryCode','seriesCode'];
 if(scope==='series')return a.stageId===null&&exact(t,keys);
 if(scope==='season')return a.stageId===null&&exact(t,[...keys,'seasonId'])&&id(t.seasonId);
 return exact(t,[...keys,'seasonId','hostCountryCode','stageId'])&&id(t.seasonId)&&id(t.stageId)&&t.hostCountryCode===a.countryCode&&(a.stageId===null||a.stageId===t.stageId);
}
