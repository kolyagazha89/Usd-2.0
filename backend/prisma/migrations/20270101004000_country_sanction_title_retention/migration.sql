-- Additive title-only sanction hold; no correction/publication policy.
-- Keep original result/record paths and old/new active sanction guard.
-- Title rows have season but no source stage: a sanction on an exact stage
-- in that title's own season requires conservative reconciliation. Other
-- season/series targets remain outside the title scope. A closed edition was
-- previously published and still counts; draft-only and legacy RU do not.
-- The VOLATILE lookup is invoked AFTER the existing epoch row write. In
-- READ COMMITTED this uses a fresh snapshot after a waiting epoch update;
-- older RepeatableRead/Serializable snapshots conflict on that row instead.
-- Canonical application merges are one-hop and disjoint. Malformed direct
-- SQL chains/cycles are not treated as an identity decision: any connected
-- retained title needs conservative reconciliation. UNION deduplicates cycles;
-- more than 256 related IDs holds instead of silently omitting evidence.
CREATE FUNCTION usd_country_title_identity_ids(p TEXT) RETURNS TEXT[] LANGUAGE plpgsql VOLATILE AS $$
DECLARE ids TEXT[];
BEGIN
 IF p IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
 WITH RECURSIVE related(person) AS (
  SELECT p UNION
  SELECT CASE WHEN a."sourceId"=r.person THEN a."targetId" ELSE a."sourceId" END
   FROM related r JOIN "ParticipantMergeRedirect" a ON a."sourceId"=r.person OR a."targetId"=r.person
 )
 SELECT ARRAY(SELECT person FROM related LIMIT 257) INTO ids;
 IF cardinality(ids)>256 THEN RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN ids;
END; $$;
CREATE FUNCTION usd_country_title_sanction_history(p TEXT, scope_value TEXT, sid TEXT, seid TEXT)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE related_ids TEXT[];
BEGIN
 related_ids:=usd_country_title_identity_ids(p);
 RETURN EXISTS(
  SELECT 1 FROM "SeasonClassificationEntry" e JOIN "SeasonClassification" sc ON sc.id=e."classificationId" JOIN "Season" se ON se.id=sc."seasonId"
  WHERE e."participantId"=ANY(related_ids) AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
   AND (scope_value='FORMAT' OR scope_value='SEASON' AND se.id=seid
    OR scope_value='STAGE' AND EXISTS(SELECT 1 FROM "Stage" st WHERE st.id=sid AND st."seasonId"=se.id))
 );
END; $$;
CREATE OR REPLACE FUNCTION usd_non_ru_sanction_history(p TEXT, scope_value TEXT, sid TEXT, seid TEXT)
RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(
  SELECT 1 FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId"
  JOIN "Season" se ON se.id=st."seasonId"
  WHERE r."participantId"=p AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
   AND (scope_value='FORMAT' OR scope_value='STAGE' AND st.id=sid OR scope_value='SEASON' AND se.id=seid)
   AND (EXISTS(SELECT 1 FROM "Result" x WHERE x."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "Record" rec JOIN "Result" x ON x.id=rec."resultId" WHERE x."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id JOIN "Record" rec ON rec."resultId"=x.id WHERE rc."registrationId"=r.id))
 ) OR EXISTS(
  SELECT 1 FROM "Record" rec LEFT JOIN "Stage" rst ON rst.id=rec."stageId"
  LEFT JOIN "Season" rse ON rse.id=rst."seasonId" LEFT JOIN "Season" direct_se ON direct_se.id=rec."seasonId"
  WHERE rec."participantId"=p
    AND ((rec."seriesCode" IS NOT NULL AND rec."seriesCode"<>'RU') OR (rse."seriesCode" IS NOT NULL AND rse."seriesCode"<>'RU') OR (direct_se."seriesCode" IS NOT NULL AND direct_se."seriesCode"<>'RU'))
    AND (scope_value='FORMAT' OR scope_value='STAGE' AND rec."stageId"=sid OR scope_value='SEASON' AND (rec."seasonId"=seid OR rst."seasonId"=seid))
 ) OR usd_country_title_sanction_history(p,scope_value,sid,seid);
$$;

