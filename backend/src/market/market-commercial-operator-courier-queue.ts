import {Prisma} from '../generated/prisma/client';

// Aliases belong to the single grouped operator read query. These fragments
// only narrow the review queue; no transport or inventory authorization here.
export const isOperatorCourier=Prisma.sql`(o."receivingMethod"='COURIER')`;
export const operatorCourierDispatched=Prisma.sql`(cs."dispatchedAt" IS NOT NULL)`;
export const operatorCourierRefused=Prisma.sql`(r.kind='PRE_ISSUE_FULL' AND COALESCE(cr.kind='REFUSAL_RETURN',FALSE))`;
export const operatorPhysicalRefund=Prisma.sql`(r.kind='POST_ISSUE_RETURN' OR ${operatorCourierRefused})`;

const hasMovement=Prisma.sql`EXISTS(SELECT 1 FROM "MarketCommercialCdekShipmentLine" sx WHERE sx."orderId"=o.id)`;
const carrierCancel=Prisma.sql`(
 NOT ${operatorCourierDispatched} AND NOT ${hasMovement} AND (cs."createClaimedAt" IS NULL OR (
  cs."carrierState"='REMOVED' AND cs."carrierStatus"='REMOVED' AND cs."cancelClaimedAt" IS NOT NULL
  AND cs."carrierStatusAt">cs."cancelClaimedAt" AND cs."carrierCheckedAt" IS NOT NULL
  AND cs."providerId"~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND cs."trackingNumber"~'^[0-9]{5,24}$'
 ))
)`;
const carrierReturn=Prisma.sql`(
 ${operatorCourierDispatched} AND cr."orderId"=o.id AND cr."directProviderId"=cs."providerId" AND cr."bindingDigest"=cs."bindingDigest"
 AND cr."reverseProviderId"<>cs."providerId" AND cr."reverseProviderId"~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 AND cr."reverseTracking"<>cs."trackingNumber" AND cr."reverseTracking"~'^[0-9]{5,24}$'
 AND cr."receivedAt"=r."createdAt" AND cr."checkedAt"<=cr."receivedAt"+INTERVAL '5 seconds'
 AND cr."deliveredAt"<=cr."checkedAt"+INTERVAL '5 seconds'
 AND ((${operatorCourierRefused} AND cs."carrierState"='NOT_DELIVERED' AND h.id IS NULL)
    OR (cr.kind='CUSTOMER_RETURN' AND r.kind='POST_ISSUE_RETURN' AND cs."carrierState"='DELIVERED' AND h.id IS NOT NULL))
 AND cr.quantities=(SELECT jsonb_agg(jsonb_build_object('lineId',rl."orderLineId",'quantity',rl.quantity) ORDER BY rl."orderLineId" COLLATE "C")
   FROM "MarketCommercialRefundLine" rl WHERE rl."refundId"=r.id)
)`;
export const operatorCourierRefundReview=Prisma.sql`(
 (${isOperatorCourier} AND NOT COALESCE(CASE WHEN ${operatorPhysicalRefund} THEN ${carrierReturn} ELSE cr."refundId" IS NULL AND ${carrierCancel} END,FALSE))
 OR (NOT ${isOperatorCourier} AND cr."refundId" IS NOT NULL)
)`;

export const operatorCourierStockReview=Prisma.sql`(
 (NOT ${isOperatorCourier} AND cs."orderId" IS NOT NULL)
 OR (${isOperatorCourier} AND h.id IS NOT NULL AND NOT ${operatorCourierDispatched})
 OR (NOT ${operatorCourierDispatched} AND ${hasMovement})
 OR (${operatorCourierDispatched} AND NOT COALESCE((
   o.state::text IN ('FUNDS_CONFIRMED','REFUNDED') AND cs."createClaimedAt" IS NOT NULL AND cs."cancelClaimedAt" IS NULL
   AND cs."providerId"~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND cs."trackingNumber"~'^[0-9]{5,24}$'
   AND cs."dispatchRequestKey"~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND cs."bindingDigest"~'^[0-9a-f]{64}$'
   AND cs."carrierStatusAt" IS NOT NULL AND cs."carrierCheckedAt" IS NOT NULL
   AND cs."carrierState" IN ('IN_TRANSIT','AT_PICKUP','DELIVERED','NOT_DELIVERED')
   AND (SELECT count(*) FROM "MarketCommercialCdekShipmentLine" sx WHERE sx."orderId"=o.id)
     =(SELECT count(*) FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id)
   AND (h.id IS NULL OR cs."carrierState"='DELIVERED' AND cs."carrierStatus"='DELIVERED' AND h."issuedAt"=cs."carrierStatusAt" AND h."requestKey"=cs."dispatchRequestKey")
 ),FALSE))
 OR (${isOperatorCourier} AND (
  cs."reviewCode" IS NOT NULL OR cs."createClaimedAt" IS NOT NULL AND cs."providerId" IS NULL
  OR cs."cancelClaimedAt" IS NOT NULL AND cs."carrierState" IS DISTINCT FROM 'REMOVED'
  OR cs."carrierState"='DELIVERED' AND h.id IS NULL
  OR cs."carrierState"='NOT_DELIVERED' AND NOT EXISTS(SELECT 1 FROM "MarketCommercialCdekReturn" rc WHERE rc."orderId"=o.id AND rc.kind='REFUSAL_RETURN')
 ))
)`;
export const operatorCourierLineReview=Prisma.sql`(
 ${operatorCourierDispatched} AND NOT EXISTS(SELECT 1 FROM "MarketCommercialCdekShipmentLine" sl JOIN "MarketStockMovement" cm ON cm.id=sl."movementId"
  WHERE sl."orderId"=o.id AND sl."orderLineId"=l.id AND sl.quantity=l.quantity AND cm.kind::text='COURIER_SEND'
   AND cm."inventoryId"=l."inventoryId" AND cm."operationKey"=o.id AND cm."onHandDelta"=-l.quantity AND cm."reservedDelta"=-l.quantity AND cm."quarantineDelta"=0)
)`;
export const operatorIssueMovement=Prisma.sql`(
 (NOT ${isOperatorCourier} AND m.kind='ISSUE' AND m."operationKey"=h.id)
 OR (${isOperatorCourier} AND m.kind::text='COURIER_SEND' AND m."operationKey"=o.id AND EXISTS(
   SELECT 1 FROM "MarketCommercialCdekShipmentLine" sx WHERE sx."orderId"=o.id AND sx."orderLineId"=l.id
   AND sx."movementId"=hl."movementId" AND sx.quantity=l.quantity))
)`;
