-- Additive, dormant per-studio write source. No studio is activated by migration.
-- The former SiteSettings row remains byte-for-byte JSONB-equivalent, including
-- historical work aliases and unknown fields. Activation requires an explicit
-- later operator/deployment-floor decision; there is no public activation API.
BEGIN;
CREATE TABLE "StudioRegistry" (
 "studioId" TEXT COLLATE "C" PRIMARY KEY,
 "applicationId" TEXT NOT NULL UNIQUE REFERENCES "StudioApplication"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 "active" BOOLEAN NOT NULL DEFAULT false,
 "legacySnapshot" JSONB NOT NULL,
 "payload" JSONB NOT NULL,
 "activatedAt" TIMESTAMPTZ(3),
 "directoryCandidate" BOOLEAN NOT NULL,
 "publicCertified" BOOLEAN NOT NULL,
 "verifiedOn" TEXT NOT NULL,
 "cityKey" TEXT COLLATE "C" NOT NULL,
 "displayCity" TEXT NOT NULL,
 "nameKey" TEXT COLLATE "C" NOT NULL,
 "searchKeys" TEXT[] NOT NULL,
 "sortOrder" DOUBLE PRECISION NOT NULL,
 "publicMeta" JSONB NOT NULL,
 CONSTRAINT "StudioRegistry_identity" CHECK ("studioId"='studio-'||"applicationId"),
 CONSTRAINT "StudioRegistry_activation" CHECK (active=("activatedAt" IS NOT NULL))
);
CREATE INDEX "StudioRegistry_active_directory_city_idx" ON "StudioRegistry" (active,"directoryCandidate","cityKey","sortOrder","nameKey","studioId");
CREATE INDEX "StudioRegistry_active_directory_sort_idx" ON "StudioRegistry" (active,"directoryCandidate","sortOrder","nameKey","studioId");

CREATE FUNCTION usd_studio_registry_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE projected RECORD; source JSONB; matched INTEGER; exact_matches INTEGER;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.active THEN RAISE EXCEPTION 'Activated studio registry is immutable in identity' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD."studioId"<>NEW."studioId" OR OLD."applicationId"<>NEW."applicationId" THEN
   RAISE EXCEPTION 'Studio registry identity cannot be replaced' USING ERRCODE='23514'; END IF;
  IF OLD.active AND (NOT NEW.active OR OLD."legacySnapshot" IS DISTINCT FROM NEW."legacySnapshot" OR OLD."activatedAt" IS DISTINCT FROM NEW."activatedAt") THEN
   RAISE EXCEPTION 'Activated studio authority cannot revert to a historical snapshot' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.active AND (TG_OP='INSERT' OR NOT OLD.active) THEN
  -- A current application binary must never incidentally activate a legacy
  -- studio during a profile save. The future signed cutover procedure uses a
  -- transaction-local guard after verifying its rollback reader floor.
  IF current_setting('usd.studio_registry_cutover',true) IS DISTINCT FROM 'studio-registry-v1-approved' THEN
   RAISE EXCEPTION 'Studio registry cutover has not been explicitly authorized' USING ERRCODE='23514'; END IF;
  SELECT partners INTO source FROM "SiteSettings" WHERE id='default' FOR UPDATE;
  SELECT count(*)::INTEGER,count(*) FILTER(WHERE value=NEW."legacySnapshot")::INTEGER INTO matched,exact_matches
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source)='array' THEN source ELSE '[]'::jsonb END) value
   WHERE jsonb_typeof(value)='object' AND jsonb_typeof(value->'id')='string' AND value->>'id'=NEW."studioId";
  IF matched<>1 OR exact_matches<>1 OR NEW.payload IS DISTINCT FROM NEW."legacySnapshot" OR NOT EXISTS (
   SELECT 1 FROM "StudioApplication" a WHERE a.id=NEW."applicationId" AND a.state='ACCEPTED' AND a."partnerId"=NEW."studioId") THEN
   RAISE EXCEPTION 'Cannot activate an ambiguous, stale or unapproved studio' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT * INTO projected FROM usd_studio_catalog_rows(jsonb_build_array(NEW.payload));
 IF NOT FOUND OR projected."studioId"<>NEW."studioId" THEN
  RAISE EXCEPTION 'Studio registry payload has an invalid identity' USING ERRCODE='23514'; END IF;
 NEW."directoryCandidate":=projected."directoryCandidate";NEW."publicCertified":=projected."publicCertified";
 NEW."verifiedOn":=projected."verifiedOn";NEW."cityKey":=projected."cityKey";NEW."displayCity":=projected."displayCity";
 NEW."nameKey":=projected."nameKey";NEW."searchKeys":=projected."searchKeys";NEW."sortOrder":=projected."sortOrder";NEW."publicMeta":=projected."publicMeta";
 RETURN NEW;
