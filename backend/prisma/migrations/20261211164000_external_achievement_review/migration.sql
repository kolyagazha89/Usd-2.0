ALTER TYPE "ExternalAchievementStatus" ADD VALUE 'REVOKED';

ALTER TABLE "ExternalAchievement"
  ADD COLUMN "reviewedById" TEXT,
  ADD COLUMN "duplicateWarning" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "ExternalAchievement_reviewedById_fkey"
    FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ExternalAchievement_userId_year_idx" ON "ExternalAchievement"("userId", "year");
CREATE INDEX "ExternalAchievement_reviewedById_idx" ON "ExternalAchievement"("reviewedById");
