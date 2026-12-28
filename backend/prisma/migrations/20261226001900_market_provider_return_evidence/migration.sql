-- Additive: old station readers can continue to serve their existing queues.
CREATE TABLE "MarketProviderReturnEvidence" (
 "returnId" TEXT PRIMARY KEY REFERENCES "MarketSandboxReturn"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "shopId" TEXT NOT NULL, "refundId" TEXT NOT NULL, "receiptId" TEXT NOT NULL,
 "paymentReceiptId" TEXT NOT NULL, "settlementReceiptId" TEXT NOT NULL,
 "creditMinor" INTEGER NOT NULL CHECK ("creditMinor">0), "quantity" INTEGER NOT NULL CHECK ("quantity">0),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ("paymentReceiptId"<>"settlementReceiptId" AND "receiptId" NOT IN ("paymentReceiptId","settlementReceiptId"))
);
CREATE UNIQUE INDEX "MarketProviderReturnEvidence_shopId_refundId_key" ON "MarketProviderReturnEvidence" ("shopId","refundId");
CREATE UNIQUE INDEX "MarketProviderReturnEvidence_shopId_receiptId_key" ON "MarketProviderReturnEvidence" ("shopId","receiptId");
CREATE FUNCTION usd_market_lock_return_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'market return evidence is immutable'; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM "MarketSandboxReturn" r JOIN "MarketProviderTestAttempt" a ON a.id=r."providerIntakeAttemptId"
   WHERE r.id=NEW."returnId" AND r.state='QUARANTINED' AND r."orderId"=a."orderId" AND a."shopId"=NEW."shopId"
   AND r."creditMinor"=NEW."creditMinor" AND r.quantity=NEW.quantity
 ) THEN RAISE EXCEPTION 'quarantined provider return required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_return_evidence_lock BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderReturnEvidence"
FOR EACH ROW EXECUTE FUNCTION usd_market_lock_return_evidence();
