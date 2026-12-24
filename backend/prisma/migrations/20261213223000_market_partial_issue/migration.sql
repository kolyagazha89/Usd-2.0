ALTER TABLE "MarketOrderLine" ADD COLUMN "issuedQuantity" INTEGER NOT NULL DEFAULT 0;
UPDATE "MarketOrderLine" AS line SET "issuedQuantity"=quantity
FROM "MarketSandboxIssue" AS issue WHERE issue."orderId"=line."orderId" AND issue."issuedAt" IS NOT NULL;
ALTER TABLE "MarketOrderLine" ADD CONSTRAINT "MarketOrderLine_issue_bounds" CHECK ("issuedQuantity">=0 AND "issuedQuantity"<=quantity);

ALTER TABLE "MarketSandboxIssue" ADD COLUMN "consumedAt" TIMESTAMPTZ(3);
UPDATE "MarketSandboxIssue" SET "consumedAt"="issuedAt" WHERE "issuedAt" IS NOT NULL;

ALTER TABLE "MarketStockMovement" ADD COLUMN "operationKey" VARCHAR(36) NOT NULL DEFAULT '';
DROP INDEX "MarketStockMovement_orderId_inventoryId_kind_key";
CREATE UNIQUE INDEX "MarketStockMovement_orderId_inventoryId_kind_operationKey_key"
 ON "MarketStockMovement" ("orderId","inventoryId",kind,"operationKey");
