import {jest} from '@jest/globals';
import {requireSportStageAuthority as stageAuthority,requireSportSeasonAuthority as seasonAuthority,
 requireSportRegistrationAuthority as registrationAuthority,requireSportRegistrationClassAuthority as classAuthority,
 requireSportResultAuthority as resultAuthority} from './sport-authority-db';
const actorId='actor-a';
const season=(seriesCode:unknown='RU',id='season-a')=>({id,seriesCode});
const stage=(seriesCode:unknown='RU',id='stage-a',hostCountryCode='KZ')=>({id,seasonId:'season-a',season:season(seriesCode),hostCountryCode});
const registration=(seriesCode:unknown='RU',id='reg-a')=>({id,stageId:'stage-a',stage:stage(seriesCode)});
const regClass=(seriesCode:unknown='RU')=>({id:'reg-class-a',classId:'global-class',class:{id:'global-class'},registrationId:'reg-a',registration:registration(seriesCode),numberId:'number-a',number:{id:'number-a',registrationId:'reg-a',stageId:'stage-a'}});
const result=(seriesCode:unknown='RU')=>({id:'result-a',registrationId:'reg-a',registration:registration(seriesCode),registrationClassId:'reg-class-a',registrationClass:regClass(seriesCode)});
const permissions={stages:['view','update','delete','create'],seasons:['view','update'],registrations:['view','create','update','delete'],results:['view','create','update','delete'],inspections:['view','create','update','delete'],statistics:['view'],records:['view']};
const freshActor=(overrides:Record<string,unknown>={})=>({id:actorId,role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date('2026-01-01'),customRoleId:null,customRole:null,seriesRoleGrants:[],stageRoleGrants:[{userId:actorId,stageId:'stage-a',roleId:'judge',role:{id:'judge',permissions},stage:{id:'stage-a',season:{seriesCode:'RU'}}}],...overrides});
const seriesActor=()=>freshActor({stageRoleGrants:[],seriesRoleGrants:[{userId:actorId,seriesCode:'RU',roleId:'judge',role:{id:'judge',permissions}}]});
const admin=()=>freshActor({role:'ADMIN',sportAuthorityMode:'LEGACY_RU',stageRoleGrants:[]});
const finder=(row:unknown)=>({findUnique:jest.fn<any>().mockResolvedValue(row)});
function fixture(){return {user:finder(freshActor()),season:finder(season()),stage:finder(stage()),registration:finder(registration()),registrationClass:finder(regClass()),result:finder(result())};}
const badTarget=(promise:Promise<unknown>)=>expect(promise).rejects.toMatchObject({status:404,response:expect.objectContaining({code:'SPORT_SCOPE_UNAVAILABLE'})});
const denied=(promise:Promise<unknown>)=>expect(promise).rejects.toMatchObject({status:403,response:expect.objectContaining({code:'SPORT_AUTHORITY_DENIED'})});

