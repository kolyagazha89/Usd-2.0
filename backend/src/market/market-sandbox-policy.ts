import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';

export const sandboxMethods=['PICKUP','EVENT','COURIER'] as const;
export type SandboxMethod=typeof sandboxMethods[number];
export const sandboxDestinations={
 DEMO_CITY:{label:'Тестовый город',feeMinor:29000},
 DEMO_REGION:{label:'Тестовый регион',feeMinor:49000},
} as const;
export type SandboxDestination=keyof typeof sandboxDestinations;
type QuoteSource={goodsMinor:number;warehouse:{id:string;name:string};event:{id:string;name:string}|null};

export function marketSandboxEnabled(env:Record<string,string|undefined>=process.env){
 return env.USD_MARKET_STOCK_OPERATIONS_ENABLED!=='true'&&env.USD_MARKET_PILOT_ENABLED==='true'&&env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED==='true'&&
  env.USD_SYNTHETIC_CANDIDATE==='true'&&env.USD_VENUE_LAN_MODE!=='true';
}

// A synthetic image may otherwise use production NODE_ENV; provider tools never may.
export function isolatedOnboarding(env:Record<string,string|undefined>=process.env) {
 return marketSandboxEnabled(env)&&env.NODE_ENV!=='production';
}

// The synthetic desk only grants access and generates codes for its pinned
// stage. An independently configured CMS stage must not create unusable holds.
export function sandboxStageAvailable(stageId:string|null|undefined,env:Record<string,string|undefined>=process.env):stageId is string{
 return marketSandboxEnabled(env)&&!!stageId&&env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID===stageId;
}

export function makeSandboxQuote(source:QuoteSource,method:string,destination?:string){
 if(!(sandboxMethods as readonly string[]).includes(method))throw new BadRequestException('Выберите тестовый способ получения');
 if(!Number.isSafeInteger(source.goodsMinor)||source.goodsMinor<1||source.goodsMinor>100_000_000){
  throw new BadRequestException('Тестовая сумма заказа недоступна');
 }
 if(method!=='COURIER'&&destination)throw new BadRequestException('Пункт назначения выбирается только для тестовой доставки');
 let feeMinor=0,locationLabel=source.warehouse.name,eventId:string|null=null,route:SandboxDestination|null=null;
 if(method==='EVENT'){
  if(!source.event)throw new NotFoundException('Тестовая выдача на этапе недоступна');
  locationLabel=source.event.name;eventId=source.event.id;
 }
 if(method==='COURIER'){
  if(!destination||!Object.hasOwn(sandboxDestinations,destination))throw new BadRequestException('Выберите один из тестовых пунктов. Реальный адрес не нужен.');
  route=destination as SandboxDestination;
  ({feeMinor,label:locationLabel}=sandboxDestinations[route]);
 }
 return {method:method as SandboxMethod,locationLabel,eventId,destination:route,warehouseId:source.warehouse.id,
  goodsMinor:source.goodsMinor,feeMinor,totalMinor:source.goodsMinor+feeMinor,currency:'RUB' as const};
}

export function sandboxPaymentDecision(order:{state:string;currency:string;expiresAt:Date;totalMinor:number},
 request:{confirmed:boolean;status:string;totalMinor:number;currency:string},now:Date){
 if(!request.confirmed)throw new BadRequestException('Подтвердите тестовую операцию. Деньги не списываются.');
 if(!['APPROVE','DECLINE'].includes(request.status))throw new BadRequestException('Неизвестный результат симуляции');
 if(order.state!=='HELD'||order.expiresAt.getTime()<=now.getTime())throw new ConflictException('Тестовый резерв истёк или больше недоступен');
 if(order.totalMinor!==request.totalMinor||order.currency!=='RUB'||request.currency!==order.currency){
  throw new ConflictException('Тестовая сумма или валюта изменилась');
 }
 return request.status==='APPROVE'?'APPROVED' as const:'DECLINED' as const;
}
