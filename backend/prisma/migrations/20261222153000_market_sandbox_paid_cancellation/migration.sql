-- Additive, empty on upgrade. The unique original approval supplies the amount and currency.
-- The service validates its immutable goods/delivery split under the same order lock.
CREATE TABLE "MarketSandboxPaidCancellation" (
  "orderId" TEXT NOT NULL,
  "approvalId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "requestKey" VARCHAR(36) NOT NULL,
  "reason" VARCHAR(240) NOT NULL,
  "feeMinor" INTEGER NOT NULL,
  "additionalUnits" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketSandboxPaidCancellation_pkey" PRIMARY KEY ("orderId"),
  CONSTRAINT "MarketSandboxPaidCancellation_fee_nonnegative" CHECK ("feeMinor" >= 0),
  CONSTRAINT "MarketSandboxPaidCancellation_units_nonnegative" CHECK ("additionalUnits" >= 0)
);
CREATE UNIQUE INDEX "MarketSandboxPaidCancellation_approvalId_key" ON "MarketSandboxPaidCancellation" ("approvalId");
CREATE UNIQUE INDEX "MarketSandboxPaidCancellation_actorUserId_requestKey_key" ON "MarketSandboxPaidCancellation" ("actorUserId","requestKey");
CREATE INDEX "MarketSandboxPaidCancellation_createdAt_idx" ON "MarketSandboxPaidCancellation" ("createdAt");
ALTER TABLE "MarketSandboxPaidCancellation" ADD CONSTRAINT "MarketSandboxPaidCancellation_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MarketSandboxPaidCancellation" ADD CONSTRAINT "MarketSandboxPaidCancellation_approvalId_fkey"
  FOREIGN KEY ("approvalId") REFERENCES "MarketSandboxPaymentEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MarketSandboxPaidCancellation" ADD CONSTRAINT "MarketSandboxPaidCancellation_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
