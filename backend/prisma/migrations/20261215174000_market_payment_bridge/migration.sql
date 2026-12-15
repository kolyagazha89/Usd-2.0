-- Additive only. Existing orders and synthetic payments are not converted.
CREATE TABLE "MarketCommercialPayment" (
  "id" VARCHAR(36) NOT NULL,
  "orderId" TEXT NOT NULL,
  "shopId" VARCHAR(32) NOT NULL,
  "providerPaymentId" VARCHAR(64),
  "state" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  "test" BOOLEAN NOT NULL,
  "method" VARCHAR(8) NOT NULL,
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
  CONSTRAINT "MarketCommercialPayment_state_check" CHECK ("state" IN ('OPEN', 'PENDING', 'SUCCEEDED', 'CANCELED', 'LATE_SUCCESS')),
  CONSTRAINT "MarketCommercialPayment_method_check" CHECK ("method" IN ('PICKUP', 'EVENT')),
  CONSTRAINT "MarketCommercialPayment_goods_check" CHECK ("goodsMinor" >= 0),
  CONSTRAINT "MarketCommercialPayment_fee_check" CHECK ("feeMinor" >= 0),
  CONSTRAINT "MarketCommercialPayment_total_check" CHECK ("totalMinor" >= 0)
);
CREATE UNIQUE INDEX "MarketCommercialPayment_shopId_providerPaymentId_key" ON "MarketCommercialPayment"("shopId", "providerPaymentId");
CREATE INDEX "MarketCommercialPayment_state_createdAt_idx" ON "MarketCommercialPayment"("state", "createdAt");
CREATE UNIQUE INDEX "MarketCommercialPayment_orderId_key" ON "MarketCommercialPayment"("orderId");
