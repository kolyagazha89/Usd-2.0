import {jest} from '@jest/globals';
import {MarketCdekSandbox} from './market-cdek';
import {freezeDeliveryQuote} from './market-delivery-policy';

const box={weightGrams:650,lengthCm:30,widthCm:20,heightCm:10};
const request={originCityCode:270,destination:{cityCode:44,pointCode:'PVZ-44',label:'Old label'},
 packages:[box],lines:[{skuCode:'MERCH-M',quantity:1}]};
const carrierPoint={code:'PVZ-44',type:'PVZ',take_only:false,is_handout:true,location:{city_code:44,country_code:'RU',address_full:'Город, улица Примерная 1'}};
const response={delivery_sum:420.10,total_sum:450.15,currency:'RUB',calendar_min:3,calendar_max:5,period_min:2,period_max:4};
const base='https://api.edu.cdek.ru/v2';
function fixture({points=[carrierPoint] as unknown,rate=response as unknown,auth={access_token:'token-42'} as unknown}={}){
 const send=jest.fn<any>().mockImplementation(async (url:string)=>{
  if(url===base+'/oauth/token')return Response.json(auth);
  if(url.startsWith(base+'/deliverypoints?'))return Response.json(points);
  if(url===base+'/calculator/tariff')return Response.json(rate);
  throw new Error('Unplanned address');
 });
 return {adapter:new MarketCdekSandbox({account:'fixture',secret:'not-a-real-secret',tariffCode:136},send),send};
}
test('uses the pinned sandbox, checks the selected point and obtains a typed rate in kopecks',async()=>{
 const {adapter,send}=fixture();
 const result=await adapter.quote(request);
 expect(result.rate).toEqual({tariffCode:136,feeMinor:45015,currency:'RUB',minDays:3,maxDays:5,cityCode:44,pointCode:'PVZ-44'});
 expect(result.request.destination.label).toBe(carrierPoint.location.address_full);
 expect(freezeDeliveryQuote(result.request,result.rate,new Date()).feeMinor).toBe(45015);
 const [[oauth,first],[directory,second],[tariff,third]]=send.mock.calls;
 expect(oauth).toBe(base+'/oauth/token');
 expect(first.redirect).toBe('error');
 expect(first.body.toString()).toBe('grant_type=client_credentials&client_id=fixture&client_secret=not-a-real-secret');
 expect(new URL(directory).searchParams.get('is_handout')).toBe('true');
 expect(new URL(directory).searchParams.get('code')).toBe('PVZ-44');
 expect(new Headers(second.headers).get('authorization')).toBe('Bearer token-42');
 expect(tariff).toBe(base+'/calculator/tariff');
 expect(JSON.parse(third.body)).toEqual({type:1,lang:'rus',tariff_code:136,
  from_location:{code:270,country_code:'RU'},to_location:{code:44,country_code:'RU'},
  packages:[{weight:650,length:30,width:20,height:10}]});
});
test.each([[],[carrierPoint,carrierPoint],[{...carrierPoint,is_handout:false}],[{...carrierPoint,type:'POSTOMAT'}],
 [{...carrierPoint,weight_min:0.65}],[{...carrierPoint,weight_max:0.649}],[{...carrierPoint,weight_max:'30'}],
 [{...carrierPoint,location:{...carrierPoint.location,country_code:'KZ'}}],
 [{...carrierPoint,location:{...carrierPoint.location,city_code:1}}]].map(points=>({points})))('rejects unusable directory result $points',async({points})=>{
 const {adapter,send}=fixture({points});
 await expect(adapter.quote(request)).rejects.toThrow();
 expect(send.mock.calls).toHaveLength(2);
});
test('handoff-only pickup points and exact max weight are valid for receipt',async()=>{
 const {adapter}=fixture({points:[{...carrierPoint,take_only:true,is_reception:false,weight_min:0.1,weight_max:0.65}]});
 expect((await adapter.quote(request)).rate.feeMinor).toBe(45015);
});
test.each([{currency:'USD'},{total_sum:420.11,delivery_sum:450.10},{total_sum:450.151},{calendar_min:9},{calendar_max:undefined},{errors:[{code:'unavailable'}]}])('rejects ambiguous tariff %p',async patch=>{
 await expect(fixture({rate:{...response,...patch}}).adapter.quote(request)).rejects.toThrow();
});
test('rejects malformed city, package and auth without extra outbound attempts',async()=>{
 const {adapter,send}=fixture({auth:{access_token:'abc\r\nheader: bad'}});
 await expect(adapter.quote({...request,originCityCode:0})).rejects.toThrow();
 await expect(adapter.quote({...request,packages:[{...box,weightGrams:0}]})).rejects.toThrow();
 expect(send).not.toHaveBeenCalled();
 await expect(adapter.quote(request)).rejects.toThrow();
 expect(send).toHaveBeenCalledTimes(1);
});
