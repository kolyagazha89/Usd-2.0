-- Optional structured article contents; existing text records remain readable.
ALTER TABLE "GarageJournalEntry" ADD COLUMN "blocks" JSONB;

-- Keep draft Garage photos out of legacy SITE_ASSET tables, including on rollback.
CREATE TABLE "GarageJournalPhotoUpload" (
 "id" TEXT NOT NULL, "userId" TEXT, "entryId" TEXT,
 "targetId" TEXT NOT NULL, "objectKey" TEXT NOT NULL, "contentType" TEXT NOT NULL, "tokenHash" TEXT NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "completedAt" TIMESTAMPTZ(3),
 CONSTRAINT "GarageJournalPhotoUpload_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageJournalPhotoUpload_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "GarageJournalPhotoUpload_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "GarageJournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageJournalPhotoUpload_targetId_key" ON "GarageJournalPhotoUpload"("targetId");
CREATE UNIQUE INDEX "GarageJournalPhotoUpload_objectKey_key" ON "GarageJournalPhotoUpload"("objectKey");
CREATE UNIQUE INDEX "GarageJournalPhotoUpload_tokenHash_key" ON "GarageJournalPhotoUpload"("tokenHash");
CREATE INDEX "GarageJournalPhotoUpload_entryId_idx" ON "GarageJournalPhotoUpload"("entryId");
CREATE INDEX "GarageJournalPhotoUpload_userId_idx" ON "GarageJournalPhotoUpload"("userId");
CREATE INDEX "GarageJournalPhotoUpload_expiresAt_idx" ON "GarageJournalPhotoUpload"("expiresAt");
