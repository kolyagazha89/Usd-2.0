import {jest} from '@jest/globals';
import {ParticipantsService} from './participants.service';
import {queryPublicDirectory} from './public-directory';
import {ConfigurationsService} from '../configurations/configurations.service';
const document='legal-document-photoProfileConsent-scope-fixture';
const legal={legalApproved:true,legalVersion:'5',documents:{photoProfileConsent:{url:'/document',targetId:document}}};
const consent={isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v5@'+document,publicationConsent:{identity:true,results:true,car:true,carPhoto:true}};
const visibleClass={id:'global-class',name:'SPL',code:'SPL',unit:'DB',direction:{id:'direction',name:'SPL'}};
const classProof=(regId:string,stageId:string,id=regId+'-class')=>({id,registrationId:regId,classId:visibleClass.id,class:visibleClass,numberId:id+'-number',number:{id:id+'-number',registrationId:regId,stageId}});
const measurement=(regId:string,stageId:string,id=regId+'-result')=>({id,registrationId:regId,registrationClassId:regId+'-class',registrationClass:classProof(regId,stageId),value:155,unit:'DB',place:1});
function registration(id:string,seriesCode:string|null,hostCountryCode='RU'){
 const stageId=id+'-stage',seasonId=id+'-season';
 return {id,stageId,stage:{id:stageId,name:id,seasonId,season:{id:seasonId,seriesCode,year:2026}},hostCountryCode,
  participantNumber:1,source:'PRE_REGISTRATION',classes:[classProof(id,stageId)],results:[measurement(id,stageId)],
  car:{id:id+'-car',isPublic:true,isActive:true,brand:'Fixture',model:'Auto'}};
}
function dbWithProfile(registrations:any[]){return {siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({legal})},participant:{findUnique:jest.fn<any>().mockResolvedValue({id:'athlete',...consent,cars:[{id:'common-car'}],registrations})}};}

