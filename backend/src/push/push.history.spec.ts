import {jest} from '@jest/globals';
import {PushService} from './push.service';
import type {PrismaService} from '../prisma/prisma.service';
import type {PushTransport} from './push.transport';
import type {AuditService} from '../common/audit/audit.service';
describe('personal push history',()=>{
 it('queries only the actor current subscriptions and never returns endpoint secrets',async()=>{
  const findMany=jest.fn<() => Promise<any[]>>().mockResolvedValue([{id:'m',title:'Этап',body:'Начало',path:'/stages',category:'reminders',createdAt:new Date(),deliveries:[{status:'PROVIDER_ACCEPTED',acceptedAt:new Date()},{status:'FAILED',acceptedAt:null}]}]);
  const service=new PushService({pushMessage:{findMany}} as unknown as PrismaService,{} as PushTransport,{} as AuditService);
  const rows=await service.history('owner',false);
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({deliveries:{some:{subscription:{userId:'owner'}}},category:{in:['registrationOpen','reminders','announcements','studioDecisions','wikiDecisions']}}),take:50}));
  expect(JSON.stringify(rows)).not.toMatch(/endpoint|p256dh|subscriptionId|userId/);
  expect(rows[0].statuses).toEqual(['PROVIDER_ACCEPTED','FAILED']);
 });
});
