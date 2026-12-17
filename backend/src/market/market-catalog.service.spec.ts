import {jest} from '@jest/globals';
import {BadRequestException,NotFoundException} from '@nestjs/common';
import {MarketCatalogService} from './market-catalog.service';

const reserved={name:'reserved'};
function fixture(){
 const findMany=jest.fn<any>().mockResolvedValue([]);
 const siteSettings={findUnique:jest.fn<any>().mockResolvedValue(null)};
 const findFirst=jest.fn<any>().mockResolvedValue(null),findPoints=jest.fn<any>().mockResolvedValue([]);
 const service=new MarketCatalogService({siteSettings,marketProduct:{findMany,findFirst},marketWarehouse:{findMany:findPoints},marketInventory:{fields:{reserved}}} as any);
 const catalog=(page?:string,category?:string,q?:string,point?:string,inStock?:string)=>
  Reflect.apply(service.catalog,service,[page,category,q,point,inStock]);
 return {findMany,findFirst,findPoints,catalog,service,siteSettings};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED});

test('filter the same active SKU by stock at the selected point and search before paging',async()=>{
 const {findMany,catalog}=fixture();
 await catalog('2','CLOTHING',' XL ','point-1','1');
 const where={warehouseId:'point-1',warehouse:{isActive:true},onHand:{gt:reserved}};
 const query=[
  {product:{title:{contains:'XL',mode:'insensitive'}}},
  {code:{contains:'XL',mode:'insensitive'}},{variant:{contains:'XL',mode:'insensitive'}},
 ];
 const sku={isActive:true,currency:'RUB',OR:query,inventory:{some:where}};
 expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{isActive:true,category:'CLOTHING',variants:{some:sku}},
  select:expect.objectContaining({variants:expect.objectContaining({where:sku})}),skip:40,take:21,
 }));
});
test('a point alone means available there, and in-stock without a point checks all active points',async()=>{
 const {findMany,catalog}=fixture();
 await catalog(undefined,undefined,undefined,'point-2');
 await catalog(undefined,undefined,undefined,undefined,'1');
 const conditions=findMany.mock.calls.map(([arg]:any)=>arg.where.variants.some.inventory.some);
 expect(conditions).toEqual([
  {warehouseId:'point-2',warehouse:{isActive:true},onHand:{gt:reserved}},
  {warehouse:{isActive:true},onHand:{gt:reserved}},
 ]);
});
test('no filters preserve the existing catalogue and invalid values never reach the database',async()=>{
 const {findMany,catalog}=fixture();
 await catalog();
 expect((findMany.mock.calls[0][0] as any).where.variants.some).toEqual({isActive:true,currency:'RUB'});
 await expect(catalog(undefined,undefined,undefined,'../other')).rejects.toBeInstanceOf(BadRequestException);
 await expect(catalog(undefined,undefined,undefined,undefined,'unknown')).rejects.toBeInstanceOf(BadRequestException);
 expect(findMany).toHaveBeenCalledTimes(1);
});

test('forced storefront pause blocks catalogue, product and point reads without opening inventory queries',async()=>{
 const {findMany,findFirst,findPoints,catalog,service,siteSettings}=fixture();
 siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true}});
 await expect(catalog()).resolves.toEqual({enabled:false,items:[],hasMore:false});
 await expect(service.points()).resolves.toEqual([]);
 await expect(service.product('direct-id')).rejects.toBeInstanceOf(NotFoundException);
 for(const read of [findMany,findFirst,findPoints])expect(read).not.toHaveBeenCalled();
});

test('public fulfillment returns only active paired stages; no synthetic fallback is public',async()=>{
 const stage={id:'published',name:'Кубок USD',date:new Date('2027-03-10'),city:null};
 const options=[{stageId:'published',warehouseId:'wh'},{stageId:'closed',warehouseId:'wh'},{stageId:'off-point',warehouseId:'off'}];
 const stageFind=jest.fn<any>().mockResolvedValue([stage,{...stage,id:'off-point'}]);
 const warehouseFind=jest.fn<any>().mockResolvedValue([{id:'wh'}]);
 const tx={stage:{findMany:stageFind},marketWarehouse:{findMany:warehouseFind},siteSettings:{
  findUnique:jest.fn<any>().mockResolvedValue({market:{eventPickups:options},navigation:{featureControls:{marketPilot:true}}}),
 }};
 const svc=new MarketCatalogService({$transaction:async (fn:any)=>fn(tx)} as any);
 await expect(svc.fulfillment(false)).resolves.toEqual({delivery:false,events:[
  {stageId:'published',warehouseId:'wh',city:'',name:stage.name,date:'2027-03-10T00:00:00.000Z'},
 ]});
 expect(stageFind).toHaveBeenLastCalledWith(expect.objectContaining({where:{
  id:{in:['published','closed','off-point']},status:{in:['PUBLISHED']},isDeleted:false,
 }}));
 expect(warehouseFind).toHaveBeenLastCalledWith(expect.objectContaining({where:{id:{in:['wh','off']},isActive:true}}));
 await expect(svc.fulfillment(true)).resolves.toMatchObject({delivery:true});
 stageFind.mockClear();
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:[]},navigation:{featureControls:{marketPilot:true}}});
 await expect(svc.fulfillment(false)).resolves.toEqual({delivery:false,events:[]});
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:options,storefrontPaused:true}});
 await expect(svc.fulfillment(true)).resolves.toEqual({delivery:false,events:[]});
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:options},navigation:{featureControls:{marketPilot:false}}});
 await expect(svc.fulfillment(true)).resolves.toEqual({delivery:false,events:[]});
 expect(stageFind).not.toHaveBeenCalled();
});
