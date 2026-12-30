-- CreateEnum
CREATE TYPE "EntryFeeCycleSource" AS ENUM ('PRE_REGISTRATION', 'ON_SITE');

-- CreateEnum
CREATE TYPE "EntryFeePolicySource" AS ENUM ('COUNTRY', 'STAGE');

-- CreateEnum
CREATE TYPE "EntryFeeCycleStatus" AS ENUM ('ACTIVE', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EntryFeeAssessmentSource" AS ENUM ('REGISTRATION', 'CLASS_CHANGE');

-- CreateEnum
CREATE TYPE "EntryFeeReceiptKind" AS ENUM ('COLLECTION', 'CORRECTION_REVERSAL', 'REFUND');

-- CreateEnum
CREATE TYPE "EntryFeeTender" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'OTHER');

-- CreateTable
CREATE TABLE "EntryFeeParticipationCycle" (
    "id" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "cycleNumber" INTEGER NOT NULL,
    "stageId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "seriesCode" VARCHAR(32) NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,
    "source" "EntryFeeCycleSource" NOT NULL,
    "policySource" "EntryFeePolicySource" NOT NULL,
    "countryTariffVersionId" TEXT,
    "stageTariffVersionId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryFeeParticipationCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntryFeeAssessment" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "source" "EntryFeeAssessmentSource" NOT NULL,
    "quoteVersion" INTEGER NOT NULL,
    "quoteDigest" VARCHAR(64) NOT NULL,
    "classIds" TEXT[],
    "baseMinor" BIGINT NOT NULL,
    "additionalClassMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "createdByActorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryFeeAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntryFeeCycleState" (
    "cycleId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "currentAssessmentId" TEXT NOT NULL,
    "currentRevision" INTEGER NOT NULL,
    "status" "EntryFeeCycleStatus" NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "closedByActorId" TEXT,
    "closeReason" TEXT,

    CONSTRAINT "EntryFeeCycleState_pkey" PRIMARY KEY ("cycleId")
);

-- CreateTable
CREATE TABLE "EntryFeeReceipt" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "cycleId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "assessmentRevision" INTEGER NOT NULL,
    "kind" "EntryFeeReceiptKind" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "actorId" TEXT NOT NULL,
    "tender" "EntryFeeTender",
    "occurredAt" TIMESTAMPTZ(3),
    "evidenceRef" TEXT,
    "reason" TEXT,
    "originalCollectionId" TEXT,
    "originalKind" "EntryFeeReceiptKind",
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryFeeReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EntryFeeCycle_stage_series_idx" ON "EntryFeeParticipationCycle"("stageId", "seriesCode");

-- CreateIndex
CREATE INDEX "EntryFeeCycle_season_idx" ON "EntryFeeParticipationCycle"("seasonId");

-- CreateIndex
CREATE INDEX "EntryFeeCycle_country_idx" ON "EntryFeeParticipationCycle"("countryCode");

-- CreateIndex
CREATE INDEX "EntryFeeCycle_series_idx" ON "EntryFeeParticipationCycle"("seriesCode");

-- CreateIndex
CREATE INDEX "EntryFeeCycle_country_policy_idx" ON "EntryFeeParticipationCycle"("countryTariffVersionId");

