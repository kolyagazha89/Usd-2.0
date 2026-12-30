-- Additive durable HOLD ledger only. No ACTIVE value, no Role/grant/mode/session mutation.
CREATE TYPE "RegionalStaffActivationHoldKind" AS ENUM ('PREPARED_HOLD','CANCELLED_HOLD');
CREATE TABLE "RegionalStaffActivationHold" (
  "operationId" UUID NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "generation" INTEGER NOT NULL,
  "kind" "RegionalStaffActivationHoldKind" NOT NULL,
  "previousOperationId" UUID,
  "previousReceiptDigest" CHAR(64),
  "role" "RegionalStaffDraftRole" NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "seriesCode" VARCHAR(32) NOT NULL,
  "stageId" TEXT,
  "draftRevision" UUID NOT NULL,
  "policyDigest" CHAR(64) NOT NULL,
  "requestDigest" CHAR(64) NOT NULL,
  "sessionObservationDigest" CHAR(64) NOT NULL,
  "observedSessionCount" INTEGER NOT NULL,
  "observedFamilyCount" INTEGER NOT NULL,
  "receiptDigest" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RegionalStaffActivationHold_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffActivationHold_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffActivationHold_scope_check" CHECK ("role"='JUDGE' OR "stageId" IS NULL),
  CONSTRAINT "RegionalStaffActivationHold_series_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode"<>'INT' AND ("seriesCode"='RU')=("countryCode"='RU')),
  CONSTRAINT "RegionalStaffActivationHold_generation_check" CHECK (("generation"=1 AND "kind"='PREPARED_HOLD' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR ("generation">1 AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId")),
  CONSTRAINT "RegionalStaffActivationHold_digest_check" CHECK ("policyDigest" ~ '^[a-f0-9]{64}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "sessionObservationDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
  CONSTRAINT "RegionalStaffActivationHold_count_check" CHECK ("observedSessionCount">=0 AND "observedFamilyCount">=0 AND "observedFamilyCount"<="observedSessionCount"),
  CONSTRAINT "RegionalStaffActivationHold_actor_target_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId")
);
CREATE UNIQUE INDEX "RegionalStaffActivationHold_userId_generation_key" ON "RegionalStaffActivationHold"("userId","generation");
CREATE INDEX "RegionalStaffActivationHold_actorId_idx" ON "RegionalStaffActivationHold"("actorId");
-- Immutable within normal application writes; allow FK actor erasure ONLY,
-- and cascade target erasure. A database owner can always disable triggers.
CREATE FUNCTION usd_regional_staff_hold_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'regional staff hold ledger cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.regional_staff_hold_erase_user',true)=OLD."actorId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.regional_staff_hold_erase_user',true)=OLD."userId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'regional staff hold ledger is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "RegionalStaffActivationHold_immutable" BEFORE UPDATE OR DELETE ON "RegionalStaffActivationHold" FOR EACH ROW EXECUTE FUNCTION usd_regional_staff_hold_immutable();
CREATE TRIGGER "RegionalStaffActivationHold_no_truncate" BEFORE TRUNCATE ON "RegionalStaffActivationHold" FOR EACH STATEMENT EXECUTE FUNCTION usd_regional_staff_hold_immutable();
-- Enforce the chronological CAS at the database boundary as well. History may
-- be removed only by target-account erasure; no caller can skip generations.
CREATE FUNCTION usd_regional_staff_hold_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous "RegionalStaffActivationHold"%ROWTYPE;
BEGIN
 IF NEW."actorId" IS NULL THEN RAISE EXCEPTION 'regional staff hold requires actor' USING ERRCODE='23514'; END IF;
 PERFORM id FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO previous FROM "RegionalStaffActivationHold" WHERE "userId"=NEW."userId" ORDER BY "generation" DESC LIMIT 1;
 IF NOT FOUND THEN
  IF NEW."generation"<>1 OR NEW."kind"<>'PREPARED_HOLD' THEN RAISE EXCEPTION 'invalid initial regional hold' USING ERRCODE='23514'; END IF;
 ELSIF NEW."generation"<>previous."generation"+1 OR NEW."previousOperationId" IS DISTINCT FROM previous."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM previous."receiptDigest" OR NEW."kind"=previous."kind" OR NEW."createdAt"<previous."createdAt" OR
    (NEW."kind"='CANCELLED_HOLD' AND (NEW."role",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision",NEW."policyDigest",NEW."sessionObservationDigest",NEW."observedSessionCount",NEW."observedFamilyCount") IS DISTINCT FROM (previous."role",previous."countryCode",previous."seriesCode",previous."stageId",previous."draftRevision",previous."policyDigest",previous."sessionObservationDigest",previous."observedSessionCount",previous."observedFamilyCount")) THEN
  RAISE EXCEPTION 'invalid regional hold chain' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "RegionalStaffActivationHold_append" BEFORE INSERT ON "RegionalStaffActivationHold" FOR EACH ROW EXECUTE FUNCTION usd_regional_staff_hold_append();
