ALTER TYPE "MarketMovementKind" ADD VALUE 'QUARANTINE';
ALTER TYPE "MarketMovementKind" ADD VALUE 'RETURN_RESTOCK';
ALTER TYPE "MarketMovementKind" ADD VALUE 'RETURN_SCRAP';
CREATE TYPE "MarketSandboxReturnState" AS ENUM ('REQUESTED','QUARANTINED','TEST_REFUNDED','REJECTED');
CREATE TYPE "MarketSandboxReturnDisposition" AS ENUM ('RESTOCK','SCRAP');
CREATE TABLE "MarketSandboxReturn" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL, "lineId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "quantity" INTEGER NOT NULL, "creditMinor" INTEGER NOT NULL, "reason" VARCHAR(300) NOT NULL,
 "state" "MarketSandboxReturnState" NOT NULL DEFAULT 'REQUESTED',
 "disposition" "MarketSandboxReturnDisposition", "decisionReason" VARCHAR(240),
 "revision" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL, "resolvedAt" TIMESTAMPTZ(3),
 CONSTRAINT "MarketSandboxReturn_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxReturn_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "MarketOrderLine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxReturn_amount_check" CHECK ("quantity">0 AND "quantity"<=25 AND "creditMinor">0 AND "revision">0),
 CONSTRAINT "MarketSandboxReturn_resolution_check" CHECK (
  ("state"='TEST_REFUNDED')=("disposition" IS NOT NULL) AND
  ("state" IN ('TEST_REFUNDED','REJECTED'))=("resolvedAt" IS NOT NULL)
 )
);
CREATE UNIQUE INDEX "MarketSandboxReturn_orderId_requestKey_key" ON "MarketSandboxReturn" ("orderId","requestKey");
CREATE INDEX "MarketSandboxReturn_lineId_state_idx" ON "MarketSandboxReturn" ("lineId","state");
CREATE INDEX "MarketSandboxReturn_state_updatedAt_idx" ON "MarketSandboxReturn" ("state","updatedAt");
