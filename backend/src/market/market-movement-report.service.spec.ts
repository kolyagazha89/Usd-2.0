import {jest} from '@jest/globals';
import {MarketReportService} from './market-report.service';

const filters={from:'2026-03-01',to:'2026-03-02',warehouse:'warehouse-a',sku:'SHIRT-XL',kind:'LOT_RECEIVE'};
const movement={id:'move-a',createdAt:new Date('2026-03-01T22:15:00Z'),kind:'LOT_RECEIVE',
 inventory:{warehouse:{name:'Склад А'},sku:{code:'SHIRT-XL',variant:'Чёрный XL',product:{title:'Футболка'}}},
 reason:'=1+2',onHandDelta:3,reservedDelta:0,quarantineDelta:0,onHandAfter:7,reservedAfter:2,actor:{name:'Кладовщик'}};
const admin={sub:'admin',role:'ADMIN'} as const;
const env={...process.env};
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';process.env.USD_SYNTHETIC_CANDIDATE='true'; delete process.env.USD_VENUE_LAN_MODE;});
afterEach(()=>{process.env={...env};});

function subject(){
 const findMany=jest.fn<(...args:unknown[])=>Promise<unknown[]>>().mockResolvedValue([movement]);
 const service=new MarketReportService({marketStockMovement:{findMany}} as never) as unknown as {
  journal(actor:unknown,filters:unknown):Promise<{items:unknown[];hasMore:boolean;timeZone:string}>;
  journalExport(actor:unknown,filters:unknown):Promise<{csv:string;rows:number;truncated:boolean}>;
 };
 return {service,findMany};
}
test('uses Moscow date boundaries, inventory and exact SKU; item exposes useful deltas but no contacts',async()=>{
 const {service,findMany}=subject();
 const report=await service.journal(admin,{...filters,page:'1'});
 expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{createdAt:{gte:new Date('2026-02-28T21:00:00Z'),lt:new Date('2026-03-02T21:00:00Z')},
   inventory:{warehouseId:'warehouse-a',sku:{code:'SHIRT-XL'}},kind:'LOT_RECEIVE'},
  orderBy:[{createdAt:'desc'},{id:'desc'}],skip:30,take:31,
  select:expect.objectContaining({actor:{select:{name:true}}}),
 }));
 expect(report).toMatchObject({timeZone:'Europe/Moscow',hasMore:false,items:[{warehouse:'Склад А',code:'SHIRT-XL',
  onHandDelta:3,reservedDelta:0,quarantineDelta:0,onHandAfter:7,reservedAfter:2,operator:'Кладовщик'}]});
});
test('CSV uses the same filters and chronology without page offset, neutralizes a formula-looking reason',async()=>{
 const {service,findMany}=subject();
 const exported=await service.journalExport(admin,{...filters,page:'23'});
 expect(findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({kind:'LOT_RECEIVE'}),take:2501}));
 expect(findMany.mock.calls[0][0]).not.toHaveProperty('skip');
 expect(exported).toMatchObject({rows:1,truncated:false});
 expect(exported.csv).toContain('"\'=1+2"');
 expect(exported.csv).toContain('"2026-03-02 01:15:00"');
});
test('does not query for a judge, invalid date, or unknown movement kind',async()=>{
 const {service,findMany}=subject();
 await expect(service.journal({role:'JUDGE'},filters)).rejects.toMatchObject({status:403});
 await expect(service.journal(admin,{...filters,from:'2026-02-30'})).rejects.toMatchObject({status:400});
 await expect(service.journal(admin,{...filters,kind:'OTHER'})).rejects.toMatchObject({status:400});
 expect(findMany).not.toHaveBeenCalled();
});
