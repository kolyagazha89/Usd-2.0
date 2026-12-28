-- Empty synthetic-only dispatch ledger. Existing Market orders and stock remain unchanged.
CREATE TABLE "MarketCdekSandboxShipment" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL REFERENCES "MarketOrder"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "acceptedQuoteId" TEXT NOT NULL REFERENCES "MarketAcceptedDeliveryQuote"("quoteId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "paymentAttemptId" TEXT NOT NULL, "sellerReference" VARCHAR(60) NOT NULL, "requestedBy" TEXT NOT NULL,
 "requestBody" JSONB NOT NULL, "state" VARCHAR(24) NOT NULL CHECK ("state" IN ('SUBMITTED','UNKNOWN','ACKNOWLEDGED','TRACKING','REVIEW')),
 "providerId" TEXT, "trackingNumber" TEXT, "carrierState" VARCHAR(24), "carrierStatus" VARCHAR(96),
 "observedAt" TIMESTAMPTZ(3), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_orderId_key" ON "MarketCdekSandboxShipment" ("orderId");
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_acceptedQuoteId_key" ON "MarketCdekSandboxShipment" ("acceptedQuoteId");
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_paymentAttemptId_key" ON "MarketCdekSandboxShipment" ("paymentAttemptId");
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_sellerReference_key" ON "MarketCdekSandboxShipment" ("sellerReference");
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_providerId_key" ON "MarketCdekSandboxShipment" ("providerId");
CREATE UNIQUE INDEX "MarketCdekSandboxShipment_trackingNumber_key" ON "MarketCdekSandboxShipment" ("trackingNumber");
CREATE FUNCTION usd_cdek_intent_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.id,NEW."orderId",NEW."acceptedQuoteId",NEW."paymentAttemptId",NEW."sellerReference",NEW."requestedBy",NEW."requestBody",NEW."createdAt")
   IS DISTINCT FROM (OLD.id,OLD."orderId",OLD."acceptedQuoteId",OLD."paymentAttemptId",OLD."sellerReference",OLD."requestedBy",OLD."requestBody",OLD."createdAt")
   OR (OLD."providerId" IS NOT NULL AND NEW."providerId" IS DISTINCT FROM OLD."providerId")
   OR (OLD."trackingNumber" IS NOT NULL AND NEW."trackingNumber" IS DISTINCT FROM OLD."trackingNumber")
 THEN RAISE EXCEPTION 'immutable CDEK shipment intent'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER market_cdek_shipment_identity BEFORE UPDATE ON "MarketCdekSandboxShipment" FOR EACH ROW EXECUTE FUNCTION usd_cdek_intent_immutable();
