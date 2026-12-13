CREATE TABLE "GarageCalculation" (
 "id" TEXT NOT NULL, "carId" TEXT NOT NULL, "ownerUserId" TEXT NOT NULL, "ownerParticipantId" TEXT NOT NULL,
 "requestKey" VARCHAR(36) NOT NULL, "kind" VARCHAR(24) NOT NULL, "title" VARCHAR(120) NOT NULL,
 "formulaVersion" VARCHAR(32) NOT NULL, "input" JSONB NOT NULL, "output" JSONB NOT NULL, "assumption" VARCHAR(48) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "GarageCalculation_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageCalculation_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageCalculation_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageCalculation_carId_ownerUserId_requestKey_key" ON "GarageCalculation"("carId","ownerUserId","requestKey");
CREATE INDEX "GarageCalculation_carId_ownerUserId_createdAt_id_idx" ON "GarageCalculation"("carId","ownerUserId","createdAt","id");
CREATE INDEX "GarageCalculation_ownerUserId_idx" ON "GarageCalculation"("ownerUserId");
