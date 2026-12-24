-- New tables only. Existing lots, movement history, costs and balances are not rewritten.
CREATE TABLE "MarketReceiptDocument" (
  "id" TEXT PRIMARY KEY, "supplierId" TEXT NOT NULL, "warehouseId" TEXT NOT NULL,
  "batchCode" VARCHAR(64) NOT NULL, "receivedOn" VARCHAR(10) NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketReceiptDocument_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "MarketSupplier" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketReceiptDocument_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "MarketWarehouse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketReceiptDocument_requestKey_key" ON "MarketReceiptDocument" ("requestKey");
CREATE UNIQUE INDEX "MarketReceiptDocument_business_key" ON "MarketReceiptDocument" ("supplierId","warehouseId","batchCode");
CREATE INDEX "MarketReceiptDocument_history_idx" ON "MarketReceiptDocument" ("receivedOn","createdAt","id");
CREATE TABLE "MarketReceiptDocumentLine" (
  "documentId" TEXT NOT NULL, "position" INTEGER NOT NULL, "lotId" TEXT NOT NULL,
  CONSTRAINT "MarketReceiptDocumentLine_pkey" PRIMARY KEY ("documentId","position"),
  CONSTRAINT "MarketReceiptDocumentLine_position_check" CHECK ("position" >= 0),
  CONSTRAINT "MarketReceiptDocumentLine_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MarketReceiptDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketReceiptDocumentLine_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "MarketReceivingLot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketReceiptDocumentLine_lotId_key" ON "MarketReceiptDocumentLine" ("lotId");
