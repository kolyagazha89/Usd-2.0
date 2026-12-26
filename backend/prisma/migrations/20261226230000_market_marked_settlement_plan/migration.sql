-- A local planning envelope only. No mark, order, stock, fiscal receipt or history is mutated.
CREATE TABLE "MarketMarkedSettlementPlan" (
  "requestKey" VARCHAR(36) NOT NULL,
  "orderId" TEXT NOT NULL,
  "operatorId" TEXT,
  "inputDigest" VARCHAR(64) NOT NULL,
  "planDigest" VARCHAR(64) NOT NULL,
  "policyHash" VARCHAR(64) NOT NULL,
  "totalMinor" INTEGER NOT NULL,
  "unitCount" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MarketMarkedSettlementPlan_pkey" PRIMARY KEY ("requestKey"),
  CONSTRAINT "MarketMarkedSettlementPlan_count" CHECK ("unitCount" BETWEEN 1 AND 100 AND "totalMinor" > 0),
  CONSTRAINT "MarketMarkedSettlementPlan_window" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '60 seconds'),
  CONSTRAINT "MarketMarkedSettlementPlan_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedSettlementPlan_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "MarketMarkedSettlementPlan_orderId_expiresAt_idx" ON "MarketMarkedSettlementPlan"("orderId", "expiresAt");
CREATE INDEX "MarketMarkedSettlementPlan_operatorId_idx" ON "MarketMarkedSettlementPlan"("operatorId");
CREATE TABLE "MarketMarkedSettlementPlanUnit" (
  "checkKey" VARCHAR(36) NOT NULL,
  "planKey" VARCHAR(36) NOT NULL,
  CONSTRAINT "MarketMarkedSettlementPlanUnit_pkey" PRIMARY KEY ("checkKey"),
  CONSTRAINT "MarketMarkedSettlementPlanUnit_checkKey_fkey" FOREIGN KEY ("checkKey") REFERENCES "MarketMarkedSaleCheck"("requestKey") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedSettlementPlanUnit_planKey_fkey" FOREIGN KEY ("planKey") REFERENCES "MarketMarkedSettlementPlan"("requestKey") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MarketMarkedSettlementPlanUnit_planKey_idx" ON "MarketMarkedSettlementPlanUnit"("planKey");
