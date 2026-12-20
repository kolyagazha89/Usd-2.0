-- Only new tables and indexes. Existing comments, likes and moderation records are not rewritten.
CREATE TABLE "GarageCommentThreadReply" (
 "commentId" TEXT NOT NULL, "rootId" TEXT NOT NULL, "replyToId" TEXT, "hidden" BOOLEAN NOT NULL DEFAULT false,
 CONSTRAINT "GarageCommentThreadReply_pkey" PRIMARY KEY ("commentId"),
 CONSTRAINT "GarageCommentThreadReply_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "GarageArticleComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageCommentThreadReply_rootId_fkey" FOREIGN KEY ("rootId") REFERENCES "GarageArticleComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageCommentThreadReply_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "GarageArticleComment"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "GarageCommentThreadReply_rootId_hidden_idx" ON "GarageCommentThreadReply"("rootId","hidden");
CREATE INDEX "GarageCommentThreadReply_replyToId_idx" ON "GarageCommentThreadReply"("replyToId");

CREATE TABLE "GarageCommentReaction" (
 "commentId" TEXT NOT NULL, "userId" TEXT NOT NULL,
 CONSTRAINT "GarageCommentReaction_pkey" PRIMARY KEY ("commentId","userId"),
 CONSTRAINT "GarageCommentReaction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "GarageArticleComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageCommentReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "GarageCommentReaction_userId_idx" ON "GarageCommentReaction"("userId");

-- Old releases do not see or resolve reply complaints; moderation remains durable across rollback.
CREATE TABLE "GarageCommentReplyReport" (
 "id" TEXT NOT NULL, "commentId" TEXT NOT NULL, "userId" TEXT NOT NULL,
 "reason" VARCHAR(16) NOT NULL, "note" VARCHAR(600) NOT NULL DEFAULT '',
 "state" VARCHAR(16) NOT NULL DEFAULT 'OPEN', "decision" VARCHAR(16),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "resolvedAt" TIMESTAMPTZ(3),
 CONSTRAINT "GarageCommentReplyReport_reason_check" CHECK ("reason" IN ('SPAM','ABUSE','OTHER')),
 CONSTRAINT "GarageCommentReplyReport_state_check" CHECK ("state" IN ('OPEN','CLOSED')),
 CONSTRAINT "GarageCommentReplyReport_decision_check" CHECK ("decision" IN ('DISMISS','HIDE')),
 CONSTRAINT "GarageCommentReplyReport_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageCommentReplyReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "GarageCommentThreadReply"("commentId") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageCommentReplyReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageCommentReplyReport_commentId_userId_key" ON "GarageCommentReplyReport"("commentId","userId");
CREATE INDEX "GarageCommentReplyReport_state_createdAt_id_idx" ON "GarageCommentReplyReport"("state","createdAt","id");
CREATE INDEX "GarageCommentReplyReport_userId_createdAt_idx" ON "GarageCommentReplyReport"("userId","createdAt");
