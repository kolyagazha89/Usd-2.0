-- Reader-first snapshot format; historical programmes remain untouched.
ALTER TABLE "StageMetadata" ADD COLUMN "publishedBassRaceClassesV2" JSONB;
ALTER TABLE "StageMetadata" ADD COLUMN "protectedBassRaceClassIdsV2" JSONB;

-- Old readers only see the NULL V1 column and therefore cannot award King
-- for a V2 final. Old writers must never silently downgrade a V2 programme.
-- An empty V2 array with NULL timestamp is a deliberately invalidated marker.
ALTER TABLE "StageMetadata"
  ADD CONSTRAINT "StageMetadata_bassrace_programme_v2_isolation_check"
  CHECK (("publishedBassRaceClassesV2" IS NULL AND "protectedBassRaceClassIdsV2" IS NULL) OR (
    "publishedBassRaceClassesV2" IS NOT NULL AND "protectedBassRaceClassIdsV2" IS NOT NULL
    AND "publishedBassRaceClasses" IS NULL
    AND jsonb_typeof("publishedBassRaceClassesV2") = 'array'
    AND jsonb_typeof("protectedBassRaceClassIdsV2") = 'array'
    AND "publishedBassRaceClassesV2" <@ "protectedBassRaceClassIdsV2"
    AND ("programPublishedAt" IS NOT NULL OR "publishedBassRaceClassesV2" = '[]'::jsonb)
  ));
