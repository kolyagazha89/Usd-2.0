-- New admissions only. Existing financial evidence and registrations are not
-- backfilled, rewritten or certified; absence of a witness remains HOLD.
-- No additional personal/actor identifier or FK to erasable staff grants.
CREATE TABLE "CountryNationalAdmissionWitness" (
 "registrationId" text PRIMARY KEY REFERENCES "Registration"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "stageId" text NOT NULL REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "seasonId" text NOT NULL, "countryCode" varchar(2) NOT NULL, "seriesCode" varchar(32) NOT NULL,
 "openOperationId" uuid NOT NULL REFERENCES "CountryPartnerStageRegistrationOperation"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "openRequestDigest" char(64) NOT NULL,
 "cycleId" text NOT NULL UNIQUE REFERENCES "EntryFeeParticipationCycle"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "assessmentId" text NOT NULL UNIQUE REFERENCES "EntryFeeAssessment"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "quoteDigest" char(64) NOT NULL,
 source "RegistrationSource" NOT NULL CHECK(source IN ('ON_SITE','PRE_REGISTRATION')),
 "grantOperationId" uuid, "grantReceiptDigest" char(64),
 "requestDigest" char(64) NOT NULL, "registrationDigest" char(64) NOT NULL,
 "receiptDigest" char(64) NOT NULL,
 "releaseSha" char(40) NOT NULL,
 CHECK("countryCode"~'^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode"~'^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CHECK("openRequestDigest"~'^[a-f0-9]{64}$' AND "quoteDigest"~'^[a-f0-9]{64}$' AND "requestDigest"~'^[a-f0-9]{64}$' AND "registrationDigest"~'^[a-f0-9]{64}$' AND "receiptDigest"~'^[a-f0-9]{64}$' AND "releaseSha"~'^[a-f0-9]{40}$'),
 CHECK((source='PRE_REGISTRATION' AND "grantOperationId" IS NULL AND "grantReceiptDigest" IS NULL) OR (source='ON_SITE' AND "grantOperationId" IS NOT NULL AND "grantReceiptDigest" IS NOT NULL AND "grantReceiptDigest"~'^[a-f0-9]{64}$'))
);
CREATE INDEX "CountryNationalAdmissionWitness_stageId_idx" ON "CountryNationalAdmissionWitness"("stageId");

-- Canonical identity/configuration/consent + exact class-number graph. No
-- plain participant or actor identifier added. Inspection/team fields are
-- intentionally excluded: legitimate inspection evolves independently.
CREATE FUNCTION usd_country_national_admission_registration_digest(registration_id text) RETURNS text LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('usd-national-admission-registration',1,
  r.id,r."stageId",r."participantId",r."carId",r."configurationVersionId",r."configurationSnapshot",r."participantNumber",r.source,r.status,
  r."registeredAt",r."rulesAcceptedAt",r."rulesVersion",r."privacyConsentAt",r."privacyConsentVersion",r."termsAcceptedAt",r."termsVersion",r."protocolConsentAt",r."protocolConsentVersion",
  (SELECT COALESCE(jsonb_agg(jsonb_build_array(rc.id,rc."classId",rc."numberId",n.number,n."isPrimary",n."stageId",n."registrationId") ORDER BY rc.id),'[]'::jsonb) FROM "RegistrationClass" rc LEFT JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE rc."registrationId"=r.id),
  (SELECT COALESCE(jsonb_agg(jsonb_build_array(n.id,n.number,n."isPrimary",n."stageId") ORDER BY n.id),'[]'::jsonb) FROM "RegistrationNumber" n WHERE n."registrationId"=r.id)
 )::text,'UTF8')),'hex') FROM "Registration" r WHERE r.id=registration_id
$$;
CREATE FUNCTION usd_country_national_admission_receipt_digest(w "CountryNationalAdmissionWitness") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('usd-national-admission-witness',1,w."registrationId",w."stageId",w."seasonId",w."countryCode",w."seriesCode",w."openOperationId",w."openRequestDigest",w."cycleId",w."assessmentId",w."quoteDigest",w.source,w."grantOperationId",w."grantReceiptDigest",w."requestDigest",w."registrationDigest",w."releaseSha")::text,'UTF8')),'hex')
$$;

