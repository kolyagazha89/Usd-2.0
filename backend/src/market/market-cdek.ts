import {BadGatewayException,BadRequestException,ServiceUnavailableException} from '@nestjs/common';
import type {buildDeliveryRequest} from './market-delivery-policy';

type QuoteRequest=ReturnType<typeof buildDeliveryRequest>;
type FetchSandbox=(url:string,options:RequestInit)=>Promise<Response>;
type SandboxProfile={account:string;secret:string;tariffCode:number};
const base='https://api.edu.cdek.ru/v2';
const inRange=(value:unknown,min:number,max:number):value is number=>
 typeof value==='number'&&Number.isInteger(value)&&value>=min&&value<=max;
const city=(value:unknown)=>inRange(value,1,2147483647);
const validPoint=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z0-9][A-Z0-9-]{0,63}$/u.test(value);
const object=(value:unknown):Record<string,unknown>=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const cleanLabel=(value:unknown):value is string=>
 typeof value==='string'&&value.trim().length>0&&value.trim().length<=250&&!/[\x00-\x1f\x7f]/u.test(value);
function pointAllowsWeight(point:Record<string,unknown>,packages:QuoteRequest['packages']){
 const {weight_min:min,weight_max:max}=point;
 const valid=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
 if((min!=null&&!valid(min))||(max!=null&&!valid(max)))return false;
 // The limits of an office, when provided, are in kilograms. Apply them
 // to each separate package; don't infer limits from a missing field.
 return packages.every(({weightGrams})=>(!valid(min)||weightGrams/1000>min)&&(!valid(max)||weightGrams/1000<=max));
}
function kopecks(value:unknown){
 if(typeof value!=='number'||!Number.isFinite(value)||value<0)return null;
 // Reject a sub-kopeck quote, don't silently round it to a new price.
 const parts=/^(\d+)(?:\.(\d{1,2}))?$/u.exec(String(value));
 if(!parts)return null;
 const minor=Number(parts[1])*100+Number((parts[2]??'').padEnd(2,'0'));
 return inRange(minor,0,2147483647)?minor:null;
}
const invalid=()=>new BadGatewayException('СДЭК не подтвердил пункт выдачи или расчёт.');
const offline=()=>new ServiceUnavailableException('Учебный калькулятор СДЭК сейчас недоступен.');

/**
 * Private contract adapter. No default transport, no production host, no shipment
 * or order actions. It must not be registered as a storefront checkout provider.
 */
export class MarketCdekSandbox{
 constructor(private readonly profile:Readonly<SandboxProfile>,private readonly send:FetchSandbox){}

 private async json(path:string,options:RequestInit){
  try{
   const response=await this.send(base+path,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw offline();
   return await response.json() as unknown;
  }catch{throw offline()}
 }

 async quote(request:QuoteRequest){
  const destination=request.destination;
  const {account,secret,tariffCode}=this.profile;
  if(!account||!secret||!city(tariffCode))throw offline();
  if((request.cdekTariffCode!==undefined&&request.cdekTariffCode!==tariffCode)
   ||!city(request.originCityCode)||!city(destination.cityCode)||!validPoint(destination.pointCode)
   ||!inRange(request.packages.length,1,20)||request.packages.some(p=>!inRange(p.weightGrams,1,30000)
    ||!inRange(p.lengthCm,1,150)||!inRange(p.widthCm,1,150)||!inRange(p.heightCm,1,150)))
   throw new BadRequestException('Уточните маршрут и параметры посылок.');
  const auth=object(await this.json('/oauth/token',{method:'POST',
   headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'client_credentials',client_id:account,client_secret:secret})}));
  const token=auth.access_token;
  if(typeof token!=='string'||!/^[A-Za-z0-9._~+\/=-]{1,2048}$/u.test(token))throw invalid();
  const headers={Accept:'application/json',Authorization:'Bearer '+token};
  const query=new URLSearchParams({code:destination.pointCode,city_code:String(destination.cityCode),country_code:'RU',type:'PVZ',is_handout:'true'});
  const data=await this.json('/deliverypoints?'+query,{method:'GET',headers});
  if(!Array.isArray(data)||data.length!==1)throw invalid();
  const point=object(data[0]),location=object(point.location);
  if(point.code!==destination.pointCode||point.type!=='PVZ'||point.is_handout!==true||!pointAllowsWeight(point,request.packages)
   ||location.city_code!==destination.cityCode||location.country_code!=='RU'||!cleanLabel(location.address_full))throw invalid();

  const raw=object(await this.json('/calculator/tariff',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
   body:JSON.stringify({type:1,lang:'rus',tariff_code:tariffCode,
    from_location:{code:request.originCityCode,country_code:'RU'},to_location:{code:destination.cityCode,country_code:'RU'},
    packages:request.packages.map(({weightGrams,lengthCm,widthCm,heightCm})=>({weight:weightGrams,length:lengthCm,width:widthCm,height:heightCm})),
   })}));
  const feeMinor=kopecks(raw.total_sum),baseMinor=kopecks(raw.delivery_sum);
  if((raw.errors!==undefined&&(!Array.isArray(raw.errors)||raw.errors.length!==0))
   ||raw.currency!=='RUB'||baseMinor===null||feeMinor===null||feeMinor<baseMinor
   ||!inRange(raw.calendar_min,0,365)||!inRange(raw.calendar_max,raw.calendar_min,365))throw invalid();
  // The carrier calculates by city for the agreed PВЗ tariff; the selected
  // point itself comes from the authenticated directory above.
  return {request:{...request,destination:{...destination,label:location.address_full.trim()}},
   rate:{tariffCode,feeMinor,currency:'RUB' as const,minDays:raw.calendar_min,maxDays:raw.calendar_max,cityCode:destination.cityCode,pointCode:destination.pointCode}};
 }
}
