-- Add document identity to write-offs without changing old stock, orders or enum values.
CREATE TABLE "MarketWriteoffDocument" (
  "id" TEXT PRIMARY KEY,
  "requestKey" VARCHAR(36) NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" VARCHAR(120) NOT NULL,
  "actorUserId" TEXT,
  "actorLabel" VARCHAR(120) NOT NULL,
  "reason" VARCHAR(240) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketWriteoffDocument_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketWriteoffDocument_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketWriteoffDocument_requestKey_key" ON "MarketWriteoffDocument" ("requestKey");
CREATE INDEX "MarketWriteoffDocument_warehouse_history_idx" ON "MarketWriteoffDocument" ("warehouseId", "createdAt", "id");
CREATE INDEX "MarketWriteoffDocument_history_idx" ON "MarketWriteoffDocument" ("createdAt", "id");
CREATE INDEX "MarketWriteoffDocument_actorUserId_idx" ON "MarketWriteoffDocument" ("actorUserId");

CREATE TABLE "MarketWriteoffLine" (
  "documentId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "skuId" TEXT NOT NULL,
  "skuCode" VARCHAR(64) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "variant" VARCHAR(100) NOT NULL,
  "quantity" INTEGER NOT NULL,
  "movementId" TEXT NOT NULL,
  CONSTRAINT "MarketWriteoffLine_pkey" PRIMARY KEY ("documentId", "position"),
  CONSTRAINT "MarketWriteoffLine_position_nonnegative" CHECK ("position" >= 0),
  CONSTRAINT "MarketWriteoffLine_quantity_nonnegative" CHECK ("quantity" >= 0),
  CONSTRAINT "MarketWriteoffLine_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MarketWriteoffDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketWriteoffLine_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketWriteoffLine_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "MarketStockMovement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketWriteoffLine_movementId_key" ON "MarketWriteoffLine" ("movementId");
CREATE UNIQUE INDEX "MarketWriteoffLine_documentId_skuId_key" ON "MarketWriteoffLine" ("documentId", "skuId");
CREATE INDEX "MarketWriteoffLine_skuId_idx" ON "MarketWriteoffLine" ("skuId");
