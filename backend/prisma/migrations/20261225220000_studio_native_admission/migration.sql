-- Additive, dormant native studio admission. No existing row is activated or changed.
BEGIN;
ALTER TABLE "StudioRegistry"
 ADD COLUMN "nativeIdentityKey" VARCHAR(220) COLLATE "C",
 ADD COLUMN "nativePosition" INTEGER;
ALTER TABLE "StudioRegistry" ADD CONSTRAINT "StudioRegistry_native_authority" CHECK (
 ("nativeIdentityKey" IS NULL AND "nativePosition" IS NULL) OR
 ("nativeIdentityKey" IS NOT NULL AND "nativePosition" IS NOT NULL AND
  char_length("nativeIdentityKey")>0 AND "nativePosition"<0 AND active AND "legacySnapshot"='{}'::JSONB));
CREATE UNIQUE INDEX "StudioRegistry_nativeIdentityKey_key" ON "StudioRegistry" ("nativeIdentityKey");
CREATE UNIQUE INDEX "StudioRegistry_nativePosition_key" ON "StudioRegistry" ("nativePosition");
CREATE SEQUENCE "StudioRegistry_native_position_seq" AS INTEGER MINVALUE 1 MAXVALUE 2147483647;
ALTER SEQUENCE "StudioRegistry_native_position_seq" OWNED BY "StudioRegistry"."nativePosition";

CREATE OR REPLACE FUNCTION usd_studio_registry_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE projected RECORD; source JSONB; matched INTEGER; exact_matches INTEGER;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.active THEN RAISE EXCEPTION 'Activated studio registry is immutable in identity' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD."studioId"<>NEW."studioId" OR OLD."applicationId"<>NEW."applicationId"
    OR OLD."nativeIdentityKey" IS DISTINCT FROM NEW."nativeIdentityKey"
    OR OLD."nativePosition" IS DISTINCT FROM NEW."nativePosition" THEN
   RAISE EXCEPTION 'Studio registry identity cannot be replaced' USING ERRCODE='23514'; END IF;
  IF OLD.active AND (NOT NEW.active OR OLD."legacySnapshot" IS DISTINCT FROM NEW."legacySnapshot" OR OLD."activatedAt" IS DISTINCT FROM NEW."activatedAt") THEN
   RAISE EXCEPTION 'Activated studio authority cannot revert to a historical snapshot' USING ERRCODE='23514'; END IF;
  IF OLD."nativeIdentityKey" IS NOT NULL AND (
   OLD.payload->'name' IS DISTINCT FROM NEW.payload->'name' OR
   OLD.payload->'studioProfile'->'city' IS DISTINCT FROM NEW.payload->'studioProfile'->'city' OR
   NEW.payload->>'studioPlacement' IS DISTINCT FROM 'USD_PRO'
  ) THEN
   RAISE EXCEPTION 'Native studio identity and placement require a reviewed change procedure' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.active AND (TG_OP='INSERT' OR NOT OLD.active) THEN
  IF NEW."nativeIdentityKey" IS NOT NULL THEN
   IF TG_OP<>'INSERT' OR current_setting('usd.studio_native_admission',true) IS DISTINCT FROM 'studio-native-admission-v1-approved'
    OR NEW."nativePosition" IS NOT NULL OR NEW."legacySnapshot" IS DISTINCT FROM '{}'::JSONB
    OR NEW."studioId" COLLATE "C" !~ '^studio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR NEW.payload->>'studioPlacement' IS DISTINCT FROM 'USD_PRO' THEN
    RAISE EXCEPTION 'Native studio admission has not been explicitly authorized' USING ERRCODE='23514';
   END IF;
   SELECT partners INTO source FROM "SiteSettings" WHERE id='default' FOR UPDATE;
   IF NOT FOUND OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source)='array' THEN source ELSE '[]'::jsonb END) value
    WHERE jsonb_typeof(value)='object' AND value->>'id'=NEW."studioId"
   ) OR NOT EXISTS (
    SELECT 1 FROM "StudioApplication" a JOIN "User" applicant ON applicant.id=a."userId"
    WHERE a.id=NEW."applicationId" AND a.state='ACCEPTED'
     AND a."partnerId"=NEW."studioId" AND a."nameKey"=NEW."nativeIdentityKey"
     AND a.name=NEW.payload->>'name' AND a.profile->>'city'=NEW.payload->'studioProfile'->>'city'
     AND applicant."isActive" AND applicant."emailVerifiedAt" IS NOT NULL
    FOR SHARE OF applicant
   ) THEN
    RAISE EXCEPTION 'Cannot admit a colliding or unapproved native studio' USING ERRCODE='23514';
   END IF;
   NEW."nativePosition":=-nextval('"StudioRegistry_native_position_seq"')::INTEGER;
  ELSE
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
-- An unaware legacy writer must not create a shadow copy of a native studio.
CREATE OR REPLACE FUNCTION usd_studio_legacy_source_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE incoming JSONB;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.id<>'default' THEN RETURN NEW; END IF;
 ELSIF OLD.id<>'default' AND (TG_OP='DELETE' OR NEW.id<>'default') THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP<>'INSERT' AND OLD.id='default' AND (TG_OP='DELETE' OR NEW.id<>'default')
  AND EXISTS(SELECT 1 FROM "StudioRegistry" WHERE active AND "nativeIdentityKey" IS NOT NULL) THEN
  RAISE EXCEPTION 'Cannot remove the feature source for an active studio registry' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN incoming:='[]'::jsonb;
 ELSIF NEW.id<>'default' THEN incoming:='[]'::jsonb;
 ELSE incoming:=NEW.partners; END IF;
 IF EXISTS(SELECT 1 FROM "StudioRegistry" registry
  CROSS JOIN LATERAL (SELECT count(*) AS matched,count(*) FILTER(WHERE value=registry."legacySnapshot") AS exact_matches
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(incoming)='array' THEN incoming ELSE '[]'::jsonb END) value
   WHERE jsonb_typeof(value)='object' AND jsonb_typeof(value->'id')='string' AND value->>'id'=registry."studioId") matches
  WHERE registry.active AND (
   (registry."nativeIdentityKey" IS NULL AND (matches.matched<>1 OR matches.exact_matches<>1)) OR
   (registry."nativeIdentityKey" IS NOT NULL AND matches.matched<>0))) THEN
  RAISE EXCEPTION 'Legacy studio writer cannot change an active registry source' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
