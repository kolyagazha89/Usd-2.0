-- Historical cancellation verification, not publication exclusion or legal
-- activation. No backfill or replacement of any existing source receipt.
-- ACTIVE is reconstructed only as the canonical historical digest input:
-- the persisted Registration.status remains CANCELLED.
CREATE FUNCTION usd_country_cancelled_registration_original_digest(registration_id text) RETURNS text LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('usd-national-admission-registration',1,
  r.id,r."stageId",r."participantId",r."carId",r."configurationVersionId",r."configurationSnapshot",r."participantNumber",r.source,'ACTIVE'::"RegistrationStatus",
  r."registeredAt",r."rulesAcceptedAt",r."rulesVersion",r."privacyConsentAt",r."privacyConsentVersion",r."termsAcceptedAt",r."termsVersion",r."protocolConsentAt",r."protocolConsentVersion",
  (SELECT COALESCE(jsonb_agg(jsonb_build_array(rc.id,rc."classId",rc."numberId",n.number,n."isPrimary",n."stageId",n."registrationId") ORDER BY rc.id),'[]'::jsonb) FROM "RegistrationClass" rc LEFT JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE rc."registrationId"=r.id),
  (SELECT COALESCE(jsonb_agg(jsonb_build_array(n.id,n.number,n."isPrimary",n."stageId") ORDER BY n.id),'[]'::jsonb) FROM "RegistrationNumber" n WHERE n."registrationId"=r.id)
 )::text,'UTF8')),'hex') FROM "Registration" r WHERE r.id=registration_id AND r.status='CANCELLED'
$$;

-- Prove every persisted effect, original immutable admission and zero balance.
-- Historical staff revocation/erasure does not erase receipt evidence. This
-- proves accounting/lifecycle structure, not the current legal entitlement
-- to exclude an athlete from a published protocol.
CREATE FUNCTION usd_country_cancelled_admission_safe(rid text) RETURNS boolean LANGUAGE plpgsql STABLE SET timezone TO 'UTC' AS $$
DECLARE w "CountryNationalAdmissionWitness"%ROWTYPE; r "Registration"%ROWTYPE; cy "EntryFeeParticipationCycle"%ROWTYPE; a "EntryFeeAssessment"%ROWTYPE;
 state "EntryFeeCycleState"%ROWTYPE; o "CountryPartnerStageRegistrationOperation"%ROWTYPE; m "CountryNationalFeeMutation"%ROWTYPE;
 lastm "CountryNationalFeeMutation"%ROWTYPE; fee "EntryFeeReceipt"%ROWTYPE; original_fee "EntryFeeReceipt"%ROWTYPE; gen int:=0; ledger_n int; adjustments_n int:=0; net numeric; actual_adjusted numeric;
