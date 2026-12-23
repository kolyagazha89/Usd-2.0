-- Additive, empty on upgrade. Existing issue/PIN/offline rows stay unchanged.
CREATE TABLE "MarketEventPickupProof" (
  "userId" TEXT NOT NULL,
  "digest" VARCHAR(64) NOT NULL,
  "stageId" VARCHAR(128) NOT NULL,
  "warehouseId" VARCHAR(128) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MarketEventPickupProof_pkey" PRIMARY KEY ("userId")
);
CREATE UNIQUE INDEX "MarketEventPickupProof_digest_key" ON "MarketEventPickupProof"("digest");
CREATE INDEX "MarketEventPickupProof_expiresAt_idx" ON "MarketEventPickupProof"("expiresAt");
ALTER TABLE "MarketEventPickupProof" ADD CONSTRAINT "MarketEventPickupProof_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketEventPickupReady" (
  "orderId" TEXT NOT NULL,
  "preparedAt" TIMESTAMPTZ(3) NOT NULL,
  "preparedById" TEXT,
  CONSTRAINT "MarketEventPickupReady_pkey" PRIMARY KEY ("orderId")
);
ALTER TABLE "MarketEventPickupReady" ADD CONSTRAINT "MarketEventPickupReady_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketEventPickupReady" ADD CONSTRAINT "MarketEventPickupReady_preparedById_fkey"
  FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
