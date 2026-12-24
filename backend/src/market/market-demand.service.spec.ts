import {jest} from '@jest/globals';
import {MarketSettlementService} from './market-settlement.service';
const env={...process.env};
beforeEach(()=>{
 process.env.USD_MARKET_PILOT_ENABLED='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 process.env.USD_SYNTHETIC_CANDIDATE='true';delete process.env.USD_VENUE_LAN_MODE;
});
afterEach(()=>{process.env={...env};});
const admin={sub:'admin',role:'ADMIN'} as const;
const window={from:'2026-03-01',to:'2026-03-02'};
const counts={reservations:7,converted:3,awaiting:1,paidOrders:4,knownBuyers:3,repeatBuyers:2};
function setup(row=counts){
 const query=jest.fn<(...args:unknown[])=>Promise<unknown[]>>().mockResolvedValue([row]);
 const service=new MarketSettlementService({$queryRaw:query} as never) as unknown as {
  demand(actor:unknown,from?:string,to?:string):Promise<Record<string,unknown>>;
 };
 return {service,query};
}
test('reports comparable order cohorts and deduplicated returning buyers without returning identities',async()=>{
 const {service,query}=setup();
 const report=await service.demand(admin,window.from,window.to);
 expect(report).toEqual({from:window.from,to:window.to,timeZone:'Europe/Moscow',simulation:true,...counts,conversionPct:42.9,repeatPct:66.7});
 const statement=query.mock.calls[0][0] as {sql:string;values:Date[]};
 expect(statement.values.map(value=>value.toISOString())).toContain('2026-02-28T21:00:00.000Z');
 expect(statement.values.map(value=>value.toISOString())).toContain('2026-03-02T21:00:00.000Z');
 expect(statement.sql).toContain("'APPROVED'");
 expect(statement.sql).not.toContain('"User"');
});
test('makes empty rates unknown and denies staff other than ADMIN',async()=>{
 const {service,query}=setup({reservations:0,converted:0,awaiting:0,paidOrders:0,knownBuyers:0,repeatBuyers:0});
 await expect(service.demand({role:'JUDGE'},window.from,window.to)).rejects.toMatchObject({status:403});
 expect(query).not.toHaveBeenCalled();
 await expect(service.demand(admin,window.from,window.to)).resolves.toMatchObject({conversionPct:null,repeatPct:null});
});
