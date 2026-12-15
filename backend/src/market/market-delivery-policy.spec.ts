import {buildDeliveryRequest, freezeDeliveryQuote, deliveryQuoteMatches, readDeliverySetup} from './market-delivery-policy';

const box={skuCode:'MERCH-M',weightGrams:670,lengthCm:30,widthCm:20,heightCm:10};
const setup={originCityCode:270,packages:[box]};
const lines=[{skuCode:box.skuCode,quantity:2}];
const destination={cityCode:44,pointCode:'PVZ-44',label:'Пункт А'};
const request=()=>buildDeliveryRequest(setup,lines,destination);
const rate={tariffCode:136,feeMinor:48000,currency:'RUB',minDays:2,maxDays:4,cityCode:44,pointCode:'PVZ-44'};
const now=new Date('2026-12-15T08:00:00Z');

test('accepts explicit per-unit packaging, normalizes codes and never guesses missing dimensions',()=>{
 expect(readDeliverySetup({...setup,packages:[{...box,skuCode:' MERCH-M '}]})).toEqual(setup);
 expect(request().packages).toEqual(Array(2).fill({weightGrams:670,lengthCm:30,widthCm:20,heightCm:10}));
 expect(()=>buildDeliveryRequest(setup,[{skuCode:'NOT-PACKED',quantity:1}],destination)).toThrow('упаков');
});
test.each([{...setup,cdekTariffCode:0},{...setup,cdekTariffCode:'136'},{...setup,enabled:true},{...setup,packages:[box,box]},{...setup,originCityCode:0},{...setup,packages:[{...box,heightCm:0}]},{...setup,packages:[{...box,weightGrams:10.1}]}])('rejects unknown switches and invalid packaging %p',bad=>{
 expect(readDeliverySetup(bad)).toBeNull();
});
test('binds the trusted rate to the item counts, origin, dimensions and selected point until expiration',()=>{
 const snapshot=freezeDeliveryQuote(request(),rate,now);
 expect(deliveryQuoteMatches(snapshot,buildDeliveryRequest({...setup,cdekTariffCode:136},lines,destination),now)).toBe(false);
 expect(deliveryQuoteMatches(snapshot,request(),new Date(now.getTime()+599999))).toBe(true);
 expect(deliveryQuoteMatches(snapshot,request(),new Date(now.getTime()+600000))).toBe(false);
 expect(deliveryQuoteMatches(snapshot,buildDeliveryRequest(setup,[{...lines[0],quantity:1}],destination),now)).toBe(false);
 expect(deliveryQuoteMatches(snapshot,buildDeliveryRequest({...setup,originCityCode:42},lines,destination),now)).toBe(false);
 expect(deliveryQuoteMatches(snapshot,buildDeliveryRequest({...setup,packages:[{...box,weightGrams:680}]},lines,destination),now)).toBe(false);
 expect(deliveryQuoteMatches(snapshot,buildDeliveryRequest(setup,lines,{...destination,pointCode:'PVZ-OTHER'}),now)).toBe(false);
 expect(snapshot).toMatchObject({feeMinor:48000,minDays:2,maxDays:4});
});
test.each([{pointCode:'OTHER'},{cityCode:270},{feeMinor:1.9},{currency:'USD'},{maxDays:1}])('cannot freeze an incompatible carrier result %p',bad=>{
 expect(()=>freezeDeliveryQuote(request(),{...rate,...bad},now)).toThrow('перевозчик');
});
test('normalizes grouping and rejects an unbounded or empty shipment',()=>{
 expect(buildDeliveryRequest(setup,[{...lines[0],quantity:1},{...lines[0],quantity:1}],destination)).toEqual(request());
 expect(()=>buildDeliveryRequest(setup,[],destination)).toThrow();
 expect(()=>buildDeliveryRequest(setup,[{...lines[0],quantity:10000}],destination)).toThrow();
});

test('draft CDEK settings require a tariff and a canonical public pickup code',()=>{
 const cdekEduPoint={cityCode:44,pointCode:'PVZ-44'};
 expect(readDeliverySetup({...setup,cdekEduPoint})).toBeNull();
 expect(readDeliverySetup({...setup,cdekTariffCode:136,cdekEduPoint})).toMatchObject({cdekTariffCode:136,cdekEduPoint});
 expect(readDeliverySetup({...setup,cdekTariffCode:136,cdekEduPoint:{...cdekEduPoint,pointCode:' /other '}})).toBeNull();
 expect(readDeliverySetup({...setup,cdekTariffCode:136,cdekEduPoint:{...cdekEduPoint,customer:'do not store'}})).toBeNull();
});
