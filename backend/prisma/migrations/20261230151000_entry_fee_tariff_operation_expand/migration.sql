-- CreateTable
CREATE TABLE "EntryFeeTariffOperation" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "scopeKind" VARCHAR(8) NOT NULL,
    "mode" VARCHAR(8) NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "stageId" TEXT,
    "seasonId" TEXT,
    "seriesCode" VARCHAR(32),
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "expectedCurrentVersionId" TEXT,
    "originalVersionId" TEXT,
    "resultVersionId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryFeeTariffOperation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EntryFeeTariffOperation_countryCode_createdAt_idx" ON "EntryFeeTariffOperation"("countryCode", "createdAt");

-- CreateIndex
CREATE INDEX "EntryFeeTariffOperation_stageId_createdAt_idx" ON "EntryFeeTariffOperation"("stageId", "createdAt");

-- AddForeignKey
ALTER TABLE "EntryFeeTariffOperation" ADD CONSTRAINT "EntryFeeTariffOperation_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EntryFeeTariffOperation" ADD CONSTRAINT "EntryFeeTariffOperation_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EntryFeeTariffOperation" ADD CONSTRAINT "EntryFeeTariffOperation_shape_check"
  CHECK (
    "id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND char_length("actorId") BETWEEN 1 AND 256
    AND "requestDigest" ~ '^[0-9a-f]{64}$'
    AND "currencyCode" ~ '^[A-Z]{3}$' AND "currencyExponent" BETWEEN 0 AND 4
    AND "expectedCurrentVersionId" IS NOT DISTINCT FROM "originalVersionId"
    AND (("scopeKind"='COUNTRY' AND "stageId" IS NULL AND "seasonId" IS NULL AND "seriesCode" IS NULL AND "mode"='SET')
      OR ("scopeKind"='STAGE' AND "stageId" IS NOT NULL AND "seasonId" IS NOT NULL AND "seriesCode" IS NOT NULL AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$'))
    AND (("mode"='SET' AND "resultVersionId" IS NOT NULL AND "resultVersionId"="id")
      OR ("mode"='INHERIT' AND "scopeKind"='STAGE' AND "resultVersionId" IS NULL))
  );

-- Scope/current and version identity are independently validated in SQL. Scope
-- is a historical snapshot; the immutable version tables cannot be rewritten.
-- Match lock order used by service: stage, then physical host.
CREATE FUNCTION "entry_fee_tariff_operation_validate"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  selected_version TEXT;
  version_count INTEGER;
BEGIN
  IF NEW."scopeKind"='STAGE' THEN
    PERFORM 1 FROM "Stage" AS st JOIN "Season" AS se ON se."id"=st."seasonId"
      WHERE st."id"=NEW."stageId" AND st."hostCountryCode"=NEW."countryCode"
        AND se."id"=NEW."seasonId" AND COALESCE(se."seriesCode",'RU')=NEW."seriesCode"
      FOR SHARE OF st,se;
    IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee operation target mismatch' USING ERRCODE='23514'; END IF;
  END IF;
  PERFORM 1 FROM "Country" WHERE "code"=NEW."countryCode"
    AND "currencyCode"=NEW."currencyCode" AND "currencyExponent"=NEW."currencyExponent" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry fee operation currency mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."scopeKind"='COUNTRY' THEN
    SELECT "versionId" INTO selected_version FROM "CountryEntryFeeTariffCurrent" WHERE "countryCode"=NEW."countryCode";
    SELECT count(*) INTO version_count FROM "CountryEntryFeeTariffVersion"
      WHERE "countryCode"=NEW."countryCode" AND "currencyCode"=NEW."currencyCode"
        AND "currencyExponent"=NEW."currencyExponent"
        AND "id" IN (NEW."originalVersionId", NEW."resultVersionId");
  ELSE
    SELECT "versionId" INTO selected_version FROM "StageEntryFeeTariffCurrent" WHERE "stageId"=NEW."stageId";
    SELECT count(*) INTO version_count FROM "StageEntryFeeTariffVersion"
      WHERE "stageId"=NEW."stageId" AND "countryCode"=NEW."countryCode" AND "currencyCode"=NEW."currencyCode"
        AND "currencyExponent"=NEW."currencyExponent"
        AND "id" IN (NEW."originalVersionId", NEW."resultVersionId");
  END IF;
  IF selected_version IS DISTINCT FROM NEW."resultVersionId"
    OR version_count <> ((NEW."originalVersionId" IS NOT NULL)::int + (NEW."resultVersionId" IS NOT NULL)::int) THEN
    RAISE EXCEPTION 'Entry fee operation version mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "EntryFeeTariffOperation_validate"
  BEFORE INSERT ON "EntryFeeTariffOperation" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_operation_validate"();
CREATE TRIGGER "EntryFeeTariffOperation_immutable"
  BEFORE UPDATE OR DELETE ON "EntryFeeTariffOperation" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
CREATE TRIGGER "EntryFeeTariffOperation_no_truncate"
  BEFORE TRUNCATE ON "EntryFeeTariffOperation" FOR EACH STATEMENT
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
