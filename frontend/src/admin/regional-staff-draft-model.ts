import type {ScopedSeason,ScopedStage,SeasonSeriesOption} from './season-year-readiness.ts';

export type RegionalStaffRole='PARTNER'|'JUDGE';
export type RegionalStaffTemplate={role:RegionalStaffRole;label:string;permissions:string[]};
export type RegionalStaffCountry={countryCode:string;countryName:string;seriesCode:string;seriesName:string;enabled:boolean};
export type RegionalStaffAssignment={role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null;revision:string};
export type RegionalStaffProjection={userId:string;editable:boolean;assignment:RegionalStaffAssignment|null;roles:RegionalStaffTemplate[];countries:RegionalStaffCountry[]};
export type StageProof={stageId:string;seasonId:string;countryCode:string;seriesCode:string};
export type RegionalStaffSelection={role:RegionalStaffRole|'';countryCode:string;scope:''|'country'|'stage';stage:StageProof|null};
export type RegionalStaffWriteBody={expectedRevision:string|null;role:RegionalStaffRole;countryCode:string;stageId:string|null};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const iso=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z]{2}$/.test(value);
const series=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value)&&value!=='INT';
const text=(value:unknown,max=160):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
export const regionalStaffRevision=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const role=(value:unknown):value is RegionalStaffRole=>value==='PARTNER'||value==='JUDGE';

export function parseRegionalStaffProjection(value:unknown,userId:string):RegionalStaffProjection|null{
 if(!id(userId)||!object(value)||value.version!==1||value.capability!=='REGIONAL_STAFF_DRAFT_ONLY'||value.activationAuthorized!==false||value.userId!==userId||typeof value.editable!=='boolean'||!Array.isArray(value.roles)||value.roles.length!==2||!Array.isArray(value.countries)||value.countries.length>249)return null;
 const roles:RegionalStaffTemplate[]=[],roleKeys=new Set<RegionalStaffRole>();
 for(const row of value.roles){
  if(!object(row)||!role(row.role)||roleKeys.has(row.role)||!text(row.label,100)||!Array.isArray(row.permissions)||row.permissions.length===0||row.permissions.length>30||!row.permissions.every(permission=>text(permission,200))||new Set(row.permissions).size!==row.permissions.length)return null;
  roleKeys.add(row.role);roles.push({role:row.role,label:row.label,permissions:[...row.permissions]});
 }
 const countries:RegionalStaffCountry[]=[],countriesSeen=new Set<string>(),seriesSeen=new Set<string>();
 for(const row of value.countries){
  if(!object(row)||!iso(row.countryCode)||!series(row.seriesCode)||(row.countryCode==='RU')!==(row.seriesCode==='RU')||countriesSeen.has(row.countryCode)||seriesSeen.has(row.seriesCode)||!text(row.countryName)||!text(row.seriesName)||typeof row.enabled!=='boolean')return null;
  countriesSeen.add(row.countryCode);seriesSeen.add(row.seriesCode);countries.push({countryCode:row.countryCode,countryName:row.countryName,seriesCode:row.seriesCode,seriesName:row.seriesName,enabled:row.enabled});
 }
 let assignment:RegionalStaffAssignment|null=null;
 if(value.assignment!==null){
  const row=value.assignment;
  if(!object(row)||!role(row.role)||!iso(row.countryCode)||!series(row.seriesCode)||(row.countryCode==='RU')!==(row.seriesCode==='RU')||!regionalStaffRevision(row.revision)||(row.stageId!==null&&(!id(row.stageId)||row.role!=='JUDGE')))return null;
  assignment={role:row.role,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,revision:row.revision};
  if(!countries.some(country=>country.countryCode===assignment!.countryCode&&country.seriesCode===assignment!.seriesCode))return null;
 }
 return {userId,editable:value.editable,assignment,roles,countries};
}

export function countrySeriesOption(country:RegionalStaffCountry):SeasonSeriesOption{
 return {code:country.seriesCode,name:country.seriesName,kind:'NATIONAL',countryCode:country.countryCode};
}

export function scopedStageProof(country:RegionalStaffCountry,season:ScopedSeason,stage:ScopedStage):StageProof|null{
 // Host country is intentionally irrelevant: authority follows the national
 // competition series and exact season, not where the event takes place.
 if(!id(season.id)||!id(stage.id)||stage.seasonId!==season.id||stage.seriesCode!==country.seriesCode||!['DRAFT','PUBLISHED','COMPLETED'].includes(stage.status))return null;
 return {stageId:stage.id,seasonId:season.id,countryCode:country.countryCode,seriesCode:country.seriesCode};
}

export function initialRegionalSelection(assignment:RegionalStaffAssignment|null):RegionalStaffSelection{
 if(!assignment)return {role:'',countryCode:'',scope:'',stage:null};
 // Stored stage IDs are not fresh catalogue evidence. Preserve scope but demand
 // an explicit verified stage pick before editing its assignment.
 return {role:assignment.role,countryCode:assignment.countryCode,scope:assignment.stageId?'stage':'country',stage:null};
}
export function changeRegionalRole(form:RegionalStaffSelection,next:RegionalStaffRole|''):RegionalStaffSelection{
 return {role:next,countryCode:form.countryCode,scope:next==='PARTNER'?'country':'',stage:null};
}
export function changeRegionalCountry(form:RegionalStaffSelection,countryCode:string):RegionalStaffSelection{
 return {...form,countryCode,scope:form.role==='PARTNER'?'country':'',stage:null};
}
export function regionalStaffWriteBody(data:RegionalStaffProjection,form:RegionalStaffSelection):RegionalStaffWriteBody|null{
 const country=data.countries.find(row=>row.countryCode===form.countryCode);
 if(!data.editable||!country||!role(form.role)||!data.roles.some(row=>row.role===form.role)||(form.scope!=='country'&&form.scope!=='stage'))return null;
 if(form.role==='PARTNER'&&(form.scope!=='country'||form.stage))return null;
 if(form.scope==='country'&&form.stage)return null;
 let stageId:null|string=null;
 if(form.scope==='stage'){
  if(form.role!=='JUDGE'||!form.stage||!id(form.stage.stageId)||!id(form.stage.seasonId)||form.stage.countryCode!==country.countryCode||form.stage.seriesCode!==country.seriesCode)return null;
  stageId=form.stage.stageId;
 }
 const current=data.assignment;
 if(current&&current.role===form.role&&current.countryCode===country.countryCode&&current.seriesCode===country.seriesCode&&current.stageId===stageId)return null;
 return {expectedRevision:current?.revision??null,role:form.role,countryCode:country.countryCode,stageId};
}
export function confirmsRegionalWrite(value:RegionalStaffProjection,body:RegionalStaffWriteBody,expectedSeries:string):boolean{
 const assignment=value.assignment;
 return !!assignment&&assignment.role===body.role&&assignment.countryCode===body.countryCode&&assignment.seriesCode===expectedSeries&&assignment.stageId===body.stageId&&assignment.revision!==body.expectedRevision&&value.countries.some(country=>country.countryCode===body.countryCode&&country.seriesCode===expectedSeries);
}

export function canPlanRegionalStaffActor(user:unknown,venue=false):boolean{
 return !venue&&object(user)&&user.role==='ADMIN'&&user.sportAuthorityMode==='LEGACY_RU'&&user.isActive!==false&&typeof user.emailVerifiedAt==='string'&&Number.isFinite(Date.parse(user.emailVerifiedAt));
}
