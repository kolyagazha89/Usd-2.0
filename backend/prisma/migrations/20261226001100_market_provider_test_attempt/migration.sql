-- Additive, empty on upgrade. No live orders, balances, stock or customer rows updated.
CREATE TABLE "MarketProviderTestAttempt" (
  "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL REFERENCES "MarketOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ownerId" TEXT NOT NULL, "requestKey" TEXT NOT NULL, "checkoutId" TEXT NOT NULL, "quoteVersion" INTEGER NOT NULL CHECK ("quoteVersion">0),
  "shopId" TEXT NOT NULL, "quote" JSONB NOT NULL, "fiscalPolicy" JSONB NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK ("state" IN ('SUBMITTED','PENDING','SUCCEEDED','LATE_SUCCESS','CANCELED','REVIEW')),
  "fiscalState" TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK ("fiscalState" IN ('UNVERIFIED','REGISTERED','AWAITING','REVIEW')),
  "providerId" TEXT, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "MarketProviderTestAttempt_orderId_key" ON "MarketProviderTestAttempt" ("orderId");
CREATE UNIQUE INDEX "MarketProviderTestAttempt_ownerId_requestKey_key" ON "MarketProviderTestAttempt" ("ownerId", "requestKey");
CREATE UNIQUE INDEX "MarketProviderTestAttempt_shopId_providerId_key" ON "MarketProviderTestAttempt" ("shopId", "providerId");
CREATE FUNCTION usd_test_attempt_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW."id", NEW."orderId", NEW."ownerId", NEW."requestKey", NEW."checkoutId", NEW."quoteVersion", NEW."shopId", NEW."quote", NEW."fiscalPolicy", NEW."createdAt") IS DISTINCT FROM
    (OLD."id", OLD."orderId", OLD."ownerId", OLD."requestKey", OLD."checkoutId", OLD."quoteVersion", OLD."shopId", OLD."quote", OLD."fiscalPolicy", OLD."createdAt") OR (OLD."providerId" IS NOT NULL AND NEW."providerId" IS DISTINCT FROM OLD."providerId") THEN
  RAISE EXCEPTION 'immutable provider test attempt';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER market_provider_test_attempt_identity BEFORE UPDATE ON "MarketProviderTestAttempt" FOR EACH ROW EXECUTE FUNCTION usd_test_attempt_immutable();
