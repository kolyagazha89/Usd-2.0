-- Additive planning storage only. No effective roles, grants, activation or
-- existing account mutation. The exact pair FK cannot be reassigned to another
-- country/series; CompetitionSeries' existing CHECK excludes international
-- series from a nonnull countryCode.
CREATE TYPE "RegionalStaffDraftRole" AS ENUM ('PARTNER', 'JUDGE');

CREATE UNIQUE INDEX "CompetitionSeries_regional_staff_scope_key"
  ON "CompetitionSeries"("code", "countryCode");

CREATE TABLE "RegionalStaffAssignmentDraft" (
  "userId" TEXT NOT NULL,
  "role" "RegionalStaffDraftRole" NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "seriesCode" VARCHAR(32) NOT NULL,
  "stageId" TEXT,
  "revision" UUID NOT NULL,
  CONSTRAINT "RegionalStaffAssignmentDraft_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "RegionalStaffAssignmentDraft_partner_country_check"
    CHECK ("role" = 'JUDGE' OR "stageId" IS NULL),
  CONSTRAINT "RegionalStaffAssignmentDraft_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffAssignmentDraft_series_scope_fkey"
    FOREIGN KEY ("seriesCode", "countryCode") REFERENCES "CompetitionSeries"("code", "countryCode") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffAssignmentDraft_stageId_fkey"
    FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "RegionalStaffAssignmentDraft_seriesCode_countryCode_idx"
  ON "RegionalStaffAssignmentDraft"("seriesCode", "countryCode");
CREATE INDEX "RegionalStaffAssignmentDraft_stageId_idx"
  ON "RegionalStaffAssignmentDraft"("stageId");
