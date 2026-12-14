CREATE TABLE "MarketIssueGrant" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "warehouseId" TEXT NOT NULL,
 "method" "MarketSandboxMethod" NOT NULL, "eventRef" VARCHAR(128) NOT NULL DEFAULT '',
 "expiresAt" TIMESTAMPTZ(3) NOT NULL, "revokedAt" TIMESTAMPTZ(3),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "MarketIssueGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MarketIssueGrant_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "MarketIssueGrant_scope" CHECK ((method='PICKUP' AND "eventRef"='') OR (method='EVENT' AND "eventRef"<>''))
);
CREATE UNIQUE INDEX "MarketIssueGrant_userId_warehouseId_method_eventRef_key" ON "MarketIssueGrant"("userId","warehouseId","method","eventRef");
CREATE INDEX "MarketIssueGrant_userId_expiresAt_idx" ON "MarketIssueGrant"("userId","expiresAt");
