CREATE TYPE "EquipmentReviewState" AS ENUM ('PENDING','PUBLISHED','HIDDEN');
CREATE TABLE "EquipmentReview" (
 "id" TEXT PRIMARY KEY, "catalogId" VARCHAR(128) NOT NULL, "userId" TEXT NOT NULL, "rating" INTEGER NOT NULL,
 "body" VARCHAR(2000) NOT NULL, "revision" INTEGER NOT NULL DEFAULT 1,
 "state" "EquipmentReviewState" NOT NULL DEFAULT 'PENDING', "decisionReason" VARCHAR(240),
 "publishedAt" TIMESTAMPTZ(3), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "EquipmentReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "EquipmentReview_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
 CONSTRAINT "EquipmentReview_public_check" CHECK (("state" = 'PUBLISHED') = ("publishedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "EquipmentReview_catalogId_userId_key" ON "EquipmentReview"("catalogId","userId");
CREATE INDEX "EquipmentReview_catalogId_state_publishedAt_idx" ON "EquipmentReview"("catalogId","state","publishedAt");
CREATE INDEX "EquipmentReview_state_updatedAt_idx" ON "EquipmentReview"("state","updatedAt");
