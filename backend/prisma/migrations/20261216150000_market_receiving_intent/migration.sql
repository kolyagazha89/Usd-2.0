-- Nullable scalar additions without defaults preserve old orders and writers.
-- The reservation service validates the receiving method and stage pair.
ALTER TABLE "MarketOrder" ADD COLUMN "receivingMethod" VARCHAR(16);
ALTER TABLE "MarketOrder" ADD COLUMN "receivingStageId" TEXT;
