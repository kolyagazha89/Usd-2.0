ALTER TYPE "MarketMovementKind" ADD VALUE 'LOT_RECEIVE';
CREATE TABLE "MarketSupplier" (
 "id" TEXT PRIMARY KEY, "name" VARCHAR(120) NOT NULL, "nameKey" VARCHAR(120) NOT NULL,
 "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "MarketSupplier_nameKey_key" ON "MarketSupplier" ("nameKey");
CREATE TABLE "MarketReceivingLot" (
 "id" TEXT PRIMARY KEY, "skuId" TEXT NOT NULL, "warehouseId" TEXT NOT NULL, "supplierId" TEXT NOT NULL,
 "batchCode" VARCHAR(64) NOT NULL, "requestKey" VARCHAR(36) NOT NULL, "quantity" INTEGER NOT NULL,
 "unitCostMinor" INTEGER NOT NULL, "receivedOn" VARCHAR(10) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketReceivingLot_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketReceivingLot_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketReceivingLot_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "MarketSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketReceivingLot_counts" CHECK (quantity BETWEEN 1 AND 1000000 AND "unitCostMinor" BETWEEN 0 AND 10000000)
);
CREATE UNIQUE INDEX "MarketReceivingLot_requestKey_key" ON "MarketReceivingLot" ("requestKey");
CREATE UNIQUE INDEX "MarketReceivingLot_supplierId_batchCode_skuId_warehouseId_key"
 ON "MarketReceivingLot" ("supplierId","batchCode","skuId","warehouseId");
CREATE INDEX "MarketReceivingLot_receivedOn_createdAt_idx" ON "MarketReceivingLot" ("receivedOn","createdAt");
ALTER TABLE "MarketStockMovement" ADD COLUMN "receivingLotId" TEXT;
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_receivingLotId_fkey"
 FOREIGN KEY ("receivingLotId") REFERENCES "MarketReceivingLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "MarketStockMovement_receivingLotId_key" ON "MarketStockMovement" ("receivingLotId");
