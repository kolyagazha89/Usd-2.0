CREATE TYPE "GarageCommentState" AS ENUM ('VISIBLE','REMOVED','HIDDEN');
CREATE TYPE "GarageReportState" AS ENUM ('OPEN','CLOSED');
CREATE TYPE "GarageReportReason" AS ENUM ('SPAM','ABUSE','OTHER');
CREATE TYPE "GarageReportDecision" AS ENUM ('DISMISS','HIDE');

CREATE TABLE "GarageArticleReaction" (
 "entryId" TEXT NOT NULL, "userId" TEXT NOT NULL,
 CONSTRAINT "GarageArticleReaction_pkey" PRIMARY KEY ("entryId","userId"),
 CONSTRAINT "GarageArticleReaction_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "GarageJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageArticleReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "GarageArticleReaction_userId_idx" ON "GarageArticleReaction"("userId");

CREATE TABLE "GarageArticleComment" (
 "id" TEXT NOT NULL, "entryId" TEXT NOT NULL, "userId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "body" VARCHAR(1200) NOT NULL, "state" "GarageCommentState" NOT NULL DEFAULT 'VISIBLE', "version" INTEGER NOT NULL DEFAULT 1,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "GarageArticleComment_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageArticleComment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "GarageJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageArticleComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageArticleComment_entryId_userId_requestKey_key" ON "GarageArticleComment"("entryId","userId","requestKey");
CREATE INDEX "GarageArticleComment_entryId_state_createdAt_id_idx" ON "GarageArticleComment"("entryId","state","createdAt","id");
CREATE INDEX "GarageArticleComment_userId_createdAt_idx" ON "GarageArticleComment"("userId","createdAt");

CREATE TABLE "GarageArticleReport" (
 "id" TEXT NOT NULL, "entryId" TEXT NOT NULL, "userId" TEXT NOT NULL, "commentId" TEXT, "targetKey" VARCHAR(140) NOT NULL,
 "reason" "GarageReportReason" NOT NULL, "note" VARCHAR(600) NOT NULL DEFAULT '', "state" "GarageReportState" NOT NULL DEFAULT 'OPEN',
 "decision" "GarageReportDecision", "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "resolvedAt" TIMESTAMPTZ(3),
 CONSTRAINT "GarageArticleReport_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageArticleReport_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "GarageJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageArticleReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageArticleReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "GarageArticleComment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageArticleReport_entryId_userId_targetKey_key" ON "GarageArticleReport"("entryId","userId","targetKey");
CREATE INDEX "GarageArticleReport_state_createdAt_id_idx" ON "GarageArticleReport"("state","createdAt","id");
CREATE INDEX "GarageArticleReport_userId_createdAt_idx" ON "GarageArticleReport"("userId","createdAt");
CREATE INDEX "GarageArticleReport_commentId_idx" ON "GarageArticleReport"("commentId");
