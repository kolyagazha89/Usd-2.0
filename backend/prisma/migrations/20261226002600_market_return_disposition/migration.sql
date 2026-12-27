-- No rewrite of historical returns. Older application versions may read completed rows but cannot create them.
-- Install the replacement guard before making the old blanket ban less restrictive, in the same transaction.
BEGIN;
CREATE FUNCTION usd_market_guard_disposition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW."providerIntakeAttemptId" IS DISTINCT FROM OLD."providerIntakeAttemptId" THEN
  RAISE EXCEPTION 'provider return attribution is immutable'; END IF;
 IF TG_OP='UPDATE' AND OLD."providerIntakeAttemptId" IS NOT NULL AND (
  NEW.id<>OLD.id OR NEW."orderId"<>OLD."orderId" OR NEW."lineId"<>OLD."lineId" OR
  NEW.quantity<>OLD.quantity OR NEW."creditMinor"<>OLD."creditMinor" OR
  OLD.state='TEST_REFUNDED' OR (OLD.state='QUARANTINED' AND NEW.state NOT IN ('QUARANTINED','TEST_REFUNDED'))
 ) THEN RAISE EXCEPTION 'provider return attribution or closed disposition is immutable'; END IF;
 IF NEW."providerIntakeAttemptId" IS NULL OR NEW.state<>'TEST_REFUNDED' THEN RETURN NEW; END IF;
 IF TG_OP<>'UPDATE' OR OLD.state<>'QUARANTINED' OR OLD."providerIntakeAttemptId" IS DISTINCT FROM NEW."providerIntakeAttemptId"
  OR NEW.revision<>OLD.revision+1 OR NEW.disposition IS NULL OR NEW."resolvedAt" IS NULL
  OR (NEW.disposition='SCRAP' AND COALESCE(length(trim(NEW."decisionReason")),0)=0)
  OR NOT EXISTS (
   SELECT 1 FROM "MarketProviderReturnEvidence" e
   JOIN "MarketProviderTestAttempt" a ON a.id=NEW."providerIntakeAttemptId" AND a."orderId"=NEW."orderId" AND a."shopId"=e."shopId"
   JOIN "MarketOrderLine" l ON l.id=NEW."lineId" AND l."orderId"=a."orderId"
   JOIN "MarketOrder" o ON o.id=l."orderId" AND o.state='TEST_PAID' AND o.currency='RUB'
   JOIN "MarketInventory" i ON i.id=l."inventoryId" AND i."warehouseId"=o."warehouseId"
   JOIN "MarketStockMovement" q ON q."inventoryId"=l."inventoryId" AND q."orderId"=l."orderId" AND q."operationKey"=NEW.id AND q.kind='QUARANTINE'
   JOIN "MarketStockMovement" d ON d."inventoryId"=q."inventoryId" AND d."orderId"=q."orderId" AND d."operationKey"=NEW.id
   WHERE e."returnId"=NEW.id AND e."creditMinor"=NEW."creditMinor" AND e.quantity=NEW.quantity
     AND l."priceMinor"::bigint*NEW.quantity=NEW."creditMinor" AND l."issuedQuantity">=NEW.quantity
     AND q."quarantineDelta"=NEW.quantity AND q."onHandDelta"=0 AND q."reservedDelta"=0
     AND d.kind=(CASE WHEN NEW.disposition='RESTOCK' THEN 'RETURN_RESTOCK' ELSE 'RETURN_SCRAP' END)::"MarketMovementKind"
     AND d."quarantineDelta"=-NEW.quantity AND d."reservedDelta"=0 AND d."actorUserId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM "MarketSandboxPaidCancellation" c WHERE c."orderId"=o.id)
     AND NOT EXISTS (SELECT 1 FROM "MarketStockMovement" x WHERE x."inventoryId"=i.id AND x."orderId"=o.id
       AND x."operationKey"=NEW.id AND x.id<>d.id AND x.kind IN ('RETURN_RESTOCK','RETURN_SCRAP'))
     AND d."onHandDelta"=(CASE WHEN NEW.disposition='RESTOCK' THEN NEW.quantity ELSE 0 END)
 ) THEN RAISE EXCEPTION 'verified finance, physical quarantine and matching stock decision required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_provider_return_disposition_guard BEFORE INSERT OR UPDATE ON "MarketSandboxReturn"
 FOR EACH ROW EXECUTE FUNCTION usd_market_guard_disposition();
ALTER TABLE "MarketSandboxReturn" DROP CONSTRAINT "MarketSandboxReturn_provider_no_simulation";
COMMIT;
