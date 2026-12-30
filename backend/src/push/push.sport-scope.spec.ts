import {jest} from '@jest/globals';
import {NotFoundException} from '@nestjs/common';
import {PushService} from './push.service';
import {sportPushEvents} from './sport-push-events';

const scope={season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}};
const now=new Date('2097-01-02T12:00:00Z');
const stage={id:'foreign-stage',name:'Foreign',date:new Date('2097-01-03T12:00:00Z'),status:'PUBLISHED',registrationOpen:true};
function fixture(){
 const findFirst=jest.fn<(...a:any[])=>Promise<any>>(async ({where})=>where.season?null:stage);
 const findMany=jest.fn<(...a:any[])=>Promise<any>>(async ({where})=>where.season?[]:[stage]);
 const enqueue=jest.fn<(...a:any[])=>Promise<any>>(async()=>({id:'msg'}));
 const db:any={stage:{findFirst,findMany},user:{findMany:async()=>[{id:'u'}]},registration:{findMany:async()=>[],findFirst:async()=>({id:'r'})}};
 const service:any=new PushService(db,{configured:()=>true} as any,{log:async()=>{}} as any);
 service.enqueue=enqueue;
 return {db,service,findFirst,findMany,enqueue};
}

describe('sport push scope',()=>{
 it('rejects a foreign explicit stage when announcing, but keeps generic announcements',async()=>{
  const {service,findFirst,enqueue}=fixture();
  const input={requestKey:'11111111-1230-4111-8111-111111111111',confirmed:true,title:'Text',body:'Body',path:'/'};
  await expect(service.announce('admin',{...input,stageId:stage.id})).rejects.toBeInstanceOf(NotFoundException);
  expect(findFirst.mock.calls[0][0].where).toMatchObject(scope);
  expect(enqueue).not.toHaveBeenCalled();
  await expect(service.announce('admin',input)).resolves.toMatchObject({status:'QUEUED'});
 });
 it('scopes direct registration-open plus both scheduling stage searches',async()=>{
  const {service,findFirst,findMany,enqueue}=fixture();
  await service.registrationOpened(stage.id);
  await service.schedule(now);
  expect(findFirst.mock.calls[0][0].where).toMatchObject(scope);
  expect(findMany).toHaveBeenCalledTimes(2);
  for(const [query] of findMany.mock.calls)expect(query.where).toMatchObject(scope);
  expect(enqueue).not.toHaveBeenCalled();
 });
 it('filters stage scope again at delivery time',async()=>{
  jest.useFakeTimers();jest.setSystemTime(now);
  try{
   const {service,db,findFirst}=fixture();
   const updateMany=jest.fn<(...a:any[])=>Promise<any>>(async()=>({count:1}));
   const send=jest.fn<(...a:any[])=>Promise<number>>(async()=>201);
   db.pushDelivery={updateMany,findMany:async()=>[{id:'d',subscriptionId:'s',status:'PENDING',attempts:0,message:{id:'m',stageId:stage.id,category:'reminders',createdAt:now,eventKey:'reminder:'+stage.id+':2097-01-03:1',title:'Title',body:'Body',path:'/stages/stage'}}]};
   db.pushSubscription={findUnique:async()=>({userId:'u',reminders:true,user:{isActive:true,emailVerifiedAt:now},endpoint:'https://example.invalid/a',p256dh:'key',auth:'key'})};
   service.transport.send=send;
   await service.processQueue();
   expect(findFirst.mock.calls[0][0].where).toMatchObject(scope);
   expect(send).not.toHaveBeenCalled();
   expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:'SKIPPED'})}));
  }finally{jest.useRealTimers();}
 });
 it('uses exact registration number, authoritative season and record provenance in SQL including prior PB',async()=>{
  let sql='';
  const db:any={siteSettings:{findUnique:async()=>null},class:{findMany:async()=>[]},$queryRaw:async(strings:TemplateStringsArray)=>{sql=strings.join('?');return [];}};
  await sportPushEvents(db,now);
  expect(sql.match(/JOIN "RegistrationNumber" n ON n.id=ec\."numberId" AND n\."registrationId"=e.id AND n\."stageId"=g.id/g)).toHaveLength(2);
  expect(sql.match(/s\."seriesCode" = 'RU' OR s\."seriesCode" IS NULL/g)).toHaveLength(3);
  expect(sql).toContain('r."seasonId" IS NULL OR r."seasonId"=c."seasonId"');
  expect(sql).toContain('r."stageId" IS NULL OR r."stageId"=c.stage');
  expect(sql).toContain('r."participantId" IS NULL OR r."participantId"=e."participantId"');
  expect(sql).toContain('r."carId" IS NULL OR r."carId"=e."carId"');
  expect(sql).toContain('r."participantId" IS NULL OR r."participantId"=c.person');
  expect(sql).toContain('r."carId" IS NULL OR r."carId"=c."carId"');

 });
});
