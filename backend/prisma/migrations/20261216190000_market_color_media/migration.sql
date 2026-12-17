CREATE TABLE "MarketProductColorMedia" (
    "productId" TEXT NOT NULL,
    "colorKey" TEXT NOT NULL,
    "displayColor" VARCHAR(54) NOT NULL,
    "swatchHex" VARCHAR(7),
    "photoUploadId" TEXT,
    CONSTRAINT "MarketProductColorMedia_pkey" PRIMARY KEY ("productId", "colorKey"),
    CONSTRAINT "MarketProductColorMedia_productId_fkey" FOREIGN KEY ("productId") REFERENCES "MarketProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MarketProductColorMedia_photoUploadId_fkey" FOREIGN KEY ("photoUploadId") REFERENCES "MediaUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "MarketProductColorMedia_photoUploadId_idx" ON "MarketProductColorMedia"("photoUploadId");
