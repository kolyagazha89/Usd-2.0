import {jest} from '@jest/globals';
import {MarketCatalogService} from './market-catalog.service';
import {expectedSkuAttributes,frozenSkuVariant,skuAttributeChange,skuAttributeKey} from './market-sku-attributes';

const admin={sub:'admin',role:'ADMIN'} as const;
const legacy={code:'TEST',variant:'Универсальная',priceMinor:10000,isActive:true};
function fixture(){
 const tx={
  $queryRaw:jest.fn<any>().mockResolvedValue([{id:'design'}]),
  marketSku:{findUnique:jest.fn<any>().mockResolvedValue({productId:'design',code:legacy.code}),findMany:jest.fn<any>().mockResolvedValue([]),
   create:jest.fn<any>().mockResolvedValue({id:'sku'}),updateMany:jest.fn<any>().mockResolvedValue({count:1})},
 };
 const db={siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 return {tx,service:new MarketCatalogService(db as any)};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED});

test('normalization affects duplicate comparison, not stored display',()=>{
 expect(skuAttributeKey('  CHёрный\u00a0  лёд ', ' Ｍ ')).toBe(skuAttributeKey('chёрный лёд','m'));
 expect(skuAttributeChange('  Чёрный  лёд ',' M')).toEqual({color:'Чёрный  лёд',size:'M'});
 expect(skuAttributeChange(null,null)).toEqual({color:null,size:null});
 expect(skuAttributeChange(undefined,undefined)).toBeUndefined();
 expect(()=>skuAttributeChange('Чёрный',null)).toThrow('Укажите цвет и размер вместе');
 expect(()=>skuAttributeChange('Чёрный\u200b','M')).toThrow('длиной до');
});

test('older edits omit attributes, explicit pair writes, and explicit clear is distinct',async()=>{
 const {tx,service}=fixture();
 await service.editSku(admin,'sku',legacy);
 const oldData=tx.marketSku.updateMany.mock.calls[0][0] as any;
 expect(oldData.data).not.toHaveProperty('color');
 expect(oldData.data).not.toHaveProperty('size');
 await service.editSku(admin,'sku',{...legacy,color:'  Чёрный  лёд ',size:' М '});
 expect(tx.marketSku.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({productId:'design',id:{not:'sku'}})}));
 expect(tx.marketSku.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({data:expect.objectContaining({color:'Чёрный  лёд',size:'М'})}));
 await service.editSku(admin,'sku',{...legacy,color:null,size:null});
 expect(tx.marketSku.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({data:expect.objectContaining({color:null,size:null})}));
 expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
});

test('duplicates scoped to same product are rejected after acquiring the product lock',async()=>{
 const {tx,service}=fixture();
 tx.marketSku.findMany.mockResolvedValueOnce([{color:'Чёрный  лёд',size:'Ｍ'}]);
 await expect(service.addSku(admin,'design',{...legacy,color:'чёрный лёд',size:'m'})).rejects.toMatchObject({status:409});
 expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.marketSku.findMany.mock.invocationCallOrder[0]);
 expect(tx.marketSku.create).not.toHaveBeenCalled();
});

test('frozen legacy label and exact pair, and malformed item expectations',()=>{
 expect(frozenSkuVariant({...legacy,color:null,size:null})).toBe(legacy.variant);
 expect(frozenSkuVariant({...legacy,color:'Бордовый',size:'L'})).toBe('Бордовый · L');
 expect(expectedSkuAttributes([{skuId:'a'}]).size).toBe(0);
 expect(()=>expectedSkuAttributes([{skuId:'a',expectedColor:'Чёрный'}])).toThrow('Укажите цвет и размер вместе');
 expect(()=>expectedSkuAttributes([
  {skuId:'a',expectedColor:'Чёрный',expectedSize:'M'},{skuId:'a',expectedColor:'Чёрный',expectedSize:'L'},
 ])).toThrow('разные цвет и размер');
});

test('printed article cannot be reassigned through edit; price edits retain its reference',async()=>{
 const {tx,service}=fixture();
 await expect(service.editSku(admin,'sku',{...legacy,code:'REPLACEMENT'})).rejects.toMatchObject({status:409});
 expect(tx.marketSku.updateMany).not.toHaveBeenCalled();
 await expect(service.editSku(admin,'sku',{...legacy,priceMinor:9900})).resolves.toEqual({id:'sku'});
 expect(tx.marketSku.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
  where:{id:'sku',productId:'design',code:legacy.code},
  data:expect.objectContaining({code:legacy.code,priceMinor:9900}),
 }));
});
