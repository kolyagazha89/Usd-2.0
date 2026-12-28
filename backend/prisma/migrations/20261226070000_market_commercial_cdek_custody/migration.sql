-- Additive commercial carrier ledger. No backfill and no activation on deployment.
CREATE TABLE "MarketCommercialCdekShipment" (
 "orderId" TEXT PRIMARY KEY REFERENCES "MarketCommercialOrder"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "sellerReference" VARCHAR(37) NOT NULL,
 "merchantDigest" VARCHAR(64) NOT NULL,
 "bindingDigest" VARCHAR(64) NOT NULL,
 "bindingCipher" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL,
 "createClaimedAt" TIMESTAMPTZ(3),
 "cancelClaimedAt" TIMESTAMPTZ(3),
 "waybillClaimedAt" TIMESTAMPTZ(3),
 "barcodeClaimedAt" TIMESTAMPTZ(3),
 "providerId" VARCHAR(36),
 "trackingNumber" VARCHAR(24),
 "carrierStatus" VARCHAR(96),
 "carrierState" VARCHAR(16),
 "carrierStatusAt" TIMESTAMPTZ(3),
 "carrierCheckedAt" TIMESTAMPTZ(3),
 "workerAttemptedAt" TIMESTAMPTZ(3),
 "waybillId" VARCHAR(36),
 "barcodeId" VARCHAR(36),
 "reviewCode" VARCHAR(40),
 "dispatchedAt" TIMESTAMPTZ(3),
 "dispatchedById" TEXT REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE,
 "dispatchRequestKey" VARCHAR(36),
 CONSTRAINT "MarketCommercialCdekShipment_evidence_check" CHECK (
  "sellerReference" ~ '^USDL-[a-f0-9]{32}$' AND "merchantDigest" ~ '^[a-f0-9]{64}$' AND "bindingDigest" ~ '^[a-f0-9]{64}$'
  AND length("bindingCipher") BETWEEN 64 AND 160000
  AND ("trackingNumber" IS NULL OR "trackingNumber" ~ '^[0-9]{5,24}$')
  AND ("createClaimedAt" IS NULL OR "createClaimedAt">="createdAt")
  AND ("providerId" IS NULL OR "createClaimedAt" IS NOT NULL)
  AND ("workerAttemptedAt" IS NULL OR ("createClaimedAt" IS NOT NULL AND "workerAttemptedAt">="createClaimedAt"))
  AND ("carrierState" IS NULL OR "carrierState" IN ('REGISTERED','AT_PICKUP','IN_TRANSIT','DELIVERED','NOT_DELIVERED','REMOVED'))
  AND num_nonnulls("carrierState","carrierStatus","carrierStatusAt","carrierCheckedAt","trackingNumber") IN (0,5)
  AND ("carrierState" IS NULL OR ("providerId" IS NOT NULL AND "carrierStatusAt">="createClaimedAt"-INTERVAL '1 minute'
   AND "carrierCheckedAt">="carrierStatusAt"-INTERVAL '1 minute'))
  AND ("cancelClaimedAt" IS NULL OR ("providerId" IS NOT NULL AND "cancelClaimedAt">="createClaimedAt" AND "dispatchedAt" IS NULL))
  AND ("carrierState" IS DISTINCT FROM 'REMOVED' OR ("cancelClaimedAt" IS NOT NULL AND "carrierStatusAt">"cancelClaimedAt"))
  AND ("waybillClaimedAt" IS NULL OR ("providerId" IS NOT NULL AND "waybillClaimedAt">="createClaimedAt"))
  AND ("barcodeClaimedAt" IS NULL OR ("providerId" IS NOT NULL AND "barcodeClaimedAt">="createClaimedAt"))
  AND ("waybillId" IS NULL OR "waybillClaimedAt" IS NOT NULL) AND ("barcodeId" IS NULL OR "barcodeClaimedAt" IS NOT NULL)
  AND (("dispatchedAt" IS NULL AND "dispatchedById" IS NULL AND "dispatchRequestKey" IS NULL)
    OR ("dispatchedAt" IS NOT NULL AND "dispatchRequestKey" IS NOT NULL AND "providerId" IS NOT NULL
     AND "dispatchedAt">="createClaimedAt" AND "carrierState" IS NOT NULL AND "carrierState" IN ('IN_TRANSIT','AT_PICKUP','DELIVERED','NOT_DELIVERED')))
 )
);
CREATE UNIQUE INDEX "MarketCommercialCdekShipment_sellerReference_key" ON "MarketCommercialCdekShipment"("sellerReference");
CREATE UNIQUE INDEX "MarketCommercialCdekShipment_providerId_key" ON "MarketCommercialCdekShipment"("providerId");
CREATE UNIQUE INDEX "MarketCommercialCdekShipment_trackingNumber_key" ON "MarketCommercialCdekShipment"("trackingNumber");
CREATE UNIQUE INDEX "MarketCommercialCdekShipment_waybillId_key" ON "MarketCommercialCdekShipment"("waybillId");
CREATE UNIQUE INDEX "MarketCommercialCdekShipment_barcodeId_key" ON "MarketCommercialCdekShipment"("barcodeId");
CREATE INDEX "MarketCommercialCdekShipment_carrierCheckedAt_orderId_idx" ON "MarketCommercialCdekShipment"("carrierCheckedAt","orderId");

