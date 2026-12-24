ALTER TYPE "MarketMovementKind" ADD VALUE 'CYCLE_COUNT';
CREATE TABLE "MarketInventoryCount" (
  "id" TEXT PRIMARY KEY, "inventoryId" TEXT NOT NULL, "actorUserId" TEXT,
  "actorLabel" VARCHAR(120) NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
  "expectedVersion" TIMESTAMPTZ(3) NOT NULL, "expectedOnHand" INTEGER NOT NULL,
  "reserved" INTEGER NOT NULL, "countedOnHand" INTEGER NOT NULL, "reason" VARCHAR(240) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketInventoryCount_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketInventoryCount_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MarketInventoryCount_quantities" CHECK (
    "reserved" BETWEEN 0 AND 1000000 AND "expectedOnHand" BETWEEN "reserved" AND 1000000
    AND "countedOnHand" BETWEEN "reserved" AND 1000000
  )
);
CREATE UNIQUE INDEX "MarketInventoryCount_requestKey_key" ON "MarketInventoryCount" ("requestKey");
CREATE INDEX "MarketInventoryCount_inventoryId_createdAt_idx" ON "MarketInventoryCount" ("inventoryId","createdAt");
ALTER TABLE "MarketStockMovement" ADD COLUMN "inventoryCountId" TEXT;
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_inventoryCountId_fkey"
  FOREIGN KEY ("inventoryCountId") REFERENCES "MarketInventoryCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "MarketStockMovement_inventoryCountId_key" ON "MarketStockMovement" ("inventoryCountId");
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_cycle_count"
 CHECK (
   (kind::text='CYCLE_COUNT' AND "inventoryCountId" IS NOT NULL AND "onHandDelta"<>0
     AND "reservedDelta"=0 AND "quarantineDelta"=0) OR
   (kind::text<>'CYCLE_COUNT' AND "inventoryCountId" IS NULL)
 );
