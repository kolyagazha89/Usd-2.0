import {jest} from '@jest/globals';
import {resolveRegionalCanonicalTarget,planRegionalStaffTarget,type RegionalTargetReader} from './regional-canonical-target';

const user='planned-user';
const revision='12345678-1234-4234-8234-123456789abc';
const row=(overrides:Record<string,unknown>={})=>({
 targetId:'stage-x',seasonId:'season-x',stageId:'stage-x',sourceSeriesCode:'USD_BY',seriesCode:'USD_BY',kind:'NATIONAL',seriesCountryCode:'BY',registryCountryCode:'BY',seriesEnabled:false,countryEnabled:false,
 stageStatus:'DRAFT',stageDeleted:false,registrationOpen:false,
 draftUserId:user,draftRole:'JUDGE',draftCountryCode:'BY',draftSeriesCode:'USD_BY',draftStageId:'stage-x',draftRevision:revision,
 subjectId:user,subjectRole:'PARTICIPANT',subjectActive:true,subjectVerified:true,
 ...overrides
});
function fixture(rows:unknown[]=[row()]) {
 const query=jest.fn<any>().mockResolvedValue(rows);
 return {reader:{$queryRaw:query} as RegionalTargetReader,query};
}
describe('regional canonical target (planning only)',()=>{
 it('uses one parameterized lineage query and the actual national registry, not a host or caller scope',async()=>{
  const f=fixture();
  const actual=await resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x');
  expect(actual).toEqual({entity:'STAGE',entityId:'stage-x',seasonId:'season-x',kind:'NATIONAL',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-x',stageStatus:'DRAFT',registrationOpen:false,seriesEnabled:false,countryEnabled:false});
  expect(f.query).toHaveBeenCalledTimes(1);
  const [strings,...params]=f.query.mock.calls[0];
  const sql=(strings as TemplateStringsArray).join('?');
  expect(params).toContain('stage-x');expect(params).toContain('STAGE');
  expect(sql).not.toContain('stage-x');expect(sql).not.toContain('hostCountry');
  expect(sql).toContain('JOIN "CompetitionSeries"');expect(sql).toContain('LEFT JOIN "Country"');
  expect(sql).toContain('COALESCE(se."seriesCode",\'RU\')');
 });
 it('supports dynamic national series and explicit INT, preserving proven legacy RU only',async()=>{
  const f=fixture();
  for(const [country,series] of [['BY','USD_BY'],['KG','KG_OPEN'],['UZ','TASHKENT']]){
   f.query.mockResolvedValueOnce([row({sourceSeriesCode:series,seriesCode:series,seriesCountryCode:country,registryCountryCode:country})]);
   await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x')).resolves.toMatchObject({countryCode:country,seriesCode:series});
  }
  f.query.mockResolvedValueOnce([row({sourceSeriesCode:null,seriesCode:'RU',seriesCountryCode:'RU',registryCountryCode:'RU'})]);
  await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x')).resolves.toMatchObject({countryCode:'RU',seriesCode:'RU'});
  f.query.mockResolvedValueOnce([row({sourceSeriesCode:'INT',seriesCode:'INT',kind:'INTERNATIONAL',seriesCountryCode:null,registryCountryCode:null,countryEnabled:null})]);
  await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x')).resolves.toMatchObject({kind:'INTERNATIONAL',seriesCode:'INT',countryCode:null});
 });
 it('fails closed without querying on malformed target identifier, entity, or operation',async()=>{
  const f=fixture();
  for(const entity of ['stage','constructor','__proto__',null,{}])await expect(resolveRegionalCanonicalTarget(f.reader,entity,'stage-x')).rejects.toMatchObject({status:404});
  for(const id of ['',null,'stage x','x'.repeat(129),{}])await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE',id)).rejects.toMatchObject({status:404});
  for(const op of ['results.create','results.delete','stages.publish','__proto__','market.view',null])await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x',op)).resolves.toEqual({status:'DENIED',activationAuthorized:false});
  expect(f.query).not.toHaveBeenCalled();
 });
 it('rejects missing or inconsistent authoritative projections; legacy null cannot imply foreign or INT',async()=>{
  const f=fixture();
  for(const bad of [
   {sourceSeriesCode:undefined},{sourceSeriesCode:'RU'},{sourceSeriesCode:null},{seriesCountryCode:'RU'},{registryCountryCode:'RU'},{registryCountryCode:null},{seriesEnabled:null},{countryEnabled:null},
   {kind:'INTERNATIONAL'},{seriesCode:'INT',sourceSeriesCode:'INT'},{seriesCode:'RU',sourceSeriesCode:'RU'},{registryCountryCode:'ZZ',seriesCountryCode:'ZZ'},
   {targetId:'other'},{seasonId:''},{stageId:'other'},{stageId:null},{stageStatus:'CANCELLED'},{stageStatus:'UNKNOWN'},{stageDeleted:true},{stageDeleted:null},{registrationOpen:null}
  ]) {
   f.query.mockResolvedValueOnce([row(bad)]);
   await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x')).rejects.toMatchObject({status:404});
  }
  for(const rows of [[],[row(),row()]]){f.query.mockResolvedValueOnce(rows);await expect(resolveRegionalCanonicalTarget(f.reader,'STAGE','stage-x')).rejects.toMatchObject({status:404});}
 });
 it('validates exact stored role and stage in the same query, never activates authority',async()=>{
  const f=fixture();
  await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x','stages.view')).resolves.toEqual({status:'MATCHED_DRAFT_TEMPLATE',activationAuthorized:false});
  expect(f.query).toHaveBeenCalledTimes(1);
  const [strings,...params]=f.query.mock.calls[0];expect(params).toContain(user);
  const sql=(strings as TemplateStringsArray).join('?');
  expect(sql).toContain('LEFT JOIN "RegionalStaffAssignmentDraft"');
  for(const forbidden of ['passwordHash','sessionId','UserSeriesRoleGrant','UserStageRoleGrant'])expect(sql).not.toContain(forbidden);
  for(const bad of [{draftStageId:'other'},{draftCountryCode:'RU'},{draftSeriesCode:'RU'},{draftRevision:'invalid'},{draftUserId:'other'},{subjectId:'other'},{subjectRole:'ADMIN'},{subjectActive:false},{subjectVerified:false},{draftRole:'ADMIN'}]){
   f.query.mockResolvedValueOnce([row(bad)]);
   await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x','stages.view')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
  }
  f.query.mockResolvedValueOnce([row({sourceSeriesCode:'INT',seriesCode:'INT',kind:'INTERNATIONAL',seriesCountryCode:null,registryCountryCode:null,countryEnabled:null})]);
  await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x','stages.view')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
 });
 it('does not infer series-wide view from stage-specific judge, or stage create from partner on existing result',async()=>{
  const f=fixture();
  const season={targetId:'season-x',stageId:null,stageStatus:null,registrationOpen:null,stageDeleted:null};
  f.query.mockResolvedValueOnce([row(season)]);
  await expect(planRegionalStaffTarget(f.reader,user,'SEASON','season-x','stages.list')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
  f.query.mockResolvedValueOnce([row({...season,draftStageId:null,draftRole:'PARTNER'})]);
  await expect(planRegionalStaffTarget(f.reader,user,'SEASON','season-x','stages.draft.create')).resolves.toEqual({status:'MATCHED_DRAFT_TEMPLATE',activationAuthorized:false});
  f.query.mockResolvedValueOnce([row({draftStageId:null,draftRole:'PARTNER',stageStatus:'PUBLISHED'})]);
  await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x','stages.draft.update')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
  f.query.mockResolvedValueOnce([row({draftStageId:null,draftRole:'PARTNER',registrationOpen:true})]);
  await expect(planRegionalStaffTarget(f.reader,user,'STAGE','stage-x','stages.draft.update')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
  f.query.mockResolvedValueOnce([row({draftStageId:null,targetId:'class-x'})]);
  await expect(planRegionalStaffTarget(f.reader,user,'REGISTRATION_CLASS','class-x','results.create')).resolves.toEqual({status:'MATCHED_DRAFT_TEMPLATE',activationAuthorized:false});
  await expect(planRegionalStaffTarget(f.reader,user,'RESULT','result-x','results.create')).resolves.toEqual({status:'DENIED',activationAuthorized:false});
 });
 it('proves class and result number lineage in a single query with no joins by requested scope',async()=>{
  const f=fixture([row({targetId:'result-x'})]);
  await expect(resolveRegionalCanonicalTarget(f.reader,'RESULT','result-x')).resolves.toMatchObject({entity:'RESULT',stageId:'stage-x'});
  const [strings]=f.query.mock.calls[0],sql=(strings as TemplateStringsArray).join('?');
  expect(sql).toMatch(/rn\."registrationId"\s*=\s*r\.id/);
  expect(sql).toMatch(/rn\."stageId"\s*=\s*r\."stageId"/);
  expect(sql).toMatch(/rc\."registrationId"\s*=\s*rs\."registrationId"/);
  expect(sql).toMatch(/cl\.id\s*=\s*rc\."classId"/);
 });
});
