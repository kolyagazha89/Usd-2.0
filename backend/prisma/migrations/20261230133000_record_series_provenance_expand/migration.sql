-- Expand-only provenance column. Existing record history, current flags and
-- result identities are unchanged. Writers remain legacy RU-only until the
-- pair-locked record engine and verified provenance backfill are deployed.
ALTER TABLE "Record" ADD COLUMN "seriesCode" VARCHAR(32),
    ADD CONSTRAINT "Record_seriesCode_fkey" FOREIGN KEY ("seriesCode")
    REFERENCES "CompetitionSeries"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "Record_seriesCode_classId_isCurrent_idx" ON "Record"("seriesCode","classId","isCurrent");
