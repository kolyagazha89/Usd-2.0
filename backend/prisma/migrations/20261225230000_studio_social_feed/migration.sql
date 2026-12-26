-- Additive, transactional feed keys. Full documents and public permissions stay
-- exclusively in StudioCatalogueReadSource and its established sanitizers.
BEGIN;
CREATE TABLE "StudioFeedWork" (
 "studioId" TEXT COLLATE "C" NOT NULL,
 identity TEXT COLLATE "C" NOT NULL,
 "routeKey" TEXT COLLATE "C" NOT NULL,
 sequence BIGSERIAL NOT NULL UNIQUE,
 present BOOLEAN NOT NULL DEFAULT true,
 "cityKey" TEXT COLLATE "C" NOT NULL,
 "serviceKeys" TEXT[] NOT NULL,
 "searchKey" TEXT NOT NULL,
 PRIMARY KEY ("studioId",identity)
);
CREATE INDEX "StudioFeedWork_present_sequence_idx" ON "StudioFeedWork" (sequence DESC) WHERE present;
CREATE INDEX "StudioFeedWork_city_present_sequence_idx" ON "StudioFeedWork" ("cityKey",sequence DESC) WHERE present;
CREATE INDEX "StudioFeedWork_service_idx" ON "StudioFeedWork" USING GIN ("serviceKeys") WHERE present;
CREATE TABLE "StudioFollow" (
 "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "studioId" TEXT COLLATE "C" NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("userId","studioId")
);
CREATE INDEX "StudioFollow_studioId_idx" ON "StudioFollow"("studioId");

-- Mark old keys absent rather than deleting them: reordering, temporarily
-- hiding, archiving/restoring and switching registry authority must not give
-- an existing stable work a new sort position. No body/photo/owner data live here.
CREATE FUNCTION usd_refresh_studio_feed(studio TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE entry RECORD;
BEGIN
 UPDATE "StudioFeedWork" SET present=false WHERE "studioId"=studio AND present;
 SELECT * INTO entry FROM "StudioCatalogueReadSource" e WHERE e."studioId"=studio
   AND e."directoryCandidate" AND e."unambiguous"
   AND NOT EXISTS (SELECT 1 FROM "StudioCatalogueReadSource" other WHERE other."studioId"=studio AND other."sourcePosition"<>e."sourcePosition")
   LIMIT 1;
 IF NOT FOUND THEN RETURN; END IF;
 INSERT INTO "StudioFeedWork" ("studioId",identity,"routeKey","cityKey","serviceKeys","searchKey",present)
 SELECT studio, identity, min(route), entry."cityKey", service_keys, min(search_key), true FROM (
  SELECT CASE WHEN canonical IS NULL THEN 'route:'||route ELSE 'uuid:'||canonical END identity,
    route, ARRAY(SELECT usd_studio_search_key(s#>>'{}') FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(entry.payload->'studioProfile'->'services')='array'
        THEN entry.payload->'studioProfile'->'services' ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)='string') AS service_keys,
    usd_studio_search_key(concat_ws(' ',entry.payload->>'name',work->>'title',
      entry.payload->'studioProfile'->>'services')) search_key
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(entry.payload->'studioProfile'->'works')='array'
    THEN entry.payload->'studioProfile'->'works' ELSE '[]'::jsonb END) WITH ORDINALITY AS works(work,ord)
  CROSS JOIN LATERAL (
    SELECT CASE WHEN jsonb_typeof(work->'id')='string' AND work->>'id'~*'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
      THEN lower(work->>'id') END AS canonical
  ) ids
  CROSS JOIN LATERAL (
    SELECT CASE WHEN jsonb_typeof(work->'legacyKey')='string' AND work->>'legacyKey'~'^project-[1-8]$'
      THEN work->>'legacyKey' ELSE coalesce(canonical,'project-'||ord) END AS route
  ) routes
  WHERE jsonb_typeof(work)='object'
 ) candidates GROUP BY identity, service_keys HAVING count(*)=1
 ORDER BY identity COLLATE "C"
 ON CONFLICT ("studioId",identity) DO UPDATE SET "routeKey"=EXCLUDED."routeKey",
 "cityKey"=EXCLUDED."cityKey","serviceKeys"=EXCLUDED."serviceKeys","searchKey"=EXCLUDED."searchKey",present=true;
END;
$$;

CREATE FUNCTION usd_studio_feed_after_source() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM usd_refresh_studio_feed(OLD."studioId"); RETURN OLD; END IF;
 IF TG_OP='UPDATE' AND OLD."studioId" IS DISTINCT FROM NEW."studioId" THEN PERFORM usd_refresh_studio_feed(OLD."studioId"); END IF;
 PERFORM usd_refresh_studio_feed(NEW."studioId");
 RETURN NEW;
END;
$$;
-- Match the existing source lock hierarchy so old and new writers cannot
-- commit a change between initial projection and trigger installation.
LOCK TABLE "SiteSettings" IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE "StudioRegistry" IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE "StudioCatalogEntry" IN SHARE ROW EXCLUSIVE MODE;
SELECT usd_refresh_studio_feed(ids."studioId") FROM (SELECT DISTINCT "studioId" FROM "StudioCatalogueReadSource" ORDER BY "studioId") ids;
CREATE TRIGGER "StudioCatalogEntry_refresh_feed" AFTER INSERT OR UPDATE OR DELETE ON "StudioCatalogEntry"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_feed_after_source();
CREATE TRIGGER "StudioRegistry_refresh_feed" AFTER INSERT OR UPDATE OR DELETE ON "StudioRegistry"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_feed_after_source();
COMMIT;
