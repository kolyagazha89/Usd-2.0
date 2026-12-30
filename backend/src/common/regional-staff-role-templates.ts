import {isProxy} from 'node:util/types';
import {draftCountryCode} from '../competition-contexts/draft-catalog-validation';

/**
 * Closed PLANNING templates. These are never UserRole values, global Role JSON,
 * a grant or runtime authorization. The future activation adapter must bind
 * fresh central registry/actor/assignment evidence, revocation, actual target
 * relations, each route and its business state before enforcing these rights.
 */
export type RegionalStaffRole='PARTNER'|'JUDGE';
type TargetKind='series'|'stage'|'stageDraft';
type PermissionGroup={label:string;operations:Readonly<Record<string,TargetKind>>};
const template={
 PARTNER:{label:'Партнёр',groups:[
  {label:'Сезоны и этапы своей страны',operations:{'seasons.view':'series','stages.list':'series','stages.view':'stage'}},
  {label:'Подготовка черновиков этапов',operations:{'stages.draft.create':'series','stages.draft.update':'stageDraft'}},
  {label:'Спортивная статистика своей страны',operations:{'statistics.seriesView':'series','statistics.stageView':'stage'}},
 ]},
 JUDGE:{label:'Судья',groups:[
  {label:'Этапы в назначенной стране или конкретный этап',operations:{'stages.list':'series','stages.view':'stage'}},
  {label:'Регистрация и номера на этапе',operations:{'registrations.view':'stage','registrations.create':'stage','registrations.update':'stage','registrations.availableCars':'stage'}},
  {label:'Проведение инспекции',operations:{'inspections.view':'stage','inspections.create':'stage','inspections.update':'stage'}},
  {label:'Первичный ввод результатов',operations:{'results.view':'stage','results.create':'stage'}},
 ]},
} as const satisfies Record<RegionalStaffRole,{label:string;groups:readonly PermissionGroup[]}>;

export function isRegionalStaffRole(value:unknown):value is RegionalStaffRole{return value==='PARTNER'||value==='JUDGE';}
export function regionalStaffRoleTemplates():{role:RegionalStaffRole;label:string;permissions:string[]}[]{
 return (['PARTNER','JUDGE'] as const).map(role=>({role,label:template[role].label,permissions:template[role].groups.map(group=>group.label)}));
}

function ownData(value:unknown):Record<string,unknown>|null{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;
 const descriptors=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(descriptors).some(key=>typeof key!=='string'||!Object.hasOwn(descriptors[key],'value')))return null;
 return Object.setPrototypeOf(Object.fromEntries(Object.entries(descriptors).map(([key,descriptor])=>[key,descriptor.value])),null);
}
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const country=(value:unknown):value is string=>{try{return typeof value==='string'&&draftCountryCode(value)===value;}catch{return false;}};
const series=(value:unknown):value is string=>typeof value==='string'&&value!=='INT'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value);

/** Compare planned role and exact country/series/stage identities. A true
 * answer means only that a future regional operation belongs to the matrix,
 * not that an actor, role assignment, country or stage is authorized today.
 * The caller must pass country/series from the actual relation, not the
 * selected UI value or physical host of an international event.
 */
export function regionalStaffRoleAllows(assignment:unknown,target:unknown,operation:unknown):boolean{
 const a=ownData(assignment),t=ownData(target);
 if(!a||!t||!isRegionalStaffRole(a.role)||typeof operation!=='string'||!country(a.countryCode)||!series(a.seriesCode)||(a.seriesCode==='RU')!==(a.countryCode==='RU')||t.kind!=='NATIONAL'||t.countryCode!==a.countryCode||t.seriesCode!==a.seriesCode)return false;
 if(a.stageId!==null&&(!id(a.stageId)||a.role!=='JUDGE'))return false;
 const groups:readonly PermissionGroup[]=template[a.role].groups;
 const rule=groups.flatMap(group=>Object.hasOwn(group.operations,operation)?[group.operations[operation]]:[])[0];
 if(!rule)return false;
 if(rule==='series')return a.stageId===null&&t.stageId===undefined;
 if(!id(t.stageId)||(a.stageId!==null&&t.stageId!==a.stageId))return false;
 return rule!=='stageDraft'||(t.stageStatus==='DRAFT'&&t.registrationOpen===false);
}

/** Fresh machine-readable planning matrix for versioned policy evidence.
 * This is the same closed template used by regionalStaffRoleAllows, not
 * an effective Role JSON, grant or route authorization. */
export function regionalStaffRolePolicySnapshot(role:RegionalStaffRole):{operation:string;target:TargetKind}[]{
 if(!isRegionalStaffRole(role))throw new TypeError('Invalid regional staff role');
 const groups:readonly PermissionGroup[]=template[role].groups;
 return groups.flatMap(group=>Object.entries(group.operations).map(([operation,target])=>({operation,target})))
  .sort((a,b)=>a.operation<b.operation?-1:a.operation>b.operation?1:0);
}
