-- CreateEnum
CREATE TYPE "MarketCommercialOrderState" AS ENUM ('HELD', 'FUNDS_CONFIRMED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "MarketCommercialReceivingMethod" AS ENUM ('PICKUP', 'EVENT');

-- CreateEnum
CREATE TYPE "MarketCommercialPaymentState" AS ENUM ('AWAITING_EVIDENCE', 'VERIFIED_PAID', 'VERIFIED_UNPAID', 'NOT_SENT');

-- CreateEnum
CREATE TYPE "MarketCommercialDispatchState" AS ENUM ('PREPARED', 'CLAIMED', 'NOT_SENT');

-- CreateEnum
CREATE TYPE "MarketCommercialStockKind" AS ENUM ('RESERVE', 'RELEASE');

-- CreateTable
CREATE TABLE "MarketCommercialOrder" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT,
    "warehouseId" TEXT NOT NULL,
    "warehouseLabel" VARCHAR(120) NOT NULL,
    "receivingMethod" "MarketCommercialReceivingMethod" NOT NULL,
    "stageId" TEXT,
    "locationLabel" VARCHAR(500) NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "state" "MarketCommercialOrderState" NOT NULL DEFAULT 'HELD',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'RUB',
    "goodsMinor" INTEGER NOT NULL,
    "feeMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "MarketCommercialOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCommercialOrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "skuCode" VARCHAR(64) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "variant" VARCHAR(200) NOT NULL,
    "color" VARCHAR(54),
    "size" VARCHAR(32),
    "photoAssetId" TEXT,
    "priceMinor" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,

    CONSTRAINT "MarketCommercialOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCommercialStockLink" (
    "lineId" TEXT NOT NULL,
    "kind" "MarketCommercialStockKind" NOT NULL,
    "movementId" TEXT NOT NULL,

    CONSTRAINT "MarketCommercialStockLink_pkey" PRIMARY KEY ("lineId","kind")
);

-- CreateTable
CREATE TABLE "MarketCommercialPaymentIntent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "shopId" VARCHAR(32) NOT NULL,
    "fiscalPolicyHash" VARCHAR(64) NOT NULL,
    "snapshotDigest" VARCHAR(64) NOT NULL,
    "snapshotCipher" TEXT NOT NULL,
    "dispatchState" "MarketCommercialDispatchState" NOT NULL DEFAULT 'PREPARED',
    "dispatchClaimId" TEXT,
    "claimedAt" TIMESTAMPTZ(3),
    "notSentAt" TIMESTAMPTZ(3),
    "lastOutcome" VARCHAR(24),
    "lastReason" VARCHAR(80),
    "amountMinor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "providerId" VARCHAR(128),
    "state" "MarketCommercialPaymentState" NOT NULL DEFAULT 'AWAITING_EVIDENCE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observedAt" TIMESTAMPTZ(3),
    "reviewAt" TIMESTAMPTZ(3),
    "reviewReason" VARCHAR(80),

    CONSTRAINT "MarketCommercialPaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketCommercialOrder_state_expiresAt_id_idx" ON "MarketCommercialOrder"("state", "expiresAt", "id");

-- CreateIndex
CREATE INDEX "MarketCommercialOrder_ownerId_createdAt_id_idx" ON "MarketCommercialOrder"("ownerId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "MarketCommercialOrder_warehouseId_state_idx" ON "MarketCommercialOrder"("warehouseId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialOrder_ownerId_requestKey_key" ON "MarketCommercialOrder"("ownerId", "requestKey");

-- CreateIndex
CREATE INDEX "MarketCommercialOrderLine_inventoryId_idx" ON "MarketCommercialOrderLine"("inventoryId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialOrderLine_orderId_inventoryId_key" ON "MarketCommercialOrderLine"("orderId", "inventoryId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialStockLink_movementId_key" ON "MarketCommercialStockLink"("movementId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialPaymentIntent_orderId_key" ON "MarketCommercialPaymentIntent"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialPaymentIntent_dispatchClaimId_key" ON "MarketCommercialPaymentIntent"("dispatchClaimId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialPaymentIntent_providerId_key" ON "MarketCommercialPaymentIntent"("providerId");

-- CreateIndex
CREATE INDEX "MarketCommercialPaymentIntent_state_createdAt_id_idx" ON "MarketCommercialPaymentIntent"("state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "MarketCommercialPaymentIntent_reviewAt_idx" ON "MarketCommercialPaymentIntent"("reviewAt");

-- AddForeignKey
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialOrderLine" ADD CONSTRAINT "MarketCommercialOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialOrderLine" ADD CONSTRAINT "MarketCommercialOrderLine_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialStockLink" ADD CONSTRAINT "MarketCommercialStockLink_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "MarketCommercialOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialStockLink" ADD CONSTRAINT "MarketCommercialStockLink_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "MarketStockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialPaymentIntent" ADD CONSTRAINT "MarketCommercialPaymentIntent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- These checks apply only to new commercial tables; no existing data is rewritten.
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_totals_check" CHECK
 ("currency"='RUB' AND "goodsMinor" BETWEEN 1 AND 100000000 AND "feeMinor"=0 AND "totalMinor"="goodsMinor"+"feeMinor");
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_receiving_check" CHECK
 (("receivingMethod"='EVENT' AND "stageId" IS NOT NULL) OR ("receivingMethod"='PICKUP' AND "stageId" IS NULL));
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_lifecycle_check" CHECK
 ("expiresAt">"createdAt" AND
 ((state='HELD' AND "paidAt" IS NULL AND "closedAt" IS NULL) OR
  (state='FUNDS_CONFIRMED' AND "paidAt" IS NOT NULL AND "closedAt" IS NULL) OR
  (state IN ('CANCELLED','EXPIRED') AND "paidAt" IS NULL AND "closedAt" IS NOT NULL)));
ALTER TABLE "MarketCommercialOrderLine" ADD CONSTRAINT "MarketCommercialOrderLine_amount_check" CHECK
 ("priceMinor" BETWEEN 1 AND 10000000 AND quantity BETWEEN 1 AND 25 AND "subtotalMinor"="priceMinor"::bigint*quantity);
ALTER TABLE "MarketCommercialOrderLine" ADD CONSTRAINT "MarketCommercialOrderLine_attributes_check" CHECK
 (("color" IS NULL)=("size" IS NULL));
ALTER TABLE "MarketCommercialPaymentIntent" ADD CONSTRAINT "MarketCommercialPaymentIntent_amount_check" CHECK
 ("currency"='RUB' AND "amountMinor" BETWEEN 1 AND 100000000);

ALTER TABLE "MarketCommercialPaymentIntent" ADD CONSTRAINT "MarketCommercialPaymentIntent_state_check" CHECK
 ((state IN ('AWAITING_EVIDENCE','NOT_SENT') OR ("providerId" IS NOT NULL AND "observedAt" IS NOT NULL)) AND
 ("providerId" IS NULL OR "observedAt" IS NOT NULL) AND (("reviewAt" IS NULL)=("reviewReason" IS NULL)) AND
 (("dispatchState"='PREPARED' AND state='AWAITING_EVIDENCE' AND "dispatchClaimId" IS NULL AND "claimedAt" IS NULL AND "providerId" IS NULL AND "notSentAt" IS NULL) OR
  ("dispatchState"='CLAIMED' AND "dispatchClaimId" IS NOT NULL AND "claimedAt" IS NOT NULL AND "notSentAt" IS NULL AND state<>'NOT_SENT') OR
  ("dispatchState"='NOT_SENT' AND state='NOT_SENT' AND "providerId" IS NULL AND "notSentAt" IS NOT NULL AND ("dispatchClaimId" IS NULL)=("claimedAt" IS NULL))));