BEGIN
 SELECT * INTO w FROM "CountryNationalAdmissionWitness" WHERE "registrationId"=rid;
 IF NOT FOUND OR w."receiptDigest"<>usd_country_national_admission_receipt_digest(w) THEN RETURN false; END IF;
 -- Original admission allows at most 100 selected classes. A damaged
 -- historical graph must not feed an unbounded aggregate into the digest.
 IF (SELECT count(*) FROM (SELECT id FROM "RegistrationClass" WHERE "registrationId"=rid LIMIT 101) x)>100 OR (SELECT count(*) FROM (SELECT id FROM "RegistrationNumber" WHERE "registrationId"=rid LIMIT 101) x)>100 THEN RETURN false; END IF;
 SELECT * INTO r FROM "Registration" WHERE id=rid AND status='CANCELLED';
 IF NOT FOUND OR (r."stageId",r.source) IS DISTINCT FROM (w."stageId",w.source) OR w."registrationDigest" IS DISTINCT FROM usd_country_cancelled_registration_original_digest(rid) OR
 r."participantStageInspectionId" IS NOT NULL OR r."teamAffiliationCapturedAt" IS NOT NULL OR
 EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=rid) OR
 EXISTS(SELECT 1 FROM "RegistrationClassInspection" i JOIN "RegistrationClass" rc ON rc.id=i."registrationClassId" WHERE rc."registrationId"=rid) OR
 EXISTS(SELECT 1 FROM "CountryJudgeMeasurementCandidateV2" WHERE "registrationId"=rid) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "CountryJudgeMeasurementCandidateV2" m2 ON m2."registrationClassId"=rc.id WHERE rc."registrationId"=rid) OR
 EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementCandidate" WHERE "registrationId"=rid) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "RegionalJudgeMeasurementCandidate" m2 ON m2."registrationClassId"=rc.id WHERE rc."registrationId"=rid) OR
 EXISTS(SELECT 1 FROM "Result" x WHERE x."registrationId"=rid) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=rid)
 THEN RETURN false; END IF;
 -- A shared participant-level inspection may legitimately be created later
 -- for another still-active car. Only this cancelled registration's own
 -- graph and its immutable cancellation transaction are evidence here.
 IF NOT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode"
 WHERE st.id=w."stageId" AND s.id=w."seasonId" AND cs.kind='NATIONAL' AND cs.code=w."seriesCode" AND c.code=w."countryCode" AND c.code=st."hostCountryCode" AND c.code<>'RU' AND cs.code NOT IN ('RU','INT')) THEN RETURN false; END IF;
 SELECT * INTO o FROM "CountryPartnerStageRegistrationOperation" WHERE "operationId"=w."openOperationId" AND "stageId"=w."stageId" AND action='OPEN';
 IF NOT FOUND OR o."requestDigest"<>w."openRequestDigest" THEN RETURN false; END IF;
 IF (SELECT count(*) FROM (SELECT id FROM "EntryFeeParticipationCycle" WHERE "registrationId"=rid LIMIT 2) x)<>1 THEN RETURN false; END IF;
 SELECT * INTO cy FROM "EntryFeeParticipationCycle" WHERE id=w."cycleId";
 IF NOT FOUND OR (cy."registrationId",cy."stageId",cy."seasonId",cy."countryCode",cy."seriesCode",cy."carId",cy.source::text) IS DISTINCT FROM (rid,w."stageId",w."seasonId",w."countryCode",w."seriesCode",r."carId",w.source::text) THEN RETURN false; END IF;
 SELECT * INTO a FROM "EntryFeeAssessment" WHERE id=w."assessmentId";
 IF NOT FOUND OR a."cycleId"<>cy.id OR a.revision<>1 OR a.source<>'REGISTRATION' OR a."quoteDigest"<>w."quoteDigest" OR
 (SELECT count(*) FROM (SELECT id FROM "EntryFeeAssessment" WHERE "cycleId"=cy.id LIMIT 2) x)<>1 THEN RETURN false; END IF;
 SELECT * INTO state FROM "EntryFeeCycleState" WHERE "cycleId"=cy.id;
 IF NOT FOUND OR state."registrationId"<>rid OR state.status<>'CANCELLED' OR state."currentRevision"<>1 OR state."currentAssessmentId"<>a.id OR state."closedAt" IS NULL OR state."closeReason" IS NULL THEN RETURN false; END IF;
 SELECT count(*) INTO ledger_n FROM (SELECT id FROM "EntryFeeReceipt" WHERE "cycleId"=cy.id LIMIT 257) x;
 IF ledger_n>256 THEN RETURN false; END IF;
 FOR m IN SELECT * FROM "CountryNationalFeeMutation" WHERE "registrationId"=rid ORDER BY generation LIMIT 257 LOOP
  gen:=gen+1;
  IF gen>256 OR m.version<>1 OR m.generation<>gen OR (m."registrationId",m."stageId",m."seasonId",m."countryCode",m."seriesCode",m."cycleId",m."assessmentId",m."admissionReceiptDigest",m."currencyCode",m."currencyExponent") IS DISTINCT FROM (rid,w."stageId",w."seasonId",w."countryCode",w."seriesCode",cy.id,a.id,w."receiptDigest",cy."currencyCode",cy."currencyExponent") OR
    m."receiptDigest"<>usd_country_fee_operation_digest(m) OR m."legalEvidenceDigest"<>o."legalEvidenceDigest" OR
    (gen=1 AND (m."previousOperationId" IS NOT NULL OR m."previousReceiptDigest" IS NOT NULL)) OR
    (gen>1 AND (lastm.kind='CANCEL' OR (m."previousOperationId",m."previousReceiptDigest") IS DISTINCT FROM (lastm."operationId",lastm."receiptDigest"))) THEN RETURN false; END IF;
  IF m.kind='CANCEL' THEN
   IF m."beforeNetMinor"<>0 OR m."afterNetMinor"<>0 OR m."createdAt"<>state."closedAt" OR m."evidenceDigest"<>usd_country_fee_evidence_digest(NULL,state."closeReason") OR EXISTS(SELECT 1 FROM "EntryFeeReceipt" WHERE lower("operationId")=m."operationId"::text) THEN RETURN false; END IF;
  ELSE
   adjustments_n:=adjustments_n+1;
   SELECT * INTO fee FROM "EntryFeeReceipt" WHERE "operationId"=m."operationId"::text;
   IF NOT FOUND OR (fee.id,fee."cycleId",fee."assessmentId",fee."assessmentRevision",fee.kind::text,fee."amountMinor",fee.tender,fee."occurredAt",fee."originalCollectionId",fee."requestDigest") IS DISTINCT FROM (m."operationId"::text,cy.id,a.id,1,m.kind,m."amountMinor",m.tender,m."occurredAt",m."originalCollectionId",m."requestDigest"::text) OR fee."originalKind" IS DISTINCT FROM 'COLLECTION'::"EntryFeeReceiptKind" OR fee."evidenceRef" IS NULL OR usd_country_fee_evidence_digest(fee."evidenceRef",fee.reason)<>m."evidenceDigest" THEN RETURN false; END IF;
   SELECT * INTO original_fee FROM "EntryFeeReceipt" WHERE id=fee."originalCollectionId" AND "cycleId"=cy.id AND kind='COLLECTION';
   IF NOT FOUND OR (m.kind='REFUND' AND (fee.tender IS DISTINCT FROM original_fee.tender OR fee."occurredAt"<original_fee."occurredAt")) THEN RETURN false; END IF;
  END IF;
  lastm:=m;
 END LOOP;
 IF gen=0 OR lastm.kind<>'CANCEL' OR adjustments_n<>(SELECT count(*) FROM "EntryFeeReceipt" WHERE "cycleId"=cy.id AND kind<>'COLLECTION') THEN RETURN false; END IF;
 -- Each collection must have been fully, independently adjusted; unrelated
 -- or unversioned receipts cannot disappear into the arithmetic total.
 FOR fee IN SELECT * FROM "EntryFeeReceipt" WHERE "cycleId"=cy.id AND kind='COLLECTION' ORDER BY id LIMIT 256 LOOP
  IF fee."assessmentId"<>a.id OR fee."assessmentRevision"<>1 OR fee.id<>fee."operationId" OR fee."evidenceRef" IS DISTINCT FROM fee."operationId" OR fee."operationId"!~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' OR fee.tender IS NULL OR fee.tender NOT IN ('CASH','BANK_TRANSFER') OR fee."occurredAt" IS NULL OR fee."originalCollectionId" IS NOT NULL OR fee."originalKind" IS NOT NULL THEN RETURN false; END IF;
  SELECT COALESCE(sum("amountMinor"::numeric),0) INTO actual_adjusted FROM "EntryFeeReceipt" WHERE "cycleId"=cy.id AND "originalCollectionId"=fee.id AND kind<>'COLLECTION';
  IF actual_adjusted<>fee."amountMinor" THEN RETURN false; END IF;
 END LOOP;
 SELECT COALESCE(sum(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0) INTO net FROM "EntryFeeReceipt" WHERE "cycleId"=cy.id;
 RETURN net=0;
END $$;

-- Indexed terminal lookup bounds existence and stage evidence queries; no
-- uniqueness assertion or rewrite of unknown old records is applied.
CREATE INDEX "CountryNationalFeeMutation_cancelled_registration_idx" ON "CountryNationalFeeMutation"("registrationId") WHERE kind='CANCEL';
CREATE INDEX "CountryNationalFeeMutation_cancelled_stage_idx" ON "CountryNationalFeeMutation"("stageId","registrationId") WHERE kind='CANCEL';

-- Existing cancellations are not certified or rewritten at migration time.
-- Future cancellation commits must preserve their actual original graph and
-- full immutable accounting evidence. Partial or incoherent effects roll back.
CREATE FUNCTION usd_country_cancelled_admission_commit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='CANCEL' AND NOT usd_country_cancelled_admission_safe(NEW."registrationId") THEN
  RAISE EXCEPTION 'country cancellation historical proof incomplete' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "CountryNationalFeeMutation_cancelled_admission_complete" AFTER INSERT ON "CountryNationalFeeMutation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_cancelled_admission_commit();

-- After cancellation, the history cannot silently acquire or lose sport
-- artifacts. Lock actual witnessed Registration rows, not just a stage
-- advisory: a stale RR graph writer must fail if cancellation changed that
-- Registration row after its snapshot. NOWAIT prevents lock-order deadlocks.
CREATE FUNCTION usd_country_cancelled_graph_retention() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_row jsonb; new_row jsonb; item jsonb; ids text[]:=ARRAY[]::text[]; rid text; target text;
 marker text:=current_setting('usd.country_judge_assignment_v2_erase_user',true);
BEGIN
 IF TG_OP<>'INSERT' THEN old_row:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN new_row:=to_jsonb(NEW); END IF;
 FOREACH item IN ARRAY ARRAY[old_row,new_row] LOOP
  IF item IS NULL THEN CONTINUE; END IF;
  rid:=CASE WHEN TG_TABLE_NAME='Registration' THEN item->>'id' ELSE item->>'registrationId' END;
  IF rid IS NOT NULL THEN ids:=array_append(ids,rid); END IF;
  IF item->>'registrationClassId' IS NOT NULL THEN ids:=ids||ARRAY(SELECT "registrationId" FROM "RegistrationClass" WHERE id=item->>'registrationClassId'); END IF;
  IF item->>'numberId' IS NOT NULL THEN ids:=ids||ARRAY(SELECT "registrationId" FROM "RegistrationNumber" WHERE id=item->>'numberId'); END IF;
 END LOOP;
 -- Registration itself has already acquired its row lock through UPDATE/DELETE.
 -- Other graph edges explicitly acquire the row shared lock before checking
 -- status. Formerly active snapshots cannot miss the new terminal row.
 IF TG_TABLE_NAME<>'Registration' THEN
  PERFORM r.id FROM "Registration" r JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=r.id WHERE r.id=ANY(ids) ORDER BY r.id FOR SHARE OF r NOWAIT;
 END IF;
 FOR target IN SELECT r.id FROM "Registration" r JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=r.id WHERE r.id=ANY(ids) AND r.status='CANCELLED' LOOP
  IF TG_TABLE_NAME='Registration' AND TG_OP='UPDATE' AND marker IS NOT NULL AND marker<>'' AND old_row->>'consentCapturedByUserId'=marker AND new_row->'consentCapturedByUserId'='null'::jsonb AND old_row-'consentCapturedByUserId'=new_row-'consentCapturedByUserId' THEN
   CONTINUE; -- Existing actor erasure contract; digest excludes actor ref.
  END IF;
  RAISE EXCEPTION 'country cancelled registration history retained' USING ERRCODE='23514';
 END LOOP;
 -- The actual ACTIVE->CANCELLED transition remains owned by the earlier
 -- versioned cancellation guard; old status is still ACTIVE in this BEFORE
 -- trigger. No new lifecycle transition is authorized here.
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['Registration','RegistrationNumber','RegistrationClass','Inspection','RegistrationClassInspection','CountryJudgeMeasurementCandidateV2','RegionalJudgeMeasurementCandidate','Result'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION usd_country_cancelled_graph_retention()',t||'_country_cancelled_history',t);
 END LOOP;
END $$;
-- Existing official retention already protects TRUNCATE for these tables
-- after publication; cancelled history needs protection before publication as
-- well. Restrict destructive table reset when any witnessed cancellation
-- exists; ordinary rows and all normal RU operations remain unchanged.
CREATE FUNCTION usd_country_cancelled_graph_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- A destructive graph reset must not use a snapshot older than a newly
 -- committed cancellation, nor race a pending versioned operation.
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'country cancelled graph truncate requires read committed' USING ERRCODE='55P03';
 END IF;
 LOCK TABLE "CountryNationalFeeMutation" IN SHARE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM "CountryNationalFeeMutation" WHERE kind='CANCEL') THEN
  RAISE EXCEPTION 'country cancelled registration history retained' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['Registration','RegistrationNumber','RegistrationClass','Inspection','RegistrationClassInspection','CountryJudgeMeasurementCandidateV2','RegionalJudgeMeasurementCandidate','Result'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION usd_country_cancelled_graph_no_truncate()',t||'_country_cancelled_no_truncate',t);
 END LOOP;
END $$;
