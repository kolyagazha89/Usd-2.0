CREATE TABLE "StageMetadata" (
  "stageId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'REGULAR',
  "publishedBassRaceClasses" JSONB,
  "programPublishedAt" TIMESTAMPTZ(3),
  CONSTRAINT "StageMetadata_pkey" PRIMARY KEY ("stageId"),
  CONSTRAINT "StageMetadata_kind_check" CHECK ("kind" IN ('OPENING', 'REGULAR', 'FINAL', 'WINTER_CUP')),
  CONSTRAINT "StageMetadata_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "SeasonActiveFinal" (
  "seasonId" TEXT NOT NULL,
  "stageId" TEXT NOT NULL,
  CONSTRAINT "SeasonActiveFinal_pkey" PRIMARY KEY ("seasonId"),
  CONSTRAINT "SeasonActiveFinal_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SeasonActiveFinal_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SeasonActiveFinal_stageId_key" ON "SeasonActiveFinal" ("stageId");
