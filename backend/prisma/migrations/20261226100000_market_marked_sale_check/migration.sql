-- Additive, no stock/receipt rewrite. One scoped provider-key history per physical mark.
CREATE TABLE "MarketMarkedSaleCheck" (
    "requestKey" VARCHAR(36) NOT NULL,
    "unitId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "operatorId" TEXT,
    "sequence" INTEGER NOT NULL,
    "policyHash" VARCHAR(64) NOT NULL,
    "scopeHash" VARCHAR(64) NOT NULL,
    "state" VARCHAR(16) NOT NULL,
    "attempts" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL,
    "observedAt" TIMESTAMPTZ(3),
    "providerId" VARCHAR(128),
    "piotRequestId" VARCHAR(36),
    "piotRequestTimestamp" TIMESTAMPTZ(3),
    CONSTRAINT "MarketMarkedSaleCheck_pkey" PRIMARY KEY ("requestKey"),
    CONSTRAINT "MarketMarkedSaleCheck_attempt_bound" CHECK (
      "sequence" >= 1 AND "attempts" BETWEEN 1 AND 2 AND "attemptedAt" >= "createdAt"
      AND "attemptedAt" < "createdAt" + INTERVAL '5 minutes'
      AND ("observedAt" IS NULL OR "observedAt" >= "attemptedAt")
    ),
    CONSTRAINT "MarketMarkedSaleCheck_evidence_check" CHECK (
      ("state" = 'ALLOWED' AND "observedAt" IS NOT NULL AND "providerId" IS NOT NULL AND "piotRequestId" IS NOT NULL
       AND "piotRequestTimestamp" IS NOT NULL AND "piotRequestTimestamp" >= "createdAt" - INTERVAL '5 seconds'
       AND "piotRequestTimestamp" <= "observedAt" + INTERVAL '5 seconds' AND "piotRequestTimestamp" >= "observedAt" - INTERVAL '60 seconds')
      OR
      ("state" IN ('PROHIBITED','CANCELED') AND "observedAt" IS NOT NULL AND "providerId" IS NOT NULL
       AND "piotRequestId" IS NULL AND "piotRequestTimestamp" IS NULL)
      OR
      ("state" IN ('RETRY','REVIEW') AND "observedAt" IS NOT NULL AND "providerId" IS NULL
       AND "piotRequestId" IS NULL AND "piotRequestTimestamp" IS NULL)
      OR
      ("state" = 'PENDING' AND "observedAt" IS NULL AND "providerId" IS NULL AND "piotRequestId" IS NULL AND "piotRequestTimestamp" IS NULL)
    ),
    CONSTRAINT "MarketMarkedSaleCheck_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MarketMarkedUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MarketMarkedSaleCheck_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "MarketCommercialOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MarketMarkedSaleCheck_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MarketMarkedSaleCheck_unitId_sequence_key" ON "MarketMarkedSaleCheck"("unitId", "sequence");
CREATE UNIQUE INDEX "MarketMarkedSaleCheck_providerId_key" ON "MarketMarkedSaleCheck"("providerId");
CREATE UNIQUE INDEX "MarketMarkedSaleCheck_piotRequestId_piotRequestTimestamp_key" ON "MarketMarkedSaleCheck"("piotRequestId", "piotRequestTimestamp");
CREATE INDEX "MarketMarkedSaleCheck_lineId_createdAt_idx" ON "MarketMarkedSaleCheck"("lineId", "createdAt");
CREATE INDEX "MarketMarkedSaleCheck_operatorId_idx" ON "MarketMarkedSaleCheck"("operatorId");
