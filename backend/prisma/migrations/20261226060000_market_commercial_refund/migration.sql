-- AlterEnum
ALTER TYPE "MarketCommercialOrderState" ADD VALUE 'REFUNDED';

-- CreateTable
CREATE TABLE "MarketCommercialRefundIntent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "operatorId" TEXT,
    "kind" VARCHAR(24) NOT NULL,
    "state" VARCHAR(40) NOT NULL DEFAULT 'PREPARED',
    "requestKey" VARCHAR(36) NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "reason" VARCHAR(32) NOT NULL,
    "operationId" VARCHAR(36) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "refundDelivery" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "claimedAt" TIMESTAMPTZ(3),
    "dispatchUntil" TIMESTAMPTZ(3),
    "observedAt" TIMESTAMPTZ(3),
    "fiscalDigest" VARCHAR(64),
    "prepaymentReceiptId" VARCHAR(128),
    "settlementReceiptId" VARCHAR(128),
    "capturedAt" TIMESTAMPTZ(3),
    "providerRefundId" VARCHAR(128),
    "refundReceiptId" TEXT,
    "registeredProof" JSONB,
    "reviewCode" VARCHAR(64),

    CONSTRAINT "MarketCommercialRefundIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketCommercialRefundLine" (
    "refundId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "quarantineMovementId" TEXT,
    "dispositionMovementId" TEXT,
    "disposition" VARCHAR(12),
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" TEXT,
    "decisionKey" VARCHAR(36),

    CONSTRAINT "MarketCommercialRefundLine_pkey" PRIMARY KEY ("refundId","orderLineId")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_operationId_key" ON "MarketCommercialRefundIntent"("operationId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_providerRefundId_key" ON "MarketCommercialRefundIntent"("providerRefundId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_refundReceiptId_key" ON "MarketCommercialRefundIntent"("refundReceiptId");

-- CreateIndex
CREATE INDEX "MarketCommercialRefundIntent_state_createdAt_id_idx" ON "MarketCommercialRefundIntent"("state", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_orderId_sequence_key" ON "MarketCommercialRefundIntent"("orderId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_orderId_requestKey_key" ON "MarketCommercialRefundIntent"("orderId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundLine_quarantineMovementId_key" ON "MarketCommercialRefundLine"("quarantineMovementId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCommercialRefundLine_dispositionMovementId_key" ON "MarketCommercialRefundLine"("dispositionMovementId");

-- CreateIndex
CREATE INDEX "MarketCommercialRefundLine_orderLineId_idx" ON "MarketCommercialRefundLine"("orderLineId");

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_refundReceiptId_fkey" FOREIGN KEY ("refundReceiptId") REFERENCES "MarketCommercialFiscalReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "MarketCommercialRefundIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_orderLineId_fkey" FOREIGN KEY ("orderLineId") REFERENCES "MarketCommercialOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_quarantineMovementId_fkey" FOREIGN KEY ("quarantineMovementId") REFERENCES "MarketStockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_dispositionMovementId_fkey" FOREIGN KEY ("dispositionMovementId") REFERENCES "MarketStockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve original payment history. New terminal state is distinct from an unpaid cancellation.
ALTER TABLE "MarketCommercialOrder" DROP CONSTRAINT "MarketCommercialOrder_lifecycle_check";
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_lifecycle_check" CHECK
 ("expiresAt">"createdAt" AND
 ((state::text='HELD' AND "paidAt" IS NULL AND "closedAt" IS NULL) OR
  (state::text='FUNDS_CONFIRMED' AND "paidAt" IS NOT NULL AND "closedAt" IS NULL) OR
  (state::text IN ('CANCELLED','EXPIRED') AND "paidAt" IS NULL AND "closedAt" IS NOT NULL) OR
  (state::text='REFUNDED' AND "paidAt" IS NOT NULL AND "closedAt" IS NOT NULL AND "closedAt">="paidAt")));

-- A paid pre-issue cancellation permanently excludes handover until separately resolved; no duplicate cancellation intent.
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_preissue_order_key"
 ON "MarketCommercialRefundIntent" ("orderId") WHERE "kind"='PRE_ISSUE_FULL';

ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_evidence_check" CHECK
 ("kind" IN ('PRE_ISSUE_FULL','POST_ISSUE_RETURN') AND "sequence">0 AND "amountMinor" BETWEEN 1 AND 100100000
 AND "state" IN ('PREPARED','CLAIMED','AWAITING','NOT_SENT','REVIEW','REGISTERED','EXTERNAL_FISCAL_RECONCILIATION')
 AND ("kind"<>'PRE_ISSUE_FULL' OR ("sequence"=1 AND NOT "refundDelivery" AND "settlementReceiptId" IS NULL AND "state"<>'EXTERNAL_FISCAL_RECONCILIATION'))
 AND (("state" IN ('PREPARED','EXTERNAL_FISCAL_RECONCILIATION') AND "claimedAt" IS NULL AND "dispatchUntil" IS NULL AND "fiscalDigest" IS NULL
      AND "prepaymentReceiptId" IS NULL AND "capturedAt" IS NULL AND "providerRefundId" IS NULL)
 OR ("state" NOT IN ('PREPARED','EXTERNAL_FISCAL_RECONCILIATION') AND "claimedAt" IS NOT NULL AND "dispatchUntil" IS NOT NULL AND "claimedAt">="createdAt" AND "dispatchUntil">"claimedAt"
     AND "dispatchUntil"<="claimedAt"+INTERVAL '1 hour' AND "fiscalDigest" IS NOT NULL AND "prepaymentReceiptId" IS NOT NULL
     AND "capturedAt" IS NOT NULL AND "capturedAt"<="claimedAt"+INTERVAL '5 seconds'
     AND ("kind"='PRE_ISSUE_FULL' OR "settlementReceiptId" IS NOT NULL)))
 AND (("state"='REGISTERED')=("refundReceiptId" IS NOT NULL))
 AND ("refundReceiptId" IS NULL OR ("providerRefundId" IS NOT NULL AND "registeredProof" IS NOT NULL AND jsonb_typeof("registeredProof")='object' AND "observedAt" IS NOT NULL))
 AND ("state"='REGISTERED' OR "registeredProof" IS NULL));

ALTER TABLE "MarketCommercialRefundLine" ADD CONSTRAINT "MarketCommercialRefundLine_evidence_check" CHECK
 ("quantity" BETWEEN 1 AND 999
 AND (("disposition" IS NULL AND "dispositionMovementId" IS NULL AND "decidedAt" IS NULL AND "decisionKey" IS NULL AND "decidedById" IS NULL)
 OR ("disposition" IS NOT NULL AND "disposition" IN ('RESTOCK','SCRAP') AND "dispositionMovementId" IS NOT NULL AND "quarantineMovementId" IS NOT NULL
     AND "decidedAt" IS NOT NULL AND "decisionKey" IS NOT NULL)));
