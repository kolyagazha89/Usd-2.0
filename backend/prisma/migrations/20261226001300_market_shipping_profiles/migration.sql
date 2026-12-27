-- Additive, empty by design. No rewrite of articles, SKUs, inventory or orders.
CREATE TABLE "MarketSkuShippingProfile" (
    "skuId" TEXT PRIMARY KEY REFERENCES "MarketSku"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "packageMode" VARCHAR(16) NOT NULL,
    "grossWeightGrams" INTEGER, "lengthCm" INTEGER, "widthCm" INTEGER, "heightCm" INTEGER,
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketSkuShippingProfile_shape" CHECK (
      ("packageMode" = 'UNMEASURED' AND num_nonnulls("grossWeightGrams","lengthCm","widthCm","heightCm") = 0)
      OR ("packageMode" = 'SEALED_UNIT' AND num_nonnulls("grossWeightGrams","lengthCm","widthCm","heightCm") = 4
         AND "grossWeightGrams" BETWEEN 1 AND 2000000 AND "lengthCm" BETWEEN 1 AND 3000
         AND "widthCm" BETWEEN 1 AND 3000 AND "heightCm" BETWEEN 1 AND 3000)
    )
);
CREATE TABLE "MarketWarehouseShippingOrigin" (
    "warehouseId" TEXT PRIMARY KEY REFERENCES "MarketWarehouse"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "carrier" VARCHAR(12) NOT NULL CHECK ("carrier" = 'CDEK'),
    "dispatchMode" VARCHAR(16) NOT NULL,
    "cityCode" INTEGER, "pointCode" VARCHAR(32), "originAddress" VARCHAR(300),
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketWarehouseShippingOrigin_shape" CHECK (
      ("dispatchMode" = 'DISABLED' AND num_nonnulls("cityCode","pointCode","originAddress") = 0)
      OR ("cityCode" IS NOT NULL AND "cityCode" > 0 AND
          (("dispatchMode" = 'DROP_OFF' AND "originAddress" IS NULL AND "pointCode" IS NOT NULL AND "pointCode" ~ '^[A-Za-z0-9_-]{1,32}$')
          OR ("dispatchMode" = 'COURIER_PICKUP' AND "pointCode" IS NULL AND "originAddress" IS NOT NULL AND length(btrim("originAddress")) >= 5 AND "originAddress" !~ '[[:cntrl:]]')))
    )
);
