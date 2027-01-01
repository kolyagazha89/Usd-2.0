-- New immutable accounting/lifecycle evidence for witnessed national admissions.
-- No activation, backfill, money movement, renumbering or rewrite of history.
CREATE TABLE "CountryNationalFeeMutation" (
 "operationId" uuid PRIMARY KEY,
 "registrationId" text NOT NULL REFERENCES "CountryNationalAdmissionWitness"("registrationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "stageId" text NOT NULL, "seasonId" text NOT NULL, "countryCode" varchar(2) NOT NULL, "seriesCode" varchar(32) NOT NULL,
 "cycleId" text NOT NULL, "assessmentId" text NOT NULL, "admissionReceiptDigest" char(64) NOT NULL,
 "version" int NOT NULL DEFAULT 1 CHECK(version=1), "generation" int NOT NULL CHECK(generation BETWEEN 1 AND 256),
 "previousOperationId" uuid, "previousReceiptDigest" char(64),
 kind varchar(24) NOT NULL CHECK(kind IN ('CORRECTION_REVERSAL','REFUND','CANCEL')),
 "originalCollectionId" text, "amountMinor" bigint, tender "EntryFeeTender", "occurredAt" timestamptz(3),
 "beforeNetMinor" bigint NOT NULL, "afterNetMinor" bigint NOT NULL,
 "currencyCode" varchar(3) NOT NULL, "currencyExponent" int NOT NULL,
 "grantOperationId" uuid NOT NULL, "grantReceiptDigest" char(64) NOT NULL,
 "legalEvidenceDigest" char(64) NOT NULL, "operationPolicyDigest" char(64) NOT NULL, "releaseSha" char(40) NOT NULL,
 "requestDigest" char(64) NOT NULL, "snapshotDigest" char(64) NOT NULL, "evidenceDigest" char(64) NOT NULL,
 "receiptDigest" char(64) NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("cycleId",generation),
 CHECK(("generation"=1 AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR ("generation">1 AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest"~'^[a-f0-9]{64}$')),
 CHECK("beforeNetMinor" BETWEEN 0 AND 9007199254740991 AND "afterNetMinor" BETWEEN 0 AND "beforeNetMinor"),
 CHECK((kind='CANCEL' AND "originalCollectionId" IS NULL AND "amountMinor" IS NULL AND tender IS NULL AND "occurredAt" IS NULL AND "beforeNetMinor"=0 AND "afterNetMinor"=0)
 OR (kind IN ('CORRECTION_REVERSAL','REFUND') AND "originalCollectionId" IS NOT NULL AND "amountMinor" IS NOT NULL AND "amountMinor" BETWEEN 1 AND "beforeNetMinor" AND "afterNetMinor"="beforeNetMinor"-"amountMinor" AND
   ((kind='CORRECTION_REVERSAL' AND tender IS NULL AND "occurredAt" IS NULL) OR (kind='REFUND' AND tender IS NOT NULL AND tender IN ('CASH','BANK_TRANSFER') AND "occurredAt" IS NOT NULL)))),
 CHECK("countryCode"~'^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode"~'^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CHECK("admissionReceiptDigest"~'^[a-f0-9]{64}$' AND "grantReceiptDigest"~'^[a-f0-9]{64}$' AND "legalEvidenceDigest"~'^[a-f0-9]{64}$' AND "operationPolicyDigest"~'^[a-f0-9]{64}$' AND "operationPolicyDigest"<>"legalEvidenceDigest" AND "requestDigest"~'^[a-f0-9]{64}$' AND "snapshotDigest"~'^[a-f0-9]{64}$' AND "evidenceDigest"~'^[a-f0-9]{64}$' AND "receiptDigest"~'^[a-f0-9]{64}$' AND "releaseSha"~'^[a-f0-9]{40}$')
);
CREATE INDEX "CountryNationalFeeMutation_registrationId_idx" ON "CountryNationalFeeMutation"("registrationId");
-- Preserve existing evidence exactly, including legacy casing. The index is
-- non-unique because historical IDs are immutable and may not be canonical.
CREATE INDEX "EntryFeeReceipt_operationId_lower_idx" ON "EntryFeeReceipt"(lower("operationId"));

CREATE FUNCTION usd_country_fee_operation_digest(w "CountryNationalFeeMutation") RETURNS text LANGUAGE sql IMMUTABLE SET timezone TO 'UTC' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('usd-national-fee-mutation',w.version,w."operationId",w."registrationId",w."stageId",w."seasonId",w."countryCode",w."seriesCode",w."cycleId",w."assessmentId",w."admissionReceiptDigest",w.generation,w."previousOperationId",w."previousReceiptDigest",w.kind,w."originalCollectionId",w."amountMinor",w.tender,w."occurredAt",w."beforeNetMinor",w."afterNetMinor",w."currencyCode",w."currencyExponent",w."grantOperationId",w."grantReceiptDigest",w."legalEvidenceDigest",w."operationPolicyDigest",w."releaseSha",w."requestDigest",w."snapshotDigest",w."evidenceDigest",w."createdAt")::text,'UTF8')),'hex')
$$;
CREATE FUNCTION usd_country_fee_evidence_digest(ref text,reason text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('usd-national-fee-evidence',1,ref,reason)::text,'UTF8')),'hex')
$$;

