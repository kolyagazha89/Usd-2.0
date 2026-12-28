-- CreateTable
CREATE TABLE "MarketCommercialFulfillment" (
    "orderId" TEXT NOT NULL,
    "prepaymentReceiptId" TEXT,
    "prepaymentState" VARCHAR(16) NOT NULL DEFAULT 'AWAITING',
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,
    "assembledAt" TIMESTAMPTZ(3),
    "assembledById" TEXT,

    CONSTRAINT "MarketCommercialFulfillment_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "MarketCommercialPickupProof" (
    "ownerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "stageId" TEXT,
    "digest" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketCommercialPickupProof_pkey" PRIMARY KEY ("ownerId")
);

-- CreateTable
CREATE TABLE "MarketCommercialFiscalReceipt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "shopId" VARCHAR(32) NOT NULL,
    "paymentId" VARCHAR(128) NOT NULL,
    "providerReceiptId" VARCHAR(128) NOT NULL,
    "snapshotDigest" VARCHAR(64) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "registeredAt" TIMESTAMPTZ(3) NOT NULL,
    "fiscalStorageNumber" VARCHAR(32) NOT NULL,
    "fiscalDocumentNumber" VARCHAR(32) NOT NULL,
    "fiscalAttribute" VARCHAR(32) NOT NULL,
    "reportedTaxSystemCode" INTEGER,

    CONSTRAINT "MarketCommercialFiscalReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCommercialHandover" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "operatorId" TEXT,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "fiscalOperationId" VARCHAR(36) NOT NULL,
    "fiscalState" VARCHAR(16) NOT NULL DEFAULT 'PREPARED',
    "fiscalDigest" VARCHAR(64),
    "claimedAt" TIMESTAMPTZ(3),
    "dispatchUntil" TIMESTAMPTZ(3),
    "observedAt" TIMESTAMPTZ(3),
    "fiscalProviderId" VARCHAR(128),
    "fiscalObservedProviderId" VARCHAR(128),
    "fiscalReviewCode" VARCHAR(40),
    "fiscalReceiptId" TEXT,

    CONSTRAINT "MarketCommercialHandover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCommercialHandoverLine" (
    "handoverId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "movementId" TEXT NOT NULL,

    CONSTRAINT "MarketCommercialHandoverLine_pkey" PRIMARY KEY ("handoverId","orderLineId")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialFulfillment_prepaymentReceiptId_key" ON "MarketCommercialFulfillment"("prepaymentReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialPickupProof_digest_key" ON "MarketCommercialPickupProof"("digest");

-- CreateIndex
CREATE INDEX "MarketCommercialPickupProof_expiresAt_idx" ON "MarketCommercialPickupProof"("expiresAt");

-- CreateIndex
CREATE INDEX "MarketCommercialPickupProof_warehouseId_idx" ON "MarketCommercialPickupProof"("warehouseId");

-- CreateIndex
CREATE INDEX "MarketCommercialFiscalReceipt_orderId_kind_idx" ON "MarketCommercialFiscalReceipt"("orderId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialFiscalReceipt_shopId_providerReceiptId_key" ON "MarketCommercialFiscalReceipt"("shopId", "providerReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialFiscalReceipt_fiscalStorageNumber_fiscalDoc_key" ON "MarketCommercialFiscalReceipt"("fiscalStorageNumber", "fiscalDocumentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialHandover_fiscalOperationId_key" ON "MarketCommercialHandover"("fiscalOperationId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialHandover_fiscalReceiptId_key" ON "MarketCommercialHandover"("fiscalReceiptId");

-- CreateIndex
CREATE INDEX "MarketCommercialHandover_fiscalState_issuedAt_id_idx" ON "MarketCommercialHandover"("fiscalState", "issuedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialHandover_orderId_requestKey_key" ON "MarketCommercialHandover"("orderId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialHandoverLine_movementId_key" ON "MarketCommercialHandoverLine"("movementId");

-- CreateIndex
CREATE INDEX "MarketCommercialHandoverLine_orderLineId_idx" ON "MarketCommercialHandoverLine"("orderLineId");

-- AddForeignKey
ALTER TABLE "MarketCommercialFulfillment" ADD CONSTRAINT "MarketCommercialFulfillment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialFulfillment" ADD CONSTRAINT "MarketCommercialFulfillment_prepaymentReceiptId_fkey" FOREIGN KEY ("prepaymentReceiptId") REFERENCES "MarketCommercialFiscalReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialFulfillment" ADD CONSTRAINT "MarketCommercialFulfillment_assembledById_fkey" FOREIGN KEY ("assembledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialPickupProof" ADD CONSTRAINT "MarketCommercialPickupProof_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialPickupProof" ADD CONSTRAINT "MarketCommercialPickupProof_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialFiscalReceipt" ADD CONSTRAINT "MarketCommercialFiscalReceipt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandover" ADD CONSTRAINT "MarketCommercialHandover_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandover" ADD CONSTRAINT "MarketCommercialHandover_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandover" ADD CONSTRAINT "MarketCommercialHandover_fiscalReceiptId_fkey" FOREIGN KEY ("fiscalReceiptId") REFERENCES "MarketCommercialFiscalReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandoverLine" ADD CONSTRAINT "MarketCommercialHandoverLine_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "MarketCommercialHandover"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandoverLine" ADD CONSTRAINT "MarketCommercialHandoverLine_orderLineId_fkey" FOREIGN KEY ("orderLineId") REFERENCES "MarketCommercialOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialHandoverLine" ADD CONSTRAINT "MarketCommercialHandoverLine_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "MarketStockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Commercial handover evidence must remain distinguishable from a submitted payment or an outstanding claim.
ALTER TABLE "MarketCommercialFulfillment" ADD CONSTRAINT "MarketCommercialFulfillment_state_check"
    CHECK ("prepaymentState" IN ('AWAITING', 'REVIEW', 'REGISTERED')
        AND ("prepaymentState" <> 'REGISTERED' OR "prepaymentReceiptId" IS NOT NULL)
        AND ("assembledById" IS NULL OR "assembledAt" IS NOT NULL));
ALTER TABLE "MarketCommercialPickupProof" ADD CONSTRAINT "MarketCommercialPickupProof_lifetime_check"
    CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '2 minutes');
ALTER TABLE "MarketCommercialFiscalReceipt" ADD CONSTRAINT "MarketCommercialFiscalReceipt_data_check"
    CHECK ("kind" IN ('PREPAYMENT','SETTLEMENT','REFUND') AND "amountMinor" > 0
        AND "fiscalStorageNumber" ~ '^(0|[1-9][0-9]{0,31})$' AND "fiscalDocumentNumber" ~ '^(0|[1-9][0-9]{0,19})$'
        AND ("reportedTaxSystemCode" IS NULL OR "reportedTaxSystemCode" BETWEEN 1 AND 6));
ALTER TABLE "MarketCommercialHandover" ADD CONSTRAINT "MarketCommercialHandover_state_check"
    CHECK ("amountMinor" > 0
        AND "fiscalState" IN ('PREPARED','CLAIMED','AWAITING','NOT_SENT','REVIEW','REGISTERED')
        AND (("fiscalState" = 'PREPARED' AND "claimedAt" IS NULL AND "dispatchUntil" IS NULL AND "fiscalDigest" IS NULL)
            OR ("fiscalState" <> 'PREPARED' AND "claimedAt" IS NOT NULL AND "claimedAt" >= "issuedAt"
                AND "dispatchUntil" IS NOT NULL AND "dispatchUntil" > "claimedAt" AND "fiscalDigest" IS NOT NULL))
        AND (("fiscalState" = 'REGISTERED') = ("fiscalReceiptId" IS NOT NULL))
        AND ("fiscalReceiptId" IS NULL OR "fiscalProviderId" IS NOT NULL));
ALTER TABLE "MarketCommercialHandoverLine" ADD CONSTRAINT "MarketCommercialHandoverLine_quantity_check"
    CHECK ("quantity" BETWEEN 1 AND 999);
