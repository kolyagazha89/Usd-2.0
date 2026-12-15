import {randomUUID} from 'node:crypto';
import {readDeliveryPreviewChoice,requireNoDeliveryPreviewConfirmation,type DeliveryPreviewChoice} from './market-delivery-preview-choice';
import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {buildDeliveryRequest,deliveryQuoteMatches,freezeDeliveryQuote} from './market-delivery-policy';
import {marketKey,requireMarketPilot} from './market-reservation.service';
import {marketSandboxEnabled} from './market-sandbox-policy';
import {lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';

type Actor=AuthenticatedRequest['user'];
type Operation={type:'READ'}|{type:'QUOTE';pointCode:string}|{type:'CONFIRM';revision:string;expectedTotalMinor:number}|{type:'CLEAR';revision:string};
const points=[
 {cityCode:10001,pointCode:'PREVIEW-NORTH',label:'Стенд · Северный пункт',feeMinor:32000,minDays:2,maxDays:4},
 {cityCode:10002,pointCode:'PREVIEW-SOUTH',label:'Стенд · Южный пункт',feeMinor:44000,minDays:3,maxDays:5},
] as const;
export function marketDeliveryPreviewEnabled(env:Record<string,string|undefined>=process.env){
 return marketSandboxEnabled(env)&&env.USD_MARKET_DELIVERY_PREVIEW==='true';
}
function display(snapshot:DeliveryPreviewChoice,valid:boolean){
 const goodsMinor=snapshot.goodsMinor;
 return {revision:snapshot.revision,confirmed:Boolean(snapshot.confirmedAt),valid,pointCode:snapshot.destination.pointCode,label:snapshot.destination.label,goodsMinor,feeMinor:snapshot.feeMinor,
  totalMinor:goodsMinor+snapshot.feeMinor,minDays:snapshot.minDays,maxDays:snapshot.maxDays,expiresAt:snapshot.expiresAt};
}

@Injectable()
export class MarketDeliveryPreviewService{
 constructor(private readonly db:PrismaService){}
 view(actor:Actor,id:string){return this.run(actor,id,{type:'READ'})}
 select(actor:Actor,id:string,pointCode:string){return this.run(actor,id,{type:'QUOTE',pointCode})}
 confirm(actor:Actor,id:string,revision:string,expectedTotalMinor:number){return this.run(actor,id,{type:'CONFIRM',revision,expectedTotalMinor})}
 clear(actor:Actor,id:string,revision:string){return this.run(actor,id,{type:'CLEAR',revision})}

 private async run(actor:Actor,id:string,operation:Operation){
  if(!marketDeliveryPreviewEnabled())throw new NotFoundException('Стенд доставки выключен.');
  await requireMarketPilot(this.db);
  const orderId=marketKey(id);
  return this.db.$transaction(async tx=>{
   const market=await lockMarketStorefront(tx);
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} AND "userId"=${actor.sub} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Заказ не найден.');
   const order=await tx.marketOrder.findUniqueOrThrow({where:{id:orderId},select:{
    id:true,state:true,expiresAt:true,currency:true,totalMinor:true,warehouse:{select:{isActive:true}},checkout:{select:{id:true}},
    commercialPayments:{where:{state:{not:'CANCELED'}},take:1,select:{id:true}},
    deliveryPreview:{select:{snapshot:true}},lines:{select:{skuCode:true,quantity:true}},
   }});
   const now=new Date();
   const held=order.state==='HELD'&&order.expiresAt>now&&order.currency==='RUB'&&order.totalMinor>0
    &&order.warehouse.isActive&&!order.checkout&&!order.commercialPayments.length;
   let snapshot=readDeliveryPreviewChoice(order.deliveryPreview?.snapshot);
   const setup=market.deliverySetup;
   const available=Boolean(held&&setup&&!market.storefrontPaused);
   const options=available?points.map(({pointCode,label})=>({pointCode,label})):[];
   const invalidated=()=>new ConflictException('Сохранённый расчёт изменился или истёк. Проверьте стоимость заново.');
   if(operation.type==='CLEAR'){
    if(snapshot&&snapshot.revision!==operation.revision)throw invalidated();
    if(snapshot)await tx.marketDeliveryPreview.deleteMany({where:{orderId}});
    return {points:options,quote:null,selection:null};
   }
   if(!available||!setup){
    if(operation.type!=='READ'){
     requireMarketStorefrontOpen(market);
     throw new ConflictException('Стенд доставки для этого заказа недоступен.');
    }
    return {points:options,quote:null,selection:held&&snapshot?.confirmedAt?display(snapshot,false):null};
   }
   const save=async(value:DeliveryPreviewChoice)=>{
    await tx.marketDeliveryPreview.upsert({where:{orderId},create:{orderId,snapshot:value},update:{snapshot:value}});
   };
   let matches=false;
   if(operation.type==='QUOTE'){
    requireNoDeliveryPreviewConfirmation(snapshot);
    const point=points.find(item=>item.pointCode===operation.pointCode);
    if(!point)throw new BadRequestException('Выберите пункт выдачи из списка.');
    const request=buildDeliveryRequest(setup,order.lines,point);
    const rate=freezeDeliveryQuote(request,{...point,tariffCode:101,currency:'RUB'},now);
    snapshot={...rate,revision:randomUUID(),confirmedAt:null,goodsMinor:order.totalMinor,
     expiresAt:new Date(Math.min(Date.parse(rate.expiresAt),order.expiresAt.getTime())).toISOString()};
    await save(snapshot);
    matches=true;
   }else if(snapshot){
    const saved=points.find(item=>item.pointCode===snapshot?.destination?.pointCode);
    if(saved&&snapshot.goodsMinor===order.totalMinor){
     try{matches=deliveryQuoteMatches(snapshot,buildDeliveryRequest(setup,order.lines,saved),now)}
     catch(error){if(!(error instanceof ConflictException||error instanceof BadRequestException))throw error}
    }
   }
   if(operation.type==='CONFIRM'){
    if(!snapshot||!matches||snapshot.revision!==operation.revision)throw invalidated();
    if(snapshot.goodsMinor+snapshot.feeMinor!==operation.expectedTotalMinor)
     throw new ConflictException('Итоговая сумма изменилась. Подтвердите новый расчёт.');
    if(!snapshot.confirmedAt){
     snapshot={...snapshot,confirmedAt:now.toISOString()};
     await save(snapshot);
    }
   }
   return {points:options,quote:snapshot&&matches?display(snapshot,true):null,selection:snapshot?.confirmedAt?display(snapshot,matches):null};
  });
 }
}
