-- Pre-checkout only; no backfill or legacy sandbox/order changes.
CREATE TABLE "MarketCommercialDeliveryDraft" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ownerId" TEXT,
  "warehouseId" TEXT NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL,
  "requestDigest" VARCHAR(64) NOT NULL,
  "sourceRevision" VARCHAR(64) NOT NULL,
  "basket" JSONB NOT NULL,
  "goodsMinor" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "generation" VARCHAR(36),
  "quoteId" VARCHAR(36),
  "quote" JSONB,
  "feeMinor" INTEGER,
  "quoteExpiresAt" TIMESTAMPTZ(3),
  "acceptedAt" TIMESTAMPTZ(3),
  "orderId" TEXT,
  CONSTRAINT "MarketCommercialDeliveryDraft_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MarketCommercialDeliveryDraft_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketCommercialDeliveryDraft_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketCommercialOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketCommercialDeliveryDraft_valid_check" CHECK ("goodsMinor" BETWEEN 1 AND 100000000 AND "expiresAt">"createdAt" AND jsonb_typeof("basket")='array' AND "requestDigest" ~ '^[0-9a-f]{64}$' AND "sourceRevision" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MarketCommercialDeliveryDraft_quote_check" CHECK (
    ("quoteId" IS NULL AND "quote" IS NULL AND "feeMinor" IS NULL AND "quoteExpiresAt" IS NULL AND "acceptedAt" IS NULL AND "orderId" IS NULL) OR
    ("quoteId" IS NOT NULL AND "quoteId"="generation" AND "generation" IS NOT NULL AND "quote" IS NOT NULL AND jsonb_typeof("quote")='object' AND "feeMinor" IS NOT NULL AND "feeMinor" BETWEEN 0 AND 100000000 AND "goodsMinor"::bigint+"feeMinor"<=100100000 AND "quoteExpiresAt" IS NOT NULL AND "quoteExpiresAt">"createdAt" AND "quoteExpiresAt"<="expiresAt" AND ("acceptedAt" IS NULL OR ("acceptedAt">="createdAt" AND "acceptedAt"<"quoteExpiresAt")) AND ("orderId" IS NULL OR "acceptedAt" IS NOT NULL)))
);
CREATE UNIQUE INDEX "MarketCommercialDeliveryDraft_ownerId_requestKey_key" ON "MarketCommercialDeliveryDraft"("ownerId","requestKey");
CREATE UNIQUE INDEX "MarketCommercialDeliveryDraft_quoteId_key" ON "MarketCommercialDeliveryDraft"("quoteId");
CREATE UNIQUE INDEX "MarketCommercialDeliveryDraft_orderId_key" ON "MarketCommercialDeliveryDraft"("orderId");
CREATE INDEX "MarketCommercialDeliveryDraft_ownerId_expiresAt_idx" ON "MarketCommercialDeliveryDraft"("ownerId","expiresAt");
CREATE INDEX "MarketCommercialDeliveryDraft_expiresAt_orderId_idx" ON "MarketCommercialDeliveryDraft"("expiresAt","orderId");
CREATE INDEX "MarketCommercialDeliveryDraft_warehouseId_idx" ON "MarketCommercialDeliveryDraft"("warehouseId");
-- Add immutable, accepted CDEK link and amount to the previously prepared commercial order table.
-- The old migration 20261226020000 is not altered. Existing pickup/event records stay unchanged.
ALTER TYPE "MarketCommercialReceivingMethod" ADD VALUE 'COURIER';
ALTER TABLE "MarketCommercialOrder"
 ADD COLUMN "deliveryQuoteId" VARCHAR(36),
 ADD COLUMN "deliveryQuoteExpiresAt" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "MarketCommercialOrder_deliveryQuoteId_key" ON "MarketCommercialOrder"("deliveryQuoteId");
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_deliveryQuoteId_fkey" FOREIGN KEY ("deliveryQuoteId") REFERENCES "MarketCommercialDeliveryDraft"("quoteId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "MarketCommercialOrder" DROP CONSTRAINT "MarketCommercialOrder_totals_check";
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_totals_check" CHECK
 ("currency"='RUB' AND "goodsMinor" BETWEEN 1 AND 100000000 AND "feeMinor" BETWEEN 0 AND 100100000
  AND "totalMinor"="goodsMinor"+"feeMinor" AND "totalMinor"<=100100000);
ALTER TABLE "MarketCommercialOrder" DROP CONSTRAINT "MarketCommercialOrder_receiving_check";
-- Use text comparison to avoid referencing an added enum value before the transaction commits.
ALTER TABLE "MarketCommercialOrder" ADD CONSTRAINT "MarketCommercialOrder_receiving_check" CHECK
 (
  (("receivingMethod"::text='EVENT' AND "stageId" IS NOT NULL OR "receivingMethod"::text='PICKUP' AND "stageId" IS NULL)
   AND "deliveryQuoteId" IS NULL AND "deliveryQuoteExpiresAt" IS NULL AND "feeMinor"=0)
  OR
  ("receivingMethod"::text='COURIER' AND "stageId" IS NULL AND "deliveryQuoteId" IS NOT NULL
   AND "deliveryQuoteExpiresAt" IS NOT NULL AND "deliveryQuoteExpiresAt">="expiresAt")
 );
ALTER TABLE "MarketCommercialPaymentIntent" DROP CONSTRAINT "MarketCommercialPaymentIntent_amount_check";
ALTER TABLE "MarketCommercialPaymentIntent" ADD CONSTRAINT "MarketCommercialPaymentIntent_amount_check" CHECK
 ("currency"='RUB' AND "amountMinor" BETWEEN 1 AND 100100000);

-- A quoted-but-not-accepted destination may be superseded. The accepted evidence and
-- source cannot be rewritten by later quote attempts, accidental ORM updates or another order.
CREATE FUNCTION usd_market_delivery_draft_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW."warehouseId" IS DISTINCT FROM OLD."warehouseId" OR
    NEW."requestKey" IS DISTINCT FROM OLD."requestKey" OR NEW."requestDigest" IS DISTINCT FROM OLD."requestDigest" OR
    NEW."sourceRevision" IS DISTINCT FROM OLD."sourceRevision" OR NEW.basket IS DISTINCT FROM OLD.basket OR
    NEW."goodsMinor" IS DISTINCT FROM OLD."goodsMinor" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR
    NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt" OR
    (NEW."ownerId" IS DISTINCT FROM OLD."ownerId" AND NEW."ownerId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Immutable commercial delivery draft source' USING ERRCODE='23514';
 END IF;
 IF OLD."acceptedAt" IS NOT NULL AND (
    NEW.generation IS DISTINCT FROM OLD.generation OR NEW."quoteId" IS DISTINCT FROM OLD."quoteId" OR
    NEW.quote IS DISTINCT FROM OLD.quote OR NEW."feeMinor" IS DISTINCT FROM OLD."feeMinor" OR
    NEW."quoteExpiresAt" IS DISTINCT FROM OLD."quoteExpiresAt" OR NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt") THEN
    RAISE EXCEPTION 'Immutable accepted commercial delivery evidence' USING ERRCODE='23514';
 END IF;
 IF OLD."orderId" IS NOT NULL AND NEW."orderId" IS DISTINCT FROM OLD."orderId" THEN
    RAISE EXCEPTION 'Commercial delivery draft already consumed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "MarketCommercialDeliveryDraft_immutable" BEFORE UPDATE ON "MarketCommercialDeliveryDraft"
 FOR EACH ROW EXECUTE FUNCTION usd_market_delivery_draft_immutable();
