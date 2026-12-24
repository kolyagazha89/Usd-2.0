import {jest} from '@jest/globals';
import {ValidationPipe} from '@nestjs/common';
import {articlePrefix,articleSequence} from './market-auto-article';
import {MarketCatalogService} from './market-catalog.service';
import {MarketCreateSkuDto,MarketSkuDto} from './market.dto';

const admin={sub:'u',role:'ADMIN'} as const,key='e1d0fac0-7953-4091-bb88-bdf28cc49b73';
const input={requestKey:key,variant:'Универсальный',priceMinor:12000,isActive:true};
const validate=(value:unknown,metatype:typeof MarketCreateSkuDto|typeof MarketSkuDto)=>new ValidationPipe({whitelist:true,forbidNonWhitelisted:true}).transform(value,{type:'body',metatype});
test('automatic create requires a stable key; legacy manual create and edit retain strict validation',async()=>{
 await expect(validate(input,MarketCreateSkuDto)).resolves.toBeDefined();
 await expect(validate({...input,requestKey:undefined},MarketCreateSkuDto)).rejects.toMatchObject({status:400});
 await expect(validate({...input,code:null},MarketCreateSkuDto)).rejects.toMatchObject({status:400});
 await expect(validate({variant:'V',priceMinor:15,isActive:true,code:'LEGACY'},MarketCreateSkuDto)).resolves.toBeDefined();
 await expect(validate(input,MarketSkuDto)).rejects.toMatchObject({status:400});
});
test('numbers advance past old/archived numeric codes, not arbitrary supplier prefixes',()=>{
 const prefix=articlePrefix('a7b895de-fb8f-458f-bb88-bdf28cc49b73');
 const next=articleSequence(prefix,[{code:prefix+'098'},{code:prefix+'K-555'},{code:'EXT-888'}]);
 expect([next(),next()]).toEqual(['USD-A7B895DE-099','USD-A7B895DE-100']);
 expect(articleSequence(prefix,[{code:prefix+'999999'},{code:prefix+'001'}])()).toBe(prefix+'002');
});
test('after lost response, same intent reads the created accessory; repriced retry never mutates stock',async()=>{
 const old=process.env.USD_MARKET_PILOT_ENABLED;process.env.USD_MARKET_PILOT_ENABLED='true';
 try{
  let row:any=null;
  const tx={$queryRaw:jest.fn<any>().mockResolvedValue([{id:'shirt'}]),$executeRaw:jest.fn<any>().mockResolvedValue(1),
   marketSku:{findUnique:jest.fn<any>().mockImplementation(()=>row),findMany:jest.fn<any>().mockResolvedValue([]),
    create:jest.fn<any>().mockImplementation(({data}:any)=>{row={...data,color:null,size:null};return {id:row.id,code:row.code}})}};
  const svc=new MarketCatalogService({siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},$transaction:async(fn:any)=>fn(tx)} as any);
  const a=await svc.addSku(admin as any,'shirt',input);
  expect(a).toEqual({id:key,code:'USD-SHIRT-001'});
  await expect(svc.addSku(admin as any,'shirt',input)).resolves.toEqual(a);
  await expect(svc.addSku(admin as any,'shirt',{...input,priceMinor:1})).rejects.toMatchObject({status:409});
  await expect(svc.addSku(admin as any,'second',input)).rejects.toMatchObject({status:409});
  await expect(svc.addSku(admin as any,'shirt',{...input,code:'MANUAL-AFTER-LOST-RESPONSE'})).rejects.toMatchObject({status:409});
  expect(tx.marketSku.create).toHaveBeenCalledTimes(1);
 }finally{if(old===undefined)delete process.env.USD_MARKET_PILOT_ENABLED;else process.env.USD_MARKET_PILOT_ENABLED=old}
});
