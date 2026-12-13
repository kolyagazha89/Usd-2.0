ALTER TYPE "MarketMovementKind" ADD VALUE 'COURIER_SEND';
CREATE TYPE "MarketShipmentState" AS ENUM ('PACKED','SENT','DELIVERED');
CREATE TABLE "MarketSandboxShipment" (
 "orderId" TEXT PRIMARY KEY, "state" "MarketShipmentState" NOT NULL, "revision" INTEGER NOT NULL,
 "trackingCode" VARCHAR(20) NOT NULL, "packedAt" TIMESTAMPTZ(3) NOT NULL,
 "sentAt" TIMESTAMPTZ(3), "deliveredAt" TIMESTAMPTZ(3), "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "MarketSandboxShipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxShipment_tracking" CHECK ("trackingCode" ~ '^USD-TST-[A-F0-9]{12}$'),
 CONSTRAINT "MarketSandboxShipment_state_time" CHECK (
  ("state"='PACKED' AND revision=1 AND "sentAt" IS NULL AND "deliveredAt" IS NULL) OR
  ("state"='SENT' AND revision=2 AND "sentAt" IS NOT NULL AND "sentAt">="packedAt" AND "deliveredAt" IS NULL) OR
  ("state"='DELIVERED' AND revision=3 AND "sentAt" IS NOT NULL AND "sentAt">="packedAt" AND "deliveredAt" IS NOT NULL AND "deliveredAt">="sentAt")
 )
);
CREATE UNIQUE INDEX "MarketSandboxShipment_trackingCode_key" ON "MarketSandboxShipment"("trackingCode");
CREATE INDEX "MarketSandboxShipment_state_updatedAt_idx" ON "MarketSandboxShipment"("state","updatedAt");
CREATE TABLE "MarketSandboxShipmentEvent" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL, "actorUserId" TEXT,
 "state" "MarketShipmentState" NOT NULL, "revision" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketSandboxShipmentEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketSandboxShipment"("orderId") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxShipmentEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxShipmentEvent_state_revision" CHECK (
   ("state"='PACKED' AND revision=1) OR ("state"='SENT' AND revision=2) OR ("state"='DELIVERED' AND revision=3)
 )
);
CREATE UNIQUE INDEX "MarketSandboxShipmentEvent_orderId_requestKey_key" ON "MarketSandboxShipmentEvent"("orderId","requestKey");
CREATE UNIQUE INDEX "MarketSandboxShipmentEvent_orderId_revision_key" ON "MarketSandboxShipmentEvent"("orderId","revision");