describe('authoritative DB sport target resolver, RU-only rollout',()=>{
 it('authorizes actual RU series hosted in KZ, without reading host or global credentials',async()=>{
  const db=fixture();
  await expect(stageAuthority(db as any,actorId,'stage-a','stages.view')).resolves.toEqual({seriesCode:'RU',stageId:'stage-a'});
  expect(db.stage.findUnique.mock.calls[0][0].where).toMatchObject({id:'stage-a'});
  expect(JSON.stringify(db.stage.findUnique.mock.calls[0][0].where)).toContain('"seriesCode":"RU"');
  expect(db.stage.findUnique.mock.calls[0][0].select).not.toHaveProperty('hostCountryCode');
  const query=db.user.findUnique.mock.calls[0][0];
  expect(query.where).toEqual({id:actorId});
  expect(query.select.seriesRoleGrants.where).toEqual({seriesCode:'RU'});
  expect(query.select.stageRoleGrants.where).toMatchObject({stageId:'stage-a'});
  expect(query.select.stageRoleGrants.select.stage.select.season.select).toEqual({seriesCode:true});
  for(const key of ['email','passwordHash','name','phone','participant','participantId'])expect(query.select).not.toHaveProperty(key);
 });
 it('denies foreign, missing, malformed and misjoined stage targets before grants even for permanent ADMIN',async()=>{
  const db=fixture();db.user.findUnique.mockResolvedValue(admin());
  for(const row of [null,stage('KZ','stage-a','RU'),stage('INT','stage-a','RU'),{...stage(),id:'stage-b'},{...stage(),seasonId:'other'}, {...stage(),season:null}]){
   db.stage.findUnique.mockResolvedValueOnce(row);
   await badTarget(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  }
  db.stage.findUnique.mockResolvedValueOnce({...stage(),season:{id:'season-a'}});
  await badTarget(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  expect(db.user.findUnique).not.toHaveBeenCalled();
 });
 it('legacy null is explicitly normalized RU but foreign GRANT is never loaded',async()=>{
  const db=fixture();db.stage.findUnique.mockResolvedValue(stage(null));db.user.findUnique.mockResolvedValue(admin());
  await expect(stageAuthority(db as any,actorId,'stage-a','stages.update')).resolves.toEqual({seriesCode:'RU',stageId:'stage-a'});
  db.stage.findUnique.mockResolvedValue(stage('KZ'));
  db.user.findUnique.mockResolvedValue(freshActor({seriesRoleGrants:[{userId:actorId,seriesCode:'KZ',roleId:'judge',role:{id:'judge',permissions}}]}));
  await badTarget(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  expect(db.user.findUnique).toHaveBeenCalledTimes(1);
 });
 it('authorizes real existing season via series grant, never a stage grant or supplied stage ID',async()=>{
  const db=fixture();db.user.findUnique.mockResolvedValue(seriesActor());
  await expect(seasonAuthority(db as any,actorId,'season-a','seasons.view')).resolves.toEqual({seriesCode:'RU'});
  expect(db.user.findUnique.mock.calls[0][0].select.stageRoleGrants).toBeFalsy();
  db.user.findUnique.mockResolvedValue(freshActor());
  await denied(seasonAuthority(db as any,actorId,'season-a','seasons.view'));
  db.season.findUnique.mockResolvedValue(season('KZ'));
  await badTarget(seasonAuthority(db as any,actorId,'season-a','seasons.view'));
  expect(db.user.findUnique).toHaveBeenCalledTimes(2);
 });
 it('resolves registration, class and result from exact authoritative FK chains',async()=>{
  const db=fixture();db.user.findUnique.mockResolvedValue(admin());
  await expect(registrationAuthority(db as any,actorId,'reg-a','registrations.update')).resolves.toEqual({seriesCode:'RU',stageId:'stage-a'});
  await expect(classAuthority(db as any,actorId,'reg-class-a','results.create')).resolves.toEqual({seriesCode:'RU',stageId:'stage-a'});
  await expect(resultAuthority(db as any,actorId,'result-a','results.delete')).resolves.toEqual({seriesCode:'RU',stageId:'stage-a'});
  expect(db.user.findUnique).toHaveBeenCalledTimes(3);
 });
 it('denies wrong registration stage, class number and result lineage before any actor lookup',async()=>{
  const db=fixture();db.registration.findUnique.mockResolvedValueOnce({...registration(),stageId:'wrong'});
  await badTarget(registrationAuthority(db as any,actorId,'reg-a','registrations.update'));
  for(const corrupt of [{...regClass(),registrationId:'other'}, {...regClass(),numberId:'wrong'}, {...regClass(),number:{...regClass().number,registrationId:'other'}},{...regClass(),number:{...regClass().number,stageId:'stage-b'}},{...regClass(),class:{id:'other'}},regClass('KZ')]){
   db.registrationClass.findUnique.mockResolvedValueOnce(corrupt);
   await badTarget(classAuthority(db as any,actorId,'reg-class-a','results.create'));
  }
  for(const corrupt of [{...result(),registrationId:'other'}, {...result(),registrationClassId:'other'}, {...result(),registrationClass:{...regClass(),registrationId:'other',registration:registration('RU','other')}}, {...result(),registrationClass:{...regClass(),number:{...regClass().number,registrationId:'other'}}}, result('INT')]){
   db.result.findUnique.mockResolvedValueOnce(corrupt);
   await badTarget(resultAuthority(db as any,actorId,'result-a','results.view'));
  }
  expect(db.user.findUnique).not.toHaveBeenCalled();
 });
 it('checks grant and permission fresh on every call, denies revoked/stale actors/role permissions',async()=>{
  const db=fixture();
  await expect(stageAuthority(db as any,actorId,'stage-a','stages.view')).resolves.toMatchObject({stageId:'stage-a'});
  db.user.findUnique.mockResolvedValueOnce(freshActor({stageRoleGrants:[]}));
  await denied(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  db.user.findUnique.mockResolvedValueOnce(freshActor({id:'other'}));
  await denied(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  db.user.findUnique.mockResolvedValueOnce(freshActor({stageRoleGrants:[{...freshActor().stageRoleGrants[0],role:{id:'judge',permissions:{stages:[]}}}]}));
  await denied(stageAuthority(db as any,actorId,'stage-a','stages.view'));
  expect(db.user.findUnique).toHaveBeenCalledTimes(4);
 });
 it('rejects unknown and wrong entity-operation pairing before target or grants',async()=>{
  const db=fixture();
  for(const op of ['seasons.update','results.delete','results.create','registrations.cancel','market.refund','constructor'])await denied(stageAuthority(db as any,actorId,'stage-a',op as any));
  await denied(seasonAuthority(db as any,actorId,'season-a','stages.update' as any));
  await denied(registrationAuthority(db as any,actorId,'reg-a','results.delete' as any));
  await denied(classAuthority(db as any,actorId,'reg-class-a','results.delete' as any));
  await denied(resultAuthority(db as any,actorId,'result-a','results.create' as any));
  await denied(stageAuthority(db as any,'','stage-a','stages.view'));
  await badTarget(stageAuthority(db as any,actorId,'','stages.view'));
  for(const key of Object.keys(db))expect((db as any)[key].findUnique).not.toHaveBeenCalled();
 });
});
