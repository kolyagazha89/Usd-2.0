-- National official protocol retention, no correction/financial writer or activation.
-- The singleton write is a Serializable freshness fence: a legacy FORMAT writer
-- with a snapshot taken before a successful first publication cannot commit a
-- sanctions decision using the old snapshot, even after waiting on table locks.
CREATE TABLE "CountryOfficialSanctionEpoch" (
 id INTEGER NOT NULL PRIMARY KEY CHECK(id=1),
 generation BIGINT NOT NULL CHECK(generation>=0)
);
INSERT INTO "CountryOfficialSanctionEpoch"(id,generation) VALUES(1,0);

CREATE FUNCTION usd_country_official_epoch_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.id=OLD.id AND NEW.generation=OLD.generation+1 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'country sanction epoch cannot be reset' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "CountryOfficialSanctionEpoch_immutable" BEFORE UPDATE OR DELETE ON "CountryOfficialSanctionEpoch" FOR EACH ROW EXECUTE FUNCTION usd_country_official_epoch_immutable();
CREATE TRIGGER "CountryOfficialSanctionEpoch_no_truncate" BEFORE TRUNCATE ON "CountryOfficialSanctionEpoch" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_official_epoch_immutable();

CREATE FUNCTION usd_non_ru_sanction_history(p TEXT, scope_value TEXT, sid TEXT, seid TEXT)
RETURNS boolean LANGUAGE sql STABLE AS $$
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
 );
$$;
CREATE FUNCTION usd_country_official_touch_sanction_epoch() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 UPDATE "CountryOfficialSanctionEpoch" SET generation=generation+1 WHERE id=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'country sanction epoch missing' USING ERRCODE='23514'; END IF;
END; $$;
CREATE FUNCTION usd_country_official_publication_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM usd_country_official_touch_sanction_epoch(); RETURN NEW;
END; $$;
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_sanction_epoch" BEFORE INSERT
 ON "CountryFirstOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_publication_epoch();

CREATE FUNCTION usd_country_official_guard_sanction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Actor/reason anonymization without effective change does not change rankings.
 IF TG_OP='UPDATE' AND (NEW."participantId",NEW.scope,NEW.status,NEW."stageId",NEW."seasonId") IS NOT DISTINCT FROM (OLD."participantId",OLD.scope,OLD.status,OLD."stageId",OLD."seasonId") THEN RETURN NEW; END IF;
 -- Deleting revoked history alone is not an active sanction change; historical
 -- national policy still governs other erasure constraints.
 IF TG_OP='DELETE' AND OLD.status<>'ACTIVE' THEN RETURN OLD; END IF;
 PERFORM usd_country_official_touch_sanction_epoch();
 IF TG_OP<>'INSERT' AND OLD.status='ACTIVE' AND usd_non_ru_sanction_history(OLD."participantId",OLD.scope::text,OLD."stageId",OLD."seasonId") THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 IF TG_OP<>'DELETE' AND NEW.status='ACTIVE' AND usd_non_ru_sanction_history(NEW."participantId",NEW.scope::text,NEW."stageId",NEW."seasonId") THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "Disqualification_country_official_reconciliation" BEFORE INSERT OR UPDATE OR DELETE
 ON "Disqualification" FOR EACH ROW EXECUTE FUNCTION usd_country_official_guard_sanction();

CREATE FUNCTION usd_country_official_stage_retained(sid TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p WHERE p."stageId"=sid)
$$;

-- Every official protocol references immutable source identities and numbers.
-- Profile visibility and consent publication on Participant/User remain editable;
-- no trigger rewrites athlete identity or freezes profile settings.
CREATE FUNCTION usd_country_official_guard_graph() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_row JSONB; new_row JSONB; row_item JSONB; ids TEXT[]:=ARRAY[]::TEXT[]; sid TEXT; rid TEXT; rcid TEXT; marker TEXT:=current_setting('usd.country_judge_assignment_v2_erase_user',true); key TEXT;
 retained BOOLEAN:=false; erasure BOOLEAN:=false; cleared BOOLEAN:=false; fields TEXT[];
