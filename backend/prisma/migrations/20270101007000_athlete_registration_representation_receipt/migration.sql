-- Dormant, explicit future self-registration representation capture. No
-- legacy backfill, route, policy approval or new effective authority. The
-- application must independently authenticate the owner and pinned capture
-- policy before setting a transaction-local intent. SQL proves actual event
-- snapshot/admission binding; it does not authorize or verify legal policy.
CREATE TABLE "AthleteRegistrationRepresentationPending" (
 "registrationId" text PRIMARY KEY REFERENCES "Registration"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "transactionId" text NOT NULL CHECK ("transactionId" ~ '^[0-9]{1,20}$'),
 "stageId" text NOT NULL, "seasonId" text NOT NULL, "seasonYear" integer NOT NULL CHECK ("seasonYear" BETWEEN 2000 AND 3000), "seriesCode" varchar(32) NOT NULL, "hostCountryCode" varchar(2) NOT NULL,
 "participantDigest" char(64) NOT NULL, "representedCountryCode" varchar(2) NOT NULL,
 "declarationRevision" uuid NOT NULL, "declaredAt" timestamptz(3) NOT NULL, "registeredAt" timestamptz(3) NOT NULL, "capturedAt" timestamptz(3) NOT NULL,
 "capturePolicyDigest" char(64) NOT NULL, "retentionPolicyDigest" char(64) NOT NULL, "captureConsentVersion" varchar(160) NOT NULL, "privacyConsentVersion" varchar(160) NOT NULL, "releaseSha" char(40) NOT NULL,
 CHECK ("stageId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "seasonId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "hostCountryCode" ~ '^[A-Z]{2}$' AND "hostCountryCode"<>'RU'),
 CHECK ("representedCountryCode" ~ '^[A-Z]{2}$' AND "participantDigest" ~ '^[a-f0-9]{64}$' AND "capturePolicyDigest" ~ '^[a-f0-9]{64}$' AND "retentionPolicyDigest" ~ '^[a-f0-9]{64}$' AND "releaseSha" ~ '^[a-f0-9]{40}$'),
 CHECK ("declarationRevision"::text ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND isfinite("declaredAt") AND isfinite("registeredAt") AND isfinite("capturedAt") AND "declaredAt"<="registeredAt" AND "registeredAt"<="capturedAt"),
 CHECK ("captureConsentVersion" ~ '^[A-Za-z0-9_.@:-]{1,160}$' AND "privacyConsentVersion" ~ '^[A-Za-z0-9_.@:-]{1,160}$')
);
CREATE TABLE "AthleteRegistrationRepresentationReceipt" (
 "registrationId" text PRIMARY KEY REFERENCES "CountryNationalAdmissionWitness"("registrationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 version integer NOT NULL CHECK (version=1),
 "stageId" text NOT NULL, "seasonId" text NOT NULL, "seasonYear" integer NOT NULL CHECK ("seasonYear" BETWEEN 2000 AND 3000), "seriesCode" varchar(32) NOT NULL, "hostCountryCode" varchar(2) NOT NULL,
 "participantDigest" char(64) NOT NULL, "representedCountryCode" varchar(2) NOT NULL,
 "declarationRevision" uuid NOT NULL, "declaredAt" timestamptz(3) NOT NULL, "registeredAt" timestamptz(3) NOT NULL, "capturedAt" timestamptz(3) NOT NULL,
 "capturePolicyDigest" char(64) NOT NULL, "retentionPolicyDigest" char(64) NOT NULL, "captureConsentVersion" varchar(160) NOT NULL, "privacyConsentVersion" varchar(160) NOT NULL, "releaseSha" char(40) NOT NULL,
 "admissionReceiptDigest" char(64) NOT NULL, "receiptDigest" char(64) NOT NULL,
 CHECK ("stageId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "seasonId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "hostCountryCode" ~ '^[A-Z]{2}$' AND "hostCountryCode"<>'RU'),
 CHECK ("representedCountryCode" ~ '^[A-Z]{2}$' AND "participantDigest" ~ '^[a-f0-9]{64}$' AND "capturePolicyDigest" ~ '^[a-f0-9]{64}$' AND "retentionPolicyDigest" ~ '^[a-f0-9]{64}$' AND "releaseSha" ~ '^[a-f0-9]{40}$' AND "admissionReceiptDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$'),
 CHECK ("declarationRevision"::text ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND isfinite("declaredAt") AND isfinite("registeredAt") AND isfinite("capturedAt") AND "declaredAt"<="registeredAt" AND "registeredAt"<="capturedAt"),
 CHECK ("captureConsentVersion" ~ '^[A-Za-z0-9_.@:-]{1,160}$' AND "privacyConsentVersion" ~ '^[A-Za-z0-9_.@:-]{1,160}$')
);
CREATE INDEX "AthleteRegistrationRepresentationReceipt_stageId_idx" ON "AthleteRegistrationRepresentationReceipt"("stageId","registrationId");

CREATE FUNCTION usd_rep_capture_participant_digest(rid text,pid text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('USD_REP_CAPTURE_PARTICIPANT',1,rid,pid)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION usd_rep_capture_receipt_digest(r "AthleteRegistrationRepresentationReceipt") RETURNS text LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array('USD_ATHLETE_REGISTRATION_REPRESENTATION_RECEIPT',r.version,r."registrationId",r."stageId",r."seasonId",r."seasonYear",r."seriesCode",r."hostCountryCode",r."participantDigest",r."representedCountryCode",r."declarationRevision"::text,r."declaredAt",r."registeredAt",r."capturedAt",r."capturePolicyDigest",r."retentionPolicyDigest",r."captureConsentVersion",r."privacyConsentVersion",r."releaseSha",r."admissionReceiptDigest")::text,'UTF8')),'hex')
$$;
CREATE FUNCTION usd_rep_capture_receipt_safe(r "AthleteRegistrationRepresentationReceipt") RETURNS boolean LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 SELECT COALESCE(EXISTS(
 SELECT 1 FROM "CountryNationalAdmissionWitness" w JOIN "Registration" reg ON reg.id=w."registrationId"
 JOIN "Stage" st ON st.id=reg."stageId" JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode"
 WHERE w."registrationId"=r."registrationId" AND w."receiptDigest"=r."admissionReceiptDigest" AND w."receiptDigest"=usd_country_national_admission_receipt_digest(w)
 AND (w."stageId",w."seasonId",w."seriesCode",w."countryCode",w."releaseSha",w.source)=(r."stageId",r."seasonId",r."seriesCode",r."hostCountryCode",r."releaseSha",'PRE_REGISTRATION'::"RegistrationSource")
 AND (st.id,s.id,s.year,cs.code,cs."countryCode",st."hostCountryCode",cs.kind)=(r."stageId",r."seasonId",r."seasonYear",r."seriesCode",r."hostCountryCode",r."hostCountryCode",'NATIONAL'::"CompetitionSeriesKind")
 AND reg.source='PRE_REGISTRATION' AND reg."registeredAt"=r."registeredAt" AND reg."privacyConsentVersion"=r."privacyConsentVersion"
 AND usd_rep_capture_participant_digest(reg.id,reg."participantId")=r."participantDigest"
 AND r."receiptDigest"=usd_rep_capture_receipt_digest(r)),false)
