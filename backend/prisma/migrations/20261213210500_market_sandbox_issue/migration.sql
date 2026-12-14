-- Isolated Market pilot only. A redeemable code is never stored in clear text.
ALTER TYPE "MarketMovementKind" ADD VALUE 'ISSUE';
CREATE TABLE "MarketSandboxIssue" (
 "orderId" TEXT PRIMARY KEY,
 "pinDigest" VARCHAR(64) NOT NULL,
 "salt" VARCHAR(36) NOT NULL,
 "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0,
 "issuedAt" TIMESTAMPTZ(3),
 "issuedById" TEXT,
 CONSTRAINT "MarketSandboxIssue_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxIssue_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "MarketSandboxIssue_attempts_check" CHECK ("attempts" BETWEEN 0 AND 5)
);
