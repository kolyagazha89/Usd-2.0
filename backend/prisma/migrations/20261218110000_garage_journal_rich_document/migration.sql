-- Add an independent editor store; do not rewrite any existing journal rows.
CREATE TABLE "GarageJournalRichDocument" (
  "entryId" TEXT NOT NULL,
  "draft" JSONB,
  "draftTitle" VARCHAR(120),
  "draftRevision" INTEGER NOT NULL DEFAULT 0,
  "draftLegacyHash" VARCHAR(64),
  "published" JSONB,
  "publishedLegacyHash" VARCHAR(64),
  "legacyVersion" INTEGER NOT NULL,
  "publicationRequestKey" VARCHAR(36),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "GarageJournalRichDocument_pkey" PRIMARY KEY ("entryId"),
  CONSTRAINT "GarageJournalRichDocument_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "GarageJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GarageJournalRichDocument_draft_revision_check" CHECK ("draftRevision" >= 0),
  CONSTRAINT "GarageJournalRichDocument_legacy_version_check" CHECK ("legacyVersion" >= 0)
);
