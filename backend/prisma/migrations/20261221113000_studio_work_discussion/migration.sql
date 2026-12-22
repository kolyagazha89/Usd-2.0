-- CreateTable
CREATE TABLE "StudioWorkReaction" (
    "topic" VARCHAR(180) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "StudioWorkReaction_pkey" PRIMARY KEY ("topic","userId")
);

-- CreateTable
CREATE TABLE "StudioWorkComment" (
    "id" TEXT NOT NULL,
    "topic" VARCHAR(180) NOT NULL,
    "userId" TEXT NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "requestIntent" VARCHAR(64) NOT NULL,
    "body" VARCHAR(1200) NOT NULL,
    "state" VARCHAR(8) NOT NULL DEFAULT 'VISIBLE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "isReply" BOOLEAN NOT NULL DEFAULT false,
    "rootId" TEXT,
    "targetId" TEXT,

    CONSTRAINT "StudioWorkComment_state_check" CHECK ("state" IN ('VISIBLE','REMOVED','HIDDEN')),
    CONSTRAINT "StudioWorkComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudioCommentReaction" (
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "StudioCommentReaction_pkey" PRIMARY KEY ("commentId","userId")
);

-- CreateTable
CREATE TABLE "StudioCommentReport" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" VARCHAR(5) NOT NULL,
    "note" VARCHAR(600) NOT NULL DEFAULT '',
    "state" VARCHAR(6) NOT NULL DEFAULT 'OPEN',
    "decision" VARCHAR(7),
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioCommentReport_reason_check" CHECK ("reason" IN ('SPAM','ABUSE','OTHER')),
    CONSTRAINT "StudioCommentReport_state_check" CHECK ("state" IN ('OPEN','CLOSED')),
    CONSTRAINT "StudioCommentReport_decision_check" CHECK ("decision" IN ('DISMISS','HIDE')),
    CONSTRAINT "StudioCommentReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudioWorkReaction_userId_idx" ON "StudioWorkReaction"("userId");

-- CreateIndex
CREATE INDEX "StudioWorkComment_topic_isReply_rootId_state_createdAt_id_idx" ON "StudioWorkComment"("topic", "isReply", "rootId", "state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "StudioWorkComment_userId_createdAt_idx" ON "StudioWorkComment"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "StudioWorkComment_rootId_idx" ON "StudioWorkComment"("rootId");

-- CreateIndex
CREATE INDEX "StudioWorkComment_targetId_idx" ON "StudioWorkComment"("targetId");

-- CreateIndex
CREATE UNIQUE INDEX "StudioWorkComment_topic_userId_requestKey_key" ON "StudioWorkComment"("topic", "userId", "requestKey");

-- CreateIndex
CREATE INDEX "StudioCommentReaction_userId_idx" ON "StudioCommentReaction"("userId");

-- CreateIndex
CREATE INDEX "StudioCommentReport_state_createdAt_id_idx" ON "StudioCommentReport"("state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "StudioCommentReport_userId_createdAt_idx" ON "StudioCommentReport"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudioCommentReport_commentId_userId_key" ON "StudioCommentReport"("commentId", "userId");

-- AddForeignKey
ALTER TABLE "StudioWorkReaction" ADD CONSTRAINT "StudioWorkReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioWorkComment" ADD CONSTRAINT "StudioWorkComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioWorkComment" ADD CONSTRAINT "StudioWorkComment_rootId_fkey" FOREIGN KEY ("rootId") REFERENCES "StudioWorkComment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioWorkComment" ADD CONSTRAINT "StudioWorkComment_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "StudioWorkComment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioCommentReaction" ADD CONSTRAINT "StudioCommentReaction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "StudioWorkComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioCommentReaction" ADD CONSTRAINT "StudioCommentReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioCommentReport" ADD CONSTRAINT "StudioCommentReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "StudioWorkComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioCommentReport" ADD CONSTRAINT "StudioCommentReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
