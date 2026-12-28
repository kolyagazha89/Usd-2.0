-- Dormant statutory marking foundation. No existing stock or order row is changed.
CREATE TABLE "MarketSkuMarkingApproval" (
  "id" TEXT PRIMARY KEY,
  "skuId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL,
  "factsHash" VARCHAR(64) NOT NULL,
  "decision" VARCHAR(16) NOT NULL,
  "tnVed" VARCHAR(10),
  "okpd2" VARCHAR(12),
  "gtin" VARCHAR(14),
  "evidenceRef" VARCHAR(200) NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketSkuMarkingApproval_revision_nonnegative" CHECK ("revision" >= 0),
  CONSTRAINT "MarketSkuMarkingApproval_decision_check" CHECK ("decision" IN ('REQUIRED','NOT_REQUIRED')),
  CONSTRAINT "MarketSkuMarkingApproval_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketSkuMarkingApproval_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketSkuMarkingApproval_requestKey_key" ON "MarketSkuMarkingApproval" ("requestKey");
CREATE UNIQUE INDEX "MarketSkuMarkingApproval_skuId_revision_key" ON "MarketSkuMarkingApproval" ("skuId", "revision");
CREATE INDEX "MarketSkuMarkingApproval_actorUserId_idx" ON "MarketSkuMarkingApproval" ("actorUserId");
CREATE TABLE "MarketMarkingGtinBinding" (
  "gtin" VARCHAR(14) PRIMARY KEY,
  "skuId" TEXT NOT NULL,
  CONSTRAINT "MarketMarkingGtinBinding_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkingGtinBinding_skuId_key" ON "MarketMarkingGtinBinding" ("skuId");
CREATE TABLE "MarketMarkedReceiptProof" (
  "id" TEXT PRIMARY KEY,
  "documentId" TEXT NOT NULL,
  "source" VARCHAR(16) NOT NULL,
  "environment" VARCHAR(16) NOT NULL,
  "externalDocumentId" VARCHAR(128) NOT NULL,
  "scopeHash" VARCHAR(64) NOT NULL,
  "observedAt" TIMESTAMPTZ(3) NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketMarkedReceiptProof_source_check" CHECK ("source" IN ('CHZ','EDO')),
  CONSTRAINT "MarketMarkedReceiptProof_environment_check" CHECK ("environment" IN ('FIXTURE','PRODUCTION')),
  CONSTRAINT "MarketMarkedReceiptProof_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MarketReceiptDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedReceiptProof_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkedReceiptProof_documentId_key" ON "MarketMarkedReceiptProof" ("documentId");
CREATE UNIQUE INDEX "MarketMarkedReceiptProof_external_ref_key" ON "MarketMarkedReceiptProof" ("source", "environment", "externalDocumentId");
CREATE INDEX "MarketMarkedReceiptProof_actorUserId_idx" ON "MarketMarkedReceiptProof" ("actorUserId");
CREATE TABLE "MarketMarkedUnit" (
  "id" TEXT PRIMARY KEY,
  "identityHash" VARCHAR(64) NOT NULL,
  "encryptedCode" VARCHAR(240) NOT NULL,
  "approvalId" TEXT NOT NULL,
  "lotId" TEXT NOT NULL,
  "inventoryId" TEXT NOT NULL,
  "receiptProofId" TEXT,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketMarkedUnit_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "MarketSkuMarkingApproval" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnit_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "MarketReceivingLot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnit_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnit_receiptProofId_fkey" FOREIGN KEY ("receiptProofId") REFERENCES "MarketMarkedReceiptProof" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnit_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkedUnit_identityHash_key" ON "MarketMarkedUnit" ("identityHash");
CREATE INDEX "MarketMarkedUnit_lotId_idx" ON "MarketMarkedUnit" ("lotId");
CREATE INDEX "MarketMarkedUnit_inventoryId_idx" ON "MarketMarkedUnit" ("inventoryId");
CREATE INDEX "MarketMarkedUnit_approvalId_idx" ON "MarketMarkedUnit" ("approvalId");
CREATE INDEX "MarketMarkedUnit_receiptProofId_idx" ON "MarketMarkedUnit" ("receiptProofId");
CREATE INDEX "MarketMarkedUnit_actorUserId_idx" ON "MarketMarkedUnit" ("actorUserId");
CREATE TABLE "MarketMarkedVerification" (
  "id" TEXT PRIMARY KEY,
  "unitId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL,
  "source" VARCHAR(16) NOT NULL,
  "environment" VARCHAR(16) NOT NULL,
  "decision" VARCHAR(16) NOT NULL,
  "externalState" VARCHAR(32),
  "providerReference" VARCHAR(128),
  "observedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "actorUserId" TEXT,
  CONSTRAINT "MarketMarkedVerification_sequence_nonnegative" CHECK ("sequence" >= 0),
  CONSTRAINT "MarketMarkedVerification_source_check" CHECK ("source" IN ('CHZ','YOOKASSA')),
  CONSTRAINT "MarketMarkedVerification_environment_check" CHECK ("environment" IN ('FIXTURE','PRODUCTION')),
  CONSTRAINT "MarketMarkedVerification_decision_check" CHECK ("decision" IN ('PENDING','ALLOWED','PROHIBITED','UNKNOWN')),
  CONSTRAINT "MarketMarkedVerification_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MarketMarkedUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedVerification_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkedVerification_requestKey_key" ON "MarketMarkedVerification" ("requestKey");
CREATE UNIQUE INDEX "MarketMarkedVerification_unitId_sequence_key" ON "MarketMarkedVerification" ("unitId", "sequence");
CREATE INDEX "MarketMarkedVerification_actorUserId_idx" ON "MarketMarkedVerification" ("actorUserId");
CREATE TABLE "MarketMarkedUnitClaim" (
  "unitId" TEXT PRIMARY KEY,
  "lineId" TEXT NOT NULL,
  "verificationId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketMarkedUnitClaim_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MarketMarkedUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnitClaim_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "MarketCommercialOrderLine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnitClaim_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "MarketMarkedVerification" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnitClaim_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkedUnitClaim_verificationId_key" ON "MarketMarkedUnitClaim" ("verificationId");
CREATE INDEX "MarketMarkedUnitClaim_lineId_idx" ON "MarketMarkedUnitClaim" ("lineId");
CREATE INDEX "MarketMarkedUnitClaim_actorUserId_idx" ON "MarketMarkedUnitClaim" ("actorUserId");
CREATE TABLE "MarketMarkedUnitPosition" (
  "unitId" TEXT PRIMARY KEY,
  "inventoryId" TEXT,
  "transitLineId" TEXT,
  "revision" INTEGER NOT NULL,
  CONSTRAINT "MarketMarkedUnitPosition_revision_nonnegative" CHECK ("revision" >= 0),
  CONSTRAINT "MarketMarkedUnitPosition_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MarketMarkedUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnitPosition_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MarketInventory" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedUnitPosition_transitLineId_fkey" FOREIGN KEY ("transitLineId") REFERENCES "MarketTransferDocumentLine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MarketMarkedUnitPosition_inventoryId_idx" ON "MarketMarkedUnitPosition" ("inventoryId");
CREATE INDEX "MarketMarkedUnitPosition_transitLineId_idx" ON "MarketMarkedUnitPosition" ("transitLineId");
CREATE TABLE "MarketMarkedTransferEvent" (
  "unitId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "movementId" TEXT NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketMarkedTransferEvent_pkey" PRIMARY KEY ("unitId", "revision"),
  CONSTRAINT "MarketMarkedTransferEvent_revision_nonnegative" CHECK ("revision" >= 0),
  CONSTRAINT "MarketMarkedTransferEvent_kind_check" CHECK ("kind" IN ('DISPATCH','RECEIVE','RETURN')),
  CONSTRAINT "MarketMarkedTransferEvent_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MarketMarkedUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketMarkedTransferEvent_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "MarketTransferOperationLine" ("movementId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketMarkedTransferEvent_unitId_movementId_key" ON "MarketMarkedTransferEvent" ("unitId", "movementId");
CREATE INDEX "MarketMarkedTransferEvent_movementId_idx" ON "MarketMarkedTransferEvent" ("movementId");
CREATE TABLE "MarketSkuFiscalApproval" (
  "id" TEXT PRIMARY KEY,
  "skuId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL,
  "policyVersion" VARCHAR(128) NOT NULL,
  "vatCode" INTEGER NOT NULL,
  "markingApprovalId" TEXT NOT NULL,
  "factsHash" VARCHAR(64) NOT NULL,
  "evidenceRef" VARCHAR(200) NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "MarketSkuFiscalApproval_revision_nonnegative" CHECK ("revision" >= 0),
  CONSTRAINT "MarketSkuFiscalApproval_vatCode_check" CHECK ("vatCode">=1 AND "vatCode"<=12),
  CONSTRAINT "MarketSkuFiscalApproval_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketSkuFiscalApproval_markingApprovalId_fkey" FOREIGN KEY ("markingApprovalId") REFERENCES "MarketSkuMarkingApproval" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketSkuFiscalApproval_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketSkuFiscalApproval_requestKey_key" ON "MarketSkuFiscalApproval" ("requestKey");
CREATE UNIQUE INDEX "MarketSkuFiscalApproval_skuId_revision_key" ON "MarketSkuFiscalApproval" ("skuId", "revision");
CREATE INDEX "MarketSkuFiscalApproval_actorUserId_idx" ON "MarketSkuFiscalApproval" ("actorUserId");
CREATE INDEX "MarketSkuFiscalApproval_markingApprovalId_idx" ON "MarketSkuFiscalApproval" ("markingApprovalId");
