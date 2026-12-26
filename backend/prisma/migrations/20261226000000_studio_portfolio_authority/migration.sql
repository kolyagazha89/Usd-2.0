-- Canonical individual works for *explicitly activated* portfolios. No
-- production activation, no data rewrite/backfill, no automatic transition.
BEGIN;
CREATE TABLE "StudioPortfolioAuthority" (
 "studioId" TEXT COLLATE "C" PRIMARY KEY REFERENCES "StudioRegistry"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 active BOOLEAN NOT NULL DEFAULT true CHECK(active),
 revision TEXT NOT NULL CHECK(revision~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'),
 "activatedAt" TIMESTAMPTZ(3) NOT NULL,
 "listedCount" INTEGER NOT NULL DEFAULT 0 CHECK("listedCount">=0),
 "archivedCount" INTEGER NOT NULL DEFAULT 0 CHECK("archivedCount">=0)
);
CREATE TABLE "StudioPortfolioWork" (
 "studioId" TEXT COLLATE "C" NOT NULL REFERENCES "StudioPortfolioAuthority"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 "workId" UUID NOT NULL,
 "legacyAlias" TEXT COLLATE "C",
 membership TEXT NOT NULL CHECK(membership IN ('LISTED','ARCHIVED')),
 "position" BIGINT NOT NULL CHECK("position">=0),
 revision TEXT NOT NULL CHECK(revision~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'),
 payload JSONB NOT NULL,
 "urlKey" TEXT,
 "firstPublishedAt" TIMESTAMPTZ(3),
 PRIMARY KEY("studioId","workId"),
 UNIQUE("studioId","legacyAlias"),
 CONSTRAINT "StudioPortfolioWork_studioId_membership_position_key" UNIQUE("studioId",membership,"position") DEFERRABLE INITIALLY IMMEDIATE,
 UNIQUE("studioId","workId",membership),
 CONSTRAINT "StudioPortfolioWork_payload_identity" CHECK (
  jsonb_typeof(payload)='object' AND jsonb_typeof(payload->'id') IS NOT DISTINCT FROM 'string' AND lower(payload->>'id')="workId"::text
  AND (("legacyAlias" IS NULL AND NOT(payload?'legacyKey')) OR
       ("legacyAlias" IS NOT NULL AND "legacyAlias"~'^project-[1-8]$' AND jsonb_typeof(payload->'legacyKey') IS NOT DISTINCT FROM 'string' AND payload->>'legacyKey'="legacyAlias"))
  AND octet_length(payload::text)<=524288
  AND (("urlKey" IS NULL AND (payload->>'url' IS NULL OR payload->>'url'='')) OR ("urlKey" IS NOT NULL AND length("urlKey")<=2048 AND "urlKey"~'^https://'))
 )
);
CREATE UNIQUE INDEX "StudioPortfolioWork_listed_url_key" ON "StudioPortfolioWork"("studioId","urlKey") WHERE membership='LISTED' AND "urlKey" IS NOT NULL;
CREATE TABLE "StudioPortfolioAsset" (
 "studioId" TEXT COLLATE "C" NOT NULL REFERENCES "StudioPortfolioAuthority"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 "assetId" UUID NOT NULL,
 "contentType" TEXT NOT NULL CHECK("contentType" IN ('image/jpeg','image/png','image/webp')),
 "createdAt" TIMESTAMPTZ(3) DEFAULT now(),
 PRIMARY KEY("studioId","assetId")
);
CREATE INDEX "StudioPortfolioAsset_created_idx" ON "StudioPortfolioAsset"("studioId","createdAt");
CREATE TABLE "StudioPortfolioWorkPhoto" (
 "studioId" TEXT COLLATE "C" NOT NULL,
 "workId" UUID NOT NULL,
 "assetId" UUID NOT NULL,
 membership TEXT NOT NULL,
 PRIMARY KEY("studioId","workId","assetId"),
 FOREIGN KEY("studioId","workId",membership) REFERENCES "StudioPortfolioWork"("studioId","workId",membership) ON DELETE CASCADE ON UPDATE CASCADE,
 FOREIGN KEY("studioId","assetId") REFERENCES "StudioPortfolioAsset"("studioId","assetId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- One current listed work may reference a private asset; archived historical
-- works may retain a reference. Restore must satisfy this same invariant.
CREATE UNIQUE INDEX "StudioPortfolioWorkPhoto_listed_asset_key" ON "StudioPortfolioWorkPhoto"("studioId","assetId") WHERE membership='LISTED';
CREATE INDEX "StudioPortfolioWorkPhoto_asset_idx" ON "StudioPortfolioWorkPhoto"("studioId","assetId",membership);
CREATE TABLE "StudioPortfolioOperation" (
 "studioId" TEXT COLLATE "C" NOT NULL REFERENCES "StudioPortfolioAuthority"("studioId") ON DELETE CASCADE ON UPDATE RESTRICT,
 "requestKey" UUID NOT NULL,
 fingerprint TEXT NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'),
 receipt JSONB NOT NULL CHECK(jsonb_typeof(receipt)='object' AND octet_length(receipt::text)<=1100000),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 PRIMARY KEY("studioId","requestKey")
);
-- This migration does not authorize production activation. The fixture-only
-- entry point requires both a distinct disposable DB name and a transaction-
-- local explicit floor. A future signed release must provide a new reviewed
-- production transition, erasure policy and compatible deployed reader floor.
CREATE FUNCTION usd_studio_portfolio_authority_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  -- Guarded direct fixture insertion obtains the identical lock order too;
  -- never accept a stage read that raced the old JSON writer.
  PERFORM 1 FROM "SiteSettings" WHERE id='default' FOR SHARE;
  PERFORM 1 FROM "StudioRegistry" r WHERE r."studioId"=NEW."studioId" FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext('usd-studio-gallery:'||NEW."studioId"));
  PERFORM 1 FROM "StudioApplication" ap WHERE ap.id=(SELECT r."applicationId" FROM "StudioRegistry" r WHERE r."studioId"=NEW."studioId") FOR SHARE;
  IF NEW."studioId"!~'^studio-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' OR current_database() NOT IN ('usd_studio_catalog_test','usd_studio_portfolio_test')
   OR current_setting('usd.studio_portfolio_cutover',true) IS DISTINCT FROM 'synthetic-portfolio-v1-reviewed'
   OR NOT EXISTS(SELECT 1 FROM "StudioRegistry" r WHERE r."studioId"=NEW."studioId" AND r.active)
   OR NOT EXISTS(SELECT 1 FROM "StudioPortfolioStage" st CROSS JOIN LATERAL usd_studio_portfolio_stage_source(NEW."studioId") cur
     WHERE st."studioId"=NEW."studioId" AND st.state='STAGED' AND cur.reason IS NULL AND st."sourceFingerprint"=cur."sourceFingerprint") THEN
   RAISE EXCEPTION 'Studio portfolio activation has no approved deployed reader floor' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' OR OLD."studioId" IS DISTINCT FROM NEW."studioId" OR OLD.active IS DISTINCT FROM NEW.active OR
  OLD."activatedAt" IS DISTINCT FROM NEW."activatedAt" THEN
  RAISE EXCEPTION 'Canonical portfolio cannot revert to stale JSON authority' USING ERRCODE='23514';
 END IF;
 IF pg_trigger_depth()<2 AND (OLD.revision IS DISTINCT FROM NEW.revision OR OLD."listedCount" IS DISTINCT FROM NEW."listedCount" OR OLD."archivedCount" IS DISTINCT FROM NEW."archivedCount") THEN
  RAISE EXCEPTION 'Canonical portfolio revision and counts belong to the work mutation trigger' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER "StudioPortfolioAuthority_guard" BEFORE INSERT OR UPDATE OR DELETE ON "StudioPortfolioAuthority"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_authority_guard();
CREATE FUNCTION usd_studio_portfolio_registry_floor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" a WHERE a."studioId"=OLD."studioId" AND a.active) AND
  OLD.payload#>'{studioProfile,works}' IS DISTINCT FROM NEW.payload#>'{studioProfile,works}' THEN
  RAISE EXCEPTION 'Legacy studio work writer cannot change canonical portfolio' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER "StudioRegistry_portfolio_floor" BEFORE UPDATE OF payload ON "StudioRegistry"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_registry_floor();
CREATE FUNCTION usd_studio_portfolio_application_floor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" a JOIN "StudioRegistry" r ON r."studioId"=a."studioId" WHERE r."applicationId"=OLD.id AND a.active) AND
  (OLD.profile->'studioWorkArchive' IS DISTINCT FROM NEW.profile->'studioWorkArchive' OR
   OLD.profile->'studioWorkUploads' IS DISTINCT FROM NEW.profile->'studioWorkUploads' OR
   OLD.id IS DISTINCT FROM NEW.id OR OLD."userId" IS DISTINCT FROM NEW."userId" OR
   OLD."partnerId" IS DISTINCT FROM NEW."partnerId" OR OLD.state IS DISTINCT FROM NEW.state) THEN
  RAISE EXCEPTION 'Legacy studio archive, upload or owner writer cannot change canonical portfolio' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER "StudioApplication_portfolio_floor" BEFORE UPDATE OF id,"userId","partnerId",state,profile ON "StudioApplication"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_application_floor();
CREATE FUNCTION usd_studio_portfolio_work_floor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Canonical work identity is archived, never silently deleted' USING ERRCODE='23514'; END IF;
 IF OLD."studioId" IS DISTINCT FROM NEW."studioId" OR OLD."workId" IS DISTINCT FROM NEW."workId" OR
    OLD."legacyAlias" IS DISTINCT FROM NEW."legacyAlias" OR OLD."firstPublishedAt" IS DISTINCT FROM NEW."firstPublishedAt" THEN
  RAISE EXCEPTION 'Canonical work topics, historical alias and first publication cannot be replaced' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER "StudioPortfolioWork_floor" BEFORE UPDATE OR DELETE ON "StudioPortfolioWork" FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_work_floor();
-- O(1) indexed page metadata and snapshot revision, automatically updated
-- for every authoring/order mutation; no count of the whole portfolio.
CREATE FUNCTION usd_studio_portfolio_work_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 UPDATE "StudioPortfolioAuthority" SET revision=gen_random_uuid()::text,
  "listedCount"="listedCount"+(CASE WHEN NEW.membership='LISTED' THEN 1 ELSE 0 END)-(CASE WHEN TG_OP='UPDATE' AND OLD.membership='LISTED' THEN 1 ELSE 0 END),
  "archivedCount"="archivedCount"+(CASE WHEN NEW.membership='ARCHIVED' THEN 1 ELSE 0 END)-(CASE WHEN TG_OP='UPDATE' AND OLD.membership='ARCHIVED' THEN 1 ELSE 0 END)
 WHERE "studioId"=NEW."studioId";
 RETURN NULL;
END;
$$;
CREATE TRIGGER "StudioPortfolioWork_revision" AFTER INSERT OR UPDATE ON "StudioPortfolioWork"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_work_revision();

-- A deferred DB assertion independently verifies the exact stored photo
-- membership (including legacy raw case normalization) against FK-owned
-- per-work references; changing raw JSON alone cannot grant public media ACL.
CREATE FUNCTION usd_assert_studio_portfolio_work_photos(s TEXT,w UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE content JSONB; rawPhotos JSONB; mapped INTEGER; countRaw INTEGER;
BEGIN
 SELECT payload INTO content FROM "StudioPortfolioWork" WHERE "studioId"=s AND "workId"=w;
 IF NOT FOUND THEN RETURN; END IF;
 rawPhotos:=COALESCE(content->'photos','[]'::JSONB);
 IF jsonb_typeof(rawPhotos)<>'array' THEN RAISE EXCEPTION 'Malformed canonical work photo payload' USING ERRCODE='23514'; END IF;
 countRaw:=jsonb_array_length(rawPhotos);
 IF countRaw>6 OR EXISTS(SELECT 1 FROM jsonb_array_elements(rawPhotos) p WHERE jsonb_typeof(p) IS DISTINCT FROM 'object'
  OR jsonb_typeof(p->'id') IS DISTINCT FROM 'string' OR lower(p->>'id')!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
 THEN RAISE EXCEPTION 'Malformed canonical work photo payload' USING ERRCODE='23514'; END IF;
 SELECT count(*)::INT INTO mapped FROM "StudioPortfolioWorkPhoto" WHERE "studioId"=s AND "workId"=w;
 IF countRaw<>mapped OR countRaw<>(SELECT count(DISTINCT lower(p->>'id')) FROM jsonb_array_elements(rawPhotos) p) OR
  EXISTS(SELECT 1 FROM jsonb_array_elements(rawPhotos) p WHERE NOT EXISTS(SELECT 1 FROM "StudioPortfolioWorkPhoto" wp
    WHERE wp."studioId"=s AND wp."workId"=w AND wp."assetId"::text=lower(p->>'id'))) THEN
  RAISE EXCEPTION 'Canonical work photo references do not match exact payload' USING ERRCODE='23514'; END IF;
END;
$$;
CREATE FUNCTION usd_studio_portfolio_work_photo_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN PERFORM usd_assert_studio_portfolio_work_photos(OLD."studioId",OLD."workId"); END IF;
 IF TG_OP<>'DELETE' THEN PERFORM usd_assert_studio_portfolio_work_photos(NEW."studioId",NEW."workId"); END IF;
 RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "StudioPortfolioWork_photo_guard" AFTER INSERT OR UPDATE ON "StudioPortfolioWork"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_work_photo_guard();
CREATE CONSTRAINT TRIGGER "StudioPortfolioWorkPhoto_guard" AFTER INSERT OR UPDATE OR DELETE ON "StudioPortfolioWorkPhoto"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_work_photo_guard();

-- PostgreSQL does not implement WHATWG URL canonicalization. The fixture
-- activation conservatively accepts only simple, already canonical ASCII
-- HTTPS links (host-only links gain the standard slash); all other historical
-- URLs need a reviewed JS parser normalization before future cutover. Writer
-- repository uses existing readStudioWorks' exact WHATWG key.
CREATE FUNCTION usd_studio_fixture_url_key(content JSONB) RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE url TEXT;
BEGIN
 url:=content->>'url';
 IF url IS NULL OR url='' THEN RETURN NULL; END IF;
 IF jsonb_typeof(content->'url') IS DISTINCT FROM 'string' OR length(url)>500 OR
    url!~'^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(/[A-Za-z0-9._~/-]*)?$'
    OR url~'(^|/)\.{1,2}(/|$)' OR url~'\.\.' THEN
  RAISE EXCEPTION 'Historical project URL needs reviewed normalization before activation' USING ERRCODE='23514';
 END IF;
 IF url!~'^https://[^/]+/' THEN RETURN url||'/'; END IF;
 RETURN url;
END;
$$;
CREATE FUNCTION usd_activate_studio_portfolio_fixture(target TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r RECORD; source RECORD; staged TEXT;
BEGIN
 IF current_database() NOT IN ('usd_studio_catalog_test','usd_studio_portfolio_test')
  OR current_setting('usd.studio_portfolio_cutover',true) IS DISTINCT FROM 'synthetic-portfolio-v1-reviewed' THEN
  RAISE EXCEPTION 'Studio portfolio activation has no approved deployed reader floor' USING ERRCODE='23514'; END IF;
 -- Existing prepare obtains settings -> registry -> gallery -> application.
 staged:=usd_prepare_studio_portfolio_stage(target);
 IF staged<>'STAGED' THEN RAISE EXCEPTION 'Cannot activate an unresolved portfolio snapshot' USING ERRCODE='23514'; END IF;
 SELECT "studioId","applicationId",active INTO r FROM "StudioRegistry" WHERE "studioId"=target;
 IF NOT FOUND OR NOT r.active THEN RAISE EXCEPTION 'Portfolio requires active registry authority' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" WHERE "studioId"=target) THEN RAISE EXCEPTION 'Portfolio is already canonical' USING ERRCODE='23514'; END IF;
 SELECT * INTO source FROM usd_studio_portfolio_stage_source(target);
 IF source.reason IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "StudioPortfolioStage" s WHERE s."studioId"=target AND s.state='STAGED' AND s."sourceFingerprint"=source."sourceFingerprint") THEN
  RAISE EXCEPTION 'Portfolio source has changed' USING ERRCODE='23514'; END IF;
 INSERT INTO "StudioPortfolioAuthority"("studioId",active,revision,"activatedAt") VALUES(target,true,gen_random_uuid()::text,now());
 INSERT INTO "StudioPortfolioAsset"("studioId","assetId","contentType","createdAt")
 SELECT target,(p->>'id')::uuid,p->>'contentType',NULL FROM jsonb_array_elements(source.uploads) p;
 INSERT INTO "StudioPortfolioWork"("studioId","workId","legacyAlias",membership,"position",revision,payload,"urlKey","firstPublishedAt")
 SELECT "studioId","workId","legacyAlias",membership,"position",gen_random_uuid()::text,"rawWork",usd_studio_fixture_url_key("rawWork"),NULL FROM "StudioPortfolioStagedWork" WHERE "studioId"=target;
 INSERT INTO "StudioPortfolioWorkPhoto"("studioId","workId","assetId",membership)
 SELECT w."studioId",w."workId",(p->>'id')::uuid,w.membership FROM "StudioPortfolioWork" w
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w.payload->'photos','[]'::JSONB)) p
 WHERE w."studioId"=target;
END;
$$;
REVOKE EXECUTE ON FUNCTION usd_activate_studio_portfolio_fixture(TEXT) FROM PUBLIC;
-- No active portfolio may refresh its previous staging snapshot or use it
-- as a reader. Keep it private solely for proof of initial migration.
CREATE FUNCTION usd_studio_portfolio_stage_floor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD."studioId" IS DISTINCT FROM NEW."studioId" THEN
  RAISE EXCEPTION 'Portfolio stage identity cannot be reassigned' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" a WHERE a."studioId"=CASE WHEN TG_OP='INSERT' THEN NEW."studioId" ELSE OLD."studioId" END AND a.active) THEN
  RAISE EXCEPTION 'Active portfolio has no staging write fallback' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER "StudioPortfolioStage_active_floor" BEFORE INSERT OR UPDATE OR DELETE ON "StudioPortfolioStage"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_stage_floor();
CREATE TRIGGER "StudioPortfolioStagedWork_active_floor" BEFORE INSERT OR UPDATE OR DELETE ON "StudioPortfolioStagedWork"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_stage_floor();
CREATE OR REPLACE FUNCTION usd_studio_portfolio_stage_page(target TEXT, member TEXT, after_position INTEGER DEFAULT -1, max_rows INTEGER DEFAULT 24)
RETURNS TABLE("workId" UUID,"legacyAlias" TEXT,"position" INTEGER)
LANGUAGE plpgsql STABLE AS $$
BEGIN
 IF member NOT IN ('LISTED','ARCHIVED') OR member IS NULL OR after_position IS NULL OR after_position<-1 OR
    max_rows IS NULL OR max_rows<1 OR max_rows>24 THEN RAISE EXCEPTION 'Invalid portfolio stage page' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" a WHERE a."studioId"=target AND a.active) THEN RETURN; END IF;
 IF NOT EXISTS (SELECT 1 FROM "StudioPortfolioStage" s CROSS JOIN LATERAL usd_studio_portfolio_stage_source(target) cur
  WHERE s."studioId"=target AND s.state='STAGED' AND s."sourceFingerprint"=cur."sourceFingerprint" AND cur.reason IS NULL)
 THEN RETURN; END IF;
 RETURN QUERY SELECT w."workId",w."legacyAlias",w.position FROM "StudioPortfolioStagedWork" w
  WHERE w."studioId"=target AND w.membership=member AND w.position>after_position ORDER BY w.position LIMIT max_rows;
END;
$$;
-- Independently verify initial rows exactly match the staged source before the
-- synthetic activation transaction can commit. A direct insert of an empty
-- authority when historical source has works fails, as does changed raw data.
CREATE FUNCTION usd_studio_portfolio_activation_proof() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE source RECORD;
BEGIN
 SELECT * INTO source FROM usd_studio_portfolio_stage_source(NEW."studioId");
 IF source.reason IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "StudioPortfolioStage" st WHERE st."studioId"=NEW."studioId" AND st.state='STAGED' AND st."sourceFingerprint"=source."sourceFingerprint") OR
  EXISTS(SELECT 1 FROM (
    SELECT (p->>'id')::UUID AS "workId",p->>'legacyKey' AS "legacyAlias",'LISTED' AS membership,(ord-1)::BIGINT AS "position",p AS payload
      FROM jsonb_array_elements(source.listed) WITH ORDINALITY src(p,ord)
    UNION ALL
    SELECT (p->>'id')::UUID,p->>'legacyKey','ARCHIVED',(ord-1)::BIGINT,p
      FROM jsonb_array_elements(source.archived) WITH ORDINALITY src(p,ord)
   ) src FULL JOIN (SELECT "workId","legacyAlias",membership,"position"::BIGINT AS "position","rawWork" AS payload FROM "StudioPortfolioStagedWork" WHERE "studioId"=NEW."studioId") st USING("workId")
   WHERE src."workId" IS NULL OR st."workId" IS NULL OR src."legacyAlias" IS DISTINCT FROM st."legacyAlias" OR src.membership IS DISTINCT FROM st.membership OR
    src."position" IS DISTINCT FROM st."position" OR src.payload IS DISTINCT FROM st.payload) OR
  EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" a WHERE a."studioId"=NEW."studioId" AND
   (a."listedCount"<>jsonb_array_length(source.listed) OR a."archivedCount"<>jsonb_array_length(source.archived))) OR
  EXISTS(SELECT 1 FROM (SELECT "workId","legacyAlias",membership,"position"::BIGINT AS "position","rawWork" AS payload,usd_studio_fixture_url_key("rawWork") AS "urlKey" FROM "StudioPortfolioStagedWork" WHERE "studioId"=NEW."studioId") s
   FULL JOIN (SELECT "workId","legacyAlias",membership,"position",payload,"urlKey" FROM "StudioPortfolioWork" WHERE "studioId"=NEW."studioId") w USING("workId")
   WHERE s."workId" IS NULL OR w."workId" IS NULL OR s."legacyAlias" IS DISTINCT FROM w."legacyAlias" OR s.membership IS DISTINCT FROM w.membership OR
   s."position" IS DISTINCT FROM w."position" OR s.payload IS DISTINCT FROM w.payload OR s."urlKey" IS DISTINCT FROM w."urlKey") OR
  EXISTS(SELECT 1 FROM (SELECT (p->>'id')::UUID AS "assetId",p->>'contentType' AS "contentType" FROM jsonb_array_elements(source.uploads) p) s
   FULL JOIN (SELECT "assetId","contentType" FROM "StudioPortfolioAsset" WHERE "studioId"=NEW."studioId") a USING("assetId")
   WHERE s."assetId" IS NULL OR a."assetId" IS NULL OR s."contentType" IS DISTINCT FROM a."contentType") OR
  EXISTS(SELECT 1 FROM "StudioPortfolioAsset" a WHERE a."studioId"=NEW."studioId" AND a."createdAt" IS NOT NULL) OR
  EXISTS(SELECT 1 FROM "StudioPortfolioWork" w WHERE w."studioId"=NEW."studioId" AND w."firstPublishedAt" IS NOT NULL) THEN
  RAISE EXCEPTION 'Initial canonical portfolio does not match exact staged source' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "StudioPortfolioAuthority_activation_proof" AFTER INSERT ON "StudioPortfolioAuthority"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_activation_proof();

CREATE FUNCTION usd_studio_portfolio_history_floor() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Canonical portfolio asset and idempotency history is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER "StudioPortfolioOperation_immutable" BEFORE UPDATE OR DELETE ON "StudioPortfolioOperation"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_history_floor();
CREATE TRIGGER "StudioPortfolioAsset_immutable" BEFORE UPDATE OR DELETE ON "StudioPortfolioAsset"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_portfolio_history_floor();
COMMIT;
