import {jest} from '@jest/globals';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ValidationPipe} from '@nestjs/common';
import {MarketCatalogService} from './market-catalog.service';
import {MarketSizeRunCommitDto} from './market.dto';

const admin={role:'ADMIN'} as const, id='shirt';
const input={prefix:'BLACK',color:'Чёрный',sizes:['M','L'],priceMinor:189050};
const saved={id:'black-m',productId:id,code:'BLACK-M',variant:'Чёрный · M',color:'Чёрный',size:'M',isActive:true,currency:'RUB',priceMinor:189050};
function fixture(){
 const tx={
  auditLog:{create:jest.fn<any>()},
  $queryRaw:jest.fn<any>().mockResolvedValue([{id}]),$executeRaw:jest.fn<any>().mockResolvedValue(1),
  marketProduct:{findUnique:jest.fn<any>().mockResolvedValue({id})},
  marketSku:{findMany:jest.fn<any>().mockResolvedValue([]),createMany:jest.fn<any>().mockResolvedValue({count:2})},
 };
 const service=new MarketCatalogService({siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  $transaction:async(fn:any)=>fn(tx)} as any);
 const preview=(patch={})=>service.previewSizeRun(admin as any,id,{...input,...patch});
 const save=(revision:string,patch={})=>service.addSizeRun(admin as any,id,{...input,revision,...patch});
 return {tx,service,preview,save};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED});

test('one append-only write preserves independent color and size; no change to existing price, stock or barcode',async()=>{
 const {tx,preview,save}=fixture();
 tx.marketSku.findMany.mockResolvedValue([saved]);
 const plan=await preview();
 expect(plan.items.map(x=>x.action)).toEqual(['same','create']);
 expect(tx.marketSku.createMany).not.toHaveBeenCalled();
 await save(plan.revision);
 expect(tx.marketSku.createMany).toHaveBeenCalledWith({data:[expect.objectContaining({productId:id,code:'BLACK-L',color:'Чёрный',size:'L',variant:'Чёрный · L',priceMinor:189050})]});
 expect(tx.$queryRaw.mock.invocationCallOrder.at(-1)).toBeLessThan(tx.marketSku.createMany.mock.invocationCallOrder[0]);
});
test('refuses stale, repriced or partial plans, including a sibling making an identical or inactive normalized pair',async()=>{
 const {tx,preview,save}=fixture();
 const plan=await preview();
 await expect(save(plan.revision,{priceMinor:190000})).rejects.toBeInstanceOf(ConflictException);
 tx.marketSku.findMany.mockResolvedValue([saved]);
 await expect(save(plan.revision)).rejects.toBeInstanceOf(ConflictException);
 for(const row of [{...saved,code:'NEW',color:'чёрный',size:'Ｍ',isActive:false},
  {...saved,productId:'another'},{...saved,priceMinor:150000},{...saved,isActive:false}]){
  tx.marketSku.findMany.mockResolvedValue([row]);
  const conflict=await preview();
  expect(conflict.items[0].action).toBe('conflict');
  await expect(save(conflict.revision)).rejects.toBeInstanceOf(ConflictException);
 }
 expect(tx.marketSku.createMany).not.toHaveBeenCalled();
});
test('no text parsing of mixed legacy stock; hidden legacy rows do not prevent active pairs',async()=>{
 const {tx,preview}=fixture();
 const legacy={...saved,code:'OLD',color:null,size:null};
 tx.marketSku.findMany.mockResolvedValue([legacy]);
 await expect(preview()).rejects.toBeInstanceOf(ConflictException);
 tx.marketSku.findMany.mockResolvedValue([{...legacy,isActive:false}]);
 expect((await preview()).summary.create).toBe(2);
});
test('role, disabled store module, missing product and server-side validation are enforced even without the form',async()=>{
 const {tx,service,preview}=fixture();
 await expect(service.previewSizeRun({role:'USER'} as any,id,input)).rejects.toBeInstanceOf(ForbiddenException);
 process.env.USD_MARKET_PILOT_ENABLED='false';
 await expect(preview()).rejects.toBeInstanceOf(NotFoundException);
 process.env.USD_MARKET_PILOT_ENABLED='true';
 for(const patch of [{prefix:'!!!'},{color:' '},{sizes:[]},{sizes:['S','S']},{sizes:['/']},{sizes:new Array(13).fill('M')},{priceMinor:1.55}]){
  await expect(preview(patch)).rejects.toBeInstanceOf(BadRequestException);
 }
 await expect(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true}).transform({...input,appendOnly:false,revision:'a'.repeat(64)},
  {type:'body',metatype:MarketSizeRunCommitDto})).rejects.toBeInstanceOf(BadRequestException);
 tx.marketProduct.findUnique.mockResolvedValue(null);
 await expect(preview()).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.marketSku.createMany).not.toHaveBeenCalled();
});

test('automatic series preserves a manually issued M, skips occupied articles and rejects changed previews',async()=>{
 const {preview,save,tx}=fixture();
 const external={...saved,id:'other',productId:'sibling',code:'USD-SHIRT-015'};
 tx.marketSku.findMany.mockResolvedValue([saved,external]);
 const first=await preview({prefix:undefined});
 expect(first.items.map(i=>[i.action,i.row.code])).toEqual([['same','BLACK-M'],['create','USD-SHIRT-016']]);
 expect((await preview({prefix:undefined})).revision).toBe(first.revision);
 tx.marketSku.findMany.mockResolvedValue([saved,external,{...external,id:'later',code:'USD-SHIRT-016'}]);
 await expect(save(first.revision,{prefix:undefined})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSku.createMany).not.toHaveBeenCalled();
});
