ALTER TABLE "MarketStockMovement" ADD COLUMN "quarantineDelta" INTEGER NOT NULL DEFAULT 0;
-- Quarantine is a separate stock bucket. Admission and scrap do not change
-- sellable or reserved stock, but they must still record a real movement.
ALTER TABLE "MarketStockMovement" DROP CONSTRAINT "MarketStockMovement_delta";
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_delta"
 CHECK ("onHandDelta" <> 0 OR "reservedDelta" <> 0 OR "quarantineDelta" <> 0);
UPDATE "MarketStockMovement" AS movement
 SET "quarantineDelta"=CASE WHEN movement.kind='QUARANTINE' THEN receipt.quantity ELSE -receipt.quantity END
 FROM "MarketSandboxReturn" AS receipt
 WHERE movement."operationKey"=receipt.id AND movement.kind IN ('QUARANTINE','RETURN_RESTOCK','RETURN_SCRAP');
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_quarantine"
 CHECK (
  (kind='QUARANTINE' AND "quarantineDelta">0 AND "onHandDelta"=0 AND "reservedDelta"=0) OR
  (kind='RETURN_RESTOCK' AND "quarantineDelta"<0 AND "onHandDelta"=-"quarantineDelta" AND "reservedDelta"=0) OR
  (kind='RETURN_SCRAP' AND "quarantineDelta"<0 AND "onHandDelta"=0 AND "reservedDelta"=0) OR
  (kind NOT IN ('QUARANTINE','RETURN_RESTOCK','RETURN_SCRAP') AND "quarantineDelta"=0)
 );