-- Preserve checks for writes replacing or deleting the legacy source and also
-- protect a fresh SiteSettings insert, e.g. after a failed legacy restoration.
CREATE TRIGGER "SiteSettings_studio_native_insert_floor" BEFORE INSERT ON "SiteSettings"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_legacy_source_guard();

CREATE OR REPLACE VIEW "StudioCatalogueReadSource" AS
 SELECT entry."sourcePosition",entry."studioId",entry."directoryCandidate",entry."unambiguous",entry."publicCertified",entry."verifiedOn",
  entry."cityKey",entry."displayCity",entry."nameKey",entry."searchKeys",entry."sortOrder",entry."publicMeta",entry.payload
 FROM "StudioCatalogEntry" entry WHERE NOT EXISTS(SELECT 1 FROM "StudioRegistry" registry WHERE registry.active AND registry."studioId"=entry."studioId")
 UNION ALL
 SELECT entry."sourcePosition",registry."studioId",registry."directoryCandidate",entry."unambiguous",registry."publicCertified",registry."verifiedOn",
  registry."cityKey",registry."displayCity",registry."nameKey",registry."searchKeys",registry."sortOrder",registry."publicMeta",registry.payload
 FROM "StudioRegistry" registry JOIN "StudioCatalogEntry" entry ON entry."studioId"=registry."studioId" AND entry."unambiguous"
 WHERE registry.active AND registry."nativeIdentityKey" IS NULL
 UNION ALL
 SELECT registry."nativePosition",registry."studioId",registry."directoryCandidate",true,registry."publicCertified",registry."verifiedOn",
  registry."cityKey",registry."displayCity",registry."nameKey",registry."searchKeys",registry."sortOrder",registry."publicMeta",registry.payload
 FROM "StudioRegistry" registry WHERE registry.active AND registry."nativeIdentityKey" IS NOT NULL;
COMMIT;
