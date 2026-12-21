-- Only new tables and indexes. Existing ledger and legacy transfer tables are not rewritten.
CREATE TABLE "MarketTransferDocument" (
  "id" TEXT PRIMARY KEY, "fromId" TEXT NOT NULL, "toId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketTransferDocument_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "MarketWarehouse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferDocument_toId_fkey" FOREIGN KEY ("toId") REFERENCES "MarketWarehouse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MarketTransferDocument_history_idx" ON "MarketTransferDocument" ("createdAt","id");
CREATE INDEX "MarketTransferDocument_to_idx" ON "MarketTransferDocument" ("toId");
CREATE TABLE "MarketTransferDocumentLine" (
  "id" TEXT PRIMARY KEY, "documentId" TEXT NOT NULL, "skuId" TEXT NOT NULL,
  "position" INTEGER NOT NULL, "sentQuantity" INTEGER NOT NULL,
  CONSTRAINT "MarketTransferDocumentLine_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MarketTransferDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferDocumentLine_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "MarketSku" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferDocumentLine_position_check" CHECK ("position" >= 0),
  CONSTRAINT "MarketTransferDocumentLine_sent_check" CHECK ("sentQuantity" >= 0)
);
CREATE UNIQUE INDEX "MarketTransferDocumentLine_identity" ON "MarketTransferDocumentLine" ("id","documentId");
CREATE UNIQUE INDEX "MarketTransferDocumentLine_document_sku" ON "MarketTransferDocumentLine" ("documentId","skuId");
CREATE UNIQUE INDEX "MarketTransferDocumentLine_document_position" ON "MarketTransferDocumentLine" ("documentId","position");
CREATE TABLE "MarketTransferOperation" (
  "id" TEXT PRIMARY KEY, "documentId" TEXT NOT NULL, "kind" VARCHAR(16) NOT NULL,
  "requestKey" VARCHAR(36) NOT NULL, "reason" VARCHAR(240) NOT NULL, "sequence" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketTransferOperation_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MarketTransferDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferOperation_sequence_check" CHECK ("sequence" >= 0),
  CONSTRAINT "MarketTransferOperation_kind_check" CHECK ("kind" IN ('DISPATCH','RECEIVE','RETURN'))
);
CREATE UNIQUE INDEX "MarketTransferOperation_identity" ON "MarketTransferOperation" ("id","documentId");
CREATE UNIQUE INDEX "MarketTransferOperation_requestKey_key" ON "MarketTransferOperation" ("requestKey");
CREATE UNIQUE INDEX "MarketTransferOperation_sequence_key" ON "MarketTransferOperation" ("documentId","sequence");
CREATE TABLE "MarketTransferOperationLine" (
  "operationId" TEXT NOT NULL, "lineId" TEXT NOT NULL, "documentId" TEXT NOT NULL,
  "movementId" TEXT NOT NULL, "quantity" INTEGER NOT NULL, "remainingAfter" INTEGER NOT NULL,
  CONSTRAINT "MarketTransferOperationLine_pkey" PRIMARY KEY ("operationId","lineId"),
  CONSTRAINT "MarketTransferOperationLine_quantity_check" CHECK ("quantity" >= 0),
  CONSTRAINT "MarketTransferOperationLine_remaining_check" CHECK ("remainingAfter" >= 0),
  CONSTRAINT "MarketTransferOperationLine_operationId_documentId_fkey" FOREIGN KEY ("operationId","documentId") REFERENCES "MarketTransferOperation" ("id","documentId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferOperationLine_lineId_documentId_fkey" FOREIGN KEY ("lineId","documentId") REFERENCES "MarketTransferDocumentLine" ("id","documentId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketTransferOperationLine_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "MarketStockMovement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MarketTransferOperationLine_movementId_key" ON "MarketTransferOperationLine" ("movementId");
CREATE INDEX "MarketTransferOperationLine_line_idx" ON "MarketTransferOperationLine" ("lineId","documentId");
