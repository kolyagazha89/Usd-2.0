CREATE TYPE "GarageLabSide" AS ENUM ('BEFORE','AFTER');
CREATE TYPE "GarageLabState" AS ENUM ('PENDING','CONFIRMED','DECLINED');
CREATE TABLE "GarageLabConfirmation" (
 "id" TEXT PRIMARY KEY, "stepId" TEXT NOT NULL, "stepVersion" INTEGER NOT NULL,
 "side" "GarageLabSide" NOT NULL, "reading" JSONB NOT NULL, "systemLabel" VARCHAR(180) NOT NULL,
 "evidenceUrl" VARCHAR(500) NOT NULL, "contextNote" VARCHAR(400) NOT NULL DEFAULT '',
 "state" "GarageLabState" NOT NULL DEFAULT 'PENDING',
 "reviewNote" VARCHAR(400), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "resolvedAt" TIMESTAMPTZ(3),
 CONSTRAINT "GarageLabConfirmation_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "GarageProjectStep"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "GarageLabConfirmation_resolution" CHECK (("state"='PENDING')=("resolvedAt" IS NULL))
);
CREATE UNIQUE INDEX "GarageLabConfirmation_stepId_stepVersion_side_key" ON "GarageLabConfirmation" ("stepId","stepVersion",side);
CREATE INDEX "GarageLabConfirmation_state_createdAt_idx" ON "GarageLabConfirmation" (state,"createdAt");
