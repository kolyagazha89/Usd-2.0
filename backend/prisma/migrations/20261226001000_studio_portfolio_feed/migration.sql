-- Route per-work authority into the existing transactional feed keys. No
-- second writer, no new dates, no rewriting source/portfolio documents.
BEGIN;
CREATE OR REPLACE FUNCTION usd_refresh_studio_feed(studio TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE entry RECORD;
BEGIN
 -- Profile and visibility are read from current authoritative metadata for an
 -- active relational portfolio. Do not rewrite thousands of per-work keys.
 IF EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" WHERE "studioId"=studio AND active) THEN RETURN; END IF;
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

CREATE FUNCTION usd_refresh_studio_feed_portfolio_entry(studio TEXT,work_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE entry RECORD;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" WHERE "studioId"=studio AND active) THEN RETURN; END IF;
 SELECT w."workId",w."legacyAlias",w.membership,w.payload INTO entry
 FROM "StudioPortfolioWork" w WHERE w."studioId"=studio AND w."workId"=work_id;
 IF NOT FOUND OR entry.membership<>'LISTED' THEN
  UPDATE "StudioFeedWork" SET present=false WHERE "studioId"=studio AND identity='uuid:'||work_id::text AND present;
  RETURN;
 END IF;
 -- Stable identity reuses the pre-cutover feed position, if it existed.
 -- Store only normalized work title; current studio filters come from the
 -- live metadata join, not from stale copied city/services.
 INSERT INTO "StudioFeedWork"("studioId",identity,"routeKey","cityKey","serviceKeys","searchKey",present)
 VALUES (studio,'uuid:'||work_id::text,coalesce(entry."legacyAlias",entry."workId"::text),'',ARRAY[]::text[],
    usd_studio_search_key(entry.payload->>'title'),true)
 ON CONFLICT ("studioId",identity) DO UPDATE SET "routeKey"=EXCLUDED."routeKey",
 "cityKey"='', "serviceKeys"=ARRAY[]::text[], "searchKey"=EXCLUDED."searchKey",present=true;
END;
$$;

CREATE FUNCTION usd_refresh_studio_feed_portfolio(studio TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "StudioPortfolioAuthority" WHERE "studioId"=studio AND active) THEN RETURN; END IF;
 UPDATE "StudioFeedWork" SET present=false WHERE "studioId"=studio AND present;
 PERFORM usd_refresh_studio_feed_portfolio_entry(studio,w."workId")
 FROM "StudioPortfolioWork" w WHERE w."studioId"=studio AND w.membership='LISTED'
 ORDER BY w.position,w."workId";
END;
$$;

CREATE FUNCTION usd_studio_feed_after_portfolio_work() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM usd_refresh_studio_feed_portfolio_entry(OLD."studioId",OLD."workId"); RETURN OLD; END IF;
 PERFORM usd_refresh_studio_feed_portfolio_entry(NEW."studioId",NEW."workId"); RETURN NEW;
END;
$$;

CREATE FUNCTION usd_studio_feed_after_portfolio_authority() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.active AND (TG_OP='INSERT' OR NOT OLD.active) THEN PERFORM usd_refresh_studio_feed_portfolio(NEW."studioId"); END IF;
 RETURN NEW;
END;
$$;

-- Freeze projected source and authority only for the trigger-installation
-- transaction. Existing/historical keys retain their sequences.
LOCK TABLE "SiteSettings" IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE "StudioRegistry" IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE "StudioPortfolioAuthority" IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE "StudioPortfolioWork" IN SHARE ROW EXCLUSIVE MODE;
CREATE TRIGGER "StudioPortfolioWork_refresh_feed" AFTER INSERT OR UPDATE OF membership,payload OR DELETE ON "StudioPortfolioWork"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_feed_after_portfolio_work();
CREATE TRIGGER "StudioPortfolioAuthority_refresh_feed" AFTER INSERT OR UPDATE OF active ON "StudioPortfolioAuthority"
 FOR EACH ROW EXECUTE FUNCTION usd_studio_feed_after_portfolio_authority();
SELECT usd_refresh_studio_feed_portfolio("studioId") FROM "StudioPortfolioAuthority" WHERE active ORDER BY "studioId";
COMMIT;
