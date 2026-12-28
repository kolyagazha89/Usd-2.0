// Physical stock only. No provider transport, price lookup, fiscal mutation or cash movement.
import {Prisma} from '../../generated/prisma/client';
import {reviewEnabled} from './provider-return-review.service';

export const dispositionEnabled=()=>reviewEnabled() && process.env.USD_MARKET_PROVIDER_TEST_RETURN_DISPOSITION_ENABLED==='true';
type ReadDb=Pick<Prisma.TransactionClient,'$queryRaw'>;

// Order lock and active administrator are mandatory at the write callsite; the list is advisory.
// Assess the exact physical intake, not the aggregate quarantine balance of a warehouse.
export async function evidencedDispositionIds(tx:ReadDb,ids:readonly string[]) {
 const shop=process.env.USD_YK_TEST_SHOP_ID;
 if(!dispositionEnabled()||!shop||!ids.length)return new Set<string>();
 const rows=await tx.$queryRaw<{id:string}[]>`
 SELECT r.id FROM "MarketSandboxReturn" r
 JOIN "MarketProviderReturnEvidence" e ON e."returnId"=r.id AND e.quantity=r.quantity AND e."creditMinor"=r."creditMinor"
 JOIN "MarketProviderTestAttempt" a ON a.id=r."providerIntakeAttemptId" AND a."orderId"=r."orderId" AND a."shopId"=e."shopId"
 JOIN "MarketOrderLine" l ON l.id=r."lineId" AND l."orderId"=r."orderId"
 JOIN "MarketOrder" o ON o.id=l."orderId"
 JOIN "MarketInventory" i ON i.id=l."inventoryId" AND i."warehouseId"=o."warehouseId"
 JOIN "MarketStockMovement" q ON q."inventoryId"=i.id AND q."orderId"=o.id AND q.kind='QUARANTINE' AND q."operationKey"=r.id
 WHERE r.id IN (${Prisma.join([...ids])}) AND e."shopId"=${shop}
  AND o.state='TEST_PAID' AND o.currency='RUB' AND r.state='QUARANTINED' AND r.disposition IS NULL
  AND l.quantity=l."issuedQuantity" AND l.quantity>=r.quantity AND r."creditMinor"=l."priceMinor"::bigint*r.quantity
  AND q."quarantineDelta"=r.quantity AND q."onHandDelta"=0 AND q."reservedDelta"=0
  AND NOT EXISTS (SELECT 1 FROM "MarketStockMovement" d WHERE d."orderId"=o.id AND d."inventoryId"=i.id
   AND d."operationKey"=r.id AND d.kind IN ('RETURN_RESTOCK','RETURN_SCRAP'))
  AND NOT EXISTS (SELECT 1 FROM "MarketSandboxPaidCancellation" c WHERE c."orderId"=o.id)
 `;
 return new Set(rows.map(r=>r.id));
}
