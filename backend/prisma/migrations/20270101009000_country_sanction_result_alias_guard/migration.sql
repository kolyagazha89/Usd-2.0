-- Future effective national/international sanction and identity changes only.
-- Preserve prior official/result/record/title, sanction and alias rows exactly.
-- Do not infer identity equivalence, issue a sanction/revocation, or activate
-- sporting policy. Existing active conflict remains a conservative HOLD.

-- Exact old result and detached-record provenance, now over bounded related
-- IDs rather than only the direct participant. Scope semantics are unchanged.
CREATE FUNCTION usd_country_alias_sanction_result_history(ids TEXT[], scope_value TEXT, sid TEXT, seid TEXT)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId"
  JOIN "Season" se ON se.id=st."seasonId"
  WHERE r."participantId"=ANY(ids) AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
   AND (scope_value='FORMAT' OR scope_value='STAGE' AND st.id=sid OR scope_value='SEASON' AND se.id=seid)
   AND (EXISTS(SELECT 1 FROM "Result" x WHERE x."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "Record" rec JOIN "Result" x ON x.id=rec."resultId" WHERE x."registrationId"=r.id)
    OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id JOIN "Record" rec ON rec."resultId"=x.id WHERE rc."registrationId"=r.id))
 ) OR EXISTS(
  SELECT 1 FROM "Record" rec LEFT JOIN "Stage" rst ON rst.id=rec."stageId"
  LEFT JOIN "Season" rse ON rse.id=rst."seasonId" LEFT JOIN "Season" direct_se ON direct_se.id=rec."seasonId"
  WHERE rec."participantId"=ANY(ids)
    AND ((rec."seriesCode" IS NOT NULL AND rec."seriesCode"<>'RU') OR (rse."seriesCode" IS NOT NULL AND rse."seriesCode"<>'RU') OR (direct_se."seriesCode" IS NOT NULL AND direct_se."seriesCode"<>'RU'))
    AND (scope_value='FORMAT' OR scope_value='STAGE' AND rec."stageId"=sid OR scope_value='SEASON' AND (rec."seasonId"=seid OR rst."seasonId"=seid))
 );
$$;

-- The existing sanction mutation/erase and destructive truncate functions
-- already touch the shared epoch before invoking this VOLATILE predicate.
CREATE OR REPLACE FUNCTION usd_non_ru_sanction_history(p TEXT, scope_value TEXT, sid TEXT, seid TEXT)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE ids TEXT[];
BEGIN
 ids:=usd_country_title_identity_ids(p);
 RETURN usd_country_alias_sanction_result_history(ids,scope_value,sid,seid)
  OR usd_country_title_sanction_history(p,scope_value,sid,seid);
END; $$;

CREATE FUNCTION usd_country_alias_sanction_result_conflict(ids TEXT[]) RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(SELECT 1 FROM "Disqualification" d
   WHERE d.status='ACTIVE' AND d."participantId"=ANY(ids)
    AND usd_country_alias_sanction_result_history(ids,d.scope::text,d."stageId",d."seasonId"));
$$;

-- The existing effective alias epoch trigger sorts before this trigger and
-- serializes both writer orders with sanction and official publication
-- epoch writes. VOLATILE refreshes the predicate after an RC waiter; an
-- already stale RR/Serializable epoch update aborts rather than guessing.
-- For an effective removal/repoint, conservatively retain an existing
-- conflicting connected component; for a proposed connection check its
-- merged, deduplicated union before the edge exists (at most 2*256 IDs).
CREATE FUNCTION usd_country_alias_sanction_fence_if_active(ids TEXT[]) RETURNS void LANGUAGE plpgsql VOLATILE AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "Disqualification" d WHERE d.status='ACTIVE' AND d."participantId"=ANY(ids)) THEN
  -- Another transaction can create a non-receipted Result/Record without
  -- advancing the official epoch. Do not trust a stale identity snapshot
  -- when a relevant active sanction already exists, or race that raw graph.
  IF current_setting('transaction_isolation')<>'read committed' THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
  END IF;
  LOCK TABLE "Result","Record","Registration","RegistrationClass","Stage","Season" IN SHARE MODE NOWAIT;
 END IF;
END; $$;
CREATE FUNCTION usd_country_alias_sanction_result_guard() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
DECLARE ids TEXT[];
BEGIN
 IF TG_OP='UPDATE' AND (OLD."sourceId",OLD."targetId") IS NOT DISTINCT FROM (NEW."sourceId",NEW."targetId") THEN RETURN NEW; END IF;
 IF TG_OP<>'INSERT' THEN
  ids:=usd_country_title_identity_ids(OLD."sourceId");
  PERFORM usd_country_alias_sanction_fence_if_active(ids);
  IF usd_country_alias_sanction_result_conflict(ids) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
  END IF;
 END IF;
 IF TG_OP<>'DELETE' THEN
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(usd_country_title_identity_ids(NEW."sourceId")||usd_country_title_identity_ids(NEW."targetId")) x) INTO ids;
  PERFORM usd_country_alias_sanction_fence_if_active(ids);
  IF usd_country_alias_sanction_result_conflict(ids) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "ParticipantMergeRedirect_country_title_result_alias_sanction"
 BEFORE INSERT OR UPDATE OR DELETE ON "ParticipantMergeRedirect" FOR EACH ROW
 EXECUTE FUNCTION usd_country_alias_sanction_result_guard();