describe('RU sporting facts on a global participant identity',()=>{
 it('includes RU hosted abroad and legacy, excludes foreign or malformed stage, strips all proof fields',async()=>{
  const ru=registration('ru','RU','KZ'),legacy=registration('legacy',null),foreign=registration('kz','KZ'),international=registration('int','INT');
  const db=dbWithProfile([ru,legacy,foreign,international,{...ru,id:'bad',stageId:'other-id'}]);
  const profile=await new ParticipantsService(db as any).findOne('athlete');
  expect(profile.registrations.map(r=>r.id)).toEqual(['ru','legacy']);
  expect(profile.cars).toMatchObject([{id:'common-car'}]);
  const query=db.participant.findUnique.mock.calls[0][0].select.registrations;
  expect(JSON.stringify(query.where)).toContain('"seriesCode":"RU"');
  expect(profile.registrations[0]).not.toHaveProperty('stageId');
  expect(profile.registrations[0].stage).not.toHaveProperty('seasonId');
  expect(profile.registrations[0].stage.season).not.toHaveProperty('seriesCode');
  expect(Object.keys(profile.registrations[0].classes[0])).toEqual(['class']);
  expect(Object.keys(profile.registrations[0].results[0]).sort()).toEqual(['id','place','registrationClass','unit','value']);
  expect(Object.keys(profile.registrations[0].results[0].registrationClass)).toEqual(['class']);
 });
 it('rejects malformed same-series class and result number/registration relationships without hiding the profile',async()=>{
  const ru=registration('ru','RU');const wrong={...classProof('ru',ru.stageId,'wrong'),number:{...classProof('ru',ru.stageId,'wrong').number,registrationId:'other'}};
  ru.classes.push(wrong);
  ru.results.push({...measurement('ru',ru.stageId,'wrong-result'),registrationClassId:'wrong',registrationClass:wrong}, {...measurement('ru',ru.stageId,'wrong-owner'),registrationId:'other'}, {...measurement('ru',ru.stageId,'wrong-number-stage'),registrationClass:{...classProof('ru',ru.stageId),number:{...classProof('ru',ru.stageId).number,stageId:'other-stage'}}});
  const profile=await new ParticipantsService(dbWithProfile([ru]) as any).findOne('athlete');
  expect(profile.registrations[0].classes).toHaveLength(1);
  expect(profile.registrations[0].results.map(r=>r.id)).toEqual(['ru-result']);
 });
 it('scopes only admin registration count, not the global directory or garage',async()=>{
  const db:any={user:{findUnique:jest.fn<any>().mockResolvedValue({id:'admin',role:'ADMIN',isActive:true,sportAuthorityMode:'LEGACY_RU',customRoleId:null})},participant:{findMany:jest.fn<any>().mockResolvedValue([])},participantLegacyEmail:{findMany:jest.fn<any>().mockResolvedValue([])}};
  await new ParticipantsService(db).findAllAdmin({user:{sub:'admin'}} as any);
  const {where,select}=db.participant.findMany.mock.calls[0][0];
  expect(where).toEqual({mergeAsSource:{is:null}});
  expect(select._count.select.cars).toEqual({where:{isActive:true}});
  expect(select._count.select.registrations).toEqual({where:{stage:{season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}}}});
 });
 it('appearance SQL binds the season series and exact sticker registration and stage',async()=>{
  const tx:any={$queryRaw:jest.fn<any>().mockResolvedValue([])};
  await queryPublicDirectory(tx,'publication-v5@'+document,{directionId:'direction'},25);
  const [strings,...fragments]=tx.$queryRaw.mock.calls[0];
  const sql=strings.join(' ')+fragments.map((fragment:any)=>fragment?.sql??'').join(' ');
  expect(sql).toContain('JOIN "Season"');expect(sql).toContain('"seriesCode"');
  expect(sql).toContain('JOIN "RegistrationNumber"');expect(sql).toMatch(/\w+\."registrationId"\s*=\s*e.id/);
  expect(sql).toMatch(/\w+\."stageId"\s*=\s*e\."stageId"/);
 });
 it('historical final list requires a real historical result and strips scope proof from returned equipment',async()=>{
  const ru=registration('ru','RU'),legacy=registration('legacy',null),foreign=registration('kz','KZ');
  const row=(r:any,historical=true)=>({...r,results:r.results.map((result:any)=>({...result,isHistorical:historical})),configurationVersion:{configurationId:'config',version:1,id:'version'},configurationConfirmation:null});
  const db:any={registration:{findMany:jest.fn<any>().mockResolvedValue([row(ru),row(legacy),row(foreign),row({...ru,id:'wrong'}),row(ru,false)])}};
  const result=await new ConfigurationsService(db).final2026Configurations({user:{sub:'owner'}});
  expect(result.items.map(item=>item.registrationId)).toEqual(['ru','legacy']);
  expect(result.items[0]).not.toHaveProperty('results');expect(result.items[0]).not.toHaveProperty('stageId');
  expect(result.items[0].configuration.versions).toEqual([{configurationId:'config',version:1,id:'version'}]);
 });
 it('historical confirmation rejects foreign or mismatched canonical result before any write',async()=>{
  const foreign=registration('kz','KZ'),ru=registration('ru','RU');
  const db:any={registration:{findFirst:jest.fn<any>(),findMany:jest.fn<any>()},carConfigurationVersion:{create:jest.fn<any>()},$transaction:jest.fn<any>()};db.$transaction.mockImplementation(async (fn:any)=>fn(db));
  const service=new ConfigurationsService(db),request={user:{sub:'owner'}},dto:any={};
  for(const row of [{...foreign,results:foreign.results.map(r=>({...r,isHistorical:true}))},{...ru,results:[{...ru.results[0],isHistorical:true,registrationId:'other'}]},{...ru,results:[{...ru.results[0],isHistorical:false}]}]){
   db.registration.findFirst.mockResolvedValueOnce({...row,configurationConfirmation:{versionId:'already-confirmed'}});
   await expect(service.confirmFinal2026Configuration(request,row.id,dto)).rejects.toMatchObject({status:404});
  }
  expect(db.carConfigurationVersion.create).not.toHaveBeenCalled();
  const where=db.registration.findFirst.mock.calls[0][0].where;
  expect(JSON.stringify(where.stage)).toContain('"seriesCode":"RU"');
  expect(JSON.stringify(where.results)).toContain('"isHistorical":true');
 });
});
