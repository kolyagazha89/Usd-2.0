-- Expand-only foundation. No historical assignments, no destructive changes,
-- no duplicate-year seasons or country activation. Existing Season_year_key
-- and all current stage/registration/result identifiers stay unchanged.
CREATE TYPE "CompetitionSeriesKind" AS ENUM ('NATIONAL', 'INTERNATIONAL');

CREATE TABLE "Country" (
    "code" VARCHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "locales" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Country_pkey" PRIMARY KEY ("code"),
    CONSTRAINT "Country_iso_code_check" CHECK ("code" ~ '^[A-Z]{2}$'),
    CONSTRAINT "Country_iso_currency_check" CHECK ("currencyCode" ~ '^[A-Z]{3}$')
);

CREATE TABLE "CompetitionSeries" (
    "code" VARCHAR(32) NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CompetitionSeriesKind" NOT NULL,
    "countryCode" VARCHAR(2),
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "CompetitionSeries_pkey" PRIMARY KEY ("code"),
    CONSTRAINT "CompetitionSeries_code_check" CHECK ("code" ~ '^[A-Z][A-Z0-9_-]{1,31}$'),
    CONSTRAINT "CompetitionSeries_kind_country_check" CHECK (
        ("kind" = 'NATIONAL' AND "countryCode" IS NOT NULL)
        OR ("kind" = 'INTERNATIONAL' AND "countryCode" IS NULL)
    ),
    CONSTRAINT "CompetitionSeries_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "CompetitionSeries_countryCode_key" ON "CompetitionSeries"("countryCode");

ALTER TABLE "Season" ADD COLUMN "seriesCode" VARCHAR(32), ADD COLUMN "qualificationRules" JSONB,
    ADD CONSTRAINT "Season_seriesCode_fkey" FOREIGN KEY ("seriesCode") REFERENCES "CompetitionSeries"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "Season_seriesCode_idx" ON "Season"("seriesCode");

CREATE TABLE "SeasonEligibleCountry" (
    "seasonId" TEXT NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    CONSTRAINT "SeasonEligibleCountry_pkey" PRIMARY KEY ("seasonId", "countryCode"),
    CONSTRAINT "SeasonEligibleCountry_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SeasonEligibleCountry_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "SeasonEligibleCountry_countryCode_idx" ON "SeasonEligibleCountry"("countryCode");

ALTER TABLE "Stage" ADD COLUMN "hostCountryCode" VARCHAR(2), ADD COLUMN "eventTimeZone" VARCHAR(64), ADD COLUMN "startsAt" TIMESTAMPTZ(3),
    ADD CONSTRAINT "Stage_hostCountryCode_fkey" FOREIGN KEY ("hostCountryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT "Stage_startsAt_timezone_check" CHECK ("startsAt" IS NULL OR NULLIF(BTRIM("eventTimeZone"), '') IS NOT NULL);
CREATE INDEX "Stage_hostCountryCode_idx" ON "Stage"("hostCountryCode");

INSERT INTO "Country" ("code", "name", "currencyCode", "locales", "isEnabled") VALUES
    ('RU', 'Россия', 'RUB', ARRAY['ru-RU'], true),
    ('KZ', 'Казахстан', 'KZT', ARRAY['ru-KZ', 'kk-KZ'], false);
INSERT INTO "CompetitionSeries" ("code", "name", "kind", "countryCode", "isEnabled") VALUES
    ('RU', 'USD Россия', 'NATIONAL', 'RU', true),
    ('KZ', 'USD Казахстан', 'NATIONAL', 'KZ', false),
    ('INT', 'USD Международный', 'INTERNATIONAL', NULL, false);
