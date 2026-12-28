CREATE TABLE "MarketProviderSplitRefundIntent" (
 id TEXT PRIMARY KEY,"attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind TEXT NOT NULL DEFAULT 'PARTIAL_REFUND' CHECK(kind='PARTIAL_REFUND'),
 "returnId" TEXT NOT NULL UNIQUE REFERENCES "MarketSandboxReturn"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" TEXT NOT NULL,"operationKey" TEXT CHECK("operationKey" IS NULL),"shopId" TEXT NOT NULL,"paymentId" TEXT NOT NULL,
 "prepaymentReceiptId" TEXT NOT NULL,"settlementReceiptId" TEXT CHECK("settlementReceiptId" IS NULL),"settlementScope" JSONB NOT NULL,
 quote JSONB NOT NULL,"totalMinor" INTEGER NOT NULL CHECK("totalMinor">=100),"priorReturnedMinor" INTEGER NOT NULL CHECK("priorReturnedMinor">=0),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MarketProviderSplitRefundIntent_attemptId_idx" ON "MarketProviderSplitRefundIntent"("attemptId");
CREATE TABLE "MarketProviderSplitRefundHint" (
 "intentId" TEXT PRIMARY KEY REFERENCES "MarketProviderSplitRefundIntent"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "providerId" TEXT NOT NULL CHECK ("providerId" ~ '^[A-Za-z0-9_-]{1,128}$'),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION usd_market_split_refund_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_id TEXT; total INTEGER; prior_total BIGINT; scope JSONB; scopes INTEGER;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'split refund intent is immutable'; END IF;
 SELECT o.id,o."totalMinor" INTO order_id,total FROM "MarketProviderTestAttempt" a JOIN "MarketOrder" o ON o.id=a."orderId"
 WHERE a.id=NEW."attemptId" AND a."providerId"=NEW."paymentId" AND a."shopId"=NEW."shopId"
 AND a.state='SUCCEEDED' AND a."fiscalState"='REGISTERED' AND o.state='TEST_PAID' FOR UPDATE OF o;
 SELECT count(*), jsonb_agg(jsonb_build_object('operationKey',s."operationKey",'receiptId',s."receiptId",'paymentReceiptId',s."paymentReceiptId",'scopeDigest',s."scopeDigest") ORDER BY s."operationKey")
 INTO scopes,scope FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=NEW."attemptId" AND s."shopId"=NEW."shopId" AND s."paymentReceiptId"=NEW."prepaymentReceiptId";
 IF order_id IS NULL OR scopes<2 OR scope IS DISTINCT FROM NEW."settlementScope"
 OR scopes<>(SELECT count(*) FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=NEW."attemptId")
 OR EXISTS(SELECT 1 FROM "MarketStockMovement" m WHERE m."orderId"=order_id AND m.kind='ISSUE' AND NOT EXISTS(SELECT 1 FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=NEW."attemptId" AND s."operationKey"=m."operationKey"))
 OR EXISTS(SELECT 1 FROM "MarketProviderPostIssueIntent" i WHERE i."attemptId"=NEW."attemptId")
 OR EXISTS(SELECT 1 FROM "MarketProviderAdditionalRefundIntent" i WHERE i."attemptId"=NEW."attemptId")
 THEN RAISE EXCEPTION 'complete exact split settlement scope required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "MarketSandboxReturn" r WHERE r.id=NEW."returnId" AND r."orderId"=order_id
   AND r."providerIntakeAttemptId"=NEW."attemptId" AND r.state='QUARANTINED' AND r."creditMinor"=NEW."totalMinor")
 OR EXISTS(SELECT 1 FROM "MarketProviderReturnEvidence" e WHERE e."returnId"=NEW."returnId")
 OR EXISTS(SELECT 1 FROM "MarketProviderSplitRefundIntent" i WHERE i."attemptId"=NEW."attemptId" AND NOT EXISTS(SELECT 1 FROM "MarketProviderReturnEvidence" e WHERE e."returnId"=i."returnId"))
 THEN RAISE EXCEPTION 'unprocessed physical claim and verified prior claims required'; END IF;
 SELECT COALESCE(SUM(e."creditMinor"),0) INTO prior_total FROM "MarketProviderReturnEvidence" e JOIN "MarketSandboxReturn" r ON r.id=e."returnId" WHERE r."orderId"=order_id;
 IF prior_total<>NEW."priorReturnedMinor" OR total-prior_total-NEW."totalMinor"<100 THEN RAISE EXCEPTION 'strict partial remainder required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_split_refund_intent_guard BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderSplitRefundIntent"
FOR EACH ROW EXECUTE FUNCTION usd_market_split_refund_intent_guard();
CREATE TRIGGER market_split_refund_hint_guard BEFORE UPDATE OR DELETE ON "MarketProviderSplitRefundHint"
FOR EACH ROW EXECUTE FUNCTION usd_market_post_issue_hint_guard();