-- A corrective operation is deliberately limited to the pre-sport lifecycle.
-- Refuse shared or vehicle inspection, existing candidate/results and partial history.
CREATE FUNCTION usd_country_fee_has_sport_history(rid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM "Registration" r WHERE r.id=rid AND (r."participantStageInspectionId" IS NOT NULL OR r."teamAffiliationCapturedAt" IS NOT NULL OR EXISTS(SELECT 1 FROM "ParticipantStageInspection" i WHERE i."participantId"=r."participantId" AND i."stageId"=r."stageId")))
 OR EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=rid)
 OR EXISTS(SELECT 1 FROM "RegistrationClassInspection" i JOIN "RegistrationClass" c ON c.id=i."registrationClassId" WHERE c."registrationId"=rid)
 OR EXISTS(SELECT 1 FROM "CountryJudgeMeasurementCandidateV2" WHERE "registrationId"=rid)
 OR EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementCandidate" WHERE "registrationId"=rid)
 OR EXISTS(SELECT 1 FROM "Result" WHERE "registrationId"=rid)
 OR EXISTS(SELECT 1 FROM "RegistrationClass" c JOIN "Result" x ON x."registrationClassId"=c.id WHERE c."registrationId"=rid)
$$;

-- An unresolved signed/offline return cannot be reconciled by accounting.
CREATE FUNCTION usd_country_fee_venue_blocked(sid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" g WHERE g."stageId"=sid
   AND (g."acceptedAt" IS NULL OR g."lastJournalHash" IS NULL OR g."lastJournalHash" !~ '^[a-f0-9]{64}$')
   AND NOT (g."revokedAt" IS NOT NULL AND g."acceptedAt" IS NULL AND g."lastJournalHash" IS NULL AND g."venueFingerprint" IS NULL AND g."venuePublicKeyPem" IS NULL
   AND EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.action='VENUE_UNUSED_GRANT_CLOSED' AND a.entity='VenueSyncAuthorization' AND a."entityId"=g.id AND a.metadata->>'stageId'=g."stageId" AND a.metadata->'noLocalDataConfirmed'='true'::jsonb)))
 OR EXISTS(SELECT 1 FROM "VenueReturnReview" r JOIN "VenueSyncAuthorization" g ON g.id=r."authorizationId" WHERE (r."stageId"=sid OR g."stageId"=sid) AND r.status<>'APPLIED')
$$;