BEGIN
 IF TG_OP<>'INSERT' THEN old_row:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN new_row:=to_jsonb(NEW); END IF;
 FOREACH row_item IN ARRAY ARRAY[old_row,new_row] LOOP
  IF row_item IS NULL THEN CONTINUE; END IF;
  sid:=row_item->>'stageId'; rid:=row_item->>'registrationId'; rcid:=row_item->>'registrationClassId';
  IF TG_TABLE_NAME='Registration' THEN rid:=row_item->>'id'; END IF;
  IF sid IS NOT NULL THEN ids:=array_append(ids,sid); END IF;
  IF rid IS NOT NULL THEN ids:=ids||ARRAY(SELECT r."stageId" FROM "Registration" r WHERE r.id=rid); END IF;
  IF rcid IS NOT NULL THEN ids:=ids||ARRAY(SELECT r."stageId" FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=rcid); END IF;
  IF TG_TABLE_NAME='RegistrationClass' OR TG_TABLE_NAME='Result' THEN
   ids:=ids||ARRAY(SELECT rn."stageId" FROM "RegistrationNumber" rn WHERE rn.id=row_item->>'numberId');
  END IF;
  IF TG_TABLE_NAME='Record' AND row_item->>'resultId' IS NOT NULL THEN
   ids:=ids||ARRAY(SELECT r."stageId" FROM "Result" x JOIN "Registration" r ON r.id=x."registrationId" WHERE x.id=row_item->>'resultId');
  END IF;
  IF TG_TABLE_NAME='EntryFeeReceipt' OR TG_TABLE_NAME='EntryFeeAssessment' OR TG_TABLE_NAME='EntryFeeCycleState' THEN
   ids:=ids||ARRAY(SELECT c."stageId" FROM "EntryFeeParticipationCycle" c WHERE c.id=row_item->>'cycleId');
  END IF;
 END LOOP;
 -- Stage revision is changed by first publication. A stale Serializable
 -- graph writer fails to lock a newly terminal stage, even when its old
 -- snapshot has not yet observed the receipt; RU stages are unchanged.
 PERFORM st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=ANY(ids) AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU' FOR SHARE OF st NOWAIT;
 retained:=EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p WHERE p."stageId"=ANY(ids));
 -- No detached/manual record may silently replace the first official record
 -- for that national series. Later legitimate demotion/supersession requires
 -- an exact protocol revision and record reconciliation writer.
 IF TG_TABLE_NAME='Record' AND NOT retained THEN
  IF (old_row->>'seriesCode' IS NOT NULL AND old_row->>'seriesCode'<>'RU') OR (new_row->>'seriesCode' IS NOT NULL AND new_row->>'seriesCode'<>'RU') THEN
   PERFORM usd_country_official_touch_sanction_epoch();
  END IF;
  retained:=EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p WHERE p."seriesCode" IN (old_row->>'seriesCode',new_row->>'seriesCode') OR p."seasonId" IN (old_row->>'seasonId',new_row->>'seasonId'));
 END IF;
 -- Backstop receipt IDs protect even if legacy graph lineage is malformed.
 IF TG_TABLE_NAME IN ('Result','Record','RegistrationClass') AND NOT retained AND cardinality(ids)=0 THEN
  retained:=EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p CROSS JOIN LATERAL jsonb_array_elements(p.results) item WHERE CASE TG_TABLE_NAME WHEN 'Result' THEN item->>'resultId' WHEN 'Record' THEN item->>'recordId' ELSE item->>'registrationClassId' END IN (old_row->>'id',new_row->>'id'));
 END IF;
 IF NOT retained THEN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF;
 -- Confirmed operator erasure uses the existing transaction-local marker;
 -- only the matching nullable actor references may clear. No score, state,
 -- notes, number, financial evidence or results lineage may change.
 IF TG_OP='UPDATE' AND marker IS NOT NULL AND marker<>'' THEN
  fields:=CASE TG_TABLE_NAME WHEN 'Result' THEN ARRAY['createdByUserId','verifiedByUserId'] WHEN 'Inspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'RegistrationClassInspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'ParticipantStageInspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'Registration' THEN ARRAY['consentCapturedByUserId'] ELSE ARRAY[]::TEXT[] END;
  IF cardinality(fields)>0 AND old_row-fields-'updatedAt'=new_row-fields-'updatedAt' THEN
   erasure:=true;
   FOREACH key IN ARRAY fields LOOP
    IF old_row->key IS DISTINCT FROM new_row->key THEN
      IF (old_row->>key=marker AND new_row->key='null'::jsonb) IS TRUE THEN cleared:=true; ELSE erasure:=false; END IF;
    END IF;
   END LOOP;
   IF erasure AND cleared THEN RETURN NEW; END IF;
  END IF;
 END IF;
 RAISE EXCEPTION 'NATIONAL_OFFICIAL_HISTORY_RETAINED' USING ERRCODE='23514';
