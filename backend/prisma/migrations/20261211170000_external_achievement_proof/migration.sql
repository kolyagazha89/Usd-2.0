ALTER TYPE "MediaTargetType" ADD VALUE 'EXTERNAL_ACHIEVEMENT_PROOF';

ALTER TABLE "ExternalAchievement" ADD COLUMN "proofUploadId" TEXT,
    ADD CONSTRAINT "ExternalAchievement_proofUploadId_fkey"
      FOREIGN KEY ("proofUploadId") REFERENCES "MediaUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ExternalAchievement_proofUploadId_key" ON "ExternalAchievement"("proofUploadId");
