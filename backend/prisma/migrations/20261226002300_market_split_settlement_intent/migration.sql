CREATE TABLE "MarketProviderSplitSettlementIntent" (
 id TEXT PRIMARY KEY, "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "operationKey" TEXT NOT NULL,"actorId" TEXT NOT NULL,"shopId" TEXT NOT NULL,"paymentId" TEXT NOT NULL,
 "prepaymentReceiptId" TEXT NOT NULL,quote JSONB NOT NULL,"scopeDigest" TEXT NOT NULL CHECK("scopeDigest" ~ '^[0-9a-f]{64}$'),
 "totalMinor" INTEGER NOT NULL CHECK("totalMinor">=100),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE("attemptId","operationKey")
);
CREATE TABLE "MarketProviderSplitSettlementHint" (
 "intentId" TEXT PRIMARY KEY REFERENCES "MarketProviderSplitSettlementIntent"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "providerId" TEXT NOT NULL CHECK ("providerId" ~ '^[A-Za-z0-9_-]{1,128}$'),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION usd_market_split_settlement_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_id TEXT; total INTEGER; operation_total BIGINT;
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'split settlement intent is immutable'; END IF;
 SELECT o.id,o."totalMinor" INTO order_id,total FROM "MarketProviderTestAttempt" a JOIN "MarketOrder" o ON o.id=a."orderId"
  WHERE a.id=NEW."attemptId" AND a."providerId"=NEW."paymentId" AND a."shopId"=NEW."shopId"
  AND a.state='SUCCEEDED' AND a."fiscalState"='REGISTERED' AND o.state='TEST_PAID' FOR UPDATE OF o;
 IF order_id IS NULL OR NEW."totalMinor">=total OR EXISTS(SELECT 1 FROM "MarketProviderPostIssueIntent" i WHERE i."attemptId"=NEW."attemptId")
  OR EXISTS(SELECT 1 FROM "MarketProviderReturnEvidence" e JOIN "MarketSandboxReturn" r ON r.id=e."returnId" WHERE r."orderId"=order_id)
  OR (SELECT COUNT(DISTINCT "operationKey") FROM "MarketStockMovement" m WHERE m."orderId"=order_id AND m.kind='ISSUE')<2
  OR EXISTS(SELECT 1 FROM "MarketProviderSettlementEvidence" e WHERE e."attemptId"=NEW."attemptId" AND e."operationKey"=NEW."operationKey")
  OR EXISTS(SELECT 1 FROM "MarketProviderSplitSettlementIntent" i WHERE i."attemptId"=NEW."attemptId" AND NOT EXISTS(SELECT 1 FROM "MarketProviderSettlementEvidence" e WHERE e."attemptId"=i."attemptId" AND e."operationKey"=i."operationKey"))
 THEN RAISE EXCEPTION 'unambiguous unprocessed split settlement required'; END IF;
 SELECT COALESCE(SUM(-m."onHandDelta"::bigint*l."priceMinor"),0) INTO operation_total FROM "MarketStockMovement" m JOIN "MarketOrderLine" l ON l."orderId"=m."orderId" AND l."inventoryId"=m."inventoryId"
  WHERE m."orderId"=order_id AND m.kind='ISSUE' AND m."operationKey"=NEW."operationKey";
 IF operation_total<>NEW."totalMinor" THEN RAISE EXCEPTION 'settlement quantity/amount mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_split_settlement_intent_guard BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderSplitSettlementIntent"
FOR EACH ROW EXECUTE FUNCTION usd_market_split_settlement_intent_guard();
CREATE TRIGGER market_split_settlement_hint_guard BEFORE UPDATE OR DELETE ON "MarketProviderSplitSettlementHint"
FOR EACH ROW EXECUTE FUNCTION usd_market_post_issue_hint_guard();