-- The existing 186 alias provenance TRUNCATE trigger touches the epoch first.
-- Only an existing alias-connected active sanction/result intersection holds
-- removal; detached direct-only and ordinary RU identity history are not
-- treated as an alias-dependent conflict.
CREATE FUNCTION usd_country_alias_sanction_result_truncate() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
DECLARE member record; ids TEXT[];
BEGIN
 FOR member IN SELECT DISTINCT d."participantId" AS person FROM "Disqualification" d WHERE d.status='ACTIVE'
  AND EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" a WHERE a."sourceId"=d."participantId" OR a."targetId"=d."participantId")
 LOOP
  ids:=usd_country_title_identity_ids(member.person);
  PERFORM usd_country_alias_sanction_fence_if_active(ids);
  IF cardinality(ids)>1 AND usd_country_alias_sanction_result_conflict(ids) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
  END IF;
 END LOOP;
 RETURN NULL;
END; $$;
CREATE TRIGGER "ParticipantMergeRedirect_country_title_result_alias_truncate"
 BEFORE TRUNCATE ON "ParticipantMergeRedirect" FOR EACH STATEMENT
 EXECUTE FUNCTION usd_country_alias_sanction_result_truncate();

-- FUTURE official publication only. Do not change historical immutable
-- receipt validators or their old source projections. Use exact receipt
-- registrationClassIds resolved to the actual stage registrations; the old
-- complete candidate and official graph validators remain authoritative.
CREATE FUNCTION usd_country_official_alias_candidate_safe(sid TEXT, seid TEXT, rcids TEXT[])
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE member record; ids TEXT[];
BEGIN
 IF COALESCE(cardinality(rcids),0)<1 OR cardinality(rcids)>100
  OR cardinality(rcids)<>(SELECT count(DISTINCT value)::int FROM unnest(rcids) value)
  OR NOT EXISTS(SELECT 1 FROM "Stage" s WHERE s.id=sid AND s."seasonId"=seid)
  OR cardinality(rcids)<>(SELECT count(*)::int FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=ANY(rcids) AND r."stageId"=sid AND r.status='ACTIVE')
 THEN RETURN false; END IF;
 FOR member IN SELECT DISTINCT r."participantId" AS person FROM "RegistrationClass" rc
  JOIN "Registration" r ON r.id=rc."registrationId"
  WHERE rc.id=ANY(rcids) AND r."stageId"=sid AND r.status='ACTIVE' ORDER BY r."participantId"
 LOOP
  IF member.person IS NULL THEN RETURN false; END IF;
  ids:=usd_country_title_identity_ids(member.person);
  IF COALESCE(cardinality(ids),0)<1 OR (member.person=ANY(ids)) IS DISTINCT FROM true THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM "Disqualification" d WHERE d.status='ACTIVE' AND d."participantId"=ANY(ids)
   AND (d.scope='FORMAT' OR d.scope='STAGE' AND d."stageId"=sid OR d.scope='SEASON' AND d."seasonId"=seid)) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN check_violation THEN
 IF SQLERRM='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' THEN RETURN false; END IF;
 RAISE;
END; $$;

CREATE FUNCTION usd_country_official_alias_scope_safe(nation TEXT, series TEXT, sid TEXT, seid TEXT, rcids TEXT[])
RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT usd_country_official_alias_candidate_safe(sid,seid,rcids) IS TRUE
  AND (NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p WHERE p."countryCode"=nation AND p."seriesCode"=series)
       OR usd_country_correction_sanction_graph_safe(nation,series) IS TRUE);
$$;

CREATE FUNCTION usd_country_official_alias_append_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rcids TEXT[];
BEGIN
 -- No new publication with incomplete/affected current identity coverage.
 -- Existing authority and epoch triggers, exact graph and deferred evidence
 -- checks remain intact. Fences also cover the same-tx deferred recheck.
 LOCK TABLE "Disqualification","ParticipantMergeRedirect" IN SHARE MODE NOWAIT;
 IF jsonb_typeof(NEW.results) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.results)>100 THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 SELECT ARRAY(SELECT item->>'registrationClassId' FROM jsonb_array_elements(NEW.results) item) INTO rcids;
 IF usd_country_official_alias_scope_safe(NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."seasonId",rcids) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['CountryFirstOfficialProtocolPublication','CountrySecondOfficialProtocolPublication','CountrySubsequentOfficialProtocolPublication'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION usd_country_official_alias_append_guard()',t||'_alias_sanction_guard',t);
  EXECUTE format('CREATE CONSTRAINT TRIGGER %I AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_official_alias_append_guard()',t||'_alias_sanction_completed',t);
 END LOOP;
END $$;
