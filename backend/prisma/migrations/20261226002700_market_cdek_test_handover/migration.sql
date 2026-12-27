-- Empty test-only physical handover ledger. No existing order, inventory or shipment is rewritten.
CREATE TABLE "MarketCdekSandboxHandover" (
 "shipmentId" TEXT PRIMARY KEY REFERENCES "MarketCdekSandboxShipment"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "documentId" UUID NOT NULL UNIQUE REFERENCES "MarketCdekSandboxAction"("documentId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "requestKey" UUID NOT NULL UNIQUE, "actorId" TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), "providerId" TEXT NOT NULL UNIQUE,
 "trackingNumber" TEXT NOT NULL UNIQUE CHECK("trackingNumber"~'^[0-9]{5,24}$'),
 "observedAt" TIMESTAMPTZ(3) NOT NULL,
 "documentSha256" VARCHAR(64) NOT NULL CHECK("documentSha256"~'^[0-9a-f]{64}$'),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION usd_market_cdek_handover_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o TEXT; point TEXT;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable CDEK handover'; END IF;
 SELECT s."orderId",r."warehouseId" INTO o,point
 FROM "MarketCdekSandboxShipment" s JOIN "MarketOrder" r ON r.id=s."orderId"
 JOIN "MarketSandboxCheckout" p ON p."orderId"=r.id
 JOIN "MarketCdekSandboxAction" a ON a."shipmentId"=s.id AND a.kind='WAYBILL'
 JOIN "User" u ON u.id=NEW."actorId"
 WHERE s.id=NEW."shipmentId" AND s."providerId"=NEW."providerId" AND s."trackingNumber"=NEW."trackingNumber"
 AND s.state='TRACKING' AND s."carrierState"='REGISTERED' AND s."carrierStatus"='CREATED' AND s."observedAt"=NEW."observedAt"
 AND a."documentId"=NEW."documentId" AND a.state='ACCEPTED'
 AND r.state='TEST_PAID' AND r.currency='RUB' AND r."receivingMethod"='COURIER' AND r."receivingStageId" IS NULL
 AND p.method='COURIER' AND p.destination='CDEK' AND p.version=NEW.version AND p."warehouseId"=r."warehouseId"
 AND u.role='ADMIN' AND u."isActive"
 AND NOT EXISTS(SELECT 1 FROM "MarketCdekSandboxAction" c WHERE c."shipmentId"=s.id AND c.kind='CANCEL')
 AND NOT EXISTS(SELECT 1 FROM "MarketSandboxPaidCancellation" c WHERE c."orderId"=r.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketProviderTestRefund" f WHERE f."attemptId"=s."paymentAttemptId")
 FOR UPDATE OF r;
 IF o IS NULL OR NOT EXISTS(SELECT 1 FROM "MarketOrderLine" WHERE "orderId"=o)
 OR NOT EXISTS(SELECT 1 FROM "MarketWarehouse" w WHERE w.id=point AND w."isActive")
 OR EXISTS(SELECT 1 FROM "MarketOrderLine" l JOIN "MarketInventory" i ON i.id=l."inventoryId" WHERE l."orderId"=o
  AND (l."issuedQuantity"<>0 OR i."warehouseId"<>point OR NOT EXISTS(
   SELECT 1 FROM "MarketStockMovement" m WHERE m."orderId"=o AND m."inventoryId"=l."inventoryId" AND m.kind='COURIER_SEND'
   AND m."operationKey"=NEW."requestKey"::text AND m."actorUserId"=NEW."actorId" AND m."onHandDelta"=-l.quantity AND m."reservedDelta"=-l.quantity
   AND m."quarantineDelta"=0 AND m."onHandAfter"=i."onHand" AND m."reservedAfter"=i.reserved)))
 OR (SELECT COUNT(*) FROM "MarketStockMovement" WHERE "orderId"=o AND kind='COURIER_SEND')<>(SELECT COUNT(*) FROM "MarketOrderLine" WHERE "orderId"=o)
 THEN RAISE EXCEPTION 'unbound CDEK handover'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER market_cdek_handover_identity BEFORE INSERT OR UPDATE OR DELETE ON "MarketCdekSandboxHandover"
 FOR EACH ROW EXECUTE FUNCTION usd_market_cdek_handover_guard();
