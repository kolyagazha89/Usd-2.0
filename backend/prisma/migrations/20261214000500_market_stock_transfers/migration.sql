ALTER TYPE "MarketMovementKind" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "MarketMovementKind" ADD VALUE 'TRANSFER_IN';
ALTER TYPE "MarketMovementKind" ADD VALUE 'TRANSFER_RETURN';
CREATE TYPE "MarketTransferState" AS ENUM ('IN_TRANSIT','RECEIVED','RETURNED');
CREATE TABLE "MarketTransfer" (
 "id" TEXT PRIMARY KEY, "skuId" TEXT NOT NULL, "fromId" TEXT NOT NULL, "toId" TEXT NOT NULL,
 "quantity" INTEGER NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "state" "MarketTransferState" NOT NULL DEFAULT 'IN_TRANSIT',
 "reason" VARCHAR(240) NOT NULL, "closedReason" VARCHAR(240),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "closedAt" TIMESTAMPTZ(3),
 CONSTRAINT "MarketTransfer_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketTransfer_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketTransfer_toId_fkey" FOREIGN KEY ("toId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketTransfer_valid" CHECK ("fromId"<>"toId" AND "quantity" BETWEEN 1 AND 1000000 AND ("state"='IN_TRANSIT')=("closedAt" IS NULL))
);
CREATE UNIQUE INDEX "MarketTransfer_requestKey_key" ON "MarketTransfer" ("requestKey");
CREATE INDEX "MarketTransfer_state_createdAt_idx" ON "MarketTransfer" ("state","createdAt");
ALTER TABLE "MarketStockMovement" ADD COLUMN "transferId" TEXT;
ALTER TABLE "MarketStockMovement" ADD CONSTRAINT "MarketStockMovement_transferId_fkey"
 FOREIGN KEY ("transferId") REFERENCES "MarketTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "MarketStockMovement_transferId_kind_key" ON "MarketStockMovement" ("transferId",kind);