-- This durable check deliberately needs no current actor/grant or AuditLog;
-- it remains valid after staff erasure/revocation. It never certifies payment
-- or results. Those require their own current authorities and evidence.
CREATE FUNCTION usd_country_national_admission_safe(w "CountryNationalAdmissionWitness") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(EXISTS(
 SELECT 1 FROM "Registration" r
 JOIN "Car" car ON car.id=r."carId" AND car."participantId"=r."participantId"
 JOIN "CarConfigurationVersion" cv ON cv.id=r."configurationVersionId" JOIN "CarConfiguration" cfg ON cfg.id=cv."configurationId" AND cfg."carId"=car.id
 JOIN "Stage" st ON st.id=r."stageId"
 JOIN "Season" s ON s.id=st."seasonId"
 JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" AND cs.kind='NATIONAL'
 JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode"
 JOIN "CountryPartnerStageRegistrationOperation" o ON o."operationId"=w."openOperationId" AND o."stageId"=st.id AND o.action='OPEN'
 JOIN "EntryFeeParticipationCycle" cy ON cy.id=w."cycleId" AND cy."registrationId"=r.id AND cy."stageId"=st.id AND cy."seasonId"=s.id AND cy."countryCode"=c.code AND cy."seriesCode"=cs.code AND cy."carId"=r."carId" AND cy.source::text=r.source::text
 JOIN "EntryFeeCycleState" state ON state."cycleId"=cy.id AND state."registrationId"=r.id AND state.status='ACTIVE' AND state."currentRevision"=1
 JOIN "EntryFeeAssessment" a ON a.id=w."assessmentId" AND a.id=state."currentAssessmentId" AND a."cycleId"=cy.id AND a.source='REGISTRATION' AND a.revision=1
 WHERE r.id=w."registrationId" AND r.status='ACTIVE' AND NOT st."isDeleted"
   AND (st.id,s.id,c.code,cs.code,r.source)=(w."stageId",w."seasonId",w."countryCode",w."seriesCode",w.source)
   AND o."requestDigest"=w."openRequestDigest" AND a."quoteDigest"=w."quoteDigest"
   AND (SELECT array_agg(rc."classId" ORDER BY rc."classId") FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id)=(SELECT array_agg(k ORDER BY k) FROM unnest(a."classIds") k)
   AND r."participantNumber">0
   AND (SELECT count(*) FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."isPrimary")=1
   AND EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND n."stageId"=st.id AND n."isPrimary" AND n.number=r."participantNumber")
   AND EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id)
   AND NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc LEFT JOIN "RegistrationNumber" n ON n.id=rc."numberId"
     WHERE rc."registrationId"=r.id AND (n.id IS NULL OR n."registrationId"<>r.id OR n."stageId"<>st.id OR n.number<=0 OR
      NOT EXISTS(SELECT 1 FROM "StageClass" sc WHERE sc."stageId"=st.id AND sc."classId"=rc."classId" AND sc."isActive")))
   AND NOT EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND (n."stageId"<>st.id OR n.number<=0 OR
     NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."numberId"=n.id AND rc."registrationId"=r.id) OR
     EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."numberId"=n.id AND rc."registrationId"<>r.id)))
   AND (SELECT count(*) FROM "RegistrationClass" rc JOIN "RegistrationNumber" n ON n.id=rc."numberId" WHERE rc."registrationId"=r.id AND n."isPrimary") BETWEEN 1 AND 5
   AND NOT EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id AND NOT n."isPrimary" AND
       (SELECT count(*) FROM "RegistrationClass" rc WHERE rc."numberId"=n.id AND rc."registrationId"=r.id)<>1)
   AND w."registrationDigest"=usd_country_national_admission_registration_digest(r.id)
   AND w."receiptDigest"=usd_country_national_admission_receipt_digest(w)
 ),false)
$$;

