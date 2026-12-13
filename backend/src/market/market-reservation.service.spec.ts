import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {MarketReservationService} from './market-reservation.service';

const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const requestKey='c488a198-bc89-4475-99bd-e14bc1bd9b33';
const post={warehouseId:'point',requestKey,quotedTotalMinor:270000,items:[{skuId:'b',quantity:1},{skuId:'a',quantity:2}]};
const order={id:'order1',userId:'buyer',warehouseId:'point',state:'HELD',expiresAt:new Date('2099-12-13'),lines:[
 {inventoryId:'inv-a',quantity:2},{inventoryId:'inv-b',quantity:1},
]};
const inventory=(id:string)=>({id:'inv-'+id,onHand:3,reserved:0,skuId:id,
 sku:{id,code:id.toUpperCase(),variant:'Тест',priceMinor:90000,currency:'RUB',isActive:true,product:{title:'Тестовый мерч',isActive:true}}});
function fixture(){
 const tx={
  $queryRaw:jest.fn<any>().mockResolvedValue([{id:'buyer'}]),
  marketWarehouse:{findFirst:jest.fn<any>().mockResolvedValue({id:'point'})},
  marketInventory:{findMany:jest.fn<any>().mockResolvedValue([inventory('b'),inventory('a')])},
  marketOrder:{findUnique:jest.fn<any>().mockResolvedValue(null),findFirst:jest.fn<any>().mockResolvedValue(order),
   findUniqueOrThrow:jest.fn<any>().mockResolvedValue(order),create:jest.fn<any>().mockResolvedValue({id:'order1'}),
   updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  marketStockMovement:{create:jest.fn<any>().mockResolvedValue({id:'movement'})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async run=>run(tx))};
 return {tx,service:new MarketReservationService(db as any)};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED;delete process.env.USD_VENUE_LAN_MODE});

test('same receipt returns existing order without moving stock',async()=>{
 const {tx,service}=fixture();tx.marketOrder.findUnique.mockResolvedValueOnce(order);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:'order1'});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('orders stock updates by SKU and records the exact frozen prices and count',async()=>{
 const {tx,service}=fixture();
 tx.$queryRaw.mockResolvedValueOnce([{id:'buyer'}]).mockResolvedValueOnce([{onHand:3,reserved:2}]).mockResolvedValueOnce([{onHand:3,reserved:1}]);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:'order1'});
 const create=tx.marketOrder.create.mock.calls[0][0] as any;
 expect(create.data).toMatchObject({state:'HELD',userId:'buyer',currency:'RUB',totalMinor:270000});
 expect(create.data.lines.create.map((item:any)=>[item.inventoryId,item.priceMinor,item.quantity])).toEqual([['inv-a',90000,2],['inv-b',90000,1]]);
 expect(tx.marketStockMovement.create.mock.calls.map(([arg]:any)=>arg.data.inventoryId)).toEqual(['inv-a','inv-b']);
});

test('a concurrent final-unit loss prevents a successful reservation',async()=>{
 const {tx,service}=fixture();
 tx.$queryRaw.mockResolvedValueOnce([{id:'buyer'}]).mockResolvedValueOnce([]);
 await expect(service.reserve(actor,post)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('a foreign order is not discoverable through cancellation',async()=>{
 const {tx,service}=fixture();tx.marketOrder.findFirst.mockResolvedValueOnce(null);
 await expect(service.cancel({sub:'other',role:'PARTICIPANT'},'order1')).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order1',userId:'other'}}));
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
});

test('competing cancellation which loses the compare-and-set does not release stock twice',async()=>{
 const {tx,service}=fixture();tx.marketOrder.updateMany.mockResolvedValueOnce({count:0});
 await service.cancel(actor,'order1');
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('disabled market never starts an inventory write',async()=>{
 const {tx,service}=fixture();process.env.USD_VENUE_LAN_MODE='true';
 await expect(service.reserve(actor,post)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();
});

test('a new order never reserves at a different price than the cart quote',async()=>{
 const {tx,service}=fixture();
 await expect(service.reserve(actor,{...post,quotedTotalMinor:1})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
});
