-- Durable coalesced post-processing obligation for direct judging writes.
-- Deliberately not cascading on Result: deleting the final result still needs
-- record/rank repair. Deleted stage/class pairs are acknowledged by the worker.
CREATE TABLE "ResultRecalculationJob" (
  "stageId" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "generation" INTEGER NOT NULL DEFAULT 1,
  "recordsGeneration" INTEGER NOT NULL DEFAULT 0,
  "rankingGeneration" INTEGER NOT NULL DEFAULT 0,
  "recordsAttempts" INTEGER NOT NULL DEFAULT 0,
  "rankingAttempts" INTEGER NOT NULL DEFAULT 0,
  "recordsDueAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rankingDueAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResultRecalculationJob_pkey" PRIMARY KEY ("stageId", "classId"),
  CONSTRAINT "ResultRecalculationJob_generations_check" CHECK (
    "generation" > 0 AND "recordsGeneration" BETWEEN 0 AND "generation"
    AND "rankingGeneration" BETWEEN 0 AND "generation"
    AND "recordsAttempts" >= 0 AND "rankingAttempts" >= 0
  )
);
CREATE INDEX "ResultRecalculationJob_recordsDueAt_idx" ON "ResultRecalculationJob" ("recordsDueAt");
CREATE INDEX "ResultRecalculationJob_rankingDueAt_idx" ON "ResultRecalculationJob" ("rankingDueAt");
