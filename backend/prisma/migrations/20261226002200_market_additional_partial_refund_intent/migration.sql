-- Add-only subsequent partial refund permits. Keep the legacy first-per-payment lock.
CREATE TABLE "MarketProviderAdditionalRefundIntent" (
 id TEXT PRIMARY KEY, "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind TEXT NOT NULL DEFAULT 'PARTIAL_REFUND' CHECK(kind='PARTIAL_REFUND'),
 "returnId" TEXT NOT NULL UNIQUE REFERENCES "MarketSandboxReturn"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" TEXT NOT NULL,"operationKey" TEXT NOT NULL,"shopId" TEXT NOT NULL,"paymentId" TEXT NOT NULL,
 "prepaymentReceiptId" TEXT NOT NULL,"settlementReceiptId" TEXT NOT NULL CHECK("settlementReceiptId"<>"prepaymentReceiptId"),quote JSONB NOT NULL,
 "totalMinor" INTEGER NOT NULL CHECK("totalMinor">=100),"priorReturnedMinor" INTEGER NOT NULL CHECK("priorReturnedMinor">=100),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MarketProviderAdditionalRefundIntent_attemptId_idx" ON "MarketProviderAdditionalRefundIntent"("attemptId");
CREATE TABLE "MarketProviderAdditionalRefundHint" (
 "intentId" TEXT PRIMARY KEY REFERENCES "MarketProviderAdditionalRefundIntent"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "providerId" TEXT NOT NULL CHECK ("providerId" ~ '^[A-Za-z0-9_-]{1,128}$'),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION usd_market_additional_refund_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_id TEXT; total INTEGER; prior_total BIGINT;
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'additional refund intent is immutable'; END IF;
 -- Same order lock as the application. No subsequent operation while any older intent is uncertain.
 SELECT o.id,o."totalMinor" INTO order_id,total FROM "MarketProviderTestAttempt" a JOIN "MarketOrder" o ON o.id=a."orderId"
 WHERE a.id=NEW."attemptId" AND a."providerId"=NEW."paymentId" AND a."shopId"=NEW."shopId"
 AND a.state='SUCCEEDED' AND a."fiscalState"='REGISTERED' AND o.state='TEST_PAID' FOR UPDATE OF o;
 IF order_id IS NULL OR NOT EXISTS (SELECT 1 FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=NEW."attemptId"
  AND s."operationKey"=NEW."operationKey" AND s."shopId"=NEW."shopId" AND s."receiptId"=NEW."settlementReceiptId" AND s."paymentReceiptId"=NEW."prepaymentReceiptId")
 THEN RAISE EXCEPTION 'verified partial refund scope required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM "MarketSandboxReturn" r WHERE r.id=NEW."returnId" AND r."orderId"=order_id
  AND r."providerIntakeAttemptId"=NEW."attemptId" AND r.state='QUARANTINED' AND r."creditMinor"=NEW."totalMinor")
 OR EXISTS (SELECT 1 FROM "MarketProviderReturnEvidence" e WHERE e."returnId"=NEW."returnId")
 OR NOT EXISTS (SELECT 1 FROM "MarketProviderPostIssueIntent" i JOIN "MarketProviderReturnEvidence" e ON e."returnId"=i."returnId"
  WHERE i."attemptId"=NEW."attemptId" AND i.kind='PARTIAL_REFUND')
 OR EXISTS (SELECT 1 FROM "MarketProviderAdditionalRefundIntent" i WHERE i."attemptId"=NEW."attemptId" AND NOT EXISTS (SELECT 1 FROM "MarketProviderReturnEvidence" e WHERE e."returnId"=i."returnId"))
 THEN RAISE EXCEPTION 'earlier verified refunds and distinct open claim required'; END IF;
 SELECT COALESCE(SUM(e."creditMinor"),0) INTO prior_total FROM "MarketProviderReturnEvidence" e JOIN "MarketSandboxReturn" r ON r.id=e."returnId"
 WHERE r."orderId"=order_id;
 IF prior_total<>NEW."priorReturnedMinor" OR total-prior_total-NEW."totalMinor"<100 THEN RAISE EXCEPTION 'strict partial remainder required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_additional_refund_intent_guard BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderAdditionalRefundIntent"
FOR EACH ROW EXECUTE FUNCTION usd_market_additional_refund_intent_guard();
CREATE TRIGGER market_additional_refund_hint_guard BEFORE UPDATE OR DELETE ON "MarketProviderAdditionalRefundHint"
FOR EACH ROW EXECUTE FUNCTION usd_market_post_issue_hint_guard();
