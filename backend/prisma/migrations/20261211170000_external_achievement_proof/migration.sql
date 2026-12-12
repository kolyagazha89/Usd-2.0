-- Unreleased migration: keep legacy MediaTargetType and MediaUpload unchanged.
-- Older API images enumerate MediaUpload; private documents belong in a new table.
CREATE TABLE "ExternalAchievementProofUpload" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExternalAchievementProofUpload_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExternalAchievementProofUpload_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ExternalAchievementProofUpload_objectKey_key" ON "ExternalAchievementProofUpload"("objectKey");
CREATE UNIQUE INDEX "ExternalAchievementProofUpload_tokenHash_key" ON "ExternalAchievementProofUpload"("tokenHash");
CREATE INDEX "ExternalAchievementProofUpload_userId_idx" ON "ExternalAchievementProofUpload"("userId");
CREATE INDEX "ExternalAchievementProofUpload_expiresAt_idx" ON "ExternalAchievementProofUpload"("expiresAt");
CREATE INDEX "ExternalAchievementProofUpload_completedAt_idx" ON "ExternalAchievementProofUpload"("completedAt");

ALTER TABLE "ExternalAchievement" ADD COLUMN "proofUploadId" TEXT,
    ADD CONSTRAINT "ExternalAchievement_proofUploadId_fkey"
      FOREIGN KEY ("proofUploadId") REFERENCES "ExternalAchievementProofUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ExternalAchievement_proofUploadId_key" ON "ExternalAchievement"("proofUploadId");