-- Reverse order: refuse a new published title membership with any applicable
-- existing active sanction. This is a reconciliation HOLD, not an eligibility
-- rule. Existing conflicting rows are untouched by this migration. Every
-- reverse check runs after touching the shared epoch; VOLATILE is intentional
-- so a ReadCommitted waiter observes the just-committed sanction.
CREATE FUNCTION usd_country_title_active_sanction(p TEXT, seid TEXT, proposed_alias TEXT DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE related_ids TEXT[];
BEGIN
 related_ids:=usd_country_title_identity_ids(p)||usd_country_title_identity_ids(proposed_alias);
 RETURN EXISTS(
  SELECT 1 FROM "Disqualification" d
  WHERE d.status='ACTIVE' AND d."participantId"=ANY(related_ids)
   AND (d.scope='FORMAT' OR d.scope='SEASON' AND d."seasonId"=seid
    OR d.scope='STAGE' AND EXISTS(SELECT 1 FROM "Stage" st WHERE st.id=d."stageId" AND st."seasonId"=seid))
 );
END; $$;
-- Draft and legacy RU membership intentionally do not touch the epoch.
-- A stale non-RC reverse publisher could otherwise miss that membership
-- despite acquiring an unchanged parent row lock. Reverse creation of a
-- non-RU published title/scope requires a fresh read-committed transaction.
CREATE FUNCTION usd_country_title_require_fresh_reverse() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
END; $$;
CREATE FUNCTION usd_country_title_assert_edition_no_sanction(cid TEXT, seid TEXT)
RETURNS void LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e WHERE e."classificationId"=cid
  AND e."participantId" IS NOT NULL AND usd_country_title_active_sanction(e."participantId",seid)) THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
END; $$;

