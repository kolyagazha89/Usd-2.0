-- Dormant normalization foundation, not a new authoring/public read source.
-- No source rows, media registry, topics or publication flags are changed
-- during this migration. A future release must integrate every reader/writer
-- and account erasure before any cutover; this schema has no activation bit.
BEGIN;
CREATE TABLE "StudioPortfolioStage" (
 "studioId" TEXT COLLATE "C" PRIMARY KEY REFERENCES "StudioRegistry"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 "sourceFingerprint" TEXT,
 "state" TEXT NOT NULL,
 "reason" TEXT,
 "checkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 CONSTRAINT "StudioPortfolioStage_state" CHECK (
  ("state"='STAGED' AND "sourceFingerprint"~'^[0-9a-f]{64}$' AND "sourceFingerprint" IS NOT NULL AND reason IS NULL) OR
  ("state"='BLOCKED' AND "sourceFingerprint" IS NULL AND reason IN ('SOURCE_UNAVAILABLE','SOURCE_SIZE','MALFORMED_PORTFOLIO','UNMAPPED_ID','DUPLICATE_ID','AMBIGUOUS_ALIAS','MEDIA_UNVERIFIED') AND reason IS NOT NULL)
 )
);
CREATE TABLE "StudioPortfolioStagedWork" (
 "studioId" TEXT COLLATE "C" NOT NULL REFERENCES "StudioPortfolioStage"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 "workId" UUID NOT NULL,
 "legacyAlias" TEXT COLLATE "C",
 "membership" TEXT NOT NULL,
 "position" INTEGER NOT NULL,
 "rawWork" JSONB NOT NULL,
 "firstPublishedAt" TIMESTAMPTZ(3),
 PRIMARY KEY ("studioId","workId"),
 UNIQUE ("studioId","legacyAlias"),
 UNIQUE ("studioId","membership","position"),
 CONSTRAINT "StudioPortfolioStagedWork_membership" CHECK ("membership" IN ('LISTED','ARCHIVED') AND position>=0),
 -- An imported row has no trustworthy publication instant. checkedAt is only the audit preparation time.
 CONSTRAINT "StudioPortfolioStagedWork_historical_date" CHECK ("firstPublishedAt" IS NULL),
 CONSTRAINT "StudioPortfolioStagedWork_raw_identity" CHECK (
  jsonb_typeof("rawWork")='object' AND jsonb_typeof("rawWork"->'id')='string' AND
  lower("rawWork"->>'id')="workId"::text AND
  (("legacyAlias" IS NULL AND NOT ("rawWork"?'legacyKey')) OR
   ("legacyAlias"~'^project-[1-8]$' AND "rawWork"->>'legacyKey'="legacyAlias" AND "legacyAlias" IS NOT NULL))
 )
);
-- No mass backfill on migration/deployment. Staging is a separately invoked,
-- per-studio diagnostic operation under the existing writer lock order.
-- Source identity includes the actual current source mode, complete payload,
-- application owner and private profile (archives/upload registry). The hash
-- is diagnostic only and must be rechecked; no fallback to legacy if active.
CREATE FUNCTION usd_studio_portfolio_stage_source(target TEXT)
RETURNS TABLE("sourceFingerprint" TEXT, listed JSONB, archived JSONB, uploads JSONB, logos JSONB, reason TEXT)
LANGUAGE plpgsql STABLE AS $$
DECLARE r RECORD; a RECORD; matches INTEGER; actual JSONB;
BEGIN
 SELECT "studioId",active,payload,"applicationId" INTO r FROM "StudioRegistry" WHERE "studioId"=target;
 IF NOT FOUND THEN RETURN QUERY SELECT NULL::TEXT,NULL::JSONB,NULL::JSONB,NULL::JSONB,NULL::JSONB,'SOURCE_UNAVAILABLE'::TEXT; RETURN; END IF;
 SELECT id,"userId",profile INTO a FROM "StudioApplication" WHERE id=r."applicationId" AND state='ACCEPTED' AND "partnerId"=target;
 IF NOT FOUND THEN RETURN QUERY SELECT NULL::TEXT,NULL::JSONB,NULL::JSONB,NULL::JSONB,NULL::JSONB,'SOURCE_UNAVAILABLE'::TEXT; RETURN; END IF;
 -- Active source is the current registry, not its dormant legacySnapshot.
 -- Require even active rows to be unambiguous in the shared read source.
 SELECT count(*)::INT INTO matches FROM "StudioCatalogueReadSource" WHERE "studioId"=target AND unambiguous;
 IF matches<>1 THEN RETURN QUERY SELECT NULL::TEXT,NULL::JSONB,NULL::JSONB,NULL::JSONB,NULL::JSONB,'SOURCE_UNAVAILABLE'::TEXT; RETURN; END IF;
 SELECT payload INTO actual FROM "StudioCatalogueReadSource" WHERE "studioId"=target AND unambiguous;
 IF r.active AND actual IS DISTINCT FROM r.payload OR
    actual->>'id' IS DISTINCT FROM target OR actual->>'tier' IS DISTINCT FROM 'STUDIO' OR
    jsonb_typeof(actual->'studioProfile') IS DISTINCT FROM 'object' OR jsonb_typeof(a.profile) IS DISTINCT FROM 'object' THEN
  RETURN QUERY SELECT NULL::TEXT,NULL::JSONB,NULL::JSONB,NULL::JSONB,NULL::JSONB,'SOURCE_UNAVAILABLE'::TEXT; RETURN;
 END IF;
 -- Bound even malformed historical payloads. No source mutation on a block.
 IF octet_length(actual::text)+octet_length(a.profile::text)>8*1024*1024 THEN
  RETURN QUERY SELECT NULL::TEXT,NULL::JSONB,NULL::JSONB,NULL::JSONB,NULL::JSONB,'SOURCE_SIZE'::TEXT; RETURN;
 END IF;
 RETURN QUERY SELECT encode(sha256(convert_to(jsonb_build_array('portfolio-stage-v1',r.active,a.id,a."userId",actual,a.profile)::text,'UTF8')),'hex'),
  COALESCE(actual#>'{studioProfile,works}','[]'::JSONB),COALESCE(a.profile->'studioWorkArchive','[]'::JSONB),
  COALESCE(a.profile->'studioWorkUploads','[]'::JSONB),COALESCE(a.profile->'studioLogoUploads','[]'::JSONB),NULL::TEXT;
END;
$$;

CREATE FUNCTION usd_prepare_studio_portfolio_stage(target TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE source RECORD; failure TEXT; row RECORD; work RECORD; photo RECORD; id TEXT; alias TEXT; photoid TEXT;
 ids TEXT[]:='{}'; aliases TEXT[]:='{}'; media TEXT[]:='{}'; logomedia TEXT[]:='{}'; referenced TEXT[]; listedReferenced TEXT[]:='{}';
BEGIN
 -- Mirrors source lock -> registry -> gallery lock -> application lock.
 -- Existing gallery uploader takes its own gallery lock and does not lock
 -- SiteSettings/registry; no historical writer receives a new lock dependency.
 PERFORM 1 FROM "SiteSettings" s WHERE s.id='default' FOR SHARE;
 PERFORM 1 FROM "StudioRegistry" WHERE "studioId"=target FOR UPDATE;
 IF NOT FOUND THEN RETURN 'NO_REGISTRY'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('usd-studio-gallery:'||target));
 PERFORM 1 FROM "StudioApplication" a WHERE a.id=(SELECT "applicationId" FROM "StudioRegistry" WHERE "studioId"=target) FOR SHARE;
 SELECT * INTO source FROM usd_studio_portfolio_stage_source(target);
 failure:=source.reason;
 IF failure IS NULL THEN
  IF jsonb_typeof(source.listed)<>'array' OR jsonb_typeof(source.archived)<>'array' OR jsonb_typeof(source.uploads)<>'array' OR jsonb_typeof(source.logos)<>'array' THEN failure:='MALFORMED_PORTFOLIO';
  ELSIF jsonb_array_length(source.listed)>8 OR jsonb_array_length(source.archived)>40 OR jsonb_array_length(source.uploads)>80 OR jsonb_array_length(source.logos)>24 THEN failure:='SOURCE_SIZE';
  END IF;
 END IF;
 IF failure IS NULL THEN
  -- The previous private media registry is the owner of the asset keys.
  -- No URL/name/position/other-studio asset guess and no media IO at staging.
  FOR row IN SELECT value FROM jsonb_array_elements(source.uploads) LOOP
   id:=row.value->>'id';
   IF jsonb_typeof(row.value)<>'object' OR id IS NULL OR id!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' OR id=ANY(media) OR
      COALESCE(row.value->>'contentType','') NOT IN ('image/jpeg','image/png','image/webp') THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
   media:=array_append(media,id);
  END LOOP;
  IF failure IS NULL THEN
   FOR row IN SELECT value FROM jsonb_array_elements(source.logos) LOOP
    id:=row.value->>'id';
    IF jsonb_typeof(row.value)<>'object' OR id IS NULL OR id!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' OR id=ANY(logomedia) OR id=ANY(media) OR
       COALESCE(row.value->>'contentType','') NOT IN ('image/jpeg','image/png','image/webp') THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
    logomedia:=array_append(logomedia,id);
   END LOOP;
  END IF;
 END IF;
 IF failure IS NULL THEN
  FOR work IN SELECT value,'LISTED' AS membership FROM jsonb_array_elements(source.listed)
   UNION ALL SELECT value,'ARCHIVED' FROM jsonb_array_elements(source.archived)
  LOOP
   IF jsonb_typeof(work.value)<>'object' THEN failure:='MALFORMED_PORTFOLIO'; EXIT; END IF;
   IF octet_length(work.value::text)>512*1024 THEN failure:='SOURCE_SIZE'; EXIT; END IF;
   id:=lower(work.value->>'id');
   -- A pre-UUID project-N route cannot become a durable identity merely by its
   -- current position. Require explicit, separately reviewed identity repair.
   IF jsonb_typeof(work.value->'id') IS DISTINCT FROM 'string' OR id IS NULL OR id!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
     THEN failure:='UNMAPPED_ID'; EXIT; END IF;
   IF id=ANY(ids) THEN failure:='DUPLICATE_ID'; EXIT; END IF;
   ids:=array_append(ids,id);
   IF work.value?'legacyKey' THEN
    alias:=work.value->>'legacyKey';
    IF jsonb_typeof(work.value->'legacyKey') IS DISTINCT FROM 'string' OR alias IS NULL OR alias!~'^project-[1-8]$' OR alias=ANY(aliases)
      THEN failure:='AMBIGUOUS_ALIAS'; EXIT; END IF;
    aliases:=array_append(aliases,alias);
   END IF;
   referenced:='{}';
   IF work.value?'photos' THEN
    IF jsonb_typeof(work.value->'photos')<>'array' THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
    IF jsonb_array_length(work.value->'photos')>6 THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
    FOR photo IN SELECT value FROM jsonb_array_elements(work.value->'photos') LOOP
     photoid:=lower(photo.value->>'id');
     IF jsonb_typeof(photo.value)<>'object' OR jsonb_typeof(photo.value->'id') IS DISTINCT FROM 'string' OR photoid IS NULL OR
      NOT(photoid=ANY(media)) OR photoid=ANY(referenced) OR (work.membership='LISTED' AND photoid=ANY(listedReferenced))
       THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
     referenced:=array_append(referenced,photoid);
     IF work.membership='LISTED' THEN listedReferenced:=array_append(listedReferenced,photoid); END IF;
    END LOOP;
   END IF;
   IF failure IS NOT NULL THEN EXIT; END IF;
   -- Structured-document images must reference that exact work's photos.
   -- Unknown article fields are preserved verbatim, not trusted as an ACL.
   IF work.value?'articleBlocks' THEN
    IF jsonb_typeof(work.value->'articleBlocks')<>'array' THEN failure:='MALFORMED_PORTFOLIO'; EXIT; END IF;
    IF jsonb_array_length(work.value->'articleBlocks')>40 THEN failure:='SOURCE_SIZE'; EXIT; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(work.value->'articleBlocks') b WHERE b->>'kind'='image'
      AND (b->>'assetId' IS NULL OR NOT(lower(b->>'assetId')=ANY(referenced)))) THEN failure:='MEDIA_UNVERIFIED'; EXIT; END IF;
   END IF;
  END LOOP;
 END IF;
 -- Never leave an apparently current partial stage on a blocked snapshot.
 -- A block replaces only our previous non-authoritative diagnostic, never source.
 DELETE FROM "StudioPortfolioStage" WHERE "studioId"=target;
 IF failure IS NOT NULL THEN
  INSERT INTO "StudioPortfolioStage"("studioId",state,reason) VALUES(target,'BLOCKED',failure);
  RETURN failure;
 END IF;
 INSERT INTO "StudioPortfolioStage"("studioId","sourceFingerprint",state) VALUES(target,source."sourceFingerprint",'STAGED');
 INSERT INTO "StudioPortfolioStagedWork"("studioId","workId","legacyAlias",membership,position,"rawWork")
 SELECT target,(value->>'id')::uuid,value->>'legacyKey','LISTED',ord::int-1,value
 FROM jsonb_array_elements(source.listed) WITH ORDINALITY item(value,ord)
 UNION ALL
 SELECT target,(value->>'id')::uuid,value->>'legacyKey','ARCHIVED',ord::int-1,value
 FROM jsonb_array_elements(source.archived) WITH ORDINALITY item(value,ord);
 RETURN 'STAGED';
