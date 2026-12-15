-- Additive only. Existing orders and synthetic payments are not converted.
ALTER TYPE "MarketOrderState" ADD VALUE 'PAID';
CREATE TYPE "MarketCommercialPaymentState" AS ENUM ('OPEN', 'PENDING', 'SUCCEEDED', 'CANCELED', 'LATE_SUCCESS');
CREATE TYPE "MarketCommercialMethod" AS ENUM ('PICKUP', 'EVENT');
CREATE TABLE "MarketCommercialPayment" (
  "id" VARCHAR(36) NOT NULL,
  "orderId" TEXT NOT NULL,
  "shopId" VARCHAR(32) NOT NULL,
  "providerPaymentId" VARCHAR(64),
  "state" "MarketCommercialPaymentState" NOT NULL DEFAULT 'OPEN',
  "test" BOOLEAN NOT NULL,
  "method" "MarketCommercialMethod" NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "eventId" TEXT,
  "locationLabel" VARCHAR(160) NOT NULL,
  "goodsMinor" INTEGER NOT NULL,
  "feeMinor" INTEGER NOT NULL,
  "totalMinor" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL,
  "checkoutExpiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "verifiedAt" TIMESTAMPTZ(3),
  CONSTRAINT "MarketCommercialPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketCommercialPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketCommercialPayment_amount_check" CHECK ("currency" = 'RUB' AND "goodsMinor" BETWEEN 1 AND 100000000 AND "feeMinor" = 0 AND "totalMinor" = "goodsMinor"),
  CONSTRAINT "MarketCommercialPayment_method_check" CHECK (("method" = 'EVENT') = ("eventId" IS NOT NULL)),
  CONSTRAINT "MarketCommercialPayment_verified_check" CHECK (
    ("state" = 'OPEN' AND "providerPaymentId" IS NULL AND "verifiedAt" IS NULL)
    OR ("state" <> 'OPEN' AND "providerPaymentId" IS NOT NULL AND "verifiedAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "MarketCommercialPayment_shopId_providerPaymentId_key" ON "MarketCommercialPayment"("shopId", "providerPaymentId");
CREATE UNIQUE INDEX "MarketCommercialPayment_one_active_per_order" ON "MarketCommercialPayment"("orderId") WHERE "state" <> 'CANCELED';
CREATE INDEX "MarketCommercialPayment_orderId_createdAt_idx" ON "MarketCommercialPayment"("orderId", "createdAt");
CREATE INDEX "MarketCommercialPayment_state_createdAt_idx" ON "MarketCommercialPayment"("state", "createdAt");
