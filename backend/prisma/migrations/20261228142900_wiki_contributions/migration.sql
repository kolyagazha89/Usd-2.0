-- Additive participant Wiki authoring. No legacy CMS/news row is rewritten.
CREATE TYPE "WikiContributionState" AS ENUM ('DRAFT', 'SUBMITTED', 'RETURNED', 'REJECTED', 'PUBLISHED', 'DISCARDED');
CREATE TABLE "WikiContribution" (
  "id" TEXT NOT NULL, "authorUserId" TEXT, "authorParticipantId" TEXT, "requestKey" TEXT NOT NULL,
  "sourceThreadId" TEXT, "state" "WikiContributionState" NOT NULL DEFAULT 'DRAFT',
  "revision" INTEGER NOT NULL DEFAULT 1, "draft" JSONB NOT NULL, "published" JSONB,
  "publishedRevision" INTEGER, "publishedSearchKey" TEXT, "withdrawn" BOOLEAN NOT NULL DEFAULT false, "publishedAt" TIMESTAMPTZ(3), "publishedReviewedAt" TIMESTAMPTZ(3),
  "submittedAt" TIMESTAMPTZ(3), "decisionReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "WikiContribution_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WikiContribution_revision_check" CHECK ("revision">0),
  CONSTRAINT "WikiContribution_snapshot_check" CHECK (
    ("published" IS NULL AND "publishedRevision" IS NULL AND "publishedSearchKey" IS NULL AND "publishedAt" IS NULL AND "publishedReviewedAt" IS NULL)
    OR ("published" IS NOT NULL AND "publishedRevision" IS NOT NULL AND "publishedSearchKey" IS NOT NULL AND "publishedAt" IS NOT NULL AND "publishedReviewedAt" IS NOT NULL AND "publishedRevision" > 0 AND "publishedRevision" <= "revision")
  ),
  CONSTRAINT "WikiContribution_submitted_check" CHECK ("state"<>'SUBMITTED' OR "submittedAt" IS NOT NULL)
);
CREATE UNIQUE INDEX "WikiContribution_sourceThreadId_key" ON "WikiContribution"("sourceThreadId");
CREATE UNIQUE INDEX "WikiContribution_authorUserId_requestKey_key" ON "WikiContribution"("authorUserId","requestKey");
CREATE INDEX "WikiContribution_authorUserId_updatedAt_idx" ON "WikiContribution"("authorUserId","updatedAt");
CREATE INDEX "WikiContribution_state_submittedAt_idx" ON "WikiContribution"("state","submittedAt");
CREATE INDEX "WikiContribution_publishedAt_id_idx" ON "WikiContribution"("publishedAt","id");
ALTER TABLE "WikiContribution" ADD CONSTRAINT "WikiContribution_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WikiContribution" ADD CONSTRAINT "WikiContribution_authorParticipantId_fkey" FOREIGN KEY ("authorParticipantId") REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "WikiContributionPhoto" (
  "id" TEXT NOT NULL, "contributionId" TEXT NOT NULL, "contentType" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WikiContributionPhoto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WikiContributionPhoto_mime_check" CHECK ("contentType" IN ('image/jpeg','image/png','image/webp'))
);
CREATE INDEX "WikiContributionPhoto_contributionId_createdAt_idx" ON "WikiContributionPhoto"("contributionId","createdAt");
ALTER TABLE "WikiContributionPhoto" ADD CONSTRAINT "WikiContributionPhoto_contributionId_fkey" FOREIGN KEY ("contributionId") REFERENCES "WikiContribution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
