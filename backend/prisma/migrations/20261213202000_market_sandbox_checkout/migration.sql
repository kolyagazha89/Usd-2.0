-- Test outcomes, never an actual provider payment.
ALTER TYPE "MarketOrderState" ADD VALUE 'TEST_PAID';
CREATE TYPE "MarketSandboxMethod" AS ENUM ('PICKUP','EVENT','COURIER');
CREATE TYPE "MarketSandboxOutcome" AS ENUM ('APPROVED','DECLINED');
CREATE TABLE "MarketSandboxCheckout" (
 "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "version" INTEGER NOT NULL DEFAULT 1,
 "method" "MarketSandboxMethod" NOT NULL, "warehouseId" TEXT NOT NULL, "eventId" TEXT, "destination" VARCHAR(24),
 "locationLabel" VARCHAR(160) NOT NULL, "goodsMinor" INTEGER NOT NULL, "feeMinor" INTEGER NOT NULL, "totalMinor" INTEGER NOT NULL,
 "currency" VARCHAR(3) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketSandboxCheckout_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketSandboxCheckout_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxCheckout_quote" CHECK ("goodsMinor" > 0 AND "feeMinor" >= 0 AND "totalMinor"="goodsMinor"+"feeMinor" AND "currency"='RUB')
);
CREATE UNIQUE INDEX "MarketSandboxCheckout_orderId_key" ON "MarketSandboxCheckout"("orderId");

CREATE TABLE "MarketSandboxPaymentEvent" (
 "id" TEXT NOT NULL, "checkoutId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "outcome" "MarketSandboxOutcome" NOT NULL, "totalMinor" INTEGER NOT NULL, "currency" VARCHAR(3) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketSandboxPaymentEvent_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "MarketSandboxPaymentEvent_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "MarketSandboxCheckout"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxPaymentEvent_amount" CHECK ("totalMinor" > 0 AND "currency"='RUB')
);
CREATE UNIQUE INDEX "MarketSandboxPaymentEvent_checkoutId_requestKey_key" ON "MarketSandboxPaymentEvent"("checkoutId","requestKey");
CREATE INDEX "MarketSandboxPaymentEvent_checkoutId_createdAt_idx" ON "MarketSandboxPaymentEvent"("checkoutId","createdAt");
