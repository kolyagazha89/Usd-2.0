import {jest} from '@jest/globals';
import {EmailNotificationsService} from './email-notifications.service';

const beforeAccount=process.env.MAIL_ACCOUNT_ONLY;
const beforeCritical=process.env.MAIL_CRITICAL_STAGE_NOTICES_ENABLED;
beforeEach(()=>{delete process.env.MAIL_ACCOUNT_ONLY;process.env.MAIL_CRITICAL_STAGE_NOTICES_ENABLED='true'});
afterEach(()=>{if(beforeAccount===undefined)delete process.env.MAIL_ACCOUNT_ONLY;else process.env.MAIL_ACCOUNT_ONLY=beforeAccount;if(beforeCritical===undefined)delete process.env.MAIL_CRITICAL_STAGE_NOTICES_ENABLED;else process.env.MAIL_CRITICAL_STAGE_NOTICES_ENABLED=beforeCritical});
function fixture(seriesCode:string|null,recordSeriesCode=seriesCode){
 const allowed=seriesCode===null||seriesCode==='RU';
 const stage={id:'stage',seasonId:'season',season:{id:'season',seriesCode},status:'PUBLISHED',registrationOpen:true,isDeleted:false,name:'Synthetic event',stageNumber:1,date:new Date(Date.now()+86400000),updatedAt:new Date(),city:'Synthetic city'};
 const user={id:'user',email:'synthetic@example.invalid',emailVerifiedAt:new Date(),isActive:true};
 const registration={id:'registration',stageId:stage.id,stage,status:'ACTIVE',participantId:'person',carId:'car',participant:{id:'person',firstName:'Synthetic',user},car:{id:'car',brand:'Synthetic'},classes:[]};
 const result={id:'result',registrationId:registration.id,registrationClassId:'entry',registration,registrationClass:{id:'entry',registrationId:registration.id,classId:'class',class:{id:'class',name:'Synthetic class'},numberId:'number',number:{id:'number',registrationId:registration.id,stageId:stage.id}}};
 const record={id:'record',resultId:result.id,seriesCode:recordSeriesCode,stageId:stage.id,seasonId:stage.seasonId,stage,classId:'class',participantId:registration.participantId,carId:registration.carId,result,value:100,unit:'dB'};
 const regScope=(where:any)=>Boolean(where?.stage?.season||where?.AND?.some((part:any)=>part.stage?.season));
 const db:any={stage:{findFirst:jest.fn<any>(async({where})=>!where.season||allowed?stage:null),findMany:jest.fn<any>(async({where})=>!where.season||allowed?[stage]:[])},
  registration:{findMany:jest.fn<any>(async({where})=>!regScope(where)||allowed?[registration]:[]),findUnique:jest.fn<any>(async({where})=>!regScope(where)||allowed?registration:null)},
  record:{findFirst:jest.fn<any>(async({where})=>!where.AND||allowed&&(recordSeriesCode===null||recordSeriesCode==='RU')?record:null)},
  user:{findMany:jest.fn<any>(async()=>[user]),findFirst:jest.fn<any>(async()=>user)},siteSettings:{findUnique:jest.fn<any>(async()=>({registration:{}}))},
  emailNotificationLog:{findMany:jest.fn<any>(async()=>[]),findUnique:jest.fn<any>(async()=>null),create:jest.fn<any>(async()=>({id:'log',status:'PENDING',attempts:0,updatedAt:new Date()})),updateMany:jest.fn<any>(async()=>({count:1})),update:jest.fn<any>(async()=>({}))}};
 const mail:any={getDeliveryStatus:jest.fn(()=>({ready:true})),sendNotificationEmail:jest.fn<any>(async()=>undefined)};
 return {db,mail,stage,record,service:new EmailNotificationsService(db,mail)};
}
test.each(['KZ','INT'])('foreign series %s cannot create or send direct, automated or approved sports notices',async series=>{
 const {db,mail,stage,service}=fixture(series);
 await service.registrationOpened(stage.id);
 await service.stageChanged({...stage,city:'Old city'},stage);
 await service.inspectionChanged('registration','inspection','PASSED');
 await service.registrationCancelled('registration');
 await service.resultsPublished(stage.id);
 await service.recordSet('result');
 expect(await service.sendCriticalStageNotice(stage,['city'],1,async()=>true)).toEqual({total:0,accepted:0,failed:0,interrupted:false});
 await expect(service.sendTestTrigger('STAGE_CHANGED','synthetic@example.invalid',stage.id)).rejects.toThrow('Этап не найден');
 await service.processReminders();
 expect(db.user.findMany).not.toHaveBeenCalled();
 expect(db.emailNotificationLog.create).not.toHaveBeenCalled();
 expect(mail.sendNotificationEmail).not.toHaveBeenCalled();
});
test.each([null,'RU'])('legacy/explicit RU %s sports notification paths remain functional',async series=>{
 const {db,mail,stage,service}=fixture(series);
 await service.registrationOpened(stage.id);
 await service.stageChanged({...stage,city:'Old city'},stage);
 await service.inspectionChanged('registration','inspection','PASSED');
 await service.registrationCancelled('registration');
 await service.resultsPublished(stage.id);
 await service.recordSet('result');
 expect((await service.sendCriticalStageNotice(stage,['city'],1,async()=>true)).accepted).toBe(1);
 await service.sendTestTrigger('STAGE_CHANGED','synthetic@example.invalid',stage.id);
 await service.processReminders();
 expect(mail.sendNotificationEmail).toHaveBeenCalledTimes(9);
 expect(db.emailNotificationLog.create).toHaveBeenCalledTimes(8);
});
test.each(['KZ','INT'])('failed foreign campaign %s is retired rather than sent',async series=>{
 const {db,mail,service}=fixture(series);
 db.emailNotificationLog.findMany.mockResolvedValue([{id:'log',eventKey:'stage-registration-open:stage:timestamp:user',stageId:'stage',recipient:'synthetic@example.invalid',status:'FAILED',attempts:1,updatedAt:new Date(Date.now()-20*60000)}]);
 await (service as any).retryFailedOpeningNotifications();
 expect(db.emailNotificationLog.update).toHaveBeenCalledWith({where:{id:'log'},data:{status:'SKIPPED',lastError:null}});
 expect(mail.sendNotificationEmail).not.toHaveBeenCalled();
});
test('foreign record scalar cannot ride a Russian result',async()=>{
 const {mail,service}=fixture('RU','KZ');
 await service.recordSet('result');
 expect(mail.sendNotificationEmail).not.toHaveBeenCalled();
});

test('contradictory cross-stage number is rejected even when broad series query passes',async()=>{
 const {mail,service,record}=fixture('RU');
 record.result.registrationClass.number.stageId='other-stage';
 await service.recordSet('result');
 expect(mail.sendNotificationEmail).not.toHaveBeenCalled();
});
test('generic administrative synthetic preview remains available without choosing a stage',async()=>{
 const {db,mail,service}=fixture('KZ');
 await service.sendTestTrigger('STAGE_CHANGED','synthetic@example.invalid');
 expect(db.stage.findFirst).not.toHaveBeenCalled();
 expect(mail.sendNotificationEmail).toHaveBeenCalledTimes(1);
});
