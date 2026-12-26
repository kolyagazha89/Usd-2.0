-- Independently admitted studios never consume a CMS partners slot. The
-- schema is dormant; no migration writes/activates historical studio rows.
BEGIN;
CREATE SEQUENCE "StudioRegistry_standalone_seq" AS INTEGER START WITH 1000000000 MINVALUE 1000000000 NO CYCLE;
ALTER TABLE "StudioRegistry" ADD COLUMN "standalonePosition" INTEGER;
ALTER TABLE "StudioRegistry" ADD CONSTRAINT "StudioRegistry_standalone_range" CHECK ("standalonePosition" IS NULL OR "standalonePosition">=1000000000);
CREATE UNIQUE INDEX "StudioRegistry_standalonePosition_key" ON "StudioRegistry"("standalonePosition");
CREATE INDEX "StudioApplication_state_nameKey_idx" ON "StudioApplication"(state,"nameKey");
CREATE OR REPLACE FUNCTION usd_studio_registry_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE projected RECORD; source JSONB; matched INTEGER; exact_matches INTEGER;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.active THEN RAISE EXCEPTION 'Activated studio registry is immutable in identity' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD."standalonePosition" IS DISTINCT FROM NEW."standalonePosition" THEN RAISE EXCEPTION 'Cannot change canonical origin' USING ERRCODE='23514'; END IF;
  IF OLD."studioId"<>NEW."studioId" OR OLD."applicationId"<>NEW."applicationId" THEN
   RAISE EXCEPTION 'Studio registry identity cannot be replaced' USING ERRCODE='23514'; END IF;
  IF OLD.active AND (NOT NEW.active OR OLD."legacySnapshot" IS DISTINCT FROM NEW."legacySnapshot" OR OLD."activatedAt" IS DISTINCT FROM NEW."activatedAt") THEN
   RAISE EXCEPTION 'Activated studio authority cannot revert to a historical snapshot' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW."standalonePosition" IS NOT NULL AND (OLD.payload->>'name' IS DISTINCT FROM NEW.payload->>'name' OR OLD.payload#>>'{studioProfile,city}' IS DISTINCT FROM NEW.payload#>>'{studioProfile,city}') THEN
  RAISE EXCEPTION 'Independent studio identity cannot be renamed without reviewed transfer' USING ERRCODE='23514'; END IF;
 IF NEW."standalonePosition" IS NOT NULL AND (NOT NEW.active OR NEW."legacySnapshot" IS DISTINCT FROM 'null'::jsonb) THEN
  RAISE EXCEPTION 'Independent studio requires canonical authority' USING ERRCODE='23514';
 END IF;
 IF NEW."standalonePosition" IS NOT NULL AND TG_OP='INSERT' THEN
  IF current_setting('usd.studio_registry_cutover',true) IS DISTINCT FROM 'studio-canonical-admission-v1-approved' THEN
   RAISE EXCEPTION 'Canonical studio admission not authorized' USING ERRCODE='23514'; END IF;
  -- The caller locks settings BEFORE inserting the registry row. No lock
  -- upgrades inside an active writer; preserve source -> registry ordering.
  SELECT partners INTO source FROM "SiteSettings" WHERE id='default' FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source)='array' THEN source ELSE '[]'::jsonb END) v WHERE v->>'id'=NEW."studioId") OR NOT EXISTS (
   SELECT 1 FROM "StudioApplication" a WHERE a.id=NEW."applicationId" AND a.state='ACCEPTED' AND a."partnerId"=NEW."studioId"
    AND a.name=NEW.payload->>'name' AND a.profile->>'city'=NEW.payload#>>'{studioProfile,city}') THEN
   RAISE EXCEPTION 'Independent studio must have unambiguous accepted application' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM "StudioApplication" incoming JOIN "StudioApplication" other ON other."nameKey"=incoming."nameKey" AND other.id<>incoming.id
    JOIN "StudioRegistry" registry ON registry."applicationId"=other.id AND registry."standalonePosition" IS NOT NULL
    WHERE incoming.id=NEW."applicationId" AND other.state='ACCEPTED') THEN
   RAISE EXCEPTION 'Independent studio identity already admitted' USING ERRCODE='23514'; END IF;
 ELSIF NEW.active AND (TG_OP='INSERT' OR NOT OLD.active) THEN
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
CREATE OR REPLACE FUNCTION usd_studio_legacy_source_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
  WHERE registry.active AND registry."standalonePosition" IS NULL AND (matches.matched<>1 OR matches.exact_matches<>1)) THEN
  RAISE EXCEPTION 'Legacy studio writer cannot change an active registry source' USING ERRCODE='23514';
 END IF;
 IF (TG_OP='DELETE' OR NEW.id<>'default') AND EXISTS(SELECT 1 FROM "StudioRegistry" WHERE "standalonePosition" IS NOT NULL) THEN
  RAISE EXCEPTION 'Cannot remove canonical studio feature settings' USING ERRCODE='23514'; END IF;
 -- Once an independent admission exists, an old binary must not admit a
 -- second authority via a new owner slot. Existing partner rows may edit,
 -- including existing UUID-shaped owner cards; compare by exact ID.
 IF EXISTS(SELECT 1 FROM "StudioRegistry" WHERE "standalonePosition" IS NOT NULL) AND EXISTS(
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(incoming)='array' THEN incoming ELSE '[]'::jsonb END) v
    WHERE v->>'id'~*'^studio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND NOT EXISTS(
     SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(OLD.partners)='array' THEN OLD.partners ELSE '[]'::jsonb END) previous_partner WHERE previous_partner->>'id'=v->>'id')) THEN
   RAISE EXCEPTION 'Legacy owner studio admission is closed after canonical rollout' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(incoming)='array' THEN incoming ELSE '[]'::jsonb END) v
    JOIN "StudioRegistry" registry ON registry."studioId"=v->>'id' WHERE registry."standalonePosition" IS NOT NULL) THEN
  RAISE EXCEPTION 'Independent canonical studio cannot be added to legacy partners' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE OR REPLACE VIEW "StudioCatalogueReadSource" AS
 SELECT entry."sourcePosition",entry."studioId",entry."directoryCandidate",entry."unambiguous",entry."publicCertified",entry."verifiedOn",
  entry."cityKey",entry."displayCity",entry."nameKey",entry."searchKeys",entry."sortOrder",entry."publicMeta",entry.payload
 FROM "StudioCatalogEntry" entry WHERE NOT EXISTS(SELECT 1 FROM "StudioRegistry" registry WHERE registry.active AND registry."studioId"=entry."studioId")
 UNION ALL
 SELECT entry."sourcePosition",registry."studioId",registry."directoryCandidate",entry."unambiguous",registry."publicCertified",registry."verifiedOn",
  registry."cityKey",registry."displayCity",registry."nameKey",registry."searchKeys",registry."sortOrder",registry."publicMeta",registry.payload
 FROM "StudioRegistry" registry JOIN "StudioCatalogEntry" entry ON entry."studioId"=registry."studioId" AND entry."unambiguous"
 WHERE registry.active AND registry."standalonePosition" IS NULL
 UNION ALL
 SELECT registry."standalonePosition",registry."studioId",registry."directoryCandidate",true,registry."publicCertified",registry."verifiedOn",
  registry."cityKey",registry."displayCity",registry."nameKey",registry."searchKeys",registry."sortOrder",registry."publicMeta",registry.payload
 FROM "StudioRegistry" registry WHERE registry.active AND registry."standalonePosition" IS NOT NULL;
COMMIT;