-- Parent/entry/season/stage scope transitions which can change the lookup
-- must serialize with the same global epoch. Lock parent rows NOWAIT before
-- the epoch, so no stale draft/published/series identity can be used.
CREATE FUNCTION usd_country_title_edition_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids TEXT[]:=ARRAY[]::TEXT[]; relevant BOOL:=false;
BEGIN
 IF TG_OP='UPDATE' AND (OLD."seasonId",OLD."publishedAt") IS NOT DISTINCT FROM (NEW."seasonId",NEW."publishedAt") THEN RETURN NEW; END IF;
 IF TG_OP<>'INSERT' AND OLD."publishedAt" IS NOT NULL THEN ids:=array_append(ids,OLD."seasonId"); END IF;
 IF TG_OP<>'DELETE' AND NEW."publishedAt" IS NOT NULL THEN ids:=array_append(ids,NEW."seasonId"); END IF;
 IF cardinality(ids)>0 THEN
  -- Every referenced season, not just a season currently seen as non-RU.
  PERFORM se.id FROM "Season" se WHERE se.id=ANY(ids) ORDER BY se.id FOR SHARE NOWAIT;
  SELECT EXISTS(SELECT 1 FROM "Season" se WHERE se.id=ANY(ids) AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') INTO relevant;
  IF relevant THEN
   PERFORM usd_country_official_touch_sanction_epoch();
   IF TG_OP<>'DELETE' AND NEW."publishedAt" IS NOT NULL
    AND EXISTS(SELECT 1 FROM "Season" se WHERE se.id=NEW."seasonId" AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN
    PERFORM usd_country_title_require_fresh_reverse();
    PERFORM usd_country_title_assert_edition_no_sanction(NEW.id,NEW."seasonId");
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "SeasonClassification_country_title_epoch" BEFORE INSERT OR UPDATE OR DELETE
 ON "SeasonClassification" FOR EACH ROW EXECUTE FUNCTION usd_country_title_edition_epoch();

CREATE FUNCTION usd_country_title_entry_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids TEXT[]:=ARRAY[]::TEXT[]; season_ids TEXT[]; relevant BOOL:=false;
BEGIN
 IF TG_OP='UPDATE' AND (OLD."classificationId",OLD."participantId") IS NOT DISTINCT FROM (NEW."classificationId",NEW."participantId") THEN RETURN NEW; END IF;
 IF TG_OP<>'INSERT' THEN ids:=array_append(ids,OLD."classificationId"); END IF;
 IF TG_OP<>'DELETE' THEN ids:=array_append(ids,NEW."classificationId"); END IF;
 -- Publication/season changes on the parent cannot race this membership edit.
 PERFORM sc.id FROM "SeasonClassification" sc WHERE sc.id=ANY(ids) ORDER BY sc.id FOR SHARE NOWAIT;
 SELECT ARRAY(SELECT DISTINCT sc."seasonId" FROM "SeasonClassification" sc WHERE sc.id=ANY(ids)) INTO season_ids;
 PERFORM se.id FROM "Season" se WHERE se.id=ANY(season_ids) ORDER BY se.id FOR SHARE NOWAIT;
 SELECT EXISTS(SELECT 1 FROM "SeasonClassification" sc JOIN "Season" se ON se.id=sc."seasonId"
   WHERE sc.id=ANY(ids) AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') INTO relevant;
 IF relevant THEN
  PERFORM usd_country_official_touch_sanction_epoch();
  IF TG_OP<>'DELETE' AND NEW."participantId" IS NOT NULL AND EXISTS(
   SELECT 1 FROM "SeasonClassification" sc JOIN "Season" se ON se.id=sc."seasonId" WHERE sc.id=NEW."classificationId"
    AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN
   PERFORM usd_country_title_require_fresh_reverse();
   IF EXISTS(SELECT 1 FROM "SeasonClassification" sc WHERE sc.id=NEW."classificationId"
    AND usd_country_title_active_sanction(NEW."participantId",sc."seasonId")) THEN
    RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "SeasonClassificationEntry_country_title_epoch" BEFORE INSERT OR UPDATE OR DELETE
 ON "SeasonClassificationEntry" FOR EACH ROW EXECUTE FUNCTION usd_country_title_entry_epoch();

CREATE FUNCTION usd_country_title_season_scope_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."seriesCode" IS DISTINCT FROM NEW."seriesCode"
  AND (OLD."seriesCode" IS NOT NULL AND OLD."seriesCode"<>'RU' OR NEW."seriesCode" IS NOT NULL AND NEW."seriesCode"<>'RU') THEN
  PERFORM usd_country_official_touch_sanction_epoch();
  IF NEW."seriesCode" IS NOT NULL AND NEW."seriesCode"<>'RU' THEN
   PERFORM usd_country_title_require_fresh_reverse();
   IF EXISTS(
    SELECT 1 FROM "SeasonClassification" sc JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id
     WHERE sc."seasonId"=NEW.id AND sc."publishedAt" IS NOT NULL AND e."participantId" IS NOT NULL
     AND usd_country_title_active_sanction(e."participantId",NEW.id)) THEN
    RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "Season_country_title_scope_epoch" BEFORE UPDATE OF "seriesCode" ON "Season"
 FOR EACH ROW EXECUTE FUNCTION usd_country_title_season_scope_epoch();

CREATE FUNCTION usd_country_title_stage_scope_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."seasonId" IS DISTINCT FROM NEW."seasonId" THEN
  PERFORM se.id FROM "Season" se WHERE se.id IN(OLD."seasonId",NEW."seasonId") ORDER BY se.id FOR SHARE NOWAIT;
  IF EXISTS(SELECT 1 FROM "Season" se WHERE se.id IN(OLD."seasonId",NEW."seasonId") AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN
   PERFORM usd_country_official_touch_sanction_epoch();
   IF EXISTS(SELECT 1 FROM "Season" se WHERE se.id=NEW."seasonId" AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') THEN PERFORM usd_country_title_require_fresh_reverse(); END IF;
   IF EXISTS(
    SELECT 1 FROM "Season" se JOIN "SeasonClassification" sc ON sc."seasonId"=se.id JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id
    JOIN "Disqualification" d ON d."participantId"=ANY(usd_country_title_identity_ids(e."participantId"))
    WHERE se.id=NEW."seasonId" AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU' AND sc."publishedAt" IS NOT NULL
      AND d.status='ACTIVE' AND d.scope='STAGE' AND d."stageId"=NEW.id) THEN
    RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "Stage_country_title_scope_epoch" BEFORE UPDATE OF "seasonId" ON "Stage"
 FOR EACH ROW EXECUTE FUNCTION usd_country_title_stage_scope_epoch();

-- A changed identity edge can reattribute a retained title to the canonical
-- athlete even if no title is visible in the alias mutation's old snapshot.
-- Serialize effective alias changes globally; ordinary metadata-only merge
-- edits and RU title publications still do not advance the epoch.
CREATE FUNCTION usd_country_title_alias_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_ids TEXT[]; target_ids TEXT[];
BEGIN
 IF TG_OP='UPDATE' AND (OLD."sourceId",OLD."targetId") IS NOT DISTINCT FROM (NEW."sourceId",NEW."targetId") THEN RETURN NEW; END IF;
 PERFORM usd_country_official_touch_sanction_epoch();
 IF TG_OP<>'DELETE' THEN
  source_ids:=usd_country_title_identity_ids(NEW."sourceId");target_ids:=usd_country_title_identity_ids(NEW."targetId");
  IF EXISTS(
   SELECT 1 FROM "SeasonClassificationEntry" e JOIN "SeasonClassification" sc ON sc.id=e."classificationId" JOIN "Season" se ON se.id=sc."seasonId"
   WHERE e."participantId"=ANY(source_ids||target_ids) AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
    AND usd_country_title_active_sanction(NEW."sourceId",se.id,NEW."targetId")) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "ParticipantMergeRedirect_country_title_epoch" BEFORE INSERT OR UPDATE OR DELETE
 ON "ParticipantMergeRedirect" FOR EACH ROW EXECUTE FUNCTION usd_country_title_alias_epoch();
