-- Personal garage notes only; never join these readings to competition results.
CREATE TABLE "GarageProjectStep" (
 "id" TEXT NOT NULL, "carId" TEXT NOT NULL, "ownerParticipantId" TEXT NOT NULL, "ownerUserId" TEXT NOT NULL,
 "requestKey" VARCHAR(36) NOT NULL, "title" VARCHAR(120) NOT NULL, "happenedOn" VARCHAR(10) NOT NULL,
 "note" VARCHAR(1200) NOT NULL DEFAULT '', "version" INTEGER NOT NULL DEFAULT 1,
 "beforeVersionId" TEXT, "afterVersionId" TEXT, "beforeVersionLabel" TEXT, "afterVersionLabel" TEXT,
 "beforeRead" JSONB, "afterRead" JSONB, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "GarageProjectStep_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "GarageProjectStep_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageProjectStep_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GarageProjectStep_carId_ownerParticipantId_requestKey_key" ON "GarageProjectStep"("carId","ownerParticipantId","requestKey");
CREATE INDEX "GarageProjectStep_carId_ownerParticipantId_happenedOn_id_idx" ON "GarageProjectStep"("carId","ownerParticipantId","happenedOn","id");
CREATE INDEX "GarageProjectStep_ownerUserId_idx" ON "GarageProjectStep"("ownerUserId");
