-- Optional self-declared country represented in the athlete's sporting passport.
-- A separate relation prevents implicit scalar projection via existing Participant reads.
-- No data backfill, no result/season/eligibility mutation; public gate stays disabled.
CREATE TABLE "AthleteCountryRepresentation" (
  "participantId" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "revision" UUID NOT NULL,
  "declaredAt" TIMESTAMPTZ(3) NOT NULL,
  "publicConsentAt" TIMESTAMPTZ(3),
  "publicConsentVersion" TEXT,
  CONSTRAINT "AthleteCountryRepresentation_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "AthleteCountryRepresentation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "AthleteCountryRepresentation_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "AthleteCountryRepresentation_country_check" CHECK ("countryCode" ~ '^[A-Z]{2}$'),
  CONSTRAINT "AthleteCountryRepresentation_consent_check" CHECK (
    ("publicConsentAt" IS NULL AND "publicConsentVersion" IS NULL) OR
    ("publicConsentAt" IS NOT NULL AND "publicConsentVersion" IS NOT NULL AND
     "publicConsentAt" >= "declaredAt" AND
     "publicConsentVersion" ~ '^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$')
  ),
  CONSTRAINT "AthleteCountryRepresentation_finite_check" CHECK (isfinite("declaredAt") AND ("publicConsentAt" IS NULL OR isfinite("publicConsentAt")))
);
CREATE INDEX "AthleteCountryRepresentation_userId_idx" ON "AthleteCountryRepresentation"("userId");
CREATE INDEX "AthleteCountryRepresentation_countryCode_idx" ON "AthleteCountryRepresentation"("countryCode");
