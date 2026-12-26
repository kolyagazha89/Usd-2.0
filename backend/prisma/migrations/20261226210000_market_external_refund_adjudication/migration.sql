BEGIN;
CREATE TABLE "MarketCommercialExternalRefundProof" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL UNIQUE,
  "actorId" TEXT NOT NULL,
  "bindingDigest" VARCHAR(64) NOT NULL,
  "classificationDigest" VARCHAR(64) NOT NULL,
  "observationRef" VARCHAR(128) NOT NULL,
  "ledgerRef" VARCHAR(128) NOT NULL,
  "policyVersion" VARCHAR(128) NOT NULL,
  "providerRefundId" VARCHAR(128) NOT NULL UNIQUE,
  "receiptId" TEXT NOT NULL UNIQUE REFERENCES "MarketCommercialFiscalReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "providerReceiptId" VARCHAR(128) NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "providerCreatedAt" TIMESTAMPTZ(3) NOT NULL,
  "registeredAt" TIMESTAMPTZ(3) NOT NULL,
  "observedAt" TIMESTAMPTZ(3) NOT NULL,
  "confirmedAt" TIMESTAMPTZ(3) NOT NULL,
  "fiscalStorageNumber" VARCHAR(32) NOT NULL,
  "fiscalDocumentNumber" VARCHAR(32) NOT NULL,
  "fiscalAttribute" VARCHAR(32) NOT NULL,
  "reportedTaxSystemCode" INTEGER NOT NULL,
  "evidenceDigest" VARCHAR(64) NOT NULL,
  CONSTRAINT "MarketCommercialExternalRefundProof_fields_check" CHECK (
    "bindingDigest" ~ '^[0-9a-f]{64}$' AND "classificationDigest" ~ '^[0-9a-f]{64}$' AND "evidenceDigest" ~ '^[0-9a-f]{64}$'
    AND "requestKey" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND "observationRef" ~ '^[A-Za-z0-9_-]{1,128}$' AND "ledgerRef" ~ '^[A-Za-z0-9_-]{1,128}$' AND "ledgerRef"<>"observationRef"
    AND "policyVersion" ~ '^[A-Za-z0-9_-]{1,128}$' AND "actorId" ~ '^[A-Za-z0-9_-]{1,128}$'
    AND "providerRefundId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "providerReceiptId" ~ '^[A-Za-z0-9_-]{1,128}$'
    AND "providerRefundId"<>"providerReceiptId" AND "amountMinor" BETWEEN 1 AND 100100000
    AND "registeredAt">="providerCreatedAt" AND "registeredAt"<="observedAt"+INTERVAL '5 seconds'
    AND "confirmedAt">="observedAt"-INTERVAL '5 seconds' AND "confirmedAt"<="observedAt"+INTERVAL '60 seconds'
    AND "fiscalStorageNumber" ~ '^(0|[1-9][0-9]{0,31})$' AND "fiscalDocumentNumber" ~ '^(0|[1-9][0-9]{0,19})$'
    AND "fiscalAttribute" ~ '^[0-9]{1,20}$' AND "reportedTaxSystemCode" BETWEEN 1 AND 6
  )
);
ALTER TABLE "MarketCommercialRefundIntent" ADD COLUMN "externalAdjudicationId" TEXT;
CREATE UNIQUE INDEX "MarketCommercialRefundIntent_externalAdjudicationId_key" ON "MarketCommercialRefundIntent"("externalAdjudicationId");
ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_externalAdjudicationId_fkey" FOREIGN KEY ("externalAdjudicationId") REFERENCES "MarketCommercialExternalRefundProof"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MarketCommercialRefundIntent" DROP CONSTRAINT "MarketCommercialRefundIntent_evidence_check";
ALTER TABLE "MarketCommercialRefundIntent" ADD CONSTRAINT "MarketCommercialRefundIntent_evidence_check" CHECK
 (("externalAdjudicationId" IS NULL AND
 ("kind" IN ('PRE_ISSUE_FULL','POST_ISSUE_RETURN') AND "sequence">0 AND "amountMinor" BETWEEN 1 AND 100100000
 AND "state" IN ('PREPARED','CLAIMED','AWAITING','NOT_SENT','REVIEW','REGISTERED','EXTERNAL_FISCAL_RECONCILIATION')
 AND ("kind"<>'PRE_ISSUE_FULL' OR ("sequence"=1 AND NOT "refundDelivery" AND "settlementReceiptId" IS NULL AND "state"<>'EXTERNAL_FISCAL_RECONCILIATION'))
 AND (("state" IN ('PREPARED','EXTERNAL_FISCAL_RECONCILIATION') AND "claimedAt" IS NULL AND "dispatchUntil" IS NULL AND "fiscalDigest" IS NULL
      AND "prepaymentReceiptId" IS NULL AND "capturedAt" IS NULL AND "providerRefundId" IS NULL)
 OR ("state" NOT IN ('PREPARED','EXTERNAL_FISCAL_RECONCILIATION') AND "claimedAt" IS NOT NULL AND "dispatchUntil" IS NOT NULL AND "claimedAt">="createdAt" AND "dispatchUntil">"claimedAt"
     AND "dispatchUntil"<="claimedAt"+INTERVAL '1 hour' AND "fiscalDigest" IS NOT NULL AND "prepaymentReceiptId" IS NOT NULL
     AND "capturedAt" IS NOT NULL AND "capturedAt"<="claimedAt"+INTERVAL '5 seconds'
     AND ("kind"='PRE_ISSUE_FULL' OR "settlementReceiptId" IS NOT NULL)))
 AND (("state"='REGISTERED')=("refundReceiptId" IS NOT NULL))
 AND ("refundReceiptId" IS NULL OR ("providerRefundId" IS NOT NULL AND "registeredProof" IS NOT NULL AND jsonb_typeof("registeredProof")='object' AND "observedAt" IS NOT NULL))
 AND ("state"='REGISTERED' OR "registeredProof" IS NULL)))
 OR ("externalAdjudicationId" IS NOT NULL AND "externalAdjudicationId"="id" AND "kind"='POST_ISSUE_RETURN'
    AND "sequence"=1 AND NOT "refundDelivery" AND "amountMinor" BETWEEN 1 AND 100100000 AND "state"='REGISTERED'
    AND "claimedAt" IS NULL AND "dispatchUntil" IS NULL AND "fiscalDigest" IS NULL AND "capturedAt" IS NULL
    AND "prepaymentReceiptId" IS NULL AND "settlementReceiptId" IS NULL AND "registeredProof" IS NULL AND "reviewCode" IS NULL
    AND "providerRefundId" IS NOT NULL AND "refundReceiptId" IS NOT NULL AND "observedAt" IS NOT NULL AND "observedAt">="createdAt"));
