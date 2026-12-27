-- A reservation is an ownership interlock, NOT a registered fiscal document.
-- Both old evidence ingress and new hint ingress contend on this same unique DB row.
CREATE TABLE "MarketProviderReceiptScopeClaim" (
 "shopId" TEXT NOT NULL,"receiptId" TEXT NOT NULL CHECK("receiptId" ~ '^[A-Za-z0-9_-]{1,128}$'),
 "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('PREPAYMENT','SETTLEMENT','REFUND')),"operationKey" TEXT,
 CHECK("operationKey" IS NULL OR kind='SETTLEMENT'),PRIMARY KEY("shopId","receiptId")
);
CREATE INDEX "MarketProviderReceiptScopeClaim_attemptId_idx" ON "MarketProviderReceiptScopeClaim"("attemptId");
CREATE FUNCTION usd_market_scope_claim_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'test receipt scope is immutable'; END IF;
 IF (NEW."shopId",NEW."receiptId",NEW."attemptId",NEW.kind) IS DISTINCT FROM (OLD."shopId",OLD."receiptId",OLD."attemptId",OLD.kind)
 OR OLD."operationKey" IS NOT NULL AND NEW."operationKey" IS DISTINCT FROM OLD."operationKey"
 THEN RAISE EXCEPTION 'test receipt scope is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_scope_claim_immutable BEFORE UPDATE OR DELETE ON "MarketProviderReceiptScopeClaim"
FOR EACH ROW EXECUTE FUNCTION usd_market_scope_claim_immutable();
CREATE FUNCTION usd_market_reserve_receipt_scope(shop_id TEXT,receipt_id TEXT,attempt_id TEXT,receipt_kind TEXT,operation_key TEXT DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "MarketProviderTestAttempt" a WHERE a.id=attempt_id AND a."shopId"=shop_id) THEN RAISE EXCEPTION 'test receipt scope shop mismatch'; END IF;
 INSERT INTO "MarketProviderReceiptScopeClaim"("shopId","receiptId","attemptId",kind,"operationKey")
 VALUES(shop_id,receipt_id,attempt_id,receipt_kind,operation_key)
 ON CONFLICT("shopId","receiptId") DO UPDATE SET "operationKey"=COALESCE("MarketProviderReceiptScopeClaim"."operationKey",EXCLUDED."operationKey")
 WHERE "MarketProviderReceiptScopeClaim"."attemptId"=EXCLUDED."attemptId" AND "MarketProviderReceiptScopeClaim".kind=EXCLUDED.kind
 AND ("MarketProviderReceiptScopeClaim"."operationKey" IS NULL OR EXCLUDED."operationKey" IS NULL OR "MarketProviderReceiptScopeClaim"."operationKey"=EXCLUDED."operationKey");
 IF NOT FOUND THEN RAISE EXCEPTION 'test receipt scope already bound' USING ERRCODE='23505'; END IF;
END $$;
-- Historical evidence and existing hints retain their original scope; a contradiction aborts upgrade.
INSERT INTO "MarketProviderReceiptScopeClaim"("shopId","receiptId","attemptId",kind,"operationKey")
 SELECT r."shopId",r."receiptId",r."attemptId",r.kind,s."operationKey" FROM "MarketProviderReceiptIdentity" r
 LEFT JOIN "MarketProviderSettlementEvidence" s ON s."shopId"=r."shopId" AND s."receiptId"=r."receiptId";
DO $$ DECLARE h record; BEGIN
 FOR h IN
 SELECT i."shopId",s."providerId",i."attemptId",i."operationKey" FROM "MarketProviderSplitSettlementHint" s JOIN "MarketProviderSplitSettlementIntent" i ON i.id=s."intentId"
 UNION ALL SELECT i."shopId",s."providerId",i."attemptId",i."operationKey" FROM "MarketProviderPostIssueHint" s JOIN "MarketProviderPostIssueIntent" i ON i.id=s."intentId" WHERE i.kind='SETTLEMENT'
 LOOP
  PERFORM usd_market_reserve_receipt_scope(h."shopId",h."providerId",h."attemptId",'SETTLEMENT',h."operationKey");
 END LOOP;
END $$;
CREATE FUNCTION usd_market_scope_from_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM usd_market_reserve_receipt_scope(NEW."shopId",NEW."receiptId",NEW."attemptId",NEW.kind);
 RETURN NEW;
END $$;
CREATE TRIGGER market_scope_from_identity BEFORE INSERT ON "MarketProviderReceiptIdentity" FOR EACH ROW EXECUTE FUNCTION usd_market_scope_from_identity();
CREATE FUNCTION usd_market_scope_from_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM usd_market_reserve_receipt_scope(NEW."shopId",NEW."receiptId",NEW."attemptId",'SETTLEMENT',NEW."operationKey");
 RETURN NEW;
END $$;
CREATE TRIGGER market_scope_from_settlement BEFORE INSERT ON "MarketProviderSettlementEvidence" FOR EACH ROW EXECUTE FUNCTION usd_market_scope_from_settlement();
CREATE FUNCTION usd_market_scope_from_split_hint() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
 SELECT "shopId","attemptId","operationKey" INTO i FROM "MarketProviderSplitSettlementIntent" WHERE id=NEW."intentId";
 IF NOT FOUND THEN RAISE EXCEPTION 'split receipt intent missing'; END IF;
 PERFORM usd_market_reserve_receipt_scope(i."shopId",NEW."providerId",i."attemptId",'SETTLEMENT',i."operationKey");
 RETURN NEW;
END $$;
CREATE TRIGGER market_scope_from_split_hint BEFORE INSERT ON "MarketProviderSplitSettlementHint" FOR EACH ROW EXECUTE FUNCTION usd_market_scope_from_split_hint();

-- A legacy single settlement hint is also a receipt ID; legacy partial-refund hints
-- are refund IDs, NOT receipt IDs, and must never reserve the receipt namespace.
CREATE FUNCTION usd_market_scope_from_single_hint() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
 SELECT "shopId","attemptId","operationKey",kind INTO i FROM "MarketProviderPostIssueIntent" WHERE id=NEW."intentId";
 IF NOT FOUND THEN RAISE EXCEPTION 'test receipt intent missing'; END IF;
 IF i.kind='SETTLEMENT' THEN PERFORM usd_market_reserve_receipt_scope(i."shopId",NEW."providerId",i."attemptId",'SETTLEMENT',i."operationKey"); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_scope_from_single_hint BEFORE INSERT ON "MarketProviderPostIssueHint" FOR EACH ROW EXECUTE FUNCTION usd_market_scope_from_single_hint();
