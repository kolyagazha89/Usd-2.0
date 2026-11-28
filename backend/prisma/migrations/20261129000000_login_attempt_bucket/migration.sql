-- Additive, central login quota only. No rewrite of existing competition data.
CREATE TABLE "LoginAttemptBucket" (
  "key" TEXT NOT NULL,
  "windowId" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL CHECK ("attempts" BETWEEN 1 AND 5),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LoginAttemptBucket_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "LoginAttemptBucket_expiresAt_idx" ON "LoginAttemptBucket"("expiresAt");