END; $$;

-- Existing rows are untouched. This applies only after the stage first has
-- an immutable official receipt; before it, stage/inspection/payment gates
-- remain authoritative. Future superseding protocol/record/financial acts
-- require a separate reviewed correction writer.
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['Result','Record','Registration','RegistrationNumber','RegistrationClass','Inspection','RegistrationClassInspection','ParticipantStageInspection','EntryFeeParticipationCycle','EntryFeeAssessment','EntryFeeCycleState','EntryFeeReceipt','CountryJudgeMeasurementCandidateV2'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION usd_country_official_guard_graph()',t||'_country_official_retention',t);
 END LOOP;
END $$;

CREATE FUNCTION usd_country_official_guard_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='Disqualification' THEN
  PERFORM usd_country_official_touch_sanction_epoch();
  IF EXISTS(SELECT 1 FROM "Disqualification" d WHERE d.status='ACTIVE' AND usd_non_ru_sanction_history(d."participantId",d.scope::text,d."stageId",d."seasonId")) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication") THEN RAISE EXCEPTION 'NATIONAL_OFFICIAL_HISTORY_RETAINED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END; $$;
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['Disqualification','Result','Record','Registration','RegistrationNumber','RegistrationClass','Inspection','RegistrationClassInspection','ParticipantStageInspection','EntryFeeParticipationCycle','EntryFeeAssessment','EntryFeeCycleState','EntryFeeReceipt','CountryJudgeMeasurementCandidateV2'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION usd_country_official_guard_truncate()',t||'_country_official_no_truncate',t);
 END LOOP;
END $$;


-- Raw append backstop: keep the current authority, registry and rules stable
-- until the existing receipt graph + deferred stage consumption both finish.
-- NOWAIT avoids reversing another writer's established lock order.
CREATE FUNCTION usd_country_official_append_lock_authority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- A pre-revocation repeatable/serializable snapshot can otherwise retain an
 -- outdated authority head even after the User lock is released. The app
 -- writer uses ReadCommitted; reject every other raw transaction isolation.
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'official protocol append requires fresh read committed authority' USING ERRCODE='23514'; END IF;
 PERFORM u.id FROM "User" u WHERE u.id=NEW."actorId" FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'official protocol actor missing' USING ERRCODE='23514'; END IF;
 PERFORM se.id FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" FOR SHARE OF se,cs,c NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'official protocol registry missing' USING ERRCODE='23514'; END IF;
 PERFORM d."userId" FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=NEW."actorId" FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'official protocol scope missing' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" g JOIN "User" u ON u.id=g."userId" JOIN "RegionalStaffAssignmentDraft" d ON d."userId"=u.id JOIN "RegionalStaffReadAuthority" cal ON cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."userId"=u.id
 WHERE g."operationId"=NEW."grantOperationId" AND g."receiptDigest"=NEW."grantReceiptDigest" AND u.id=NEW."actorId" AND g.kind='ACTIVE_COUNTRY_ADMIN' AND u."regionalReadAuthorityRevision"=g."calendarOperationId" AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND h.kind='PREPARED_HOLD' AND h."receiptDigest"=cal."holdReceiptDigest" AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode") AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" later WHERE later."userId"=u.id AND later.generation>g.generation) AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" later WHERE later."userId"=u.id AND later.generation>cal.generation) AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation) AND NOT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id)) THEN RAISE EXCEPTION 'official protocol current authority mismatch' USING ERRCODE='23514'; END IF;
 PERFORM id FROM "SiteSettings" WHERE id='default' FOR SHARE NOWAIT;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM "SiteSettings" ss JOIN "Stage" st ON st.id=NEW."stageId" WHERE ss.id='default' AND ((ss.registration->'rulesDocument'->'published'->'blocks')=(st."rulesSnapshot"->'blocks')) IS TRUE) THEN RAISE EXCEPTION 'official protocol current rules mismatch' USING ERRCODE='23514'; END IF;
 LOCK TABLE public."Disqualification" IN SHARE MODE NOWAIT;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_00_authority_lock" BEFORE INSERT ON "CountryFirstOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_append_lock_authority();
