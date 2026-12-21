-- Additive, empty on upgrade. Existing issue/PIN/offline rows stay unchanged.
CREATE TABLE "MarketEventPickupProof" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" VARCHAR(64) NOT NULL UNIQUE,
  "stageId" VARCHAR(128) NOT NULL,
  "warehouseId" VARCHAR(128) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MarketEventPickupProof_window" CHECK ("expiresAt">"createdAt")
);
CREATE INDEX "MarketEventPickupProof_expiresAt_idx" ON "MarketEventPickupProof"("expiresAt");

CREATE TABLE "MarketEventPickupReady" (
  "orderId" TEXT PRIMARY KEY REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "preparedAt" TIMESTAMPTZ(3) NOT NULL,
  "preparedById" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
