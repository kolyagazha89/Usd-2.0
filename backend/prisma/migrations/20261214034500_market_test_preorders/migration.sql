CREATE TYPE "MarketPreorderState" AS ENUM ('REQUESTED','CANCELLED');
CREATE TABLE "MarketPreorderOffer" (
 "id" TEXT PRIMARY KEY, "skuId" TEXT NOT NULL, "limit" INTEGER NOT NULL, "claimed" INTEGER NOT NULL DEFAULT 0,
 "closesOn" VARCHAR(10) NOT NULL, "plannedOn" VARCHAR(10) NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT false,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketPreorderOffer_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketPreorderOffer_limits" CHECK ("limit" BETWEEN 1 AND 250 AND claimed BETWEEN 0 AND "limit" AND "plannedOn">="closesOn")
);
CREATE UNIQUE INDEX "MarketPreorderOffer_skuId_key" ON "MarketPreorderOffer"("skuId");
CREATE INDEX "MarketPreorderOffer_closesOn_isActive_idx" ON "MarketPreorderOffer"("closesOn","isActive");
CREATE TABLE "MarketPreorderRequest" (
 "id" TEXT PRIMARY KEY, "offerId" TEXT NOT NULL, "userId" TEXT, "quantity" INTEGER NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "plannedOn" VARCHAR(10) NOT NULL,"state" "MarketPreorderState" NOT NULL DEFAULT 'REQUESTED',
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"cancelledAt" TIMESTAMPTZ(3),
 CONSTRAINT "MarketPreorderRequest_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "MarketPreorderOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketPreorderRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketPreorderRequest_state" CHECK (quantity BETWEEN 1 AND 5 AND
  (("state"='REQUESTED' AND "cancelledAt" IS NULL) OR ("state"='CANCELLED' AND "cancelledAt" IS NOT NULL)))
);
CREATE UNIQUE INDEX "MarketPreorderRequest_userId_requestKey_key" ON "MarketPreorderRequest"("userId","requestKey");
CREATE UNIQUE INDEX "MarketPreorderRequest_user_offer_active_key" ON "MarketPreorderRequest"("userId","offerId") WHERE state='REQUESTED';
CREATE INDEX "MarketPreorderRequest_offerId_state_idx" ON "MarketPreorderRequest"("offerId","state");