$$;

-- A pending row can only arise from the actual Registration INSERT trigger
-- for this outer transaction. Neither old row UPDATE/xmin nor a caller's
-- timestamp can manufacture a future receipt. Deferred completion below
-- ensures that a pending row cannot commit without native admission.
CREATE FUNCTION usd_rep_capture_pending_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND pg_trigger_depth()=2 AND NEW."transactionId"=pg_current_xact_id()::text THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND pg_trigger_depth()=2 AND OLD."transactionId"=pg_current_xact_id()::text AND EXISTS(SELECT 1 FROM "AthleteRegistrationRepresentationReceipt" q WHERE q."registrationId"=OLD."registrationId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'representation capture pending state is internal only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER "AthleteRepPending_guard" BEFORE INSERT OR UPDATE OR DELETE ON "AthleteRegistrationRepresentationPending" FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_pending_guard();
CREATE TRIGGER "AthleteRepPending_no_truncate" BEFORE TRUNCATE ON "AthleteRegistrationRepresentationPending" FOR EACH STATEMENT EXECUTE FUNCTION usd_rep_capture_pending_guard();
CREATE FUNCTION usd_rep_capture_pending_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "AthleteRegistrationRepresentationPending" p WHERE p."registrationId"=NEW."registrationId") OR NOT EXISTS(SELECT 1 FROM "AthleteRegistrationRepresentationReceipt" q WHERE q."registrationId"=NEW."registrationId" AND usd_rep_capture_receipt_safe(q)) THEN
  RAISE EXCEPTION 'representation capture must complete with new admission' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "AthleteRepPending_completed" AFTER INSERT ON "AthleteRegistrationRepresentationPending" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_pending_completed();

