import {jest} from '@jest/globals';
import {MarketShipmentService} from './market-shipment.service';
import {MarketReturnService} from './market-return.service';
import type {PrismaService} from '../prisma/prisma.service';
import type {AuthenticatedRequest} from '../auth/authenticated-request';

const actor={role:'ADMIN'} as AuthenticatedRequest['user'];
const findMany=jest.fn(async (_query:{where:{shipment?:unknown}})=>[]);
const db={marketOrder:{findMany},marketSandboxReturn:{findMany}} as unknown as PrismaService;
const shipments=new MarketShipmentService(db),returns=new MarketReturnService(db);
const env=process.env;
beforeEach(()=>{
 process.env={...env,USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_VENUE_LAN_MODE:'false'};
 findMany.mockClear();
});
afterEach(()=>{process.env=env});

it('limits full-order lookup before pagination and keeps courier eligibility',async()=>{
 await shipments.queue(actor,undefined,'0','order-a');
 expect(findMany.mock.calls[0][0].where).toEqual({id:'order-a',state:'TEST_PAID',checkout:{method:'COURIER',destination:{in:['DEMO_CITY','DEMO_REGION']}}});
 await returns.queue(actor,undefined,'1','order-b');
 expect(findMany.mock.calls[1][0]).toMatchObject({skip:12,take:13});
 expect(findMany.mock.calls[1][0].where).toEqual({orderId:'order-b'});
});
it('keeps global queues scoped to their original states',async()=>{
 await shipments.queue(actor);await returns.queue(actor);
 expect(findMany.mock.calls[0][0].where.shipment).toBeNull();
 expect(findMany.mock.calls[1][0].where).toEqual({state:'REQUESTED'});
});
it('never falls back to global queues for malformed order, non-admin or disabled sandbox',async()=>{
 for(const queue of [shipments,returns]){
  await expect(queue.queue(actor,undefined,'0','')).rejects.toThrow();
  await expect(queue.queue({...actor,role:'PARTICIPANT'} as typeof actor,undefined,'0','order-a')).rejects.toThrow();
 }
 process.env.USD_SYNTHETIC_CANDIDATE='false';
 for(const queue of [shipments,returns])await expect(queue.queue(actor,undefined,'0','order-a')).rejects.toThrow();
 expect(findMany).not.toHaveBeenCalled();
});