END;
$$;
CREATE TRIGGER "StudioRegistry_guard" BEFORE INSERT OR UPDATE OR DELETE ON "StudioRegistry"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_registry_guard();

-- Keep the source row to support pre-cutover rollback (all active=false).
-- After activation, any legacy writer attempting to modify, remove or reuse
-- the old immutable row fails at database level, including old binaries that
-- don't know about StudioRegistry. Unrelated partner edits remain possible.
CREATE FUNCTION usd_studio_legacy_source_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE incoming JSONB;
BEGIN
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;
 IF OLD.id<>'default' THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP='DELETE' THEN incoming:='[]'::jsonb;
 ELSIF NEW.id<>'default' THEN incoming:='[]'::jsonb;
 ELSE incoming:=NEW.partners; END IF;
 IF EXISTS(SELECT 1 FROM "StudioRegistry" registry
  CROSS JOIN LATERAL (SELECT count(*) AS matched,count(*) FILTER(WHERE value=registry."legacySnapshot") AS exact_matches
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(incoming)='array' THEN incoming ELSE '[]'::jsonb END) value
   WHERE jsonb_typeof(value)='object' AND jsonb_typeof(value->'id')='string' AND value->>'id'=registry."studioId") matches
  WHERE registry.active AND (matches.matched<>1 OR matches.exact_matches<>1)) THEN
  RAISE EXCEPTION 'Legacy studio writer cannot change an active registry source' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER "SiteSettings_studio_registry_floor" BEFORE UPDATE OF id,partners OR DELETE ON "SiteSettings"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_legacy_source_guard();

LOCK TABLE "SiteSettings" IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO "StudioRegistry"("studioId","applicationId","legacySnapshot","payload")
 SELECT entry."studioId",application.id,entry.payload,entry.payload FROM "StudioCatalogEntry" entry
 JOIN "StudioApplication" application ON application."partnerId"=entry."studioId" AND application.state='ACCEPTED' AND entry."studioId"='studio-'||application.id
 WHERE entry."unambiguous";

-- Reader selects active authority without ever falling back to the old row.
-- No shared row is rewritten by a registry profile save. Current stage only
-- activates previously existing legacy slots; future uncapped admission needs
-- its own new-source publication path and a deployed reader rollback floor.
CREATE VIEW "StudioCatalogueReadSource" AS
 SELECT entry."sourcePosition",entry."studioId",entry."directoryCandidate",entry."unambiguous",entry."publicCertified",entry."verifiedOn",
  entry."cityKey",entry."displayCity",entry."nameKey",entry."searchKeys",entry."sortOrder",entry."publicMeta",entry.payload
 FROM "StudioCatalogEntry" entry WHERE NOT EXISTS(SELECT 1 FROM "StudioRegistry" registry WHERE registry.active AND registry."studioId"=entry."studioId")
 UNION ALL
 SELECT entry."sourcePosition",registry."studioId",registry."directoryCandidate",entry."unambiguous",registry."publicCertified",registry."verifiedOn",
  registry."cityKey",registry."displayCity",registry."nameKey",registry."searchKeys",registry."sortOrder",registry."publicMeta",registry.payload
 FROM "StudioRegistry" registry JOIN "StudioCatalogEntry" entry ON entry."studioId"=registry."studioId" AND entry."unambiguous"
 WHERE registry.active;
COMMIT;
