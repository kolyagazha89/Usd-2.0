-- Additive, empty synthetic intent/hint journal. No data backfill, payment, stock or settings update.
CREATE TABLE "MarketProviderPostIssueIntent" (
 id TEXT PRIMARY KEY, "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK (kind IN ('SETTLEMENT','PARTIAL_REFUND')),
 "returnId" TEXT UNIQUE REFERENCES "MarketSandboxReturn"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" TEXT NOT NULL,"operationKey" TEXT NOT NULL,"shopId" TEXT NOT NULL,"paymentId" TEXT NOT NULL,
 "prepaymentReceiptId" TEXT NOT NULL,"settlementReceiptId" TEXT,quote JSONB NOT NULL,
 "totalMinor" INTEGER NOT NULL CHECK ("totalMinor">0),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("attemptId",kind),
 CHECK ((kind='SETTLEMENT' AND "returnId" IS NULL AND "settlementReceiptId" IS NULL) OR
 (kind='PARTIAL_REFUND' AND "returnId" IS NOT NULL AND "settlementReceiptId" IS NOT NULL AND "settlementReceiptId"<>"prepaymentReceiptId"))
);
CREATE TABLE "MarketProviderPostIssueHint" (
 "intentId" TEXT PRIMARY KEY REFERENCES "MarketProviderPostIssueIntent"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "providerId" TEXT NOT NULL CHECK ("providerId" ~ '^[A-Za-z0-9_-]{1,128}$'),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION usd_market_post_issue_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'post-issue test intent is immutable'; END IF;
 IF NOT EXISTS (SELECT 1 FROM "MarketProviderTestAttempt" a JOIN "MarketOrder" o ON o.id=a."orderId"
  WHERE a.id=NEW."attemptId" AND a."providerId"=NEW."paymentId" AND a."shopId"=NEW."shopId"
  AND a.state='SUCCEEDED' AND a."fiscalState"='REGISTERED' AND o.state='TEST_PAID'
  AND EXISTS (SELECT 1 FROM "MarketStockMovement" m WHERE m."orderId"=o.id AND m.kind='ISSUE' AND m."operationKey"=NEW."operationKey"))
 THEN RAISE EXCEPTION 'verified issued test attempt required'; END IF;
 IF NEW.kind='PARTIAL_REFUND' AND NOT EXISTS (
  SELECT 1 FROM "MarketSandboxReturn" r JOIN "MarketOrder" o ON o.id=r."orderId" JOIN "MarketProviderTestAttempt" a ON a.id=NEW."attemptId" AND a."orderId"=r."orderId"
  WHERE r.id=NEW."returnId" AND r."providerIntakeAttemptId"=NEW."attemptId" AND r.state='QUARANTINED'
  AND r."creditMinor"=NEW."totalMinor" AND r."creditMinor"<o."totalMinor")
 THEN RAISE EXCEPTION 'quarantined strictly partial test return required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_post_issue_intent_guard BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderPostIssueIntent"
FOR EACH ROW EXECUTE FUNCTION usd_market_post_issue_intent_guard();
CREATE FUNCTION usd_market_post_issue_hint_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'post-issue provider hint is immutable'; END $$;
CREATE TRIGGER market_post_issue_hint_guard BEFORE UPDATE OR DELETE ON "MarketProviderPostIssueHint"
FOR EACH ROW EXECUTE FUNCTION usd_market_post_issue_hint_guard();