CREATE FUNCTION usd_country_fee_operation_insert() RETURNS trigger LANGUAGE plpgsql SET timezone TO 'UTC' AS $$
DECLARE w "CountryNationalAdmissionWitness"%ROWTYPE; st "Stage"%ROWTYPE; cy "EntryFeeParticipationCycle"%ROWTYPE; a "EntryFeeAssessment"%ROWTYPE; g "CountryPartnerAdminAuthority"%ROWTYPE; u "User"%ROWTYPE; r "Registration"%ROWTYPE; state "EntryFeeCycleState"%ROWTYPE; prior "CountryNationalFeeMutation"%ROWTYPE; orig "EntryFeeReceipt"%ROWTYPE; n numeric; adjusted numeric;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' OR NOT pg_try_advisory_xact_lock(hashtext('USD_ENTRY_FEE_RECEIPT_OPERATION'),hashtext(NEW."operationId"::text)) THEN RAISE EXCEPTION 'country fee operation requires fresh serialized request' USING ERRCODE='55P03'; END IF;
 IF EXISTS(SELECT 1 FROM "EntryFeeReceipt" WHERE lower("operationId")=NEW."operationId"::text) THEN RAISE EXCEPTION 'country fee operation already recorded' USING ERRCODE='23514'; END IF;
 SELECT * INTO w FROM "CountryNationalAdmissionWitness" WHERE "registrationId"=NEW."registrationId";
 IF NOT FOUND OR (NEW."stageId",NEW."seasonId",NEW."countryCode",NEW."seriesCode",NEW."cycleId",NEW."assessmentId",NEW."admissionReceiptDigest") IS DISTINCT FROM (w."stageId",w."seasonId",w."countryCode",w."seriesCode",w."cycleId",w."assessmentId",w."receiptDigest") THEN RAISE EXCEPTION 'country fee admission mismatch' USING ERRCODE='23514'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext(w."stageId")) THEN RAISE EXCEPTION 'country fee stage busy' USING ERRCODE='55P03'; END IF;
 SELECT * INTO st FROM "Stage" WHERE id=w."stageId" FOR UPDATE NOWAIT;
 IF NOT FOUND OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."resultsPublishedAt" IS NOT NULL OR usd_country_fee_venue_blocked(st.id) OR EXISTS(SELECT 1 FROM "AuditLog" WHERE action='STAGE_RESULTS_PUBLISHED' AND entity='Stage' AND "entityId"=st.id) OR EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId"=st.id) THEN RAISE EXCEPTION 'country fee terminal stage held' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM "Season" s JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE s.id=st."seasonId" AND s.id=w."seasonId" AND s.status='ACTIVE' AND s."isActive" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=w."seriesCode" AND c.code=w."countryCode" AND (c."currencyCode",c."currencyExponent")=(NEW."currencyCode",NEW."currencyExponent") FOR SHARE OF s,cs,c NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'country fee registry mismatch' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM "SiteSettings" s JOIN "CountryPartnerStageRegistrationOperation" o ON o."operationId"=w."openOperationId" WHERE s.id='default' AND s.legal->'legalApproved'='true'::jsonb AND o."legalEvidenceDigest"=NEW."legalEvidenceDigest" AND o."rulesSnapshot"->'blocks'=s.registration->'rulesDocument'->'published'->'blocks' AND st."rulesSnapshot"=o."rulesSnapshot" FOR SHARE OF s NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'country fee legal evidence changed' USING ERRCODE='23514'; END IF;
 SELECT * INTO g FROM "CountryPartnerAdminAuthority" WHERE "operationId"=NEW."grantOperationId";
 IF NOT FOUND OR g.kind<>'ACTIVE_COUNTRY_ADMIN' OR g."receiptDigest"<>NEW."grantReceiptDigest" OR (g."countryCode",g."seriesCode")<>(w."countryCode",w."seriesCode") THEN RAISE EXCEPTION 'country fee current grant required' USING ERRCODE='23514'; END IF;
 SELECT * INTO u FROM "User" WHERE id=g."userId" FOR SHARE NOWAIT;
 IF NOT FOUND OR u.role<>'PARTICIPANT' OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM g."calendarOperationId" OR
 EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=u.id AND n.generation>g.generation) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" later WHERE later."userId"=u.id AND later.generation>cal.generation)) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."receiptDigest"=cal."holdReceiptDigest" WHERE cal."operationId"=g."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR
 EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id)
 THEN RAISE EXCEPTION 'country fee current grant changed' USING ERRCODE='23514'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext(w."registrationId")) THEN RAISE EXCEPTION 'country fee registration busy' USING ERRCODE='55P03'; END IF;
 SELECT * INTO r FROM "Registration" WHERE id=w."registrationId" FOR UPDATE NOWAIT;
 IF NOT FOUND OR NOT usd_country_national_admission_safe(w) OR usd_country_fee_has_sport_history(r.id) THEN RAISE EXCEPTION 'country fee sport history or admission held' USING ERRCODE='23514'; END IF;
 SELECT * INTO state FROM "EntryFeeCycleState" WHERE "cycleId"=w."cycleId" FOR UPDATE NOWAIT;
 SELECT * INTO cy FROM "EntryFeeParticipationCycle" WHERE id=w."cycleId";
 SELECT * INTO a FROM "EntryFeeAssessment" WHERE id=w."assessmentId";
 IF state.status IS DISTINCT FROM 'ACTIVE' OR state."currentRevision" IS DISTINCT FROM 1 OR a.revision IS DISTINCT FROM 1 OR (cy."currencyCode",cy."currencyExponent") IS DISTINCT FROM (NEW."currencyCode",NEW."currencyExponent") THEN RAISE EXCEPTION 'country fee assessment changed' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM (SELECT e.id FROM "EntryFeeReceipt" e JOIN "EntryFeeParticipationCycle" c ON c.id=e."cycleId" WHERE c."registrationId"=r.id LIMIT 257) x)>(CASE WHEN NEW.kind='CANCEL' THEN 256 ELSE 255 END) THEN RAISE EXCEPTION 'country fee ledger too large' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM "EntryFeeReceipt" e WHERE e."cycleId"=w."cycleId" AND (e."assessmentId"<>w."assessmentId" OR e."assessmentRevision"<>1 OR (e.kind='COLLECTION' AND (e.tender NOT IN ('CASH','BANK_TRANSFER') OR e."evidenceRef" IS NULL)) OR (e.kind<>'COLLECTION' AND NOT EXISTS(SELECT 1 FROM "CountryNationalFeeMutation" m WHERE m."operationId"=CASE WHEN e."operationId"~'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN e."operationId"::uuid END AND m."cycleId"=w."cycleId" AND m.kind=e.kind::text AND m."receiptDigest"=usd_country_fee_operation_digest(m))))) THEN RAISE EXCEPTION 'country fee unversioned history held' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0) INTO n FROM "EntryFeeReceipt" WHERE "cycleId"=w."cycleId";
 IF n<0 OR n>9007199254740991 OR NEW."beforeNetMinor" IS DISTINCT FROM n THEN RAISE EXCEPTION 'country fee stale balance' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM "CountryNationalFeeMutation" WHERE "cycleId"=w."cycleId" ORDER BY generation DESC LIMIT 1;
 IF FOUND THEN
  IF prior.generation>=256 OR prior.kind='CANCEL' OR prior."receiptDigest"<>usd_country_fee_operation_digest(prior) THEN RAISE EXCEPTION 'country fee terminal/invalid mutation chain' USING ERRCODE='23514'; END IF;
  NEW.generation:=prior.generation+1; NEW."previousOperationId":=prior."operationId"; NEW."previousReceiptDigest":=prior."receiptDigest";
 ELSE NEW.generation:=1; NEW."previousOperationId":=NULL; NEW."previousReceiptDigest":=NULL; END IF;
 IF NEW.kind='CANCEL' THEN
  IF n<>0 THEN RAISE EXCEPTION 'country fee paid cancellation held' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT * INTO orig FROM "EntryFeeReceipt" WHERE id=NEW."originalCollectionId" AND "cycleId"=w."cycleId" AND kind='COLLECTION';
  IF NOT FOUND OR orig.tender NOT IN ('CASH','BANK_TRANSFER') OR orig."occurredAt" IS NULL THEN RAISE EXCEPTION 'country fee original receipt missing' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum("amountMinor"::numeric),0) INTO adjusted FROM "EntryFeeReceipt" WHERE "cycleId"=w."cycleId" AND "originalCollectionId"=orig.id;
  IF NEW."amountMinor" IS NULL OR NEW."amountMinor">orig."amountMinor"-adjusted OR NEW."amountMinor">n OR (NEW.kind='REFUND' AND (NEW.tender IS DISTINCT FROM orig.tender OR NEW."occurredAt"<orig."occurredAt" OR NEW."occurredAt">clock_timestamp()+interval '60 seconds')) THEN RAISE EXCEPTION 'country fee excess adjustment or wrong tender/time' USING ERRCODE='23514'; END IF;
 END IF;
 NEW."createdAt":=CURRENT_TIMESTAMP;
 NEW."receiptDigest":=usd_country_fee_operation_digest(NEW);
 RETURN NEW;
END $$;
CREATE TRIGGER "CountryNationalFeeMutation_append" BEFORE INSERT ON "CountryNationalFeeMutation" FOR EACH ROW EXECUTE FUNCTION usd_country_fee_operation_insert();

-- No unversioned adjustment may bypass the application. Also reserve globally
-- the operation UUID of a cancellation (which has no EntryFeeReceipt).
CREATE FUNCTION usd_country_fee_receipt_guard() RETURNS trigger LANGUAGE plpgsql SET timezone TO 'UTC' AS $$
DECLARE m "CountryNationalFeeMutation"%ROWTYPE; actor text; rid text; w "CountryNationalAdmissionWitness"%ROWTYPE; st "Stage"%ROWTYPE; a "EntryFeeAssessment"%ROWTYPE; g "CountryPartnerAdminAuthority"%ROWTYPE; n numeric;
BEGIN
 -- A stale snapshot after a completed cancellation could otherwise miss
 -- its separate UUID row. Existing live receipt writers use READ COMMITTED;
 -- non-UUID legacy evidence cannot collide with a cancellation UUID.
 IF NEW."operationId"~*'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN
  IF NEW."operationId"<>lower(NEW."operationId") THEN RAISE EXCEPTION 'entry fee UUID must be canonical' USING ERRCODE='23514'; END IF;
  IF current_setting('transaction_isolation')<>'read committed' OR NOT pg_try_advisory_xact_lock(hashtext('USD_ENTRY_FEE_RECEIPT_OPERATION'),hashtext(lower(NEW."operationId"))) THEN RAISE EXCEPTION 'entry fee UUID requires fresh serialized request' USING ERRCODE='55P03'; END IF;
  SELECT * INTO m FROM "CountryNationalFeeMutation" WHERE "operationId"=NEW."operationId"::uuid;
  IF EXISTS(SELECT 1 FROM "EntryFeeReceipt" WHERE lower("operationId")=NEW."operationId") THEN RAISE EXCEPTION 'entry fee UUID already recorded' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT "registrationId" INTO rid FROM "CountryNationalAdmissionWitness" WHERE "cycleId"=NEW."cycleId";
 IF m."operationId" IS NULL AND rid IS NULL THEN RETURN NEW; END IF;
 IF m."operationId" IS NULL AND NEW.kind='COLLECTION' THEN
  -- Witnessed collection has a different receipt contract from RU/legacy.
  -- Re-collection after a versioned adjustment is possible only for exact
  -- due amount, current active country actor and cash or transfer on site.
  SELECT * INTO w FROM "CountryNationalAdmissionWitness" WHERE "registrationId"=rid;
  IF current_setting('transaction_isolation')<>'read committed' OR NEW."operationId"!~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' OR NEW.id<>NEW."operationId" OR NEW."evidenceRef" IS DISTINCT FROM NEW."operationId" OR NEW.tender IS NULL OR NEW.tender NOT IN ('CASH','BANK_TRANSFER') OR NEW."assessmentId"<>w."assessmentId" OR NEW."assessmentRevision"<>1 OR NOT pg_try_advisory_xact_lock(hashtext(w."stageId")) THEN RAISE EXCEPTION 'country fee collection evidence or scope invalid' USING ERRCODE='23514'; END IF;
  SELECT * INTO st FROM "Stage" WHERE id=w."stageId" FOR UPDATE NOWAIT;
  IF NOT FOUND OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."resultsPublishedAt" IS NOT NULL OR usd_country_fee_venue_blocked(st.id) OR st."eventTimeZone" IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE st."eventTimeZone")::date<>st.date::date OR EXISTS(SELECT 1 FROM "AuditLog" WHERE action='STAGE_RESULTS_PUBLISHED' AND entity='Stage' AND "entityId"=st.id) THEN RAISE EXCEPTION 'country fee collection closed' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM "User" WHERE id=NEW."actorId" AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'country fee collection actor invalid' USING ERRCODE='23514'; END IF;
  SELECT * INTO g FROM "CountryPartnerAdminAuthority" WHERE "userId"=NEW."actorId" ORDER BY generation DESC LIMIT 1;
  IF NOT FOUND OR g.kind<>'ACTIVE_COUNTRY_ADMIN' OR (g."countryCode",g."seriesCode")<>(w."countryCode",w."seriesCode") OR
    NOT EXISTS(SELECT 1 FROM "User" u JOIN "RegionalStaffReadAuthority" cal ON cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id WHERE u.id=NEW."actorId" AND u."regionalReadAuthorityRevision"=cal."operationId" AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" later WHERE later."userId"=u.id AND later.generation>cal.generation)) OR
    NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=NEW."actorId" AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")) OR
    NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."receiptDigest"=cal."holdReceiptDigest" WHERE cal."operationId"=g."calendarOperationId" AND h."userId"=NEW."actorId" AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=h."userId" AND later.generation>h.generation)) OR
    EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=NEW."actorId") OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=NEW."actorId")
    THEN RAISE EXCEPTION 'country fee collection grant changed' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM "Registration" WHERE id=rid FOR UPDATE NOWAIT;
  PERFORM 1 FROM "EntryFeeCycleState" WHERE "cycleId"=w."cycleId" FOR UPDATE NOWAIT;
  IF NOT FOUND OR NOT usd_country_national_admission_safe(w) THEN RAISE EXCEPTION 'country fee collection admission changed' USING ERRCODE='23514'; END IF;
  SELECT * INTO a FROM "EntryFeeAssessment" WHERE id=w."assessmentId";
  IF NOT FOUND OR NEW."occurredAt" IS NULL OR NEW."occurredAt"<a."createdAt" OR NEW."occurredAt">clock_timestamp()+interval '60 seconds' OR (SELECT count(*) FROM (SELECT e.id FROM "EntryFeeReceipt" e JOIN "EntryFeeParticipationCycle" c ON c.id=e."cycleId" WHERE c."registrationId"=rid LIMIT 256) x)>=256 THEN RAISE EXCEPTION 'country fee collection time/ledger invalid' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0) INTO n FROM "EntryFeeReceipt" WHERE "cycleId"=w."cycleId";
  IF n<0 OR NEW."amountMinor" IS DISTINCT FROM a."totalMinor"::numeric-n THEN RAISE EXCEPTION 'country fee collection must equal exact outstanding amount' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF m."operationId" IS NULL OR NEW.kind='COLLECTION' OR m.kind='CANCEL' OR NOT EXISTS(SELECT 1 FROM "CountryNationalFeeMutation" x WHERE x."operationId"=m."operationId" AND xmin=pg_current_xact_id()::xid) THEN RAISE EXCEPTION 'country fee versioned mutation required' USING ERRCODE='23514'; END IF;
 SELECT "userId" INTO actor FROM "CountryPartnerAdminAuthority" WHERE "operationId"=m."grantOperationId";
 IF rid IS DISTINCT FROM m."registrationId" OR (NEW.id,NEW."requestDigest",NEW."cycleId",NEW."assessmentId",NEW."assessmentRevision",NEW.kind::text,NEW."amountMinor",NEW.tender,NEW."occurredAt",NEW."originalCollectionId",NEW."actorId") IS DISTINCT FROM (m."operationId"::text,m."requestDigest"::text,m."cycleId",m."assessmentId",1,m.kind,m."amountMinor",m.tender,m."occurredAt",m."originalCollectionId",actor) OR NEW."evidenceRef" IS NULL OR usd_country_fee_evidence_digest(NEW."evidenceRef",NEW.reason)<>m."evidenceDigest" THEN RAISE EXCEPTION 'country fee receipt differs from operation evidence' USING ERRCODE='23514'; END IF;
 IF NEW.kind='REFUND' AND EXISTS(SELECT 1 FROM "EntryFeeReceipt" rr JOIN "EntryFeeParticipationCycle" cc ON cc.id=rr."cycleId" WHERE cc."registrationId"=rid AND rr.kind='REFUND' AND rr.tender=NEW.tender AND lower(normalize(rr."evidenceRef",NFKC))=lower(normalize(NEW."evidenceRef",NFKC))) THEN RAISE EXCEPTION 'country fee duplicate refund evidence' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "EntryFeeReceipt_country_fee_mutation_required" BEFORE INSERT ON "EntryFeeReceipt" FOR EACH ROW EXECUTE FUNCTION usd_country_fee_receipt_guard();

