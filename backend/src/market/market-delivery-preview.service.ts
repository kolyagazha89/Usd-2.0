import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {buildDeliveryRequest,deliveryQuoteMatches,freezeDeliveryQuote} from './market-delivery-policy';
import {marketKey,requireMarketPilot} from './market-reservation.service';
import {marketSandboxEnabled} from './market-sandbox-policy';
import {lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';

type Actor=AuthenticatedRequest['user'];
type Snapshot=ReturnType<typeof freezeDeliveryQuote>;
const points=[
 {cityCode:10001,pointCode:'PREVIEW-NORTH',label:'Стенд · Северный пункт',feeMinor:32000,minDays:2,maxDays:4},
 {cityCode:10002,pointCode:'PREVIEW-SOUTH',label:'Стенд · Южный пункт',feeMinor:44000,minDays:3,maxDays:5},
] as const;
export function marketDeliveryPreviewEnabled(env:Record<string,string|undefined>=process.env){
 return marketSandboxEnabled(env)&&env.USD_MARKET_DELIVERY_PREVIEW==='true';
}
function display(snapshot:Snapshot,goodsMinor:number){
 return {pointCode:snapshot.destination.pointCode,label:snapshot.destination.label,goodsMinor,feeMinor:snapshot.feeMinor,
  totalMinor:goodsMinor+snapshot.feeMinor,minDays:snapshot.minDays,maxDays:snapshot.maxDays,expiresAt:snapshot.expiresAt};
}

@Injectable()
export class MarketDeliveryPreviewService{
 constructor(private readonly db:PrismaService){}
 view(actor:Actor,id:string){return this.run(actor,id)}
 select(actor:Actor,id:string,pointCode:string){return this.run(actor,id,pointCode)}

 private async run(actor:Actor,id:string,pointCode?:string){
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
   if(!held||!market.deliverySetup||market.storefrontPaused){
    if(pointCode!==undefined){
     requireMarketStorefrontOpen(market);
     throw new ConflictException('Стенд доставки для этого заказа недоступен.');
    }
    return {points:[],quote:null};
   }
   const setup=market.deliverySetup;
   let quote:ReturnType<typeof display>|null=null;
   const point=points.find(item=>item.pointCode===pointCode);
   if(pointCode!==undefined&&!point)throw new BadRequestException('Выберите пункт выдачи из списка.');
   if(point){
    const request=buildDeliveryRequest(setup,order.lines,point);
    const snapshot=freezeDeliveryQuote(request,{...point,tariffCode:101,currency:'RUB'},now);
    snapshot.expiresAt=new Date(Math.min(Date.parse(snapshot.expiresAt),order.expiresAt.getTime())).toISOString();
    await tx.marketDeliveryPreview.upsert({where:{orderId},create:{orderId,snapshot},update:{snapshot}});
    quote=display(snapshot,order.totalMinor);
   }else if(order.deliveryPreview?.snapshot){
    // Only this service writes this private versioned-by-table fixture snapshot.
    const snapshot=order.deliveryPreview.snapshot as unknown as Snapshot;
    const saved=points.find(item=>item.pointCode===snapshot.destination?.pointCode);
    if(saved){
     let matches=false;
     try{matches=deliveryQuoteMatches(snapshot,buildDeliveryRequest(setup,order.lines,saved),now)}
     catch(error){if(!(error instanceof ConflictException||error instanceof BadRequestException))throw error}
     if(matches)quote=display(snapshot,order.totalMinor);
    }
   }
   return {points:points.map(({pointCode,label})=>({pointCode,label})),quote};
  });
 }
}
