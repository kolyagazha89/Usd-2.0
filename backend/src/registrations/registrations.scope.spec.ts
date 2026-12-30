import {jest} from '@jest/globals';
import {RegistrationsService} from './registrations.service';
import {RegistrationsController} from './registrations.controller';
const admin:any={user:{role:'ADMIN',sub:'admin'}};
const owner:any={user:{role:'PARTICIPANT',participantId:'owner',sub:'owner-user'}};
const outsider:any={user:{role:'PARTICIPANT',participantId:'other',sub:'other-user'}};
const reg=(id:string,seriesCode:string|null,hostCountryCode:string|null)=>({id,participantId:'owner',stageId:'stage-'+id,stage:{id:'stage-'+id,season:{seriesCode},hostCountryCode,status:'PUBLISHED',isDeleted:false},status:'ACTIVE',results:[],classes:[],numbers:[]});
const rows=[reg('ru','RU','KZ'),reg('legacy',null,null),reg('kz','KZ','RU'),reg('int','INT','RU')];
// Query-aware fake: only accept the explicit scalar RU/legacy predicate.
const scoped=(where:any)=>JSON.stringify(where).includes('"seriesCode":"RU"')&&JSON.stringify(where).includes('"seriesCode":null');
const allowed=(row:any)=>row.stage.season.seriesCode===null||row.stage.season.seriesCode==='RU';
function fixture(){
 const match=(where:any,row:any)=>(!scoped(where)||allowed(row))&&(!where.id||where.id===row.id)&&(!where.stageId||where.stageId===row.stageId)&&(!where.participantId||where.participantId===row.participantId);
 const registration={findMany:jest.fn<any>().mockImplementation(async ({where}:any)=>rows.filter(row=>match(where,row))),findUnique:jest.fn<any>().mockImplementation(async ({where}:any)=>rows.find(row=>match(where,row))??null),update:jest.fn<any>(),aggregate:jest.fn<any>().mockResolvedValue({_min:{participantNumber:0}})};
 const stage={findUnique:jest.fn<any>().mockImplementation(async ({where}:any)=>rows.find(row=>row.stageId===where.id&&(!scoped(where)||allowed(row)))?.stage??null)};
 const tx:any={registration,stage,$queryRaw:jest.fn<any>().mockResolvedValue([{stageId:'stage-ru'}]),$executeRaw:jest.fn<any>(),registrationNumber:{findMany:jest.fn<any>().mockResolvedValue([]),deleteMany:jest.fn<any>()},registrationClass:{deleteMany:jest.fn<any>()},inspection:{deleteMany:jest.fn<any>()},auditLog:{create:jest.fn<any>()}};
 const db:any={...tx,$transaction:jest.fn<any>().mockImplementation(async callback=>callback(tx))};
 return {db,tx,service:new RegistrationsService(db)};
}
describe('RU registration scope',()=>{
 it('lists only RU and legacy while global owner stays intact and host country does not decide series',async()=>{
  const {service}=fixture();
  expect((await service.findAll()).map(r=>r.id)).toEqual(['ru','legacy']);
  expect((await service.findByParticipant('owner')).map(r=>r.id)).toEqual(['ru','legacy']);
 });
 it('rejects direct foreign IDs and pre-registration previews',async()=>{
  const {service}=fixture();
  for(const id of ['kz','int']){
   await expect(service.findOne(id)).rejects.toMatchObject({status:404});
   await expect(service.previewStageRegistration('stage-'+id)).rejects.toMatchObject({status:404});
  }
  await expect(service.findOne('ru')).resolves.toMatchObject({id:'ru'});
 });
 it('rejects foreign cancellation and configuration confirmation before side effects',async()=>{
  const {service,tx}=fixture();
  await expect(service.cancel('kz',admin)).rejects.toMatchObject({status:404});
  await expect(service.confirmOnSiteConfiguration(admin,'int','11111111-1230-4111-8111-111111111111')).rejects.toMatchObject({status:404});
  expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();expect(tx.registration.update).not.toHaveBeenCalled();
 });
 it('rechecks ownership in the cancellation transaction, not only the route',async()=>{
  const {service,tx}=fixture();
  await expect(service.cancel('ru',outsider)).rejects.toMatchObject({status:403});
  expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
 });
 it('rejects foreign creation and staff intake before allocating or reading global identities',async()=>{
  const {service,tx}=fixture();
  await expect(service.create(admin,{stageId:'stage-kz',participantId:'owner',carId:'car',classIds:['class'],configurationVersionId:'version',source:'IMPORT'})).rejects.toMatchObject({status:404});
  await expect(service.availableOnSiteCars(admin,{stageId:'stage-int',participantId:'owner'})).rejects.toMatchObject({status:404});
  expect(tx.registrationNumber.findMany).not.toHaveBeenCalled();
  expect(tx.registration.update).not.toHaveBeenCalled();
 });
 it('retains owner access, validates nested numbers before mutation, and rejects other owners',async()=>{
  const {service,tx}=fixture();
  const controller=new RegistrationsController(service);
  await expect(controller.findOne(outsider,'ru')).rejects.toMatchObject({status:403});
  await expect(controller.findOne(owner,'ru')).resolves.toMatchObject({id:'ru'});
  tx.registration.update.mockResolvedValue({...rows[0],status:'CANCELLED',stageInspection:{stageId:'stage-other',participantId:'other'}});
  await expect(service.cancel('ru',owner)).resolves.toMatchObject({status:'CANCELLED'});
  const where=tx.registration.findUnique.mock.calls.at(-1)[0].where;
  expect(JSON.stringify(where)).toContain('"registrationId":"ru"');
  expect(JSON.stringify(where)).toContain('"stageId":"stage-ru"');
  expect(JSON.stringify(where)).toContain('"every"');
 });
 it('never exposes a class, sticker, result or inspection linked to another registration',async()=>{
  const {service,db}=fixture();
  const good={registrationId:'ru',stageId:'stage-ru'},foreign={registrationId:'kz',stageId:'stage-kz'};
  db.registration.findUnique.mockResolvedValueOnce({...rows[0],classes:[{id:'good-class',number:good},{id:'foreign-class',number:foreign}],numbers:[good,foreign],results:[{registrationId:'ru',registrationClassId:'good-class'},{registrationId:'ru',registrationClassId:'foreign-class'},{registrationId:'kz',registrationClassId:'good-class'}],stageInspection:{stageId:'stage-kz',participantId:'owner'}});
  expect(await service.findOne('ru')).toMatchObject({classes:[{id:'good-class',number:good}],numbers:[good],results:[{registrationId:'ru',registrationClassId:'good-class'}],stageInspection:null});
 });
 it('honors the LAN pinned stage and never falls back to global lists',async()=>{
  const mode=process.env.USD_VENUE_LAN_MODE,stage=process.env.VENUE_STAGE_ID;
  try{
   process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID='stage-ru';
   const {service,db}=fixture();
   await expect(service.previewStageRegistration('stage-legacy')).rejects.toMatchObject({status:404});
   await expect(service.create(admin,{stageId:'stage-legacy',participantId:'owner',carId:'car',classIds:['class'],configurationVersionId:'version',source:'IMPORT'})).rejects.toMatchObject({status:404});
   await service.findAll();
   expect(JSON.stringify(db.registration.findMany.mock.calls[0][0].where)).toContain('"stageId":"stage-ru"');
   db.registration.findMany.mockClear();
   db.$queryRaw.mockResolvedValue([{stageId:'stage-other'}]);
   await expect(service.findAll()).rejects.toMatchObject({status:404});
   await expect(service.cancel('ru',admin)).rejects.toMatchObject({status:404});
   expect(db.registration.findMany).not.toHaveBeenCalled();
   delete process.env.VENUE_STAGE_ID;
   await expect(service.findAll()).rejects.toMatchObject({status:404});
  }finally{
   if(mode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=mode;
   if(stage===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=stage;
  }
 });
 it('rejects disabled or ambiguous explicit query scope at the controller',()=>{
  const {service}=fixture(); const controller=new RegistrationsController(service);
  for(const query of [{scope:'KZ'},{scope:'INT'},{scope:['RU','RU']},{'scope[]':'RU'}]) expect(()=>controller.findAll(undefined,undefined,query)).toThrow();
  expect(()=>controller.create(admin,{scope:'RU'} as any,{scope:'RU'})).toThrow();
  expect(()=>controller.create(admin,{scope:'KZ'} as any)).toThrow();
 });
});