-- Immutable post-adjudication ledger. The existing physical return lines remain writable for explicit disposition.
CREATE FUNCTION usd_market_external_refund_proof_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 RAISE EXCEPTION 'External refund proof is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "MarketCommercialExternalRefundProof_immutable" BEFORE UPDATE OR DELETE ON "MarketCommercialExternalRefundProof"
 FOR EACH ROW EXECUTE FUNCTION usd_market_external_refund_proof_immutable();
CREATE FUNCTION usd_market_external_refund_projection_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
 IF OLD."externalAdjudicationId" IS NOT NULL THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'External refund projection is immutable' USING ERRCODE='23514'; END IF;
  -- The original intake operator may be anonymized by the existing user FK only.
  IF (to_jsonb(OLD)-'operatorId') IS DISTINCT FROM (to_jsonb(NEW)-'operatorId') OR
     (OLD."operatorId" IS DISTINCT FROM NEW."operatorId" AND NOT (OLD."operatorId" IS NOT NULL AND NEW."operatorId" IS NULL)) THEN
   RAISE EXCEPTION 'External refund projection is immutable' USING ERRCODE='23514';
  END IF;
 END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW."externalAdjudicationId" IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public."MarketCommercialExternalRefundProof" p
   JOIN public."MarketCommercialFiscalReceipt" f ON f.id=p."receiptId"
   WHERE p.id=NEW.id AND p."orderId"=NEW."orderId" AND p."providerRefundId"=NEW."providerRefundId"
   AND p."receiptId"=NEW."refundReceiptId" AND p."amountMinor"=NEW."amountMinor" AND p."confirmedAt"=NEW."observedAt"
   AND f."orderId"=p."orderId" AND f.kind='REFUND' AND f."providerReceiptId"=p."providerReceiptId" AND f."amountMinor"=p."amountMinor"
   AND f."registeredAt"=p."registeredAt" AND f."fiscalStorageNumber"=p."fiscalStorageNumber"
   AND f."fiscalDocumentNumber"=p."fiscalDocumentNumber" AND f."fiscalAttribute"=p."fiscalAttribute"
   AND f."reportedTaxSystemCode"=p."reportedTaxSystemCode"
 ) THEN RAISE EXCEPTION 'External refund projection does not match proof' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "MarketCommercialRefundIntent_external_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "MarketCommercialRefundIntent"
 FOR EACH ROW EXECUTE FUNCTION usd_market_external_refund_projection_immutable();
-- A proof may not survive independently of its registered projection and terminal order.
CREATE FUNCTION usd_market_external_refund_bound() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public."MarketCommercialRefundIntent" r JOIN public."MarketCommercialOrder" o ON o.id=r."orderId"
  WHERE r.id=NEW.id AND r."externalAdjudicationId"=NEW.id AND r.state='REGISTERED' AND o.state::text='REFUNDED' AND o."closedAt"=NEW."confirmedAt")
 THEN RAISE EXCEPTION 'External refund proof was not committed with terminal projection' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER "MarketCommercialExternalRefundProof_bound" AFTER INSERT ON "MarketCommercialExternalRefundProof"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_market_external_refund_bound();
CREATE FUNCTION usd_market_external_refund_receipt_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public."MarketCommercialExternalRefundProof" p WHERE p."receiptId"=OLD.id)
 THEN RAISE EXCEPTION 'External refund receipt is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "MarketCommercialFiscalReceipt_external_immutable" BEFORE UPDATE OR DELETE ON "MarketCommercialFiscalReceipt"
 FOR EACH ROW EXECUTE FUNCTION usd_market_external_refund_receipt_immutable();
COMMIT;
