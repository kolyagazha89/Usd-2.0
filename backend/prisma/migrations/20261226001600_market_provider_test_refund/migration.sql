CREATE TABLE "MarketProviderTestRefund" (
 "id" TEXT PRIMARY KEY, "attemptId" TEXT NOT NULL UNIQUE REFERENCES "MarketProviderTestAttempt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL, "reason" VARCHAR(240) NOT NULL,
 "totalMinor" INTEGER NOT NULL CHECK ("totalMinor" > 0), "shopId" TEXT NOT NULL, "paymentId" TEXT NOT NULL,
 "providerId" TEXT, "receiptId" TEXT, "state" TEXT NOT NULL DEFAULT 'SUBMITTED',
 "fiscalState" TEXT NOT NULL DEFAULT 'UNVERIFIED', "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CHECK ("state" IN ('SUBMITTED','PENDING','SUCCEEDED','CANCELED','REVIEW')),
 CHECK ("fiscalState" IN ('UNVERIFIED','AWAITING','REGISTERED','REVIEW')),
 CHECK ("fiscalState" <> 'REGISTERED' OR ("providerId" IS NOT NULL AND "receiptId" IS NOT NULL)),
 UNIQUE ("actorId","requestKey"), UNIQUE ("shopId","providerId"), UNIQUE ("shopId","receiptId")
);
