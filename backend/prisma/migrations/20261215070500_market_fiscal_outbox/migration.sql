-- Optional protocol data for new checkout attempts. No historic backfill.
ALTER TABLE "MarketCommercialPayment" ADD COLUMN "fiscalSnapshot" JSONB;
CREATE TYPE "MarketFiscalOutboxState" AS ENUM ('QUEUED', 'LEASED', 'REGISTERED', 'REVIEW');
CREATE TABLE "MarketFiscalOutbox" (
  "id" VARCHAR(36) NOT NULL,
  "attemptId" VARCHAR(36) NOT NULL,
  "handoffKey" VARCHAR(64) NOT NULL,
  "lines" JSONB NOT NULL,
  "payload" JSONB NOT NULL,
  "state" "MarketFiscalOutboxState" NOT NULL DEFAULT 'QUEUED',
  "providerReceiptId" VARCHAR(64),
  "leaseToken" VARCHAR(36),
  "leaseUntil" TIMESTAMPTZ(3),
  "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketFiscalOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketFiscalOutbox_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "MarketCommercialPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketFiscalOutbox_lease_check" CHECK (
    ("state" = 'LEASED' AND "leaseToken" IS NOT NULL AND "leaseUntil" IS NOT NULL)
    OR ("state" <> 'LEASED' AND "leaseToken" IS NULL AND "leaseUntil" IS NULL)
  ),
  CONSTRAINT "MarketFiscalOutbox_registered_check" CHECK ("state" <> 'REGISTERED' OR "providerReceiptId" IS NOT NULL),
  CONSTRAINT "MarketFiscalOutbox_json_check" CHECK (jsonb_typeof("lines") = 'array' AND jsonb_typeof("payload") = 'object')
);
CREATE UNIQUE INDEX "MarketFiscalOutbox_attemptId_handoffKey_key" ON "MarketFiscalOutbox"("attemptId", "handoffKey");
CREATE UNIQUE INDEX "MarketFiscalOutbox_providerReceiptId_key" ON "MarketFiscalOutbox"("providerReceiptId");
CREATE INDEX "MarketFiscalOutbox_state_availableAt_idx" ON "MarketFiscalOutbox"("state", "availableAt");
