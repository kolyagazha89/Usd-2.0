-- Expand-only tariff configuration: no seeds, defaults for money/currency
-- exponent, historical assignments, fee cycles, or feature activation.
-- Prisma-generated structural SQL plus explicit SQL-only invariants below.
-- AlterTable
ALTER TABLE "Country" ADD COLUMN     "currencyExponent" INTEGER;

-- CreateTable
CREATE TABLE "CountryEntryFeeTariffVersion" (
    "id" TEXT NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "revision" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "baseMinor" BIGINT NOT NULL,
    "additionalClassMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CountryEntryFeeTariffVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageEntryFeeTariffVersion" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "revision" INTEGER NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "baseMinor" BIGINT NOT NULL,
    "additionalClassMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StageEntryFeeTariffVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CountryEntryFeeTariffCurrent" (
    "countryCode" VARCHAR(2) NOT NULL,
    "versionId" TEXT NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,

    CONSTRAINT "CountryEntryFeeTariffCurrent_pkey" PRIMARY KEY ("countryCode")
);

-- CreateTable
CREATE TABLE "StageEntryFeeTariffCurrent" (
    "stageId" TEXT NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "versionId" TEXT NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "currencyExponent" INTEGER NOT NULL,

    CONSTRAINT "StageEntryFeeTariffCurrent_pkey" PRIMARY KEY ("stageId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CountryEntryFeeTariffVersion_revision_key" ON "CountryEntryFeeTariffVersion"("countryCode", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "CountryEntryFeeTariffVersion_scope_key" ON "CountryEntryFeeTariffVersion"("id", "countryCode", "currencyCode", "currencyExponent");

-- CreateIndex
CREATE INDEX "StageEntryFeeTariffVersion_countryCode_idx" ON "StageEntryFeeTariffVersion"("countryCode");

-- CreateIndex
CREATE UNIQUE INDEX "StageEntryFeeTariffVersion_revision_key" ON "StageEntryFeeTariffVersion"("stageId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "StageEntryFeeTariffVersion_scope_key" ON "StageEntryFeeTariffVersion"("id", "stageId", "countryCode", "currencyCode", "currencyExponent");

-- CreateIndex
CREATE INDEX "StageEntryFeeTariffCurrent_countryCode_idx" ON "StageEntryFeeTariffCurrent"("countryCode");

-- CreateIndex
CREATE UNIQUE INDEX "Country_entry_fee_currency_key" ON "Country"("code", "currencyCode", "currencyExponent");

-- CreateIndex
CREATE UNIQUE INDEX "Stage_entry_fee_host_key" ON "Stage"("id", "hostCountryCode");

-- AddForeignKey
ALTER TABLE "CountryEntryFeeTariffVersion" ADD CONSTRAINT "CountryEntryFeeTariffVersion_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StageEntryFeeTariffVersion" ADD CONSTRAINT "StageEntryFeeTariffVersion_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StageEntryFeeTariffVersion" ADD CONSTRAINT "StageEntryFeeTariffVersion_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CountryEntryFeeTariffCurrent" ADD CONSTRAINT "CountryEntryFeeTariffCurrent_currency_fkey" FOREIGN KEY ("countryCode", "currencyCode", "currencyExponent") REFERENCES "Country"("code", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CountryEntryFeeTariffCurrent" ADD CONSTRAINT "CountryEntryFeeTariffCurrent_version_fkey" FOREIGN KEY ("versionId", "countryCode", "currencyCode", "currencyExponent") REFERENCES "CountryEntryFeeTariffVersion"("id", "countryCode", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StageEntryFeeTariffCurrent" ADD CONSTRAINT "StageEntryFeeTariffCurrent_host_fkey" FOREIGN KEY ("stageId", "countryCode") REFERENCES "Stage"("id", "hostCountryCode") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StageEntryFeeTariffCurrent" ADD CONSTRAINT "StageEntryFeeTariffCurrent_currency_fkey" FOREIGN KEY ("countryCode", "currencyCode", "currencyExponent") REFERENCES "Country"("code", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "StageEntryFeeTariffCurrent" ADD CONSTRAINT "StageEntryFeeTariffCurrent_version_fkey" FOREIGN KEY ("versionId", "stageId", "countryCode", "currencyCode", "currencyExponent") REFERENCES "StageEntryFeeTariffVersion"("id", "stageId", "countryCode", "currencyCode", "currencyExponent") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Monetary values are integer minor units bounded to exactly representable JS
-- integers. The quote domain additionally guards aggregate overflow; these are
-- unit rates, not a balance or evidence of receipt.
ALTER TABLE "Country" ADD CONSTRAINT "Country_entry_fee_exponent_check"
  CHECK ("currencyExponent" BETWEEN 0 AND 4);
ALTER TABLE "CountryEntryFeeTariffVersion" ADD CONSTRAINT "CountryEntryFeeTariffVersion_values_check"
  CHECK (char_length("id") BETWEEN 1 AND 256 AND "id" !~ '[[:space:][:cntrl:]]'
    AND "revision" > 0 AND "currencyCode" ~ '^[A-Z]{3}$'
    AND "currencyExponent" BETWEEN 0 AND 4
    AND "baseMinor" BETWEEN 0 AND 9007199254740991
    AND "additionalClassMinor" BETWEEN 0 AND 9007199254740991);
ALTER TABLE "StageEntryFeeTariffVersion" ADD CONSTRAINT "StageEntryFeeTariffVersion_values_check"
  CHECK (char_length("id") BETWEEN 1 AND 256 AND "id" !~ '[[:space:][:cntrl:]]'
    AND "revision" > 0 AND "currencyCode" ~ '^[A-Z]{3}$'
    AND "currencyExponent" BETWEEN 0 AND 4
    AND "baseMinor" BETWEEN 0 AND 9007199254740991
    AND "additionalClassMinor" BETWEEN 0 AND 9007199254740991);

-- Validate scope/currency at creation without binding historical versions to
-- mutable current host/currency forever. Current pointers instead have actual
-- composite foreign keys to both the version and the canonical catalog.
-- Lock order: actual stage first, then physical host country.
CREATE FUNCTION "entry_fee_tariff_validate_insert"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_TABLE_NAME = 'StageEntryFeeTariffVersion' THEN
    PERFORM 1 FROM "Stage"
      WHERE "id" = NEW."stageId" AND "hostCountryCode" = NEW."countryCode"
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Entry fee stage host is absent or mismatched'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM 1 FROM "Country"
    WHERE "code" = NEW."countryCode" AND "currencyCode" = NEW."currencyCode"
      AND "currencyExponent" = NEW."currencyExponent"
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry fee country currency is absent or mismatched'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "entry_fee_tariff_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Entry fee tariff versions are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "CountryEntryFeeTariffVersion_validate_insert"
  BEFORE INSERT ON "CountryEntryFeeTariffVersion" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_validate_insert"();
CREATE TRIGGER "StageEntryFeeTariffVersion_validate_insert"
  BEFORE INSERT ON "StageEntryFeeTariffVersion" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_validate_insert"();
CREATE TRIGGER "CountryEntryFeeTariffVersion_immutable"
  BEFORE UPDATE OR DELETE ON "CountryEntryFeeTariffVersion" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
CREATE TRIGGER "StageEntryFeeTariffVersion_immutable"
  BEFORE UPDATE OR DELETE ON "StageEntryFeeTariffVersion" FOR EACH ROW
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
CREATE TRIGGER "CountryEntryFeeTariffVersion_no_truncate"
  BEFORE TRUNCATE ON "CountryEntryFeeTariffVersion" FOR EACH STATEMENT
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
CREATE TRIGGER "StageEntryFeeTariffVersion_no_truncate"
  BEFORE TRUNCATE ON "StageEntryFeeTariffVersion" FOR EACH STATEMENT
  EXECUTE FUNCTION "entry_fee_tariff_immutable"();
