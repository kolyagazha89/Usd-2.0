ALTER TABLE "MarketProduct" ADD COLUMN "coverUploadId" TEXT;
ALTER TABLE "MarketProduct" ADD CONSTRAINT "MarketProduct_coverUploadId_fkey"
 FOREIGN KEY ("coverUploadId") REFERENCES "MediaUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "MarketProduct_coverUploadId_key" ON "MarketProduct"("coverUploadId");
