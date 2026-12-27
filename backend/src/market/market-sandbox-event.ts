import type {Prisma} from '../generated/prisma/client';
import {marketKey} from './market-reservation.service';
import {sandboxStageAvailable} from './market-sandbox-policy';
import {pickupStageStatus,type MarketStorefront} from './market-storefront-policy';

// The old simulator supports environment-only fixtures. The external test payment
// path must instead have an explicit, current CMS stage × warehouse assignment.
export async function sandboxPickupEvent(
 tx:Prisma.TransactionClient,storefront:MarketStorefront,warehouseId:string,
 mode:'simulation'|'provider-preview'|'provider-write',
){
 const pickup=storefront.eventPickup;
 if(pickup===null||(!pickup&&mode!=='simulation')||(pickup&&pickup.warehouseId!==warehouseId))return null;
 const id=pickup?.stageId??process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;
 if(!sandboxStageAvailable(id))return null;
 const stageId=marketKey(id);
 if(mode==='provider-write'){
  // CMS is already locked; keep warehouse and stage eligible through local
  // attempt creation, without keeping any DB transaction open over HTTP.
  const [event]=await tx.$queryRaw<{id:string;name:string}[]>`
   SELECT s.id,s.name FROM "Stage" s CROSS JOIN "MarketWarehouse" w
   WHERE s.id=${stageId} AND w.id=${warehouseId} AND w."isActive"
   AND NOT s."isDeleted" AND s.status='PUBLISHED' FOR SHARE OF s,w`;
  return event??null;
 }
 return tx.stage.findFirst({where:{id:stageId,isDeleted:false,status:{in:pickup?[...pickupStageStatus]:['PUBLISHED','COMPLETED']}},
  select:{id:true,name:true}});
}
