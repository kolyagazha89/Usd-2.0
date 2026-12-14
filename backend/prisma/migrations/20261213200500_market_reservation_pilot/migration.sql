-- Dormant pilot. No production products, prices, warehouse, stock or orders are seeded.
CREATE TYPE "MarketOrderState" AS ENUM ('HELD', 'CANCELLED', 'EXPIRED');
CREATE TYPE "MarketMovementKind" AS ENUM ('ADJUSTMENT', 'RESERVE', 'RELEASE');

CREATE TABLE "MarketProduct" (
 "id" TEXT NOT NULL, "title" VARCHAR(120) NOT NULL, "description" VARCHAR(2400) NOT NULL DEFAULT '',
 "category" VARCHAR(48) NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT FALSE,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketProduct_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketProduct_isActive_category_title_idx" ON "MarketProduct"("isActive","category","title");

CREATE TABLE "MarketSku" (
 "id" TEXT NOT NULL, "productId" TEXT NOT NULL, "code" VARCHAR(64) NOT NULL, "variant" VARCHAR(100) NOT NULL,
 "barcode" VARCHAR(40), "priceMinor" INTEGER NOT NULL, "currency" VARCHAR(3) NOT NULL DEFAULT 'RUB',
 "isActive" BOOLEAN NOT NULL DEFAULT TRUE, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketSku_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketSku_productId_fkey" FOREIGN KEY ("productId") REFERENCES "MarketProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketSku_price_range" CHECK ("priceMinor" BETWEEN 1 AND 10000000),
 CONSTRAINT "MarketSku_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX "MarketSku_code_key" ON "MarketSku"("code");
CREATE UNIQUE INDEX "MarketSku_barcode_key" ON "MarketSku"("barcode");
CREATE INDEX "MarketSku_productId_isActive_idx" ON "MarketSku"("productId","isActive");

CREATE TABLE "MarketWarehouse" (
 "id" TEXT NOT NULL, "name" VARCHAR(120) NOT NULL, "pickupNote" VARCHAR(240) NOT NULL DEFAULT '',
 "isActive" BOOLEAN NOT NULL DEFAULT FALSE, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketWarehouse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MarketInventory" (
 "id" TEXT NOT NULL, "skuId" TEXT NOT NULL, "warehouseId" TEXT NOT NULL,
 "onHand" INTEGER NOT NULL DEFAULT 0, "reserved" INTEGER NOT NULL DEFAULT 0, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketInventory_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketInventory_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketInventory_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketInventory_balance" CHECK ("reserved" >= 0 AND "onHand" >= "reserved" AND "onHand" <= 1000000)
);
CREATE UNIQUE INDEX "MarketInventory_skuId_warehouseId_key" ON "MarketInventory"("skuId","warehouseId");
CREATE INDEX "MarketInventory_warehouseId_idx" ON "MarketInventory"("warehouseId");

CREATE TABLE "MarketOrder" (
 "id" TEXT NOT NULL, "userId" TEXT, "warehouseId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "state" "MarketOrderState" NOT NULL DEFAULT 'HELD', "currency" VARCHAR(3) NOT NULL,
 "totalMinor" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "closedAt" TIMESTAMPTZ(3),
 CONSTRAINT "MarketOrder_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketOrder_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOrder_total_range" CHECK ("totalMinor" BETWEEN 1 AND 100000000)
);
CREATE UNIQUE INDEX "MarketOrder_userId_requestKey_key" ON "MarketOrder"("userId","requestKey");
CREATE INDEX "MarketOrder_state_expiresAt_idx" ON "MarketOrder"("state","expiresAt");
CREATE INDEX "MarketOrder_userId_createdAt_idx" ON "MarketOrder"("userId","createdAt");

CREATE TABLE "MarketOrderLine" (
 "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "inventoryId" TEXT NOT NULL, "skuCode" VARCHAR(64) NOT NULL,
 "title" VARCHAR(120) NOT NULL, "variant" VARCHAR(100) NOT NULL, "priceMinor" INTEGER NOT NULL,
 "quantity" INTEGER NOT NULL, "subtotalMinor" INTEGER NOT NULL,
 CONSTRAINT "MarketOrderLine_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketOrderLine_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOrderLine_money_quantity" CHECK ("priceMinor" BETWEEN 1 AND 10000000 AND "quantity" BETWEEN 1 AND 25 AND "subtotalMinor" = "priceMinor" * "quantity")
);
CREATE UNIQUE INDEX "MarketOrderLine_orderId_inventoryId_key" ON "MarketOrderLine"("orderId","inventoryId");
CREATE INDEX "MarketOrderLine_inventoryId_idx" ON "MarketOrderLine"("inventoryId");

CREATE TABLE "MarketStockMovement" (
 "id" TEXT NOT NULL, "inventoryId" TEXT NOT NULL, "actorUserId" TEXT, "orderId" TEXT,
 "kind" "MarketMovementKind" NOT NULL, "reason" VARCHAR(240) NOT NULL, "requestKey" VARCHAR(36),
 "onHandDelta" INTEGER NOT NULL DEFAULT 0, "reservedDelta" INTEGER NOT NULL DEFAULT 0,
 "onHandAfter" INTEGER NOT NULL, "reservedAfter" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketStockMovement_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketStockMovement_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketStockMovement_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketStockMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketStockMovement_delta" CHECK ("onHandDelta" <> 0 OR "reservedDelta" <> 0),
 CONSTRAINT "MarketStockMovement_balance" CHECK ("reservedAfter" >= 0 AND "onHandAfter" >= "reservedAfter")
);
CREATE UNIQUE INDEX "MarketStockMovement_orderId_inventoryId_kind_key" ON "MarketStockMovement"("orderId","inventoryId","kind");
CREATE UNIQUE INDEX "MarketStockMovement_actorUserId_requestKey_key" ON "MarketStockMovement"("actorUserId","requestKey");
CREATE INDEX "MarketStockMovement_inventoryId_createdAt_idx" ON "MarketStockMovement"("inventoryId","createdAt");
