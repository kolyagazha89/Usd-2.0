import {jest} from '@jest/globals';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import {MarketCatalogService} from './market-catalog.service';

const admin={sub:'u',role:'ADMIN'} as const, buyer={sub:'p',role:'PARTICIPANT'} as const;
const sample={id:'sku',code:'0000012345678',barcode:'1234567890128',color:'Чёрный',size:'M',
 variant:'Чёрный M',isActive:false,priceMinor:700,currency:'RUB',product:{id:'p',title:'Футболка',isActive:false}};
function fixture(){
 const findMany=jest.fn<any>().mockResolvedValue([sample]);
 const db={marketSku:{findMany},siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)}};
 return {findMany,service:new MarketCatalogService(db as any)};
}
const previous=process.env.USD_MARKET_PILOT_ENABLED;
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterAll(()=>{if(previous===undefined)delete process.env.USD_MARKET_PILOT_ENABLED;else process.env.USD_MARKET_PILOT_ENABLED=previous});

test('scanned namespaces use unique exact keys, preserve zeroes, include dormant items for staff, return only catalog fields',async()=>{
 const {findMany,service}=fixture(),{product,...sku}=sample;
 await expect(service.lookupSku(admin,'sku','0000012345678')).resolves.toEqual({product,sku});
 await service.lookupSku(admin,'barcode','0000012345678');
 expect(findMany.mock.calls.map(([args])=>args.where)).toEqual([{code:'0000012345678'},{barcode:'0000012345678'}]);
 expect(findMany.mock.calls[0][0]).toEqual({where:{code:'0000012345678'},take:2,select:{
  id:true,code:true,barcode:true,color:true,size:true,variant:true,isActive:true,priceMinor:true,currency:true,
  product:{select:{id:true,title:true,isActive:true}},
 }});
});
test('numeric manual input checks both namespaces without preferring the wrong variant',async()=>{
 const {findMany,service}=fixture();findMany.mockResolvedValueOnce([sample,{...sample,id:'other'}]);
 await expect(service.lookupSku(admin,'manual','0000012345678')).rejects.toBeInstanceOf(ConflictException);
 expect(findMany.mock.calls[0][0].where).toEqual({OR:[{code:'0000012345678'},{barcode:'0000012345678'}]});
 await expect(service.lookupSku(admin,'manual','0000012345678')).resolves.toMatchObject({sku:{id:'sku'}});
 await service.lookupSku(admin,'manual',' usd-abc_1 ');
 expect(findMany.mock.calls[2][0].where).toEqual({code:'USD-ABC_1'});
});
test('a previously printed stock code still selects the original row after supplier EAN reassignment',async()=>{
 const original={...sample,id:'first',code:'CAP-L',barcode:'4006381333931' as string|null};
 const replacement={...sample,id:'second',code:'CAP-M',barcode:null as string|null};
 const {findMany,service}=fixture();
 findMany.mockImplementation(async ({where:{code,barcode}}:{where:{code?:string;barcode?:string}})=>
  [original,replacement].filter(row=>code?row.code===code:row.barcode===barcode));
 const oldSticker='CAP-L';
 await expect(service.lookupSku(admin,'sku',oldSticker)).resolves.toMatchObject({sku:{id:'first'}});
 await expect(service.lookupSku(admin,'barcode','4006381333931')).resolves.toMatchObject({sku:{id:'first'}});
 replacement.barcode=original.barcode;original.barcode=null;
 await expect(service.lookupSku(admin,'barcode','4006381333931')).resolves.toMatchObject({sku:{id:'second'}});
 await expect(service.lookupSku(admin,'sku',oldSticker)).resolves.toMatchObject({sku:{id:'first'}});
});
test('explicit rejection or not found does not trigger a fuzzy match or stock action',async()=>{
 const {findMany,service}=fixture();
 for(const [kind,value] of [['unknown','SKU'],['barcode','123'],['sku','https://foo'],['manual','Aß'],
  ['manual','USD-MARKET-SKU:T'],['manual',[]],['sku','A'.repeat(65)]])
  await expect(service.lookupSku(admin,kind,value)).rejects.toBeInstanceOf(BadRequestException);
 expect(findMany).not.toHaveBeenCalled();findMany.mockResolvedValueOnce([]);
 await expect(service.lookupSku(admin,'manual','123')).rejects.toBeInstanceOf(NotFoundException);
});
test('never reaches the SKU read without admin and the Market pilot switch',async()=>{
 const {findMany,service}=fixture();
 await expect(service.lookupSku(buyer,'manual','sku')).rejects.toBeInstanceOf(ForbiddenException);
 process.env.USD_MARKET_PILOT_ENABLED='false';
 await expect(service.lookupSku(admin,'manual','sku')).rejects.toBeInstanceOf(NotFoundException);
 expect(findMany).not.toHaveBeenCalled();
});
