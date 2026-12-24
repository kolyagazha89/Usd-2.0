-- Additive, central login quota only. No rewrite of existing competition data.
CREATE TABLE "LoginAttemptBucket" (
  "key" TEXT NOT NULL,
  "windowId" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LoginAttemptBucket_pkey" PRIMARY KEY ("key"),
  CONSTRAINT "LoginAttemptBucket_attempts_check" CHECK ("attempts" >= 0)
);
CREATE INDEX "LoginAttemptBucket_expiresAt_idx" ON "LoginAttemptBucket"("expiresAt");
