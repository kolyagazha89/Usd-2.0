-- Existing immutable return rows remain byte-for-byte unchanged. No backfill or provider writes.
CREATE TABLE "MarketProviderSettlementEvidence" (
 "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "operationKey" TEXT NOT NULL, "scopeDigest" TEXT NOT NULL CHECK ("scopeDigest" ~ '^[0-9a-f]{64}$'), "shopId" TEXT NOT NULL, "receiptId" TEXT NOT NULL,
 "paymentReceiptId" TEXT NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("attemptId","operationKey"), CHECK ("receiptId"<>"paymentReceiptId")
);
CREATE UNIQUE INDEX "MarketProviderSettlementEvidence_shopId_receiptId_key" ON "MarketProviderSettlementEvidence" ("shopId","receiptId");
-- A provider receipt may certify one test payment and one role globally, not just
-- be unique within its source table. Preserve OLD single-issue proof ownership too.
CREATE TABLE "MarketProviderReceiptIdentity" (
 "shopId" TEXT NOT NULL,"receiptId" TEXT NOT NULL CHECK ("receiptId" ~ '^[A-Za-z0-9_-]{1,128}$'),
 "attemptId" TEXT NOT NULL REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK (kind IN ('PREPAYMENT','SETTLEMENT','REFUND')),
 "refundId" TEXT, CHECK ((kind='REFUND')=("refundId" IS NOT NULL)),
 PRIMARY KEY ("shopId","receiptId")
);
CREATE INDEX "MarketProviderReceiptIdentity_attemptId_idx" ON "MarketProviderReceiptIdentity" ("attemptId");
CREATE UNIQUE INDEX market_original_prepayment_once ON "MarketProviderReceiptIdentity" ("attemptId") WHERE kind='PREPAYMENT';
INSERT INTO "MarketProviderReceiptIdentity" ("shopId","receiptId","attemptId",kind,"refundId")
 SELECT DISTINCT e."shopId",v."receiptId",r."providerIntakeAttemptId",v.kind,v."refundId"
 FROM "MarketProviderReturnEvidence" e JOIN "MarketSandboxReturn" r ON r.id=e."returnId"
 CROSS JOIN LATERAL (VALUES (e."paymentReceiptId",'PREPAYMENT',NULL),(e."settlementReceiptId",'SETTLEMENT',NULL),(e."receiptId",'REFUND',e."refundId")) AS v("receiptId",kind,"refundId");
INSERT INTO "MarketProviderReceiptIdentity" ("shopId","receiptId","attemptId",kind,"refundId")
 SELECT r."shopId",r."receiptId",r."attemptId",'REFUND',r."providerId" FROM "MarketProviderTestRefund" r WHERE r."receiptId" IS NOT NULL AND r."providerId" IS NOT NULL;
-- If older proofs contradict each other, fail the migration, never choose an arbitrary owner.
CREATE FUNCTION usd_market_claim_receipt(shop_id TEXT,receipt_id TEXT,attempt_id TEXT,receipt_kind TEXT,refund_id TEXT DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "MarketProviderTestAttempt" a WHERE a.id=attempt_id AND a."shopId"=shop_id)
 THEN RAISE EXCEPTION 'test receipt shop/attempt mismatch'; END IF;
 INSERT INTO "MarketProviderReceiptIdentity" ("shopId","receiptId","attemptId",kind,"refundId")
 VALUES (shop_id,receipt_id,attempt_id,receipt_kind,refund_id) ON CONFLICT ("shopId","receiptId") DO NOTHING;
 IF NOT EXISTS (SELECT 1 FROM "MarketProviderReceiptIdentity" r WHERE r."shopId"=shop_id AND r."receiptId"=receipt_id
  AND r."attemptId"=attempt_id AND r.kind=receipt_kind AND r."refundId" IS NOT DISTINCT FROM refund_id)
 THEN RAISE EXCEPTION 'test receipt identity already bound' USING ERRCODE='23505'; END IF;
END $$;
CREATE FUNCTION usd_market_lock_receipt_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'test receipt identity is immutable'; END $$;
CREATE FUNCTION usd_market_receipt_identity_shop() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "MarketProviderTestAttempt" a WHERE a.id=NEW."attemptId" AND a."shopId"=NEW."shopId")
 THEN RAISE EXCEPTION 'test receipt shop/attempt mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_receipt_identity_shop BEFORE INSERT ON "MarketProviderReceiptIdentity"
