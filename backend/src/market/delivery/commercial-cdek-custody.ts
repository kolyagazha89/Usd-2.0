import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

export const commercialCarrierTerminal = new Set(['DELIVERED','NOT_DELIVERED','REMOVED']);
export const commercialCarrierCustody = new Set(['IN_TRANSIT','AT_PICKUP','DELIVERED','NOT_DELIVERED']);
export const commercialCdekInclude={lines:{include:{movement:true}},returnRequests:true} satisfies Prisma.MarketCommercialCdekShipmentInclude;
export type CdekCustody=Prisma.MarketCommercialCdekShipmentGetPayload<{include:typeof commercialCdekInclude}>;
type Goods={id:string;quantity:number;inventoryId:string};
type Movement={kind:string;inventoryId:string;operationKey:string;onHandDelta:number;reservedDelta:number;quarantineDelta:number};
const bad=()=>new ConflictException('Доказательства движения СДЭК требуют сверки.');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function exactCdekMovement(orderId:string, goods:Goods, movement:Movement) {
 return movement.kind==='COURIER_SEND'&&movement.operationKey===orderId&&
  movement.inventoryId===goods.inventoryId&&movement.onHandDelta===-goods.quantity&&
  movement.reservedDelta===-goods.quantity&&movement.quarantineDelta===0;
}

/** Must use a load under the same order lock that protects carrier claim, physical
 * stock debit, buyer delivery, and all monetary refund intents. */
export function requireCdekDispatchLedger(orderId:string, goods:Goods[],shipment:CdekCustody|null|undefined){
 if(!shipment||shipment.orderId!==orderId||!shipment.dispatchedAt||!shipment.dispatchRequestKey||
  !shipment.createClaimedAt||shipment.cancelClaimedAt||!uuid.test(shipment.providerId??'')||
  !/^\d{5,24}$/.test(shipment.trackingNumber??'')||!shipment.carrierStatusAt||!shipment.carrierCheckedAt||
  !commercialCarrierCustody.has(shipment.carrierState??'')||shipment.lines.length!==goods.length||!goods.length)throw bad();
 const byLine=new Map(shipment.lines.map(l=>[l.orderLineId,l]));
 for(const g of goods){
  const line=byLine.get(g.id);
  if(!line||line.orderId!==orderId||line.quantity!==g.quantity||!exactCdekMovement(orderId,g,line.movement))throw bad();
 }
 return shipment;
}

export function requireCdekBuyerDelivery(orderId:string,goods:Goods[],shipment:CdekCustody|null|undefined){
 const s=requireCdekDispatchLedger(orderId,goods,shipment);
 if(s.carrierState!=='DELIVERED'||s.carrierStatus!=='DELIVERED'||!s.carrierStatusAt)
  throw bad();
 return s;
}

export function requireCdekCancelable(shipment:Pick<CdekCustody,'createClaimedAt'|'carrierState'|'carrierStatus'|'carrierStatusAt'|'carrierCheckedAt'|'cancelClaimedAt'|'providerId'|'trackingNumber'|'dispatchedAt'>|null|undefined, freshAt?:Date){
 // Durable absence under the order lock is stronger than an external 404.
 // A later shipment claim cannot pass once the locked refund intent exists.
 if(!shipment?.createClaimedAt&&!shipment?.dispatchedAt)return;
 if(shipment.dispatchedAt||shipment.carrierState!=='REMOVED'||shipment.carrierStatus!=='REMOVED'||
    !shipment.cancelClaimedAt||!shipment.carrierStatusAt||shipment.carrierStatusAt<=shipment.cancelClaimedAt||
    !shipment.carrierCheckedAt||!uuid.test(shipment.providerId??'')||
    !/^\d{5,24}$/.test(shipment.trackingNumber??'')||
    freshAt&&(shipment.carrierCheckedAt.getTime()>freshAt.getTime()+5000||
      freshAt.getTime()-shipment.carrierCheckedAt.getTime()>120_000))throw bad();
}
