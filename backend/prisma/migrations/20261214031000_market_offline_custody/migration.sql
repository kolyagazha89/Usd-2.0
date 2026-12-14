ALTER TYPE "MarketMovementKind" ADD VALUE 'OFFLINE_ISSUE';
CREATE TYPE "MarketOfflineOrderState" AS ENUM ('HELD','ISSUED','RELEASED');
CREATE TABLE "MarketOfflineBatch" (
 "id" TEXT PRIMARY KEY, "stageId" TEXT NOT NULL, "warehouseId" TEXT NOT NULL, "terminalId" VARCHAR(128) NOT NULL,
 "centrePem" TEXT NOT NULL, "manifest" JSONB NOT NULL, "startsAt" TIMESTAMPTZ(3) NOT NULL, "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "closedAt" TIMESTAMPTZ(3), "closureDigest" VARCHAR(64), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketOfflineBatch_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOfflineBatch_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOfflineBatch_window" CHECK ("expiresAt">"startsAt" AND "expiresAt"<="startsAt"+interval '12 hours'
   AND (("closedAt" IS NULL AND "closureDigest" IS NULL) OR ("closedAt" IS NOT NULL AND "closedAt">="expiresAt" AND "closureDigest" IS NOT NULL AND "closureDigest" ~ '^[a-f0-9]{64}$')))
);
CREATE INDEX "MarketOfflineBatch_stageId_createdAt_idx" ON "MarketOfflineBatch"("stageId","createdAt");
CREATE TABLE "MarketOfflineOrder" (
 "batchId" TEXT NOT NULL, "orderId" TEXT NOT NULL, "state" "MarketOfflineOrderState" NOT NULL DEFAULT 'HELD',
 "issuedAt" TIMESTAMPTZ(3), "receiptDigest" VARCHAR(64),
 CONSTRAINT "MarketOfflineOrder_pkey" PRIMARY KEY ("batchId","orderId"),
 CONSTRAINT "MarketOfflineOrder_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MarketOfflineBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOfflineOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketOfflineOrder_receipt" CHECK (("state"='ISSUED' AND "issuedAt" IS NOT NULL AND "receiptDigest" IS NOT NULL AND "receiptDigest" ~ '^[a-f0-9]{64}$') OR
   ("state"<>'ISSUED' AND "issuedAt" IS NULL AND "receiptDigest" IS NULL))
);
CREATE UNIQUE INDEX "MarketOfflineOrder_active_custody_key" ON "MarketOfflineOrder"("orderId") WHERE state='HELD';
CREATE INDEX "MarketOfflineOrder_orderId_state_idx" ON "MarketOfflineOrder"("orderId","state");