CREATE FUNCTION usd_country_fee_cancel_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid text; m "CountryNationalFeeMutation"%ROWTYPE; actor text;
BEGIN
 IF TG_TABLE_NAME='Registration' THEN
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  rid:=OLD.id;
 ELSE
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  rid:=OLD."registrationId";
 END IF;
 IF NOT EXISTS(SELECT 1 FROM "CountryNationalAdmissionWitness" WHERE "registrationId"=rid) THEN RETURN NEW; END IF;
 SELECT * INTO m FROM "CountryNationalFeeMutation" WHERE "registrationId"=rid AND kind='CANCEL' AND xmin=pg_current_xact_id()::xid;
 IF NOT FOUND OR OLD.status<>'ACTIVE' OR NEW.status<>'CANCELLED' THEN RAISE EXCEPTION 'country fee versioned cancellation required' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='Registration' THEN
  IF to_jsonb(OLD)-'status' IS DISTINCT FROM to_jsonb(NEW)-'status' THEN RAISE EXCEPTION 'country fee cancellation must retain registration snapshot' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT "userId" INTO actor FROM "CountryPartnerAdminAuthority" WHERE "operationId"=m."grantOperationId";
  IF (NEW."cycleId",NEW."currentAssessmentId",NEW."currentRevision",NEW."closedAt",NEW."closedByActorId") IS DISTINCT FROM (m."cycleId",m."assessmentId",1,m."createdAt",actor) OR usd_country_fee_evidence_digest(NULL,NEW."closeReason")<>m."evidenceDigest" THEN RAISE EXCEPTION 'country fee cancellation state differs from operation' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "Registration_country_fee_cancel_required" BEFORE UPDATE OF status ON "Registration" FOR EACH ROW EXECUTE FUNCTION usd_country_fee_cancel_guard();