CREATE INDEX "MarketCommercialCdekShipment_workerAttemptedAt_orderId_idx" ON "MarketCommercialCdekShipment"("workerAttemptedAt","orderId");

CREATE TABLE "MarketCommercialCdekShipmentLine" (
 "orderId" TEXT NOT NULL REFERENCES "MarketCommercialCdekShipment"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "orderLineId" TEXT PRIMARY KEY REFERENCES "MarketCommercialOrderLine"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 999),
 "movementId" TEXT NOT NULL REFERENCES "MarketStockMovement"(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketCommercialCdekShipmentLine_movementId_key" ON "MarketCommercialCdekShipmentLine"("movementId");
CREATE INDEX "MarketCommercialCdekShipmentLine_orderId_idx" ON "MarketCommercialCdekShipmentLine"("orderId");

CREATE TABLE "MarketCommercialCdekReturn" (
 "refundId" TEXT PRIMARY KEY REFERENCES "MarketCommercialRefundIntent"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "orderId" TEXT NOT NULL REFERENCES "MarketCommercialCdekShipment"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "directProviderId" VARCHAR(36) NOT NULL,
 "bindingDigest" VARCHAR(64) NOT NULL,
 "reverseProviderId" VARCHAR(36) NOT NULL,
 "reverseTracking" VARCHAR(24) NOT NULL,
 kind VARCHAR(16) NOT NULL,
 "deliveredAt" TIMESTAMPTZ(3) NOT NULL,
 "checkedAt" TIMESTAMPTZ(3) NOT NULL,
 "receivedAt" TIMESTAMPTZ(3) NOT NULL,
 quantities JSONB NOT NULL,
 CONSTRAINT "MarketCommercialCdekReturn_binding_check" CHECK (
  "directProviderId" <> "reverseProviderId" AND "bindingDigest" ~ '^[0-9a-f]{64}$'
  AND "reverseTracking" ~ '^[0-9]{5,24}$' AND kind IN ('CUSTOMER_RETURN','REFUSAL_RETURN')
  AND "deliveredAt"<="checkedAt" AND "checkedAt"<="receivedAt"+INTERVAL '5 seconds'
  AND "receivedAt"<="checkedAt"+INTERVAL '2 minutes'
  AND jsonb_typeof(quantities)='array'
 )
);
CREATE UNIQUE INDEX "MarketCommercialCdekReturn_reverseProviderId_key" ON "MarketCommercialCdekReturn"("reverseProviderId");
CREATE UNIQUE INDEX "MarketCommercialCdekReturn_reverseTracking_key" ON "MarketCommercialCdekReturn"("reverseTracking");
CREATE INDEX "MarketCommercialCdekReturn_orderId_receivedAt_idx" ON "MarketCommercialCdekReturn"("orderId","receivedAt");

CREATE TABLE "MarketCommercialCdekReturnRequest" (
 "orderId" TEXT NOT NULL REFERENCES "MarketCommercialCdekShipment"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE,
 kind VARCHAR(16) NOT NULL,
 "actorUserId" TEXT REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE,
 "claimedAt" TIMESTAMPTZ(3) NOT NULL,
 "tariffCode" INTEGER,
 PRIMARY KEY ("orderId",kind),
 CONSTRAINT "MarketCommercialCdekReturnRequest_kind_check" CHECK (
  (kind='REFUSAL' AND "tariffCode" IS NULL) OR
  (kind='CLIENT_RETURN' AND "tariffCode" IS NOT NULL AND "tariffCode">0)
 )
);