CREATE FUNCTION usd_rep_capture_registration_insert() RETURNS trigger LANGUAGE plpgsql SET timezone TO 'UTC' AS $$
DECLARE raw text:=current_setting('usd.athlete_rep_capture_intent',true); i jsonb; d "AthleteCountryRepresentation"%ROWTYPE; st "Stage"%ROWTYPE; se "Season"%ROWTYPE; cs "CompetitionSeries"%ROWTYPE; captured timestamptz(3);
BEGIN
 -- Default path for ALL ordinary existing registrations (including national
 -- self and on-site): no intent, no capture, no representation side effect.
 IF raw IS NULL OR raw='' THEN RETURN NEW; END IF;
 IF length(raw)>4096 OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off' THEN RAISE EXCEPTION 'invalid representation capture context' USING ERRCODE='23514'; END IF;
 i:=raw::jsonb;
 IF jsonb_typeof(i)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(i))<>16 OR NOT (i ?& ARRAY['version','registrationId','participantId','actorId','stageId','seasonId','seasonYear','seriesCode','hostCountryCode','representedCountryCode','declarationRevision','capturePolicyDigest','retentionPolicyDigest','captureConsentVersion','privacyConsentVersion','releaseSha']) OR i->'version'<>'1'::jsonb OR
  (i->>'registrationId',i->>'participantId',i->>'actorId',i->>'stageId',i->>'privacyConsentVersion') IS DISTINCT FROM (NEW.id,NEW."participantId",NEW."consentCapturedByUserId",NEW."stageId",NEW."privacyConsentVersion") OR
  NEW.source<>'PRE_REGISTRATION' OR NEW.status<>'ACTIVE' OR NEW."privacyConsentAt" IS NULL OR NEW."privacyConsentVersion" IS NULL OR NEW."rulesAcceptedAt" IS NULL OR NEW."consentCapturedByUserId" IS NULL THEN
  RAISE EXCEPTION 'representation capture requires exact new self-registration intent' USING ERRCODE='23514';
 END IF;
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'representation capture stage missing' USING ERRCODE='23514'; END IF;
 SELECT * INTO se FROM "Season" WHERE id=st."seasonId" FOR SHARE NOWAIT;
 SELECT * INTO cs FROM "CompetitionSeries" WHERE code=se."seriesCode" FOR SHARE NOWAIT;
 IF NOT FOUND OR cs.kind<>'NATIONAL' OR cs.code IN ('RU','INT') OR st."isDeleted" OR (se.id,to_jsonb(se.year),cs.code,cs."countryCode",st."hostCountryCode") IS DISTINCT FROM (i->>'seasonId',i->'seasonYear',i->>'seriesCode',i->>'hostCountryCode',i->>'hostCountryCode') OR NOT cs."isEnabled" OR NOT se."isActive" OR se.status<>'ACTIVE' OR st.status<>'PUBLISHED' OR NOT st."registrationOpen" OR st."resultsPublishedAt" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "Country" c WHERE c.code=st."hostCountryCode" AND c."isEnabled") THEN
  RAISE EXCEPTION 'representation capture stage scope changed' USING ERRCODE='23514';
 END IF;
 PERFORM 1 FROM "Participant" p WHERE p.id=NEW."participantId" AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id) FOR SHARE OF p NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'representation capture participant missing' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM "User" u WHERE u.id=NEW."consentCapturedByUserId" AND u."participantId"=NEW."participantId" AND u.role='PARTICIPANT' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND isfinite(u."emailVerifiedAt") AND u."emailVerifiedAt"<=clock_timestamp() AND u."privacyConsentAt"=NEW."privacyConsentAt" AND u."privacyConsentVersion"=NEW."privacyConsentVersion" FOR SHARE OF u NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'representation capture verified owner required' USING ERRCODE='23514'; END IF;
 SELECT * INTO d FROM "AthleteCountryRepresentation" WHERE "participantId"=NEW."participantId" FOR SHARE NOWAIT;
 captured:=clock_timestamp();
 IF NOT FOUND OR (d."userId",d."countryCode",d.revision::text) IS DISTINCT FROM (NEW."consentCapturedByUserId",i->>'representedCountryCode',i->>'declarationRevision') OR NOT isfinite(d."declaredAt") OR d."declaredAt">NEW."registeredAt" OR NEW."registeredAt">captured THEN
  RAISE EXCEPTION 'representation capture current declaration changed' USING ERRCODE='23514';
 END IF;
 INSERT INTO "AthleteRegistrationRepresentationPending" VALUES(NEW.id,pg_current_xact_id()::text,st.id,se.id,se.year,cs.code,st."hostCountryCode",usd_rep_capture_participant_digest(NEW.id,NEW."participantId"),d."countryCode",d.revision,d."declaredAt",NEW."registeredAt",captured,i->>'capturePolicyDigest',i->>'retentionPolicyDigest',i->>'captureConsentVersion',NEW."privacyConsentVersion",i->>'releaseSha');
 RETURN NEW;