CREATE TRIGGER "EntryFeeState_country_fee_cancel_required" BEFORE UPDATE OF status ON "EntryFeeCycleState" FOR EACH ROW EXECUTE FUNCTION usd_country_fee_cancel_guard();

CREATE FUNCTION usd_country_fee_operation_completed() RETURNS trigger LANGUAGE plpgsql SET timezone TO 'UTC' AS $$
DECLARE n numeric;
BEGIN
 IF NEW.kind='CANCEL' THEN
  IF NOT EXISTS(SELECT 1 FROM "Registration" r JOIN "EntryFeeCycleState" s ON s."registrationId"=r.id WHERE r.id=NEW."registrationId" AND r.status='CANCELLED' AND s."cycleId"=NEW."cycleId" AND s.status='CANCELLED' AND s."currentAssessmentId"=NEW."assessmentId" AND s."currentRevision"=1 AND s."closedAt"=NEW."createdAt" AND usd_country_fee_evidence_digest(NULL,s."closeReason")=NEW."evidenceDigest") THEN RAISE EXCEPTION 'country fee cancellation incomplete' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM "EntryFeeReceipt" WHERE "operationId"=NEW."operationId"::text AND "cycleId"=NEW."cycleId" AND kind::text=NEW.kind AND "amountMinor"=NEW."amountMinor" AND xmin=pg_current_xact_id()::xid) THEN RAISE EXCEPTION 'country fee adjustment incomplete' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT COALESCE(sum(CASE WHEN kind='COLLECTION' THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END),0) INTO n FROM "EntryFeeReceipt" WHERE "cycleId"=NEW."cycleId";
 IF n<>NEW."afterNetMinor" THEN RAISE EXCEPTION 'country fee mutation balance not committed' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "CountryNationalFeeMutation_completed" AFTER INSERT ON "CountryNationalFeeMutation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_fee_operation_completed();
CREATE TRIGGER "CountryNationalFeeMutation_immutable" BEFORE UPDATE OR DELETE ON "CountryNationalFeeMutation" FOR EACH ROW EXECUTE FUNCTION usd_country_national_admission_immutable();
CREATE TRIGGER "CountryNationalFeeMutation_no_truncate" BEFORE TRUNCATE ON "CountryNationalFeeMutation" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_national_admission_immutable();