FOR EACH ROW EXECUTE FUNCTION usd_market_receipt_identity_shop();
CREATE TRIGGER market_receipt_identity_lock BEFORE UPDATE OR DELETE ON "MarketProviderReceiptIdentity"
FOR EACH ROW EXECUTE FUNCTION usd_market_lock_receipt_identity();
-- Previously supported before-issue refunds participate whenever their receipt ID has been seen.
CREATE FUNCTION usd_market_claim_preissue_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."receiptId" IS NOT NULL AND NEW."providerId" IS NOT NULL THEN
  PERFORM usd_market_claim_receipt(NEW."shopId",NEW."receiptId",NEW."attemptId",'REFUND',NEW."providerId");
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER market_preissue_refund_receipt_owner BEFORE INSERT OR UPDATE OF "receiptId","providerId" ON "MarketProviderTestRefund"
FOR EACH ROW EXECUTE FUNCTION usd_market_claim_preissue_receipt();
CREATE TABLE "MarketProviderFiscalDocumentEvidence" (
 "shopId" TEXT NOT NULL,"storageNumber" TEXT NOT NULL CHECK ("storageNumber" ~ '^[A-Za-z0-9_-]{1,128}$'),"documentNumber" TEXT NOT NULL CHECK ("documentNumber" ~ '^[A-Za-z0-9_-]{1,128}$'),"receiptId" TEXT NOT NULL,
 PRIMARY KEY ("shopId","storageNumber","documentNumber"),
 FOREIGN KEY ("shopId","receiptId") REFERENCES "MarketProviderReceiptIdentity"("shopId","receiptId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "MarketProviderFiscalDocumentEvidence_shopId_receiptId_key" ON "MarketProviderFiscalDocumentEvidence" ("shopId","receiptId");
CREATE TRIGGER market_fiscal_document_evidence_lock BEFORE UPDATE OR DELETE ON "MarketProviderFiscalDocumentEvidence"
FOR EACH ROW EXECUTE FUNCTION usd_market_lock_receipt_identity();
CREATE FUNCTION usd_market_lock_settlement_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'market settlement evidence is immutable'; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM "MarketProviderTestAttempt" a JOIN "MarketStockMovement" m ON m."orderId"=a."orderId"
   WHERE a.id=NEW."attemptId" AND a."shopId"=NEW."shopId" AND m.kind='ISSUE'
   AND m."operationKey"=NEW."operationKey"
 ) THEN RAISE EXCEPTION 'matching provider issue operation required'; END IF;
 PERFORM usd_market_claim_receipt(NEW."shopId",NEW."paymentReceiptId",NEW."attemptId",'PREPAYMENT');
 PERFORM usd_market_claim_receipt(NEW."shopId",NEW."receiptId",NEW."attemptId",'SETTLEMENT');
 RETURN NEW;
END $$;
CREATE TRIGGER market_settlement_evidence_lock BEFORE INSERT OR UPDATE OR DELETE ON "MarketProviderSettlementEvidence"
FOR EACH ROW EXECUTE FUNCTION usd_market_lock_settlement_evidence();

-- Null denotes the whole split settlement ledger, not an arbitrary representative receipt.
ALTER TABLE "MarketProviderReturnEvidence" ALTER COLUMN "settlementReceiptId" DROP NOT NULL;
CREATE OR REPLACE FUNCTION usd_market_lock_return_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE attempt_id TEXT;
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'market return evidence is immutable'; END IF;
 SELECT a.id INTO attempt_id
 FROM "MarketSandboxReturn" r JOIN "MarketProviderTestAttempt" a ON a.id=r."providerIntakeAttemptId"
 WHERE r.id=NEW."returnId" AND r.state='QUARANTINED' AND r."orderId"=a."orderId" AND a."shopId"=NEW."shopId"
 AND r."creditMinor"=NEW."creditMinor" AND r.quantity=NEW.quantity;
 IF attempt_id IS NULL THEN RAISE EXCEPTION 'quarantined provider return required'; END IF;
 IF NEW."settlementReceiptId" IS NULL AND (
   (SELECT count(*) FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=attempt_id)<2
   OR EXISTS (SELECT 1 FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=attempt_id AND
    (s."shopId"<>NEW."shopId" OR s."paymentReceiptId"<>NEW."paymentReceiptId" OR s."receiptId"=NEW."receiptId"))
   OR EXISTS (SELECT 1 FROM "MarketStockMovement" m JOIN "MarketProviderTestAttempt" a ON a."orderId"=m."orderId"
     WHERE a.id=attempt_id AND m.kind='ISSUE' AND NOT EXISTS (
      SELECT 1 FROM "MarketProviderSettlementEvidence" s WHERE s."attemptId"=attempt_id AND s."operationKey"=m."operationKey"))
 ) THEN RAISE EXCEPTION 'complete split settlement evidence required'; END IF;
 IF NEW."receiptId"=NEW."paymentReceiptId" THEN RAISE EXCEPTION 'distinct refund receipt required'; END IF;
 PERFORM usd_market_claim_receipt(NEW."shopId",NEW."paymentReceiptId",attempt_id,'PREPAYMENT');
 IF NEW."settlementReceiptId" IS NOT NULL THEN
  PERFORM usd_market_claim_receipt(NEW."shopId",NEW."settlementReceiptId",attempt_id,'SETTLEMENT');
 END IF;
 PERFORM usd_market_claim_receipt(NEW."shopId",NEW."receiptId",attempt_id,'REFUND',NEW."refundId");
 RETURN NEW;
END $$;
