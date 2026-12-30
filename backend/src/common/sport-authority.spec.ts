import {canUseSportAuthority as can, canonicalSportSeries} from './sport-authority';
const stage=(seriesCode:unknown='RU',stageId:unknown='stage-a')=>({seriesCode,stageId});
const series=(seriesCode:unknown='RU')=>({seriesCode});
const role=(permissions:unknown,id='judge')=>({id,permissions});
function actor(overrides:Record<string,unknown>={}){return {id:'user-a',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date('2026-01-01'),...overrides};}
const seriesGrant=(seriesCode:unknown,permissions:unknown,roleId='judge')=>({userId:'user-a',seriesCode,roleId,role:role(permissions,roleId)});
const stageGrant=(stageId:unknown,seriesCode:unknown,permissions:unknown,roleId='judge')=>({userId:'user-a',stageId,roleId,role:role(permissions,roleId),stage:{id:stageId,season:{seriesCode}}});
const entry={registrations:['create','view'],results:['create'],stages:['view']};

describe('regional sport authority evaluator (no authentication wiring)',()=>{
 it('canonicalizes only a loaded explicit legacy null, never missing or unrecognized scope',()=>{
  expect([null,'RU','KZ','INT',undefined,'ru','USA',{},''].map(canonicalSportSeries)).toEqual(['RU','RU','KZ','INT',null,null,null,null,null]);
 });
 it('preserves active verified legacy RU ADMIN, but does not expand it or use grants',()=>{
  const a=actor({role:'ADMIN',sportAuthorityMode:'LEGACY_RU',seriesRoleGrants:[seriesGrant('KZ',entry)]});
  expect(can(a,stage(),'registrations.create')).toBe(true);
  expect(can(a,series(),'seasons.view')).toBe(true);
  expect(can(a,stage('KZ'),'registrations.create')).toBe(false);
  expect(can(a,stage('INT'),'results.create')).toBe(false);
 });
 it('legacy staff must match the current custom role and permission action',()=>{
  const a=actor({sportAuthorityMode:'LEGACY_RU',customRoleId:'judge',customRole:role(entry)});
  expect(can(a,stage(),'registrations.create')).toBe(true);
  expect(can(a,stage(),'registrations.cancel')).toBe(false);
  expect(can({...a,customRoleId:'wrong'},stage(),'registrations.create')).toBe(false);
  expect(can({...a,customRole:null},stage(),'registrations.create')).toBe(false);
  expect(can(a,stage('KZ'),'registrations.create')).toBe(false);
  // Existing custom stage delete permission is an audited soft cancellation.
  expect(can({...a,customRole:role({stages:['delete']})},stage(),'stages.delete')).toBe(true);
 });
 it('series grants are exactly regional, including stage operations in that series',()=>{
  const a=actor({seriesRoleGrants:[seriesGrant('KZ',{...entry,seasons:['view']})]});
  expect(can(a,stage('KZ'),'registrations.create')).toBe(true);
  expect(can(a,stage('RU'),'registrations.create')).toBe(false);
  expect(can(a,series('KZ'),'seasons.view')).toBe(true);
  expect(can(a,series('INT'),'seasons.view')).toBe(false);
 });
 it('stage grants cannot reach adjacent stages, series-wide operations or another series',()=>{
  const a=actor({stageRoleGrants:[stageGrant('stage-a','KZ',{...entry,seasons:['view']})]});
  expect(can(a,stage('KZ','stage-a'),'registrations.create')).toBe(true);
  expect(can(a,stage('KZ','stage-b'),'registrations.create')).toBe(false);
  expect(can(a,stage('RU','stage-a'),'registrations.create')).toBe(false);
  expect(can(a,series('KZ'),'seasons.view')).toBe(false);
  expect(can(a,stage('KZ','stage-a'),'seasons.view')).toBe(false);
  const legacy=actor({stageRoleGrants:[stageGrant('stage-a',null,entry)]});
  expect(can(legacy,stage('RU'),'registrations.create')).toBe(true);
 });
 it('a scoped mode ADMIN cannot inherit legacy/global authority, even with customRoleId',()=>{
  const a=actor({role:'ADMIN',customRoleId:'judge',customRole:role(entry)});
  expect(can(a,stage(),'results.create')).toBe(false);
  expect(can({...a,seriesRoleGrants:[seriesGrant('RU',entry)]},stage(),'results.create')).toBe(false);
  expect(can({...a,role:'PARTICIPANT',seriesRoleGrants:[seriesGrant('RU',entry)]},stage(),'results.create')).toBe(true);
  expect(can({...a,seriesRoleGrants:[]},stage(),'results.create')).toBe(false);
 });
 it('never authorizes global finance, directory, permanent deletion or unknown operations from a grant',()=>{
  const permissions={registrations:['*'],results:['*'],records:['*'],participants:['*'],users:['*'],market:['*'],adminDeletion:['*']};
  const a=actor({role:'ADMIN',seriesRoleGrants:[seriesGrant('RU',permissions)]});
  for(const op of ['participants.view','users.update','market.refund','adminDeletion.delete','results.update','results.delete','results.importBassRace','records.assign','unknown','__proto__','constructor']) expect(can(a,stage(),op)).toBe(false);
  expect(can(a,series(),'records.assign')).toBe(false);
  const admin={...a,sportAuthorityMode:'LEGACY_RU'};
  expect(can(admin,stage(),'results.update')).toBe(true);
  expect(can(admin,stage(),'results.delete')).toBe(true);
  expect(can(admin,series(),'records.assign')).toBe(true);
  expect(can(admin,stage(),'market.refund')).toBe(false);
 });
 it('requires an entire permission bundle in a single role and scope tuple',()=>{
  const a=actor({stageRoleGrants:[stageGrant('stage-a','RU',{registrations:['create']},'one')],seriesRoleGrants:[seriesGrant('RU',{inspections:['view'],participants:['view']},'two')]});
  expect(can(a,stage(),'registrations.availableCars')).toBe(false);
  expect(can({...a,stageRoleGrants:[stageGrant('stage-a','RU',{registrations:['create'],inspections:['view'],participants:['view']})]},stage(),'registrations.availableCars')).toBe(true);
  expect(can({...a,stageRoleGrants:[stageGrant('stage-a','RU',{registrations:['create']},'one'),stageGrant('stage-b','RU',{inspections:['view'],participants:['view']},'two')]},stage(),'registrations.availableCars')).toBe(false);
 });
 it('honors only existing per-module action semantics, never inherited or module wildcard',()=>{
  for(const [permission,expected] of [[{results:['*']},true],[{results:{create:true}},true],[{results:{create:'*'}},true],[{results:{'*':true}},false],[{'*':['*']},false],[{results:true},false],[{results:{create:'true'}},false],[Object.create({results:['*']}),false]]){
   expect(can(actor({seriesRoleGrants:[seriesGrant('RU',permission)]}),stage(),'results.create')).toBe(expected);
  }
 });
 it('fails closed for missing verification, mismatched grant/role IDs, invalid target and mode',()=>{
  const grant=seriesGrant('RU',entry);
  const a=actor({seriesRoleGrants:[grant]});
  for(const fresh of [{...a,isActive:false},{...a,emailVerifiedAt:null},{...a,emailVerifiedAt:'invalid'},{...a,sportAuthorityMode:undefined},{...a,sportAuthorityMode:'UNKNOWN'},{...a,role:'SYSTEM'},{...a,id:'other-user'},{...a,seriesRoleGrants:[{...grant,roleId:'other'}]}]) expect(can(fresh,stage(),'registrations.create')).toBe(false);
  for(const t of [{}, {stageId:'stage-a'},{seriesCode:null,stageId:'stage-a'},stage('ru'),stage('USA'),stage('RU',''),stage('RU',null),stage('RU',[]),series('RU')])expect(can(a,t,'registrations.create')).toBe(false);
  expect(can(null,stage(),'registrations.create')).toBe(false);
 });
});
