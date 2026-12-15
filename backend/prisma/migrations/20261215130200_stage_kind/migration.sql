CREATE TYPE "StageKind" AS ENUM ('OPENING', 'REGULAR', 'FINAL', 'WINTER_CUP');
ALTER TABLE "Stage" ADD COLUMN "stageKind" "StageKind" NOT NULL DEFAULT 'REGULAR',
 ADD COLUMN "publishedBassRaceClasses" JSONB;
CREATE UNIQUE INDEX "Stage_single_active_final_idx" ON "Stage" ("seasonId")
 WHERE "stageKind" = 'FINAL' AND NOT "isDeleted" AND "status" IN ('PUBLISHED', 'COMPLETED');
