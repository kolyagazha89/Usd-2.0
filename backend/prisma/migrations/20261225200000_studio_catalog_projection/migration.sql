-- Additive read model. SiteSettings.partners remains the authoritative source
-- for older and current writers, moderation, ownership and media ACLs.
-- The trigger and backfill share the source row's transaction; no source JSON
-- is rewritten. No studio registration restriction is relaxed in this stage.
BEGIN;
CREATE TABLE "StudioCatalogEntry" (
  "sourcePosition" INTEGER PRIMARY KEY CHECK ("sourcePosition" > 0),
  "studioId" TEXT COLLATE "C" NOT NULL,
  "directoryCandidate" BOOLEAN NOT NULL,
  "unambiguous" BOOLEAN NOT NULL,
  "publicCertified" BOOLEAN NOT NULL,
  "verifiedOn" TEXT NOT NULL,
  "cityKey" TEXT COLLATE "C" NOT NULL,
  "displayCity" TEXT NOT NULL,
  "nameKey" TEXT COLLATE "C" NOT NULL,
  "searchKeys" TEXT[] NOT NULL,
  "sortOrder" DOUBLE PRECISION NOT NULL,
  "publicMeta" JSONB NOT NULL,
  "payload" JSONB NOT NULL
);
CREATE INDEX "StudioCatalogEntry_studioId_idx" ON "StudioCatalogEntry" ("studioId");
CREATE INDEX "StudioCatalogEntry_directoryCandidate_sourcePosition_idx"
  ON "StudioCatalogEntry" ("directoryCandidate", "sourcePosition");
CREATE INDEX "StudioCatalogEntry_directory_sort_idx"
  ON "StudioCatalogEntry" ("directoryCandidate", "sortOrder", "nameKey", "studioId", "sourcePosition");
CREATE INDEX "StudioCatalogEntry_directory_city_sort_idx"
  ON "StudioCatalogEntry" ("directoryCandidate", "cityKey", "sortOrder", "nameKey", "studioId", "sourcePosition");

-- Deterministic Russian/Latin search even in a PostgreSQL cluster using C
-- locale. NFKC, whitespace and е/ё are search-only, never changes to labels.
CREATE FUNCTION usd_studio_search_key(value TEXT) RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
 SELECT replace(lower(translate(btrim(regexp_replace(normalize(COALESCE(value,''),NFKC),'[[:space:]]+',' ','g')),
 'ABCDEFGHIJKLMNOPQRSTUVWXYZАБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','abcdefghijklmnopqrstuvwxyzабвгдеёжзийклмнопрстуфхцчшщъыьэюя') COLLATE "C"),'ё','е');
$$;

-- Certify only a strict, demonstrably valid subset of WHATWG HTTPS URLs.
-- Unusual IDN, numeric, IPv6 or historical URL syntax is *not* rejected here:
-- it goes through the exact existing TypeScript sanitizer in bounded reads.
CREATE FUNCTION usd_studio_https_certified(value JSONB) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE raw TEXT; parts TEXT[];
BEGIN
 IF jsonb_typeof(value) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
 raw:=value#>>'{}';
 IF octet_length(raw)>500 OR raw COLLATE "C" !~ '^[!-~]+$' OR strpos(raw,chr(92))>0 THEN RETURN false; END IF;
 parts:=regexp_match(raw,'^https://([A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*)(:([0-9]{1,5}))?([/?#].*)?$','i');
 IF parts IS NULL OR parts[1]!~'(^|\.)[A-Za-z][A-Za-z0-9-]*$' OR parts[1]~*'(^|\.)xn--' THEN RETURN false; END IF;
 RETURN parts[4] IS NULL OR parts[4]::INTEGER<=65535;
EXCEPTION WHEN OTHERS THEN RETURN false;
END;
$$;

