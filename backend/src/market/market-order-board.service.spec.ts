import {jest} from '@jest/globals';
import {BadRequestException,ForbiddenException} from '@nestjs/common';
import {MarketOrderBoardService} from './market-order-board.service';

const admin={sub:'sandbox-admin',role:'ADMIN'} as const;
const field={name:'quantity'};
const order={id:'fixture-order',state:'TEST_PAID',totalMinor:10000,currency:'RUB',createdAt:new Date('2026-12-10'),
 expiresAt:new Date('2026-12-12'),checkout:{method:'EVENT',eventId:'stage-1',totalMinor:10000,locationLabel:'Тестовый этап'},
 warehouse:{name:'Общая точка'},offlineLocks:[{batchId:'test'}],shipment:null,sandboxIssue:null,
 lines:[{id:'one',title:'Тестовый товар',variant:'M',quantity:3,issuedQuantity:1}]};
function fixture(){
 const tx={marketOrder:{findMany:jest.fn<any>().mockResolvedValue([order]),count:jest.fn<any>().mockResolvedValue(1)},
  marketOrderLine:{aggregate:jest.fn<any>().mockResolvedValue({_sum:{quantity:27,issuedQuantity:11}})},
  marketSandboxReturn:{groupBy:jest.fn<any>().mockResolvedValue([])},
  $queryRaw:jest.fn<any>().mockResolvedValue([{id:'stage-1',label:'Тестовый этап'}])};
 const db={marketOrderLine:{fields:{quantity:field}},$transaction:jest.fn<any>().mockImplementation(async run=>run(tx))};
 const board=new MarketOrderBoardService(db as any);
 const list=(input:Record<string,string>,actor=admin)=>Reflect.apply(board.list,board,[actor,input]);
 return {tx,db,list};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';process.env.USD_SYNTHETIC_CANDIDATE='true';});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED;delete process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED;delete process.env.USD_SYNTHETIC_CANDIDATE;});
test('exact event handoff is paid, excludes completed lines and summarises all matching pages',async()=>{
 const {tx,list}=fixture();
 const result=await list({event:'stage-1',unissued:'1',warehouse:'same-warehouse',page:'2'});
 const where={state:'TEST_PAID',checkout:{method:'EVENT',eventId:'stage-1'},warehouseId:'same-warehouse',
  lines:{some:{issuedQuantity:{lt:field}}}};
 expect(tx.marketOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({where,skip:24,take:13}));
 expect(tx.marketOrderLine.aggregate).toHaveBeenCalledWith({where:{order:where},_sum:{quantity:true,issuedQuantity:true}});
 expect(result.eventSummary).toEqual({paidOrders:1,unissuedOrders:1,orderedUnits:27,issuedUnits:11,remainingUnits:16});
 expect(result.events).toEqual([{id:'stage-1',label:'Тестовый этап'}]);
 expect(result.items[0].fulfillment.status).toBe('AT_TERMINAL');
 expect(result.items[0].eventId).toBe('stage-1');
});
test('event summary counts no unrelated delivery or shared warehouse, clamps absent aggregate to zero',async()=>{
 const {tx,list}=fixture();
 tx.marketOrder.findMany.mockResolvedValueOnce([]);
 tx.marketOrder.count.mockResolvedValue(0);
 tx.marketOrderLine.aggregate.mockResolvedValueOnce({_sum:{quantity:null,issuedQuantity:null}});
 const result=await list({event:'another-stage'});
 expect(result.eventSummary).toEqual({paidOrders:0,unissuedOrders:0,orderedUnits:0,issuedUnits:0,remainingUnits:0});
 expect(tx.marketOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{OR:[{checkout:{method:'EVENT',eventId:'another-stage'}},{checkout:null,receivingMethod:'EVENT',receivingStageId:'another-stage'}]},
 }));
});
test('no unissued report without a stage or with contradictory filters; role unchanged',async()=>{
 const {list,db}=fixture();
 await expect(list({unissued:'1'})).rejects.toBeInstanceOf(BadRequestException);
 await expect(list({event:'stage-1',method:'COURIER'})).rejects.toBeInstanceOf(BadRequestException);
 await expect(list({event:'stage-1',state:'HELD',unissued:'1'})).rejects.toBeInstanceOf(BadRequestException);
 await expect(list({event:'stage-1'},{sub:'judge',role:'JUDGE'} as any)).rejects.toBeInstanceOf(ForbiddenException);
 expect(db.$transaction).not.toHaveBeenCalled();
});

test('reserved pickup remains visible with frozen receiving method before checkout is created',async()=>{
 const {tx,list}=fixture();
 tx.marketOrder.findMany.mockResolvedValueOnce([{...order,state:'HELD',checkout:null,receivingMethod:'PICKUP',receivingStageId:null}]);
 const result=await list({method:'PICKUP',state:'HELD'});
 expect(result.items[0]).toMatchObject({method:'PICKUP',pointLabel:'Общая точка',fulfillment:{status:'NOT_READY'}});
 expect(tx.marketOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{state:'HELD',OR:[{checkout:{method:'PICKUP'}},{checkout:null,receivingMethod:'PICKUP'}]}}));
});