END;
$$;
-- Diagnostic read, never a public/owner portfolio route. It exposes no
-- manuscript, media data or private profile, and fails closed on stale source.
-- One query/snapshot with an indexed keyset and at most 24 metadata rows.
CREATE FUNCTION usd_studio_portfolio_stage_page(target TEXT, member TEXT, after_position INTEGER DEFAULT -1, max_rows INTEGER DEFAULT 24)
RETURNS TABLE("workId" UUID,"legacyAlias" TEXT,"position" INTEGER)
LANGUAGE plpgsql STABLE AS $$
BEGIN
 IF member NOT IN ('LISTED','ARCHIVED') OR member IS NULL OR after_position IS NULL OR after_position<-1 OR
    max_rows IS NULL OR max_rows<1 OR max_rows>24 THEN RAISE EXCEPTION 'Invalid portfolio stage page' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS (SELECT 1 FROM "StudioPortfolioStage" s CROSS JOIN LATERAL usd_studio_portfolio_stage_source(target) cur
  WHERE s."studioId"=target AND s.state='STAGED' AND s."sourceFingerprint"=cur."sourceFingerprint" AND cur.reason IS NULL)
 THEN RETURN; END IF;
 RETURN QUERY SELECT w."workId",w."legacyAlias",w.position FROM "StudioPortfolioStagedWork" w
  WHERE w."studioId"=target AND w.membership=member AND w.position>after_position ORDER BY w.position LIMIT max_rows;
END;
$$;
-- The staging SQL functions are not application endpoints. Restrict default
-- PostgreSQL PUBLIC invocations (owner still has explicit administrative use).
REVOKE EXECUTE ON FUNCTION usd_studio_portfolio_stage_source(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION usd_prepare_studio_portfolio_stage(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION usd_studio_portfolio_stage_page(TEXT,TEXT,INTEGER,INTEGER) FROM PUBLIC;
COMMIT;