END $$;
CREATE TRIGGER "Registration_athlete_rep_capture" AFTER INSERT ON "Registration" FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_registration_insert();

CREATE FUNCTION usd_rep_capture_receipt_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p "AthleteRegistrationRepresentationPending"%ROWTYPE; w "CountryNationalAdmissionWitness"%ROWTYPE;
BEGIN
 IF pg_trigger_depth()<>2 THEN RAISE EXCEPTION 'representation receipt requires actual admission insert' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM "AthleteRegistrationRepresentationPending" WHERE "registrationId"=NEW."registrationId" AND "transactionId"=pg_current_xact_id()::text;
 IF NOT FOUND THEN RAISE EXCEPTION 'representation receipt lacks same-transaction registration insertion' USING ERRCODE='23514'; END IF;
 SELECT * INTO w FROM "CountryNationalAdmissionWitness" WHERE "registrationId"=NEW."registrationId" AND xmin=pg_current_xact_id()::xid;
 IF NOT FOUND OR w.source<>'PRE_REGISTRATION' OR NOT usd_country_national_admission_safe(w) OR (w."stageId",w."seasonId",w."seriesCode",w."countryCode",w."releaseSha") IS DISTINCT FROM (p."stageId",p."seasonId",p."seriesCode",p."hostCountryCode",p."releaseSha") THEN
  RAISE EXCEPTION 'representation receipt lacks native self admission' USING ERRCODE='23514'; END IF;
 -- Reconstruct all fields from durable trigger-owned pending/witness state;
 -- no caller-authored receipt field, fingerprint or timestamp survives.
 NEW.version:=1;NEW."stageId":=p."stageId";NEW."seasonId":=p."seasonId";NEW."seasonYear":=p."seasonYear";NEW."seriesCode":=p."seriesCode";NEW."hostCountryCode":=p."hostCountryCode";NEW."participantDigest":=p."participantDigest";NEW."representedCountryCode":=p."representedCountryCode";NEW."declarationRevision":=p."declarationRevision";NEW."declaredAt":=p."declaredAt";NEW."registeredAt":=p."registeredAt";NEW."capturedAt":=p."capturedAt";NEW."capturePolicyDigest":=p."capturePolicyDigest";NEW."retentionPolicyDigest":=p."retentionPolicyDigest";NEW."captureConsentVersion":=p."captureConsentVersion";NEW."privacyConsentVersion":=p."privacyConsentVersion";NEW."releaseSha":=p."releaseSha";NEW."admissionReceiptDigest":=w."receiptDigest";
 NEW."receiptDigest":=usd_rep_capture_receipt_digest(NEW);
 IF NOT usd_rep_capture_receipt_safe(NEW) THEN RAISE EXCEPTION 'representation receipt historical scope mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "AthleteRepReceipt_append" BEFORE INSERT ON "AthleteRegistrationRepresentationReceipt" FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_receipt_insert();
CREATE FUNCTION usd_rep_capture_admission_finalize() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "AthleteRegistrationRepresentationPending" WHERE "registrationId"=NEW."registrationId") THEN RETURN NEW; END IF;
 INSERT INTO "AthleteRegistrationRepresentationReceipt"("registrationId") VALUES(NEW."registrationId");
 DELETE FROM "AthleteRegistrationRepresentationPending" WHERE "registrationId"=NEW."registrationId";
 RETURN NEW;
END $$;
CREATE TRIGGER "CountryNationalAdmissionWitness_athlete_rep_capture" AFTER INSERT ON "CountryNationalAdmissionWitness" FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_admission_finalize();
CREATE FUNCTION usd_rep_capture_receipt_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'historical representation receipt immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER "AthleteRepReceipt_immutable" BEFORE UPDATE OR DELETE ON "AthleteRegistrationRepresentationReceipt" FOR EACH ROW EXECUTE FUNCTION usd_rep_capture_receipt_immutable();
CREATE TRIGGER "AthleteRepReceipt_no_truncate" BEFORE TRUNCATE ON "AthleteRegistrationRepresentationReceipt" FOR EACH STATEMENT EXECUTE FUNCTION usd_rep_capture_receipt_immutable();
