import {russianStageWhere} from '../common/sporting-scope';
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
   SELECT g.id,g.name FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId" CROSS JOIN "MarketWarehouse" w
   WHERE g.id=${stageId} AND w.id=${warehouseId} AND w."isActive"
   AND NOT g."isDeleted" AND g.status='PUBLISHED'
   AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g,w`;
  return event??null;
 }
 return tx.stage.findFirst({where:{id:stageId,...russianStageWhere(),isDeleted:false,status:{in:pickup?[...pickupStageStatus]:['PUBLISHED','COMPLETED']}},
  select:{id:true,name:true}});
}