CREATE FUNCTION usd_country_national_admission_insert() RETURNS trigger LANGUAGE plpgsql SET timezone TO 'UTC' AS $$
DECLARE r "Registration"%ROWTYPE; st "Stage"%ROWTYPE; o "CountryPartnerStageRegistrationOperation"%ROWTYPE;
 cy "EntryFeeParticipationCycle"%ROWTYPE; a "EntryFeeAssessment"%ROWTYPE; u "User"%ROWTYPE; g "CountryPartnerAdminAuthority"%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW."stageId"));
 SELECT * INTO r FROM "Registration" WHERE id=NEW."registrationId" AND xmin=pg_current_xact_id()::xid FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'country admission witness requires newly inserted registration' USING ERRCODE='23514'; END IF;
 SELECT * INTO st FROM "Stage" WHERE id=r."stageId" FOR UPDATE;
 SELECT * INTO o FROM "CountryPartnerStageRegistrationOperation" WHERE "operationId"=NEW."openOperationId" AND "stageId"=st.id AND action='OPEN';
 IF NOT FOUND OR NOT st."registrationOpen" OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."resultsPublishedAt" IS NOT NULL OR st."updatedAt"<>o.revision OR st."rulesSnapshot" IS DISTINCT FROM o."rulesSnapshot" OR st."registrationStartsAt" IS DISTINCT FROM o."registrationStartsAt" OR st."registrationEndsAt" IS DISTINCT FROM o."registrationEndsAt" OR usd_country_stage_registration_catalog(st.id)<>o.classes OR EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=st.id AND action='CLOSE') OR
  (SELECT count(*) FROM "StageClass" WHERE "stageId"=st.id)<>jsonb_array_length(o.classes) OR
  NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=st."seasonId" AND se.status='ACTIVE' AND se."isActive" AND cs.code=NEW."seriesCode" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c.code=NEW."countryCode" AND c.code=st."hostCountryCode" AND c."isEnabled")
 THEN RAISE EXCEPTION 'country admission witness requires exact open stage' USING ERRCODE='23514'; END IF;
 SELECT * INTO cy FROM "EntryFeeParticipationCycle" WHERE id=NEW."cycleId" AND xmin=pg_current_xact_id()::xid;
 IF NOT FOUND THEN RAISE EXCEPTION 'country admission witness requires new fee cycle' USING ERRCODE='23514'; END IF;
 SELECT * INTO a FROM "EntryFeeAssessment" WHERE id=NEW."assessmentId" AND xmin=pg_current_xact_id()::xid;
 IF NOT FOUND THEN RAISE EXCEPTION 'country admission witness requires new assessment' USING ERRCODE='23514'; END IF;
 SELECT * INTO u FROM "User" WHERE id=a."createdByActorId" FOR SHARE;
 IF NOT FOUND OR u.role<>'PARTICIPANT' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR r."consentCapturedByUserId" IS DISTINCT FROM u.id OR r."rulesAcceptedAt" IS NULL OR r."rulesVersion" IS DISTINCT FROM (o."rulesSnapshot"->>'revisionId') THEN RAISE EXCEPTION 'country admission witness lacks authorized actor' USING ERRCODE='23514'; END IF;
 IF NEW.source='PRE_REGISTRATION' THEN
  IF u."participantId" IS DISTINCT FROM r."participantId" OR CURRENT_TIMESTAMP NOT BETWEEN st."registrationStartsAt" AND st."registrationEndsAt" THEN RAISE EXCEPTION 'invalid self admission witness' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT * INTO g FROM "CountryPartnerAdminAuthority" WHERE "userId"=u.id ORDER BY generation DESC LIMIT 1;
  IF NOT FOUND OR u."sportAuthorityMode"<>'SCOPED' OR g.kind<>'ACTIVE_COUNTRY_ADMIN' OR g."operationId" IS DISTINCT FROM NEW."grantOperationId" OR g."receiptDigest" IS DISTINCT FROM NEW."grantReceiptDigest" OR (g."countryCode",g."seriesCode") IS DISTINCT FROM (NEW."countryCode",NEW."seriesCode") OR u."regionalReadAuthorityRevision" IS DISTINCT FROM g."calendarOperationId" OR
   NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" later WHERE later."userId"=u.id AND later.generation>cal.generation)) OR
   NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")) OR
   NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."receiptDigest"=cal."holdReceiptDigest" WHERE cal."operationId"=g."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR
   EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) OR st."eventTimeZone" IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE st."eventTimeZone")::date<>st.date::date
  THEN RAISE EXCEPTION 'invalid partner admission witness' USING ERRCODE='23514'; END IF;
 END IF;
 -- Lock actual participant before the current owner/sanction checks. A raw
 -- sanction FK insert cannot race the new witness past this lock.
 PERFORM 1 FROM "Participant" WHERE id=r."participantId" FOR UPDATE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'country admission participant missing' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM "User" WHERE "participantId"=r."participantId" FOR SHARE NOWAIT;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" WHERE "sourceId"=r."participantId") OR
   EXISTS(SELECT 1 FROM "Disqualification" d WHERE d."participantId"=r."participantId" AND d.status='ACTIVE' AND (d.scope='FORMAT' OR (d.scope='SEASON' AND d."seasonId"=st."seasonId") OR (d.scope='STAGE' AND d."stageId"=st.id)))
 THEN RAISE EXCEPTION 'country admission witness participant blocked' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "Car" car JOIN "CarConfiguration" cfg ON cfg."carId"=car.id JOIN "CarConfigurationVersion" cv ON cv."configurationId"=cfg.id WHERE car.id=r."carId" AND car."participantId"=r."participantId" AND car."isActive" AND cfg."isActive" AND cv.id=r."configurationVersionId" AND cv."additionalDescription" IS DISTINCT FROM 'USD_ON_SITE_DRAFT_PENDING') OR
   EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Class" c ON c.id=rc."classId" JOIN "Direction" d ON d.id=c."directionId" WHERE rc."registrationId"=r.id AND (NOT c."isActive" OR NOT d."isActive"))
 OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "StageClass" sc ON sc."stageId"=st.id AND sc."classId"=rc."classId" WHERE rc."registrationId"=r.id AND sc."participantLimit" IS NOT NULL AND (sc."participantLimit"<1 OR (SELECT count(*) FROM "RegistrationClass" x JOIN "Registration" rr ON rr.id=x."registrationId" WHERE rr."stageId"=st.id AND rr.status='ACTIVE' AND x."classId"=sc."classId")>sc."participantLimit"))
 THEN RAISE EXCEPTION 'country admission witness invalid active car/config/class' USING ERRCODE='23514'; END IF;
 -- Current user consent exactly matches recorded evidence (not caller claims).
 IF NOT EXISTS(SELECT 1 FROM "User" owner JOIN "Participant" p ON p.id=owner."participantId" WHERE p.id=r."participantId" AND owner."isActive" AND owner."emailVerifiedAt" IS NOT NULL AND owner."protocolConsentRevokedAt" IS NULL AND p."birthDate"<=CURRENT_DATE-interval '18 years' AND (owner."privacyConsentAt",owner."privacyConsentVersion",owner."termsAcceptedAt",owner."termsVersion",owner."protocolConsentAt",owner."protocolConsentVersion") IS NOT DISTINCT FROM (r."privacyConsentAt",r."privacyConsentVersion",r."termsAcceptedAt",r."termsVersion",r."protocolConsentAt",r."protocolConsentVersion") AND owner."privacyConsentAt" IS NOT NULL AND owner."termsAcceptedAt" IS NOT NULL AND owner."protocolConsentAt" IS NOT NULL) THEN RAISE EXCEPTION 'country admission witness lacks current consent' USING ERRCODE='23514'; END IF;
 NEW."registrationDigest":=usd_country_national_admission_registration_digest(r.id);
 NEW."receiptDigest":=usd_country_national_admission_receipt_digest(NEW);
 IF NOT usd_country_national_admission_safe(NEW) THEN RAISE EXCEPTION 'country admission witness scope or class mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "CountryNationalAdmissionWitness_append" BEFORE INSERT ON "CountryNationalAdmissionWitness" FOR EACH ROW EXECUTE FUNCTION usd_country_national_admission_insert();
CREATE FUNCTION usd_country_national_admission_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'country admission witness immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER "CountryNationalAdmissionWitness_immutable" BEFORE UPDATE OR DELETE ON "CountryNationalAdmissionWitness" FOR EACH ROW EXECUTE FUNCTION usd_country_national_admission_immutable();
CREATE TRIGGER "CountryNationalAdmissionWitness_no_truncate" BEFORE TRUNCATE ON "CountryNationalAdmissionWitness" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_national_admission_immutable();

-- Do not impose a new requirement on previously admitted historical rows.
-- Future operational-national inserts must commit with their own witness.
CREATE FUNCTION usd_country_national_registration_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=NEW."stageId") AND NOT EXISTS(SELECT 1 FROM "CountryNationalAdmissionWitness" w WHERE w."registrationId"=NEW.id AND usd_country_national_admission_safe(w))
 THEN RAISE EXCEPTION 'national registration missing immutable admission witness' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER "Registration_country_admission_witness" AFTER INSERT ON "Registration" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_national_registration_completed();