CREATE FUNCTION usd_studio_profile_certified(profile JSONB) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE service JSONB; raw TEXT; normalized TEXT; used TEXT[]:=ARRAY[]::TEXT[]; verified TEXT;
BEGIN
 IF jsonb_typeof(profile) IS DISTINCT FROM 'object' OR jsonb_typeof(profile->'city') IS DISTINCT FROM 'string'
   OR jsonb_typeof(profile->'verifiedOn') IS DISTINCT FROM 'string' OR jsonb_typeof(profile->'services') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 raw:=profile->>'city'; verified:=profile->>'verifiedOn';
 IF octet_length(raw)>80 OR raw~'[[:cntrl:]]' OR raw!~'[0-9A-Za-zА-Яа-яЁё]' THEN RETURN false; END IF;
 IF verified!~'^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' OR to_char(verified::date,'YYYY-MM-DD')<>verified THEN RETURN false; END IF;
 IF jsonb_array_length(profile->'services') NOT BETWEEN 1 AND 8 THEN RETURN false; END IF;
 FOR service IN SELECT value FROM jsonb_array_elements(profile->'services') LOOP
  IF jsonb_typeof(service) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  raw:=service#>>'{}';
  -- Byte limit is conservative for JS UTF-16. Nonstandard case mappings
  -- fall back to TypeScript, rather than changing identity/deduplication.
  IF octet_length(raw)>64 OR raw!~'^[0-9A-Za-zА-Яа-яЁё ./,()+&_-]+$' OR raw!~'[0-9A-Za-zА-Яа-яЁё]' THEN RETURN false; END IF;
  normalized:=usd_studio_search_key(raw);
  IF normalized=ANY(used) THEN RETURN false; END IF;
  used:=array_append(used,normalized);
 END LOOP;
 RETURN usd_studio_https_certified(profile->'contactUrl') AND
  (profile->'portfolioUrl' IS NULL OR profile->'portfolioUrl'='null'::JSONB OR profile->'portfolioUrl'='""'::JSONB
   OR usd_studio_https_certified(profile->'portfolioUrl'));
EXCEPTION WHEN OTHERS THEN RETURN false;
END;
$$;

-- Keep source positions rather than using studio ID as a primary key: an
-- invalid, historically duplicated ID must not collapse another stored row.
-- The API fails closed for ambiguous IDs until they are explicitly reconciled.
CREATE FUNCTION usd_studio_catalog_rows(source JSONB)
RETURNS TABLE("sourcePosition" INTEGER,"studioId" TEXT,"directoryCandidate" BOOLEAN,"unambiguous" BOOLEAN,"publicCertified" BOOLEAN,
 "verifiedOn" TEXT,"cityKey" TEXT,"displayCity" TEXT,"nameKey" TEXT,"searchKeys" TEXT[],"sortOrder" DOUBLE PRECISION,
 "publicMeta" JSONB,"payload" JSONB)
