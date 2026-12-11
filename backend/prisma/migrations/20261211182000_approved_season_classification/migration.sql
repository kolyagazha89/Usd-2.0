CREATE TABLE "SeasonClassification" (
  "id" TEXT PRIMARY KEY,
  "seasonId" TEXT NOT NULL REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "classId" TEXT NOT NULL REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "protocolUrl" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMPTZ(3),
  "closedAt" TIMESTAMPTZ(3),
  CONSTRAINT "SeasonClassification_close_after_publish" CHECK ("closedAt" IS NULL OR ("publishedAt" IS NOT NULL AND "closedAt" >= "publishedAt"))
);
CREATE INDEX "SeasonClassification_seasonId_classId_createdAt_idx" ON "SeasonClassification"("seasonId", "classId", "createdAt");
CREATE UNIQUE INDEX "SeasonClassification_one_public" ON "SeasonClassification"("seasonId", "classId")
  WHERE "publishedAt" IS NOT NULL AND "closedAt" IS NULL;

CREATE TABLE "SeasonClassificationEntry" (
  "classificationId" TEXT NOT NULL REFERENCES "SeasonClassification"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "participantId" TEXT NOT NULL REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "place" INTEGER NOT NULL CHECK ("place" BETWEEN 1 AND 3),
  PRIMARY KEY ("classificationId", "place"),
  UNIQUE ("classificationId", "participantId")
);
CREATE INDEX "SeasonClassificationEntry_participantId_idx" ON "SeasonClassificationEntry"("participantId");
