import {BadRequestException, ConflictException} from '@nestjs/common';
import {createHash} from 'node:crypto';

type Parcel={weightGrams:number;lengthCm:number;widthCm:number;heightCm:number};
type PackedSku=Parcel&{skuCode:string};
export type MarketDeliverySetup={originCityCode:number;packages:PackedSku[];cdekTariffCode?:number;cdekEduPoint?:{cityCode:number;pointCode:string}};
type Point={cityCode:number;pointCode:string;label:string};
type TrustedLine={skuCode:string;quantity:number};
type DeliveryRequest={originCityCode:number;destination:Point;packages:Parcel[];lines:TrustedLine[];cdekTariffCode?:number};
type CarrierRate={tariffCode:number;feeMinor:number;currency:string;minDays:number;maxDays:number;cityCode:number;pointCode:string};
const MAX_PARCELS=20;
const numberIn=(value:unknown,min:number,max:number):value is number=>
 typeof value==='number'&&Number.isInteger(value)&&value>=min&&value<=max;
const record=(value:unknown):Record<string,unknown>=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const cleanCode=(value:unknown)=>typeof value==='string'&&!/[\x00-\x1f\x7f]/u.test(value)&&value.trim().length<=64?value.trim():'';

export function readDeliverySetup(raw:unknown):MarketDeliverySetup|null{
 const value=record(raw);
 const {originCityCode,packages,cdekTariffCode}=value;
 const rawPoint=record(value.cdekEduPoint);
 const cdekEduPoint=typeof rawPoint.pointCode==='string'&&/^[A-Z0-9][A-Z0-9-]{0,63}$/u.test(rawPoint.pointCode)
  &&numberIn(rawPoint.cityCode,1,2147483647)&&Object.keys(rawPoint).length===2
  ?{cityCode:rawPoint.cityCode,pointCode:rawPoint.pointCode}:null;
 if(Object.keys(value).some(key=>key!=='originCityCode'&&key!=='packages'&&key!=='cdekTariffCode'&&key!=='cdekEduPoint')
  ||(value.cdekEduPoint!=null&&(!cdekEduPoint||!numberIn(cdekTariffCode,1,2147483647)))
  ||(cdekTariffCode!==undefined&&cdekTariffCode!==null&&!numberIn(cdekTariffCode,1,2147483647))||!numberIn(originCityCode,1,2147483647)||!Array.isArray(packages)
  ||packages.length<1||packages.length>100)return null;
 const packed:PackedSku[]=[],codes=new Set<string>();
 for(const rawPackage of packages){
  const item=record(rawPackage);
  const {weightGrams,lengthCm,widthCm,heightCm}=item;
  const skuCode=cleanCode(item.skuCode);
  if(Object.keys(item).length!==5||!skuCode||codes.has(skuCode)||!numberIn(weightGrams,1,30000)
   ||!numberIn(lengthCm,1,150)||!numberIn(widthCm,1,150)||!numberIn(heightCm,1,150))return null;
  codes.add(skuCode);
  packed.push({skuCode,weightGrams,lengthCm,widthCm,heightCm});
 }
 return {originCityCode,...(cdekEduPoint?{cdekEduPoint}:{}),...(typeof cdekTariffCode==='number'?{cdekTariffCode}:{}),packages:packed.sort((a,b)=>a.skuCode<b.skuCode?-1:a.skuCode>b.skuCode?1:0)};
}

// Internal adapter input: lines come from the order and point from the carrier
// directory. The caller never supplies a price or a weight.
export function buildDeliveryRequest(setup:MarketDeliverySetup,lines:readonly TrustedLine[],point:Point):DeliveryRequest{
 const config=readDeliverySetup(setup);
 if(!config||!numberIn(point.cityCode,1,2147483647)||!cleanCode(point.pointCode)||!point.label.trim()
   ||point.label.length>250||/[\x00-\x1f\x7f]/u.test(point.label))
  throw new BadRequestException('Уточните пункт выдачи и настройки доставки.');
 const boxes=new Map(config.packages.map(({skuCode,...parcel})=>[skuCode,parcel]));
 const counts=new Map<string,number>();
 let total=0;
 for(const {skuCode,quantity} of lines){
  if(!numberIn(quantity,1,MAX_PARCELS)||(total+=quantity)>MAX_PARCELS)
   throw new BadRequestException('Слишком много посылок для расчёта доставки.');
  if(!boxes.has(skuCode))throw new ConflictException('Для одного из товаров не настроены параметры упаковки.');
  counts.set(skuCode,(counts.get(skuCode)??0)+quantity);
 }
 if(!total)throw new BadRequestException('В заказе нет товаров для расчёта доставки.');
 const grouped=[...counts.keys()].sort().map(skuCode=>({skuCode,quantity:counts.get(skuCode)!}));
 return {originCityCode:config.originCityCode,...(config.cdekTariffCode===undefined?{}:{cdekTariffCode:config.cdekTariffCode}),destination:{cityCode:point.cityCode,pointCode:cleanCode(point.pointCode),label:point.label.trim()},
  packages:grouped.flatMap(({skuCode,quantity})=>Array.from({length:quantity},()=>({...boxes.get(skuCode)!}))),lines:grouped};
}

const fingerprint=(request:DeliveryRequest)=>createHash('sha256').update(JSON.stringify(request)).digest('hex');

// This snapshot belongs in server storage, never round-trip it as trusted client input.
export function freezeDeliveryQuote(request:DeliveryRequest,rate:CarrierRate,now:Date){
 if(rate.currency!=='RUB'||rate.cityCode!==request.destination.cityCode||rate.pointCode!==request.destination.pointCode
   ||!numberIn(rate.tariffCode,1,2147483647)||!numberIn(rate.feeMinor,0,2147483647)
   ||!numberIn(rate.minDays,0,365)||!numberIn(rate.maxDays,rate.minDays,365))
  throw new ConflictException('Не удалось подтвердить, что перевозчик вернул тариф для выбранного пункта.');
 return {fingerprint:fingerprint(request),tariffCode:rate.tariffCode,currency:'RUB' as const,feeMinor:rate.feeMinor,minDays:rate.minDays,
  maxDays:rate.maxDays,originCityCode:request.originCityCode,destination:{...request.destination},
  quotedAt:now.toISOString(),expiresAt:new Date(now.getTime()+10*60_000).toISOString()};
}

export function deliveryQuoteMatches(snapshot:ReturnType<typeof freezeDeliveryQuote>,request:DeliveryRequest,now:Date){
 return Date.parse(snapshot.quotedAt)<=now.getTime()&&now.getTime()<Date.parse(snapshot.expiresAt)&&snapshot.fingerprint===fingerprint(request);
}