LANGUAGE SQL IMMUTABLE AS $$
 WITH identified AS (
  SELECT value,ordinality,count(*) OVER (PARTITION BY (value->>'id') COLLATE "C") AS id_count
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source)='array' THEN source ELSE '[]'::JSONB END)
   WITH ORDINALITY AS rows(value,ordinality)
  WHERE jsonb_typeof(value)='object' AND jsonb_typeof(value->'id')='string')
 SELECT ordinality::INTEGER,value->>'id',
  value->'isPublished' IS NOT DISTINCT FROM 'true'::JSONB AND value->'isActive' IS DISTINCT FROM 'false'::JSONB
  AND char_length(value->>'id')<=160 AND value->>'id'!~'[[:cntrl:]]' AND value->>'id' NOT IN ('.','..')
  AND CASE WHEN bound THEN value->'hiddenByOwner' IS DISTINCT FROM 'true'::JSONB
    ELSE COALESCE(value->>'studioPlacement','')<>'PARTNERS' END,id_count=1,
  (value->>'id') COLLATE "C"~'^[A-Za-z0-9_-]{1,160}$' AND usd_studio_profile_certified(value->'studioProfile'),COALESCE(value->'studioProfile'->>'verifiedOn',''),
  usd_studio_search_key(value->'studioProfile'->>'city'),btrim(COALESCE(value->'studioProfile'->>'city','')),
  usd_studio_search_key(CASE WHEN jsonb_typeof(value->'name')='string' THEN value->>'name' ELSE '' END),
  ARRAY[usd_studio_search_key(CASE WHEN jsonb_typeof(value->'name')='string' THEN value->>'name' ELSE '' END)] ||
    ARRAY(SELECT usd_studio_search_key(service#>>'{}') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(value->'studioProfile'->'services')='array'
      THEN value->'studioProfile'->'services' ELSE '[]'::JSONB END) service WHERE jsonb_typeof(service)='string'),
  CASE WHEN value->>'sortOrder'~'^-?[0-9]{1,12}(\.[0-9]{1,6})?$' THEN (value->>'sortOrder')::DOUBLE PRECISION ELSE 0 END,
  jsonb_build_object('id',value->'id','name',value->'name','tier',value->'tier',
    'sortOrder',value->'sortOrder','isActive',value->'isActive','isPublished',value->'isPublished',
    'studioPlacement',value->'studioPlacement','hiddenByOwner',value->'hiddenByOwner',
    'studioProfile',CASE WHEN jsonb_typeof(value->'studioProfile')='object' THEN (value->'studioProfile')-'works' ELSE value->'studioProfile' END),value
 FROM identified
 CROSS JOIN LATERAL (SELECT value->>'id'~*'^studio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AS bound) binding
 WHERE jsonb_typeof(value)='object' AND value->>'tier'='STUDIO' AND jsonb_typeof(value->'id')='string' AND btrim(value->>'id')<>'';
$$;

CREATE FUNCTION usd_sync_studio_catalog(source JSONB) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO "StudioCatalogEntry"("sourcePosition","studioId","directoryCandidate","unambiguous","publicCertified","verifiedOn","cityKey","displayCity","nameKey","searchKeys","sortOrder","publicMeta","payload")
  SELECT incoming.* FROM usd_studio_catalog_rows(source) incoming
   LEFT JOIN "StudioCatalogEntry" previous ON previous."sourcePosition"=incoming."sourcePosition"
   WHERE previous.payload IS DISTINCT FROM incoming.payload OR previous."unambiguous" IS DISTINCT FROM incoming."unambiguous"
  ON CONFLICT ("sourcePosition") DO UPDATE SET
   "studioId"=EXCLUDED."studioId", "directoryCandidate"=EXCLUDED."directoryCandidate", "unambiguous"=EXCLUDED."unambiguous", "publicCertified"=EXCLUDED."publicCertified",
   "verifiedOn"=EXCLUDED."verifiedOn","cityKey"=EXCLUDED."cityKey","displayCity"=EXCLUDED."displayCity",
   "nameKey"=EXCLUDED."nameKey","searchKeys"=EXCLUDED."searchKeys","sortOrder"=EXCLUDED."sortOrder",
   "publicMeta"=EXCLUDED."publicMeta", "payload"=EXCLUDED."payload"
  WHERE "StudioCatalogEntry"."payload" IS DISTINCT FROM EXCLUDED."payload"
     OR "StudioCatalogEntry"."unambiguous" IS DISTINCT FROM EXCLUDED."unambiguous";
 DELETE FROM "StudioCatalogEntry" entry WHERE NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source)='array' THEN source ELSE '[]'::JSONB END)
   WITH ORDINALITY AS rows(value,ordinality)
   WHERE rows.ordinality=entry."sourcePosition" AND jsonb_typeof(value)='object' AND value->>'tier'='STUDIO'
    AND jsonb_typeof(value->'id')='string' AND btrim(value->>'id')<>'');
END;
$$;

CREATE FUNCTION usd_refresh_studio_catalog() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.id='default' THEN PERFORM usd_sync_studio_catalog('[]'::JSONB); END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND NEW.id<>'default' THEN
  IF OLD.id='default' THEN PERFORM usd_sync_studio_catalog('[]'::JSONB); END IF;
  RETURN NEW;
 END IF;
 IF NEW.id='default' THEN
  IF TG_OP='INSERT' OR OLD.id IS DISTINCT FROM NEW.id OR OLD.partners IS DISTINCT FROM NEW.partners THEN
   PERFORM usd_sync_studio_catalog(NEW.partners);
  END IF;
 END IF;
 RETURN NEW;
END;
$$;

-- Hold a source-write lock for the entire backfill and trigger installation.
LOCK TABLE "SiteSettings" IN SHARE ROW EXCLUSIVE MODE;
SELECT usd_sync_studio_catalog(COALESCE((SELECT partners FROM "SiteSettings" WHERE id='default'),'[]'::JSONB));
CREATE TRIGGER "SiteSettings_refresh_studio_catalog" AFTER INSERT OR UPDATE OF id, partners OR DELETE ON "SiteSettings"
 FOR EACH ROW EXECUTE FUNCTION usd_refresh_studio_catalog();
COMMIT;
