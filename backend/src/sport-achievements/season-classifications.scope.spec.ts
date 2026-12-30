import {jest} from '@jest/globals';
import {SeasonClassificationsService} from './season-classifications.service';
import {SeasonClassificationsController} from './season-classifications.controller';
const actor:any={sub:'admin',role:'ADMIN'};
const foreign={id:'foreign',seasonId:'kz-season',classId:'class',publishedAt:new Date(),entries:[{participantId:'person',place:1}],season:{year:2097}};
const preview={year:2097,classId:'class',protocolUrl:'https://example.invalid/protocol',entries:[{participantId:'person',place:1}]};
const whereIsScoped=(where:any)=>JSON.stringify(where).includes('"seriesCode":"RU"')&&JSON.stringify(where).includes('"seriesCode":null');
function setup(){
 const tx:any={
  season:{findUnique:jest.fn().mockImplementation(async ({where}:any)=>whereIsScoped(where)?null:{id:foreign.seasonId})},
  class:{count:jest.fn().mockResolvedValue(1)},participant:{count:jest.fn().mockResolvedValue(1)},
  seasonClassification:{
   findUnique:jest.fn().mockImplementation(async ({where}:any)=>whereIsScoped(where)?null:foreign),
   findFirst:jest.fn().mockResolvedValue(foreign),create:jest.fn().mockResolvedValue(foreign),
   update:jest.fn(),updateMany:jest.fn().mockResolvedValue({count:1}),
  },auditLog:{create:jest.fn()},$executeRaw:jest.fn(),$queryRaw:jest.fn().mockResolvedValue([{count:1}]),
 };
 const db:any={...tx,$transaction:jest.fn().mockImplementation(async(fn:any)=>fn(tx))};
 const svc=new SeasonClassificationsService(db),controller=new SeasonClassificationsController(svc);
 return {svc,controller,db,tx};
}
describe('season titles cannot write a foreign sporting series',()=>{
 it('rejects foreign preview before drafting or audit',async()=>{
   const {svc,tx}=setup();
   await expect(svc.preview(actor,preview)).rejects.toMatchObject({status:400});
   expect(tx.seasonClassification.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('rejects a foreign draft or currently published edition before idempotent retry, lock or update',async()=>{
   const {svc,tx}=setup();
   await expect(svc.publish(actor,foreign.id,{confirmed:true,currentId:foreign.id})).rejects.toMatchObject({status:404});
   await expect(svc.withdraw(actor,foreign.id,{reason:'synthetic'})).rejects.toMatchObject({status:404});
   expect(tx.$executeRaw).not.toHaveBeenCalled();
   expect(tx.seasonClassification.update).not.toHaveBeenCalled();
   expect(tx.seasonClassification.updateMany).not.toHaveBeenCalled();
   expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('rejects explicitly disabled and duplicate scopes before database activity',async()=>{
   const {svc,db}=setup();
   await expect(svc.preview(actor,{...preview,scope:'KZ'})).rejects.toMatchObject({status:404});
   await expect(svc.publish(actor,'foreign',{confirmed:true,currentId:null,scope:'RU'},'RU')).rejects.toMatchObject({status:400});
   await expect(svc.withdraw(actor,'foreign',{reason:'synthetic'},['RU','RU'])).rejects.toMatchObject({status:400});
   expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('validates actual controller query plus body input without database writes',async()=>{
   const {controller,db}=setup(),req={user:actor} as any;
   await expect(controller.preview(req,preview,{scope:'INT'})).rejects.toMatchObject({status:404});
   await expect(controller.publish(req,'foreign',{confirmed:true,currentId:null,scope:'RU'},{scope:'RU'})).rejects.toMatchObject({status:400});
   await expect(controller.history(req,'foreign',{scope:'KZ'})).rejects.toMatchObject({status:404});
   expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('re-reads after acquiring the title lock before allowing an idempotent retry',async()=>{
   const {svc,tx}=setup(),russian={...foreign,id:'local',seasonId:'ru-season'};
   tx.seasonClassification.findUnique.mockResolvedValueOnce(russian).mockResolvedValueOnce(null);
   await expect(svc.publish(actor,russian.id,{confirmed:true,currentId:russian.id})).rejects.toMatchObject({status:404});
   expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
   expect(tx.seasonClassification.findFirst).not.toHaveBeenCalled();
   expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('preserves a canonical Russian published edition on retry',async()=>{
   const {svc,tx}=setup(),russian={...foreign,id:'local',seasonId:'ru-season'};
   tx.seasonClassification.findUnique.mockResolvedValue(russian);
   tx.seasonClassification.findFirst.mockResolvedValue(russian);
   await expect(svc.publish(actor,russian.id,{confirmed:true,currentId:russian.id},'RU')).resolves.toMatchObject({id:russian.id,publishedAt:russian.publishedAt});
   expect(tx.seasonClassification.findUnique).toHaveBeenCalledTimes(2);
   expect(tx.seasonClassification.update).not.toHaveBeenCalled();
   expect(tx.auditLog.create).not.toHaveBeenCalled();
 });

});
