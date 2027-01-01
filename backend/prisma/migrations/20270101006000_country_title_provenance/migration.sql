-- Source retention HOLD, not title correction, identity erasure, or sporting
-- eligibility policy. Previously published non-RU title editions (including
-- closed editions) retain their source identity until a reviewed workflow.
-- No data rewrite, no new authority, no migration-owned bypass flag.
CREATE FUNCTION usd_country_title_provenance_hold() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED' USING ERRCODE='23514';
END; $$;

CREATE FUNCTION usd_country_title_provenance_edition() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 IF OLD."publishedAt" IS NULL THEN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND (OLD.id,OLD."seasonId",OLD."classId",OLD."protocolUrl",OLD."createdAt",OLD."publishedAt")
   IS NOT DISTINCT FROM (NEW.id,NEW."seasonId",NEW."classId",NEW."protocolUrl",NEW."createdAt",NEW."publishedAt")
 THEN RETURN NEW; END IF; -- closedAt alone remains metadata
 PERFORM se.id FROM "Season" se WHERE se.id=OLD."seasonId" FOR SHARE NOWAIT;
 IF EXISTS(SELECT 1 FROM "Season" se WHERE se.id=OLD."seasonId" AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN
  PERFORM usd_country_title_provenance_hold();
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "SeasonClassification_country_title_provenance" BEFORE UPDATE OR DELETE
 ON "SeasonClassification" FOR EACH ROW EXECUTE FUNCTION usd_country_title_provenance_edition();

CREATE FUNCTION usd_country_title_provenance_entry() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
DECLARE seid TEXT;
BEGIN
 IF TG_OP='UPDATE' AND (OLD."classificationId",OLD."participantId",OLD.place)
  IS NOT DISTINCT FROM (NEW."classificationId",NEW."participantId",NEW.place) THEN RETURN NEW; END IF;
 -- Lock even drafts and legacy RU; publication or scope cannot pass an
 -- incompatible parent row lock. RepeatableRead cannot see a changed parent.
 SELECT sc."seasonId" INTO seid FROM "SeasonClassification" sc WHERE sc.id=OLD."classificationId" FOR SHARE NOWAIT;
 PERFORM se.id FROM "Season" se WHERE se.id=seid FOR SHARE NOWAIT;
 IF EXISTS(SELECT 1 FROM "SeasonClassification" sc JOIN "Season" se ON se.id=sc."seasonId"
  WHERE sc.id=OLD."classificationId" AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN
  PERFORM usd_country_title_provenance_hold();
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "SeasonClassificationEntry_country_title_provenance" BEFORE UPDATE OR DELETE
 ON "SeasonClassificationEntry" FOR EACH ROW EXECUTE FUNCTION usd_country_title_provenance_entry();

CREATE FUNCTION usd_country_title_provenance_season() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 IF OLD."seriesCode" IS NULL OR OLD."seriesCode"='RU' THEN RETURN NEW; END IF;
 IF OLD."seriesCode" IS DISTINCT FROM NEW."seriesCode" OR OLD.id IS DISTINCT FROM NEW.id THEN
  -- The 184 scope trigger sorts first for changed series; ID-only changes
  -- must touch the same epoch explicitly, even with no visible retained row.
  IF OLD."seriesCode" IS NOT DISTINCT FROM NEW."seriesCode" THEN
   PERFORM usd_country_official_touch_sanction_epoch();
  END IF;
  IF EXISTS(SELECT 1 FROM "SeasonClassification" sc WHERE sc."seasonId"=OLD.id AND sc."publishedAt" IS NOT NULL) THEN
   PERFORM usd_country_title_provenance_hold();
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "Season_country_title_source_retention" BEFORE UPDATE OF "seriesCode",id
 ON "Season" FOR EACH ROW EXECUTE FUNCTION usd_country_title_provenance_season();

CREATE FUNCTION usd_country_title_provenance_alias() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD."sourceId",OLD."targetId") IS NOT DISTINCT FROM (NEW."sourceId",NEW."targetId") THEN RETURN NEW; END IF;
 -- The migration184 row trigger "ParticipantMergeRedirect_country_title_epoch"
 -- sorts before this trigger, and has already touched the shared epoch for
 -- this effective edge change. RC refreshes here; RR stale write has failed.
 -- Do not advance it twice or alter ordinary alias epoch accounting.
 IF usd_country_title_sanction_history(OLD."sourceId",'FORMAT',NULL,NULL)
   OR usd_country_title_sanction_history(OLD."targetId",'FORMAT',NULL,NULL) THEN
  PERFORM usd_country_title_provenance_hold();
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "ParticipantMergeRedirect_country_title_provenance" BEFORE UPDATE OR DELETE
 ON "ParticipantMergeRedirect" FOR EACH ROW EXECUTE FUNCTION usd_country_title_provenance_alias();

-- TRUNCATE has no row triggers. Serialize with publication/alias changes,
-- and refuse only affected tables with retained sources (no global RU hold).
-- All BEFORE TRUNCATE triggers run before any table is truncated, including CASCADE.
CREATE FUNCTION usd_country_title_provenance_truncate() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 PERFORM usd_country_official_touch_sanction_epoch();
 IF TG_TABLE_NAME='SeasonClassification' THEN
  IF EXISTS(SELECT 1 FROM "SeasonClassification" sc JOIN "Season" se ON se.id=sc."seasonId"
   WHERE sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN PERFORM usd_country_title_provenance_hold(); END IF;
 ELSIF TG_TABLE_NAME='SeasonClassificationEntry' THEN
  IF EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e JOIN "SeasonClassification" sc ON sc.id=e."classificationId" JOIN "Season" se ON se.id=sc."seasonId"
   WHERE sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN PERFORM usd_country_title_provenance_hold(); END IF;
 ELSIF TG_TABLE_NAME='ParticipantMergeRedirect' THEN
  IF EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e JOIN "SeasonClassification" sc ON sc.id=e."classificationId" JOIN "Season" se ON se.id=sc."seasonId"
   WHERE sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
   AND EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" a WHERE a."sourceId"=e."participantId" OR a."targetId"=e."participantId")) THEN PERFORM usd_country_title_provenance_hold(); END IF;
 END IF;
 RETURN NULL;
END; $$;
CREATE TRIGGER "SeasonClassification_country_title_provenance_truncate" BEFORE TRUNCATE ON "SeasonClassification"
 FOR EACH STATEMENT EXECUTE FUNCTION usd_country_title_provenance_truncate();
CREATE TRIGGER "SeasonClassificationEntry_country_title_provenance_truncate" BEFORE TRUNCATE ON "SeasonClassificationEntry"
 FOR EACH STATEMENT EXECUTE FUNCTION usd_country_title_provenance_truncate();
CREATE TRIGGER "ParticipantMergeRedirect_country_title_provenance_truncate" BEFORE TRUNCATE ON "ParticipantMergeRedirect"
 FOR EACH STATEMENT EXECUTE FUNCTION usd_country_title_provenance_truncate();
