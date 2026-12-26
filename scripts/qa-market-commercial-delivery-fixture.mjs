// Injected protocol fixture only. Every fetch is intercepted. Never supply real credentials here.
import assert from 'node:assert/strict';
export const deliveryEnv=()=>({NODE_ENV:'production',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_CDEK_LIVE_ENABLED:'true',USD_CDEK_LIVE_CLIENT_ID:'fixture-client',USD_CDEK_LIVE_CLIENT_SECRET:'fixture-secret',USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY:Buffer.alloc(32,42).toString('base64url'),USD_CDEK_LIVE_DROP_OFF_PVZ_TARIFF:'136',USD_CDEK_LIVE_DROP_OFF_COURIER_TARIFF:'137',USD_CDEK_LIVE_COURIER_PICKUP_PVZ_TARIFF:'138',USD_CDEK_LIVE_COURIER_PICKUP_COURIER_TARIFF:'139',USD_CDEK_LIVE_SHIPMENTS_ENABLED:'true',USD_CDEK_LIVE_CONTRACT_REVISION:'fixture-approved',USD_CDEK_LIVE_SENDER_NAME:'Учебный Продавец',USD_CDEK_LIVE_SENDER_PHONE:'+79990112234',USD_CDEK_LIVE_DIVISOR_CM3_PER_KG:'5000',USD_CDEK_LIVE_MAX_CHARGEABLE_GRAMS:'30000',USD_MARKET_ACCEPTED_CDEK_CONTRACT:'fixture-approved'});
export const pvz={kind:'PICKUP_POINT',city:44,pointCode:'TYU1'};
export const courier={kind:'COURIER',city:44,address:'Учебная улица, дом 4, кв. 8'};
export function deliveryHttp(){
 const calls=[];let tariffHook;
 const office={code:'TYU1',type:'PVZ',is_handout:true,status:'ACTIVE',name:'Учебный пункт',location:{country_code:'RU',city_code:44,address:'Учебная улица, 4'},weight_max:10,length_max:100,width_max:100,height_max:100};
 const city={code:44,country_code:'RU',city:'Тюмень',full_name:'Тюмень, Россия'};
 const http=async(raw,init={})=>{
  const url=new URL(String(raw));assert.equal(url.origin,'https://api.cdek.ru');assert.equal(init.redirect,'error');
  const body=url.pathname.endsWith('/calculator/tariff')?JSON.parse(init.body):null;
  calls.push({path:url.pathname,query:url.searchParams,method:init.method,body});
  if(url.pathname==='/v2/oauth/token')return Response.json({access_token:'fixture-token',token_type:'bearer',expires_in:3600});
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-token');
  if(url.pathname==='/v2/location/suggest/cities'||url.pathname==='/v2/location/cities')return Response.json([city]);
  if(url.pathname==='/v2/deliverypoints')return Response.json([office]);
  if(url.pathname==='/v2/calculator/tariff'){
   assert.equal(body.from_location.code,255);assert.equal(body.to_location.code,44);assert.ok([136,137,138,139].includes(body.tariff_code));
   assert.ok(body.packages.every(p=>p.weight===700&&p.length===21&&p.width===16&&p.height===4));
   if(tariffHook)await tariffHook();
   return Response.json({currency:'RUB',total_sum:489.35,delivery_sum:370,period_min:3,period_max:7,errors:[],warnings:[]});
  }
  throw Error('Unexpected mocked endpoint '+url.pathname);
 };
 return {http,calls,onTariff:fn=>{tariffHook=fn;}};
}