-- CreateIndex
CREATE INDEX "EntryFeeCycle_stage_policy_idx" ON "EntryFeeParticipationCycle"("stageTariffVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeCycle_number_key" ON "EntryFeeParticipationCycle"("registrationId", "cycleNumber");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeCycle_registration_key" ON "EntryFeeParticipationCycle"("id", "registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeAssessment_revision_key" ON "EntryFeeAssessment"("cycleId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeAssessment_scope_key" ON "EntryFeeAssessment"("id", "cycleId", "revision");

-- CreateIndex
CREATE INDEX "EntryFeeState_registration_status_idx" ON "EntryFeeCycleState"("registrationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeState_cycle_registration_key" ON "EntryFeeCycleState"("cycleId", "registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeReceipt_operation_key" ON "EntryFeeReceipt"("operationId");

-- CreateIndex
CREATE INDEX "EntryFeeReceipt_cycle_recorded_idx" ON "EntryFeeReceipt"("cycleId", "recordedAt");

-- CreateIndex
CREATE INDEX "EntryFeeReceipt_assessment_idx" ON "EntryFeeReceipt"("assessmentId");

-- CreateIndex
CREATE INDEX "EntryFeeReceipt_original_idx" ON "EntryFeeReceipt"("originalCollectionId");

-- CreateIndex
CREATE UNIQUE INDEX "EntryFeeReceipt_original_key" ON "EntryFeeReceipt"("id", "cycleId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Stage_entry_fee_season_key" ON "Stage"("id", "seasonId");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_entry_fee_scope_key" ON "Registration"("id", "stageId", "carId");

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_registration_fkey" FOREIGN KEY ("registrationId", "stageId", "carId") REFERENCES "Registration"("id", "stageId", "carId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_stage_fkey" FOREIGN KEY ("stageId", "seasonId") REFERENCES "Stage"("id", "seasonId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_season_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_series_fkey" FOREIGN KEY ("seriesCode") REFERENCES "CompetitionSeries"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_country_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_country_policy_fkey" FOREIGN KEY ("countryTariffVersionId", "countryCode", "currencyCode", "currencyExponent") REFERENCES "CountryEntryFeeTariffVersion"("id", "countryCode", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_stage_policy_fkey" FOREIGN KEY ("stageTariffVersionId", "stageId", "countryCode", "currencyCode", "currencyExponent") REFERENCES "StageEntryFeeTariffVersion"("id", "stageId", "countryCode", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeAssessment" ADD CONSTRAINT "EntryFeeAssessment_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "EntryFeeParticipationCycle"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeCycleState" ADD CONSTRAINT "EntryFeeState_cycle_fkey" FOREIGN KEY ("cycleId", "registrationId") REFERENCES "EntryFeeParticipationCycle"("id", "registrationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeCycleState" ADD CONSTRAINT "EntryFeeState_assessment_fkey" FOREIGN KEY ("currentAssessmentId", "cycleId", "currentRevision") REFERENCES "EntryFeeAssessment"("id", "cycleId", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeReceipt" ADD CONSTRAINT "EntryFeeReceipt_assessment_fkey" FOREIGN KEY ("assessmentId", "cycleId", "assessmentRevision") REFERENCES "EntryFeeAssessment"("id", "cycleId", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeReceipt" ADD CONSTRAINT "EntryFeeReceipt_original_fkey" FOREIGN KEY ("originalCollectionId", "cycleId", "originalKind") REFERENCES "EntryFeeReceipt"("id", "cycleId", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Expand-only evidence: existing registrations remain UNKNOWN. No receipt is
-- inferred from inspection, raw registration, or configured tariff.
CREATE UNIQUE INDEX "EntryFeeState_one_active_registration_key"
  ON "EntryFeeCycleState"("registrationId") WHERE "status"='ACTIVE';

ALTER TABLE "EntryFeeParticipationCycle" ADD CONSTRAINT "EntryFeeCycle_values_check" CHECK (
  char_length("id") BETWEEN 1 AND 256 AND "id" !~ '[[:space:][:cntrl:]]'
  AND "cycleNumber" > 0 AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$'
  AND "countryCode" ~ '^[A-Z]{2}$' AND "currencyCode" ~ '^[A-Z]{3}$'
  AND "currencyExponent" BETWEEN 0 AND 4
  AND (("policySource"='COUNTRY' AND "countryTariffVersionId" IS NOT NULL AND "stageTariffVersionId" IS NULL)
    OR ("policySource"='STAGE' AND "stageTariffVersionId" IS NOT NULL AND "countryTariffVersionId" IS NULL))
);

-- Array identity is frozen independently of the mutable registration classes.
-- SQL validates shape/uniqueness; the quote service owns canonical sort/digest.
CREATE FUNCTION "entry_fee_class_ids_valid"(ids text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path FROM CURRENT AS $$
  SELECT COALESCE(array_ndims(ids)=1 AND array_lower(ids,1)=1
    AND cardinality(ids) BETWEEN 1 AND 100
    AND (SELECT count(DISTINCT id)=cardinality(ids) FROM unnest(ids) AS c(id))
    AND NOT EXISTS (SELECT 1 FROM unnest(ids) AS c(id)
      WHERE id IS NULL OR char_length(id) NOT BETWEEN 1 AND 256 OR id ~ '[[:space:][:cntrl:]]'),false)
$$;

ALTER TABLE "EntryFeeAssessment" ADD CONSTRAINT "EntryFeeAssessment_values_check" CHECK (
  char_length("id") BETWEEN 1 AND 256 AND "id" !~ '[[:space:][:cntrl:]]'
  AND "revision" > 0 AND "quoteVersion"=1 AND "quoteDigest" ~ '^[0-9a-f]{64}$'
  AND (("revision"=1 AND "source"='REGISTRATION') OR ("revision">1 AND "source"='CLASS_CHANGE'))
  AND "entry_fee_class_ids_valid"("classIds")
  AND "baseMinor" BETWEEN 0 AND 9007199254740991
  AND "additionalClassMinor" BETWEEN 0 AND 9007199254740991
  AND "totalMinor" BETWEEN 0 AND 9007199254740991
  AND "totalMinor"::numeric = "baseMinor"::numeric + "additionalClassMinor"::numeric * (cardinality("classIds")-1)
  AND char_length("createdByActorId") BETWEEN 1 AND 256 AND "createdByActorId" !~ '[[:space:][:cntrl:]]'
);

ALTER TABLE "EntryFeeCycleState" ADD CONSTRAINT "EntryFeeState_values_check" CHECK (
  "currentRevision">0 AND (
    ("status"='ACTIVE' AND "closedAt" IS NULL AND "closedByActorId" IS NULL AND "closeReason" IS NULL)
    OR ("status" IN ('CANCELLED','ARCHIVED') AND "closedAt" IS NOT NULL
      AND "closedByActorId" IS NOT NULL AND char_length("closedByActorId") BETWEEN 1 AND 256 AND "closedByActorId" !~ '[[:space:][:cntrl:]]'
      AND "closeReason" IS NOT NULL AND char_length(btrim("closeReason")) BETWEEN 1 AND 500 AND char_length("closeReason")<=500)
  )
);

-- A correction reverses an erroneous accounting assertion, not actual money
-- movement. An actual refund has its own tender, time and evidence reference.
-- Positive magnitudes only: kind determines the ledger sign. The service must
-- check aggregate net collections and remaining reversible/refundable amounts.
ALTER TABLE "EntryFeeReceipt" ADD CONSTRAINT "EntryFeeReceipt_values_check" CHECK (
  char_length("id") BETWEEN 1 AND 256 AND "id" !~ '[[:space:][:cntrl:]]'
  AND char_length("operationId") BETWEEN 1 AND 256 AND "operationId" !~ '[[:space:][:cntrl:]]'
  AND "requestDigest" ~ '^[0-9a-f]{64}$'
  AND "assessmentRevision">0 AND "amountMinor" BETWEEN 1 AND 9007199254740991
  AND char_length("actorId") BETWEEN 1 AND 256 AND "actorId" !~ '[[:space:][:cntrl:]]'
  AND ("evidenceRef" IS NULL OR (char_length(btrim("evidenceRef")) BETWEEN 1 AND 500 AND char_length("evidenceRef")<=500))
  AND (
    ("kind"='COLLECTION' AND "tender" IS NOT NULL AND "occurredAt" IS NOT NULL AND "reason" IS NULL
      AND "originalCollectionId" IS NULL AND "originalKind" IS NULL)
    OR ("kind"='CORRECTION_REVERSAL' AND "tender" IS NULL AND "occurredAt" IS NULL
      AND "reason" IS NOT NULL AND char_length(btrim("reason")) BETWEEN 1 AND 500 AND char_length("reason")<=500
      AND "originalCollectionId" IS NOT NULL AND "originalKind" IS NOT NULL AND "originalKind"='COLLECTION')
    OR ("kind"='REFUND' AND "tender" IS NOT NULL AND "occurredAt" IS NOT NULL AND "evidenceRef" IS NOT NULL
      AND "reason" IS NOT NULL AND char_length(btrim("reason")) BETWEEN 1 AND 500 AND char_length("reason")<=500
      AND "originalCollectionId" IS NOT NULL AND "originalKind" IS NOT NULL AND "originalKind"='COLLECTION')
  )
);

-- At creation require the actual registered car/stage and configured host and
-- series (legacy NULL means RU), then bind the selected *current* enabled
-- complete policy. Historical versions/cycle currency are not remapped later.
-- The service must hold the same stage/registration lock and recheck the
-- authoritative quote; the trigger is a second line of defense, not authority.
CREATE FUNCTION "entry_fee_cycle_validate_insert"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  selected_stage_version text;
  chosen_version text;
  chosen_enabled boolean;
BEGIN
  PERFORM 1 FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId"
    WHERE g.id=NEW."stageId" AND g."seasonId"=NEW."seasonId"
      AND g."hostCountryCode"=NEW."countryCode"
      AND COALESCE(s."seriesCode",'RU')=NEW."seriesCode"
    FOR SHARE OF g,s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee stage scope mismatched' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM "Country" c WHERE c.code=NEW."countryCode"
    AND c."currencyCode"=NEW."currencyCode" AND c."currencyExponent"=NEW."currencyExponent" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee host currency mismatched' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM "Registration" r WHERE r.id=NEW."registrationId" AND r."stageId"=NEW."stageId" AND r."carId"=NEW."carId"
    AND r.status::text='ACTIVE' AND r.source::text=NEW.source::text FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee registration scope/source mismatched' USING ERRCODE='23514'; END IF;

  IF NEW."cycleNumber"::bigint<>(SELECT COALESCE(max("cycleNumber"),0)::bigint+1 FROM "EntryFeeParticipationCycle" WHERE "registrationId"=NEW."registrationId")
    OR EXISTS(SELECT 1 FROM "EntryFeeCycleState" WHERE "registrationId"=NEW."registrationId" AND status='ACTIVE') THEN
    RAISE EXCEPTION 'Entry fee previous cycle unresolved or cycle number invalid' USING ERRCODE='23514';
  END IF;

  SELECT "versionId" INTO selected_stage_version FROM "StageEntryFeeTariffCurrent" WHERE "stageId"=NEW."stageId" FOR SHARE;
  IF selected_stage_version IS NOT NULL THEN
    IF NEW."policySource"<>'STAGE' OR NEW."stageTariffVersionId" IS DISTINCT FROM selected_stage_version THEN
      RAISE EXCEPTION 'Entry fee effective stage policy changed' USING ERRCODE='23514';
    END IF;
    SELECT v.id,v.enabled INTO chosen_version,chosen_enabled FROM "StageEntryFeeTariffVersion" v
      WHERE v.id=NEW."stageTariffVersionId" AND v."stageId"=NEW."stageId" AND v."countryCode"=NEW."countryCode"
        AND v."currencyCode"=NEW."currencyCode" AND v."currencyExponent"=NEW."currencyExponent";
  ELSE
    IF NEW."policySource"<>'COUNTRY' THEN RAISE EXCEPTION 'Entry fee stage policy missing' USING ERRCODE='23514'; END IF;
    SELECT v.id,v.enabled INTO chosen_version,chosen_enabled FROM "CountryEntryFeeTariffCurrent" p
      JOIN "CountryEntryFeeTariffVersion" v ON v.id=p."versionId"
      WHERE p."countryCode"=NEW."countryCode" AND p."versionId"=NEW."countryTariffVersionId"
        AND p."currencyCode"=NEW."currencyCode" AND p."currencyExponent"=NEW."currencyExponent"
      FOR SHARE OF p;
  END IF;
  IF chosen_version IS NULL OR chosen_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Entry fee current policy is absent or disabled' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Freeze each assessment to the original immutable policy, not the latest
-- tariff. A revision must advance the active pointer; an identical class set
-- (including reorder) does not create another assessment.
CREATE FUNCTION "entry_fee_assessment_validate_insert"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  frozen_base bigint;
  frozen_extra bigint;
  state_row "EntryFeeCycleState"%ROWTYPE;
  previous_ids text[];
  registration_id text;
BEGIN
  SELECT COALESCE(c."baseMinor",s."baseMinor"),COALESCE(c."additionalClassMinor",s."additionalClassMinor"),e."registrationId"
    INTO frozen_base,frozen_extra,registration_id
    FROM "EntryFeeParticipationCycle" e
    LEFT JOIN "CountryEntryFeeTariffVersion" c ON c.id=e."countryTariffVersionId"
    LEFT JOIN "StageEntryFeeTariffVersion" s ON s.id=e."stageTariffVersionId"
    WHERE e.id=NEW."cycleId";
  IF NOT FOUND OR NEW."baseMinor" IS DISTINCT FROM frozen_base OR NEW."additionalClassMinor" IS DISTINCT FROM frozen_extra THEN
    RAISE EXCEPTION 'Entry fee assessment does not match frozen tariff' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM "Registration" WHERE id=registration_id AND status::text='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee cannot assess a cancelled registration' USING ERRCODE='23514'; END IF;
  IF NEW.revision=1 THEN
    IF EXISTS(SELECT 1 FROM "EntryFeeCycleState" WHERE "cycleId"=NEW."cycleId") THEN
      RAISE EXCEPTION 'Entry fee initial assessment already closed or active' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT * INTO state_row FROM "EntryFeeCycleState" WHERE "cycleId"=NEW."cycleId" FOR UPDATE;
    IF NOT FOUND OR state_row.status<>'ACTIVE' OR NEW.revision::bigint<>state_row."currentRevision"::bigint+1 THEN
      RAISE EXCEPTION 'Entry fee assessment is not next active revision' USING ERRCODE='23514';
    END IF;
    SELECT "classIds" INTO previous_ids FROM "EntryFeeAssessment" WHERE id=state_row."currentAssessmentId";
    IF previous_ids @> NEW."classIds" AND NEW."classIds" @> previous_ids THEN
      RAISE EXCEPTION 'Entry fee class set has not changed' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "entry_fee_state_validate_write"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'ACTIVE' OR NEW."currentRevision"<>1 THEN
      RAISE EXCEPTION 'Entry fee cycle must start active with revision 1' USING ERRCODE='23514';
    END IF;
  ELSE
    IF OLD.status<>'ACTIVE' OR NEW."cycleId"<>OLD."cycleId" OR NEW."registrationId"<>OLD."registrationId"
      OR NEW."currentRevision"<OLD."currentRevision"
      OR NEW."currentRevision"::bigint>OLD."currentRevision"::bigint+1
      OR (NEW."currentRevision"=OLD."currentRevision" AND NEW."currentAssessmentId"<>OLD."currentAssessmentId")
      OR (NEW.status='ACTIVE' AND NEW."currentRevision"=OLD."currentRevision") THEN
      RAISE EXCEPTION 'Entry fee state is terminal or pointer transition invalid' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- At transaction completion a cycle is never left orphaned, and a new
-- immutable assessment cannot commit without advancing the current pointer.
-- Initial create must be cycle -> assessment -> state in one transaction.
CREATE FUNCTION "entry_fee_assert_current_at_commit"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  target_cycle text;
BEGIN
  IF TG_TABLE_NAME='EntryFeeParticipationCycle' THEN target_cycle:=NEW.id;
  ELSE target_cycle:=NEW."cycleId";
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "EntryFeeCycleState" p JOIN "Registration" r ON r.id=p."registrationId"
      WHERE p."cycleId"=target_cycle AND (p.status<>'ACTIVE' OR r.status::text='ACTIVE')
      AND p."currentRevision"=(SELECT max(a.revision) FROM "EntryFeeAssessment" a WHERE a."cycleId"=target_cycle)
  ) THEN RAISE EXCEPTION 'Entry fee cycle has no current latest assessment' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END;
$$;

-- Evidence takes the *current exact revision*, including frozen closed
-- assessment for authorized later corrections/refunds. Collection can never
-- be encoded by PASS, zero due, closed cycle, or cancelled registration.
-- The business service MUST hold stage/registration/cycle balance locks,
-- re-read totals, check permission + operation digest, prevent aggregate
-- overcollection/over-refund and validate evidence before inserting a row.
CREATE FUNCTION "entry_fee_receipt_validate_insert"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r_id text;
  active_registration boolean;
  current_state "EntryFeeCycleState"%ROWTYPE;
  assessed bigint;
  original_amount bigint;
BEGIN
  SELECT e."registrationId" INTO r_id FROM "EntryFeeParticipationCycle" e WHERE e.id=NEW."cycleId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee receipt cycle missing' USING ERRCODE='23514'; END IF;
  IF NEW.kind='COLLECTION' THEN
    SELECT (r.status::text='ACTIVE') INTO active_registration FROM "Registration" r WHERE r.id=r_id FOR SHARE;
    IF active_registration IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Entry fee cannot collect for cancelled registration' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT * INTO current_state FROM "EntryFeeCycleState" WHERE "cycleId"=NEW."cycleId" FOR UPDATE;
  IF NOT FOUND OR NEW."assessmentId" IS DISTINCT FROM current_state."currentAssessmentId"
      OR NEW."assessmentRevision" IS DISTINCT FROM current_state."currentRevision" THEN
    RAISE EXCEPTION 'Entry fee receipt assessment changed' USING ERRCODE='23514';
  END IF;
  IF NEW.kind='COLLECTION' THEN
    SELECT "totalMinor" INTO assessed FROM "EntryFeeAssessment" WHERE id=NEW."assessmentId";
    IF current_state.status<>'ACTIVE' OR assessed IS NULL OR assessed=0 OR NEW."amountMinor">assessed THEN
      RAISE EXCEPTION 'Entry fee collection exceeds assessment or cycle inactive' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT "amountMinor" INTO original_amount FROM "EntryFeeReceipt"
      WHERE id=NEW."originalCollectionId" AND "cycleId"=NEW."cycleId" AND kind='COLLECTION';
    IF original_amount IS NULL OR NEW."amountMinor">original_amount THEN
      RAISE EXCEPTION 'Entry fee adjustment has no valid original collection or amount exceeds original' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "entry_fee_evidence_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Entry fee financial evidence is append-only' USING ERRCODE='55000'; END;
$$;

CREATE TRIGGER "EntryFeeCycle_validate_insert" BEFORE INSERT ON "EntryFeeParticipationCycle"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_cycle_validate_insert"();
CREATE TRIGGER "EntryFeeAssessment_validate_insert" BEFORE INSERT ON "EntryFeeAssessment"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_assessment_validate_insert"();
CREATE TRIGGER "EntryFeeState_validate_write" BEFORE INSERT OR UPDATE ON "EntryFeeCycleState"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_state_validate_write"();
CREATE TRIGGER "EntryFeeReceipt_validate_insert" BEFORE INSERT ON "EntryFeeReceipt"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_receipt_validate_insert"();
CREATE CONSTRAINT TRIGGER "EntryFeeCycle_current_required" AFTER INSERT ON "EntryFeeParticipationCycle"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "entry_fee_assert_current_at_commit"();
CREATE CONSTRAINT TRIGGER "EntryFeeAssessment_current_required" AFTER INSERT ON "EntryFeeAssessment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "entry_fee_assert_current_at_commit"();

CREATE TRIGGER "EntryFeeCycle_immutable" BEFORE UPDATE OR DELETE ON "EntryFeeParticipationCycle"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeAssessment_immutable" BEFORE UPDATE OR DELETE ON "EntryFeeAssessment"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeReceipt_immutable" BEFORE UPDATE OR DELETE ON "EntryFeeReceipt"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeState_no_delete" BEFORE DELETE ON "EntryFeeCycleState"
  FOR EACH ROW EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeCycle_no_truncate" BEFORE TRUNCATE ON "EntryFeeParticipationCycle"
  FOR EACH STATEMENT EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeAssessment_no_truncate" BEFORE TRUNCATE ON "EntryFeeAssessment"
  FOR EACH STATEMENT EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeReceipt_no_truncate" BEFORE TRUNCATE ON "EntryFeeReceipt"
  FOR EACH STATEMENT EXECUTE FUNCTION "entry_fee_evidence_immutable"();
CREATE TRIGGER "EntryFeeState_no_truncate" BEFORE TRUNCATE ON "EntryFeeCycleState"
  FOR EACH STATEMENT EXECUTE FUNCTION "entry_fee_evidence_immutable"();

-- Integration requirements, deliberately not inferred from schema:
-- 1) Scope/finance grant and legal/receipt readiness are checked by application.
-- 2) Lock stage and registration, then cycle state; calculate exact remaining
--    balance and reversible original collection under those locks, compare the
--    operation digest on replay, and insert a receipt only for actual evidence.
-- 3) Keep assessment revision/quoteDigest and class membership atomic. Verify
--    eligible classes against the exact stage and old frozen policy; the DB
--    checks recorded class identity shape, rates and total, not admission.
-- 4) Cancellation/archival + close state atomically with registration workflow;
--    existing legacy Registration writes are unchanged by this migration.
--    Reactivation after closure opens a new cycle, never revives old evidence.
-- 5) Use cycle series/host/currency snapshots for historical finance reports.
--    Mutable catalog data is checked on cycle creation, not rewritten later.
