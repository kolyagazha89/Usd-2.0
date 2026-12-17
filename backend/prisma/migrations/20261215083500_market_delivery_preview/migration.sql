CREATE TABLE "MarketDeliveryPreview" (
    "orderId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    CONSTRAINT "MarketDeliveryPreview_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "MarketDeliveryPreview_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "MarketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
