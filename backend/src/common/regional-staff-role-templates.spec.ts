import {isRegionalStaffRole,regionalStaffRoleAllows,regionalStaffRoleTemplates} from './regional-staff-role-templates';

const partner={role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null} as const;
const judge={...partner,role:'JUDGE'} as const;
const stageJudge={...judge,stageId:'stage-by'} as const;
const series={kind:'NATIONAL',countryCode:'BY',seriesCode:'USD_BY'} as const;
const stage={...series,stageId:'stage-by',stageStatus:'DRAFT',registrationOpen:false} as const;

describe('regional staff role planning templates (not effective access)',()=>{
 it('exposes immutable, separate role choices without global permission-map grants',()=>{
  const rows=regionalStaffRoleTemplates();
  expect(rows.map(row=>row.role)).toEqual(['PARTNER','JUDGE']);
  expect(rows[0].permissions).toContain('Подготовка черновиков этапов');
  expect(rows[1].permissions).toContain('Первичный ввод результатов');
  rows[0].permissions.push('Injected');
  expect(regionalStaffRoleTemplates()[0].permissions).not.toContain('Injected');
  for(const v of ['PARTNER','JUDGE'])expect(isRegionalStaffRole(v)).toBe(true);
  for(const v of ['ADMIN','PARTICIPANT','partner','JUDGE ','__proto__',null,{}])expect(isRegionalStaffRole(v)).toBe(false);
 });
 it('country partner may plan national draft work and statistics, never registrations or result writes',()=>{
  for(const op of ['seasons.view','stages.list','stages.draft.create','statistics.seriesView'])expect(regionalStaffRoleAllows(partner,series,op)).toBe(true);
  for(const op of ['stages.view','stages.draft.update','statistics.stageView'])expect(regionalStaffRoleAllows(partner,stage,op)).toBe(true);
  for(const op of ['seasons.create','stages.create','stages.update','stages.publish','stages.delete','registrations.view','registrations.create','inspections.update','results.create','results.update','users.update','entryFees.collect','roles.update','market.view'])expect(regionalStaffRoleAllows(partner,stage,op)).toBe(false);
  expect(regionalStaffRoleAllows(partner,{...stage,stageStatus:'PUBLISHED'},'stages.draft.update')).toBe(false);
  expect(regionalStaffRoleAllows(partner,{...stage,registrationOpen:true},'stages.draft.update')).toBe(false);
  expect(regionalStaffRoleAllows({...partner,stageId:'stage-by'},stage,'stages.view')).toBe(false);
 });
 it('country judge has sport workflow only inside chosen country; stage judge cannot list or use another stage',()=>{
  expect(regionalStaffRoleAllows(judge,series,'stages.list')).toBe(true);
  for(const op of ['stages.view','registrations.view','registrations.create','registrations.update','registrations.availableCars','inspections.view','inspections.create','inspections.update','results.view','results.create'])expect(regionalStaffRoleAllows(stageJudge,stage,op)).toBe(true);
  for(const op of ['results.update','results.delete','results.importBassRace','registrations.cancel','inspections.delete','stages.draft.update','stages.publish','participants.view','records.assign','entryFees.collect','disqualifications.stageView'])expect(regionalStaffRoleAllows(stageJudge,stage,op)).toBe(false);
  expect(regionalStaffRoleAllows(stageJudge,series,'stages.list')).toBe(false);
  expect(regionalStaffRoleAllows(stageJudge,{...stage,stageId:'other'},'results.create')).toBe(false);
  expect(regionalStaffRoleAllows(judge,{...stage,stageId:'other'},'results.create')).toBe(true);
 });
 it('does not execute accessor or proxy traps and does not inherit a missing stage scope',()=>{
  let calls=0;
  const hostile=Object.defineProperty({...stageJudge},'stageId',{get(){calls++;return 'stage-by'},enumerable:true});
  const proxy=new Proxy(stage,{get(){calls++;throw Error('trap')},getPrototypeOf(){calls++;throw Error('trap')}});
  expect(regionalStaffRoleAllows(hostile,stage,'results.create')).toBe(false);
  expect(regionalStaffRoleAllows(stageJudge,proxy,'results.create')).toBe(false);
  expect(calls).toBe(0);
  const old=Object.getOwnPropertyDescriptor(Object.prototype,'stageId');
  Object.defineProperty(Object.prototype,'stageId',{value:'stage-by',configurable:true});
  try {
   const {stageId:_stage,...targetWithoutStage}=stage;
   expect(regionalStaffRoleAllows(stageJudge,targetWithoutStage,'results.create')).toBe(false);
  } finally {if(old)Object.defineProperty(Object.prototype,'stageId',old);else Reflect.deleteProperty(Object.prototype,'stageId');}
 });
 it('refuses cross-series/country, international scope, missing identity and unknown operations',()=>{
  for(const t of [{...stage,countryCode:'RU'},{...stage,seriesCode:'BY'},{...stage,kind:'INTERNATIONAL'},{...stage,kind:undefined},{...stage,stageId:null},{...stage,stageId:undefined},null,{}])expect(regionalStaffRoleAllows(stageJudge,t,'results.create')).toBe(false);
  for(const a of [{...stageJudge,countryCode:'by'},{...stageJudge,seriesCode:'INT'},{...stageJudge,role:'ADMIN'},{...stageJudge,stageId:undefined},null,{}])expect(regionalStaffRoleAllows(a,stage,'results.create')).toBe(false);
  expect(regionalStaffRoleAllows({...stageJudge,seriesCode:'RU'},{...stage,seriesCode:'RU'},'results.create')).toBe(false);
  expect(regionalStaffRoleAllows({...stageJudge,countryCode:'RU'},{...stage,countryCode:'RU'},'results.create')).toBe(false);
  for(const op of ['*','__proto__','results.*',undefined,null,{}])expect(regionalStaffRoleAllows(stageJudge,stage,op)).toBe(false);
 });
});
