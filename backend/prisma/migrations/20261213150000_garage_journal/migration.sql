-- Additive, empty-by-default here. Production requires its normal backup, restore
-- rehearsal and release approvals. Existing cars and results are not changed.
CREATE TYPE "GarageJournalStatus" AS ENUM ('DRAFT', 'PENDING', 'PUBLISHED');

CREATE TABLE "GarageJournalEntry" (
    "id" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "ownerParticipantId" TEXT NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "status" "GarageJournalStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "reviewReason" VARCHAR(600),
    "submittedPublicationVersion" TEXT,
    "submittedAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GarageJournalEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GarageJournalEntry_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GarageJournalEntry_carId_ownerParticipantId_requestKey_key" ON "GarageJournalEntry"("carId", "ownerParticipantId", "requestKey");
CREATE INDEX "GarageJournalEntry_carId_status_publishedAt_id_idx" ON "GarageJournalEntry"("carId", "status", "publishedAt", "id");
CREATE INDEX "GarageJournalEntry_carId_updatedAt_id_idx" ON "GarageJournalEntry"("carId", "updatedAt", "id");
CREATE INDEX "GarageJournalEntry_status_submittedAt_id_idx" ON "GarageJournalEntry"("status", "submittedAt", "id");
