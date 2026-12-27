-- Synthetic delivery quote evidence only. Existing checkout and customer rows are unchanged.
CREATE TABLE "MarketAcceptedDeliveryQuote" (
  "quoteId" TEXT PRIMARY KEY, "checkoutId" TEXT NOT NULL REFERENCES "MarketSandboxCheckout"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "checkoutVersion" INTEGER NOT NULL CHECK ("checkoutVersion">0),
  "orderId" TEXT NOT NULL, "carrier" VARCHAR(16) NOT NULL CHECK ("carrier"='CDEK'),
  "environment" VARCHAR(16) NOT NULL CHECK ("environment"='sandbox'),
  "binding" JSONB NOT NULL, "point" JSONB,
  "currency" VARCHAR(3) NOT NULL CHECK ("currency"='RUB'),
  "goodsMinor" INTEGER NOT NULL CHECK ("goodsMinor" BETWEEN 1 AND 100000000),
  "feeMinor" INTEGER NOT NULL CHECK ("feeMinor" BETWEEN 0 AND 100000),
  "totalMinor" INTEGER NOT NULL CHECK ("totalMinor"="goodsMinor"+"feeMinor"),
  "minWorkingDays" INTEGER NOT NULL CHECK ("minWorkingDays" BETWEEN 0 AND 365),
  "maxWorkingDays" INTEGER NOT NULL CHECK ("maxWorkingDays" BETWEEN "minWorkingDays" AND 365),
  "obtainedAt" TIMESTAMPTZ(3) NOT NULL, "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketAcceptedDeliveryQuote_lease" CHECK (
    "obtainedAt"<="acceptedAt" AND "acceptedAt"<"expiresAt" AND "expiresAt"<="obtainedAt"+interval '5 minutes'
  )
);
CREATE UNIQUE INDEX "MarketAcceptedDeliveryQuote_checkoutId_checkoutVersion_key" ON "MarketAcceptedDeliveryQuote" ("checkoutId","checkoutVersion");
CREATE INDEX "MarketAcceptedDeliveryQuote_orderId_idx" ON "MarketAcceptedDeliveryQuote" ("orderId");
CREATE FUNCTION usd_accepted_delivery_quote_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'immutable accepted CDEK quote';
END; $$;
CREATE TRIGGER market_accepted_delivery_quote_identity BEFORE UPDATE ON "MarketAcceptedDeliveryQuote" FOR EACH ROW EXECUTE FUNCTION usd_accepted_delivery_quote_immutable();
