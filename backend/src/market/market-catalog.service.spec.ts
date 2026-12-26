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
  {color:{contains:'XL',mode:'insensitive'}},{size:{contains:'XL',mode:'insensitive'}},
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

test('publishes the configured real photo/swatch only for eligible colors, once across sizes',async()=>{
 const {findFirst,service}=fixture();
 findFirst.mockResolvedValue({id:'hoodie',coverUpload:{targetId:'cover'},variants:[
  {color:'Чёрный',size:'S',inventory:[]},{color:'ЧЁРНЫЙ',size:'M',inventory:[]},{color:'Белый',size:'S',inventory:[]},
 ],colorMedia:[
  {colorKey:'чёрный',swatchHex:'#112233',photoUpload:{targetId:'black-photo'}},
  {colorKey:'белый',swatchHex:'not-css',photoUpload:null},
  {colorKey:'красный',swatchHex:'#FF0000',photoUpload:{targetId:'old-red-photo'}},
 ]});
 await expect(service.product('hoodie')).resolves.toMatchObject({coverAssetId:'cover',colorMedia:[
  {color:'Чёрный',swatchHex:'#112233',photoAssetId:'black-photo'},
 ]});
});

test('rejects invalid swatches, cross-card and unfinished photos; saves and clears the normalized color atomically',async()=>{
 const id='12345678-2222-4333-8444-555555555555';
 const asset='market-product-'+id+'-98765432-2222-4333-8444-555555555555';
 const tx={
  $queryRaw:jest.fn<any>().mockResolvedValue([{id}]),$executeRaw:jest.fn<any>().mockResolvedValue(1),
  marketSku:{findMany:jest.fn<any>().mockResolvedValue([{color:'Pearl   White'}])},
  marketProductColorMedia:{upsert:jest.fn<any>(),deleteMany:jest.fn<any>().mockResolvedValue({count:1})},
  mediaUpload:{findFirst:jest.fn<any>().mockResolvedValue(null)},
 };
 const service=new MarketCatalogService({siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  $transaction:async(fn:any)=>fn(tx)} as any);
 const actor={role:'ADMIN'} as any;
 const set=(swatchHex:string|null,photoAssetId:string|null)=>service.colorMedia(actor,id,{color:'Ｐｅａｒｌ White',swatchHex,photoAssetId});
 await expect(set('red',null)).rejects.toBeInstanceOf(BadRequestException);
 await expect(set(null,asset.replace(id,'12345679-2222-4333-8444-555555555555'))).rejects.toBeInstanceOf(BadRequestException);
 await expect(set(null,asset)).rejects.toBeInstanceOf(BadRequestException);
 expect(tx.marketProductColorMedia.upsert).not.toHaveBeenCalled();
 tx.mediaUpload.findFirst.mockResolvedValue({id:'actual-upload'});
 await expect(set('#aa00cc',asset)).resolves.toEqual({color:'Pearl   White',swatchHex:'#AA00CC',photoAssetId:asset});
 expect(tx.marketProductColorMedia.upsert).toHaveBeenCalledWith(expect.objectContaining({
  where:{productId_colorKey:{productId:id,colorKey:'pearl white'}},update:{displayColor:'Pearl   White',swatchHex:'#AA00CC',photoUploadId:'actual-upload'},
 }));
 await set(null,null);
 expect(tx.marketProductColorMedia.deleteMany).toHaveBeenCalledWith({where:{productId:id,colorKey:'pearl white'}});
});

test('admin can discover dormant settings for a renamed SKU color',async()=>{
 const {findMany,service}=fixture();
 findMany.mockResolvedValue([{id:'hoodie',coverUpload:null,variants:[{color:'Navy',size:'S'}],
  colorMedia:[{colorKey:'blue',displayColor:'Blue',swatchHex:null,photoUpload:{targetId:'original-photo'}}]}]);
 await expect(service.manage({role:'ADMIN'} as any)).resolves.toMatchObject({products:[{colorMedia:[
  {color:'Blue',swatchHex:null,photoAssetId:'original-photo',dormant:true},
 ]}]});
});

test('catalogue thumbnail uses a public eligible color photo only when no cover is set',async()=>{
 const {findMany,catalog}=fixture();
 const row={id:'tee',coverUpload:null,variants:[{color:'Чёрный',size:'M',inventory:[]}],colorMedia:[
  {colorKey:'белый',displayColor:'Белый',swatchHex:null,photoUpload:{targetId:'dormant-white'}},
  {colorKey:'чёрный',displayColor:'Чёрный',swatchHex:null,photoUpload:{targetId:'black-photo'}},
 ]};
 findMany.mockResolvedValue([row,{...row,id:'other',coverUpload:{targetId:'explicit-cover'}},{...row,id:'hidden-color',variants:[{color:'Красный',size:'M',inventory:[]}]}]);
 const result=await catalog();
 expect(result.items.map(x=>[x.coverAssetId,x.thumbnailAssetId])).toEqual([[null,'black-photo'],['explicit-cover','explicit-cover'],[null,null]]);
 expect(result.items.every(x=>!Object.hasOwn(x,'colorMedia'))).toBe(true);
});
